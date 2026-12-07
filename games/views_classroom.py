import base64
import io
import json
import uuid

import qrcode
import qrcode.image.svg
from django.contrib.auth.decorators import login_required
from django.db import transaction
from django.http import HttpResponseBadRequest, HttpResponseForbidden, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_http_methods, require_POST

from . import classroom
from .models import GamePack, GameSession


@login_required
@require_POST
def open_room(request, pack_id):
    if not request.user.is_staff:
        return HttpResponseForbidden()
    with transaction.atomic():
        pack = get_object_or_404(GamePack.objects.select_for_update(), pk=pack_id, classroom=True)
        session = pack.sessions.filter(created_by=request.user, is_active=True, room__isnull=False).first()
        if session is None:
            try:
                board = classroom.make_board(pack)
            except classroom.MoveError as exc:
                return HttpResponseBadRequest(str(exc))
            session = pack.sessions.create(created_by=request.user, room=uuid.uuid4(), board_state=board)
    return redirect('games:si_room_host', room=session.room)


def _room(request, room, role, lock=False):
    sessions = GameSession.objects.all()
    if lock:
        sessions = sessions.select_for_update()
    else:
        sessions = sessions.select_related('game_pack')
    if role in {'host', 'screen'}:
        sessions = sessions.filter(created_by=request.user, created_by__is_staff=True)
        if lock:
            sessions = sessions.select_for_update(of=('self',))
    return get_object_or_404(sessions, room=room)


def _url(name, session):
    return reverse(f'games:si_room_{name}', kwargs={'room': session.room})


@login_required
@never_cache
def room_page(request, room, role):
    session = _room(request, room, role)
    context = dict(
        room=session, role=role, pack=session.game_pack,
        config=dict(role=role, url=_url(f'{role}_state', session),
                    state=classroom.snapshot(session.board_state, session.players, role, request.user.pk)),
    )
    if role in {'host', 'screen'}:
        join_url = request.build_absolute_uri(_url('captain', session))
        output = io.BytesIO()
        qrcode.make(join_url, image_factory=qrcode.image.svg.SvgPathFillImage, box_size=5).save(output)
        context.update(join_url=join_url, qr=base64.b64encode(output.getvalue()).decode(), screen_url=_url('screen', session))
    return render(request, 'games/svoya_igra/room.html', context)


@login_required
@never_cache
@require_http_methods(['GET', 'POST'])
def room_state(request, room, role):
    if request.method == 'GET':
        session = _room(request, room, role)
        return JsonResponse(classroom.snapshot(session.board_state, session.players, role, request.user.pk))
    if role == 'screen':
        return HttpResponseForbidden()
    try:
        data = json.loads(request.body)
        if not isinstance(data, dict) or not isinstance(data.get('action'), str):
            raise ValueError
    except (UnicodeDecodeError, ValueError):
        return JsonResponse({'error': 'Некорректное действие.'}, status=400)
    with transaction.atomic():
        session = _room(request, room, role, lock=True)
        try:
            classroom.move(session.board_state, session.players, role, request.user, data)
        except classroom.MoveError as exc:
            return JsonResponse({'error': str(exc)}, status=409)
        session.is_active = session.board_state['stage'] != 'finished'
        session.save(update_fields=['board_state', 'players', 'is_active', 'updated_at'])
        return JsonResponse(classroom.snapshot(session.board_state, session.players, role, request.user.pk))
