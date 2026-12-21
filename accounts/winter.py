"""Local winter fitting. No lesson or exam result is a holiday reward."""
import re
from pathlib import Path

from django.conf import settings
from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.http import JsonResponse, FileResponse, Http404, HttpResponse, HttpResponseBadRequest
from django.middleware.csrf import get_token
from django.shortcuts import redirect
from django.templatetags.static import static
from django.urls import reverse
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_POST, require_http_methods

from . import winter_bank
from .models import Profile, WinterCollection, WinterFinisher

PLACES = {
    'lights': 'Шапка', 'yard': 'Главная', 'shelf': 'Профиль',
    'ski': 'Учебник', 'house': 'Каталог ЕГЭ', 'bulbs': 'Тренировка',
    'stamp': 'Практикум и самопроверка', 'streak': 'Серия', 'frame': 'Фон и обрамление',
}
SHARED = set("""
about pages:changelog accounts:notifications password_change password_change_done
textbook:suggestions quizzes:solutions quizzes:my_solution
ege:ege_plan ege:ege_task ege:ege_solved ege:ege_practice_result ege:ege_result
ege:ege_results ege:ege_user_solution classwork:intro classwork:result
""".split())
SCENES = {
    'home': 'yard', 'accounts:profile': 'shelf', 'ege:ege_list': 'house',
    'textbook:home': 'ski', 'textbook:article_detail': 'ski',
    'quizzes:quiz_detail': 'stamp', 'ege:ege_practice': 'bulbs',
    'ege:ege_detail': 'bulbs', 'classwork:work': 'bulbs',
}


def participant(request):
    user = request.user
    if not (settings.DEBUG and settings.WINTER_TEACHER and user.is_authenticated
            and request.META.get('REMOTE_ADDR') in ('127.0.0.1', '::1')
            and request.get_host().split(':')[0] == '127.0.0.1'):
        return False
    if user.is_superuser:
        return user.pk == settings.WINTER_TEACHER
    return getattr(getattr(user, 'profile', None), 'test_student_for_id', None) == settings.WINTER_TEACHER


def collection(request):
    if not hasattr(request, '_winter'):
        user = request.user
        request._winter = WinterCollection.objects.filter(user=user).first() or WinterCollection(user=user)
    return request._winter


def choice(state, key):
    default = 'off'
    if key == 'streak':
        eggs = getattr(getattr(state.user, 'profile', None), 'easter_eggs', {}) or {}
        default = 'fire' if eggs.get('streak', True) else 'off'
    value = state.choices.get(key, default)
    if value == 'winter' and key not in state.earned + state.preview:
        return default
    return value


def snow_enabled(state):
    return not state.plain and choice(state, 'frame') == 'winter'


def context(request):
    match = request.resolver_match
    if not match:
        return {}
    name = match.view_name
    if (name == 'ege:ege_list' and request.GET.get('student')) or getattr(request, 'winter_excluded', False):
        return {}
    if name == 'accounts:student_profile' and match.kwargs['user_id'] == request.user.pk:
        name = 'accounts:profile'
    if name not in SCENES and name not in SHARED and match.namespace != 'spetskurs':
        return {}
    if not participant(request):
        return {}
    state = collection(request)
    scene = SCENES.get(name, 'frame')
    if getattr(request, 'winter_article_track', 'material') != 'material':
        scene = 'frame'
    active = [] if state.plain else [k for k in ('lights', scene) if choice(state, k) == 'winter']
    result = dict(winter=not state.plain, winter_snow=snow_enabled(state),
                  winter_classes=' '.join('ny-' + k for k in active),
                  winter_scene=scene in active, winter_ski='ski' in active, winter_owner=request.user.pk)
    if name in ('accounts:profile', 'home'):
        cards = [dict(key=k, name=v, value=choice(state, k), available=k in state.preview + state.earned)
                 for k, v in PLACES.items()]
        result.update(winter_cards=cards, winter_plain=state.plain,
                      winter_gift=next((c for c in cards if c['key'] in state.pending), None))
        if request.user.is_superuser and name == 'accounts:profile':
            result['winter_student'] = Profile.objects.filter(test_student_for=request.user).first()
            result['winter_target'] = request.session.get('winter_target', 'self')
    return result


@require_POST
@transaction.atomic
def save(request):
    data = request.POST
    if not participant(request) or data.get('owner') != str(request.user.pk):
        raise PermissionDenied
    target = request.user
    action = data.get('action')
    if action in ('all', 'reset', 'give', 'room'):
        if not target.is_superuser:
            raise PermissionDenied
        scope = data.get('target', 'self')
        if scope == 'student':
            pupil = Profile.objects.select_related('user').filter(test_student_for=target).first()
            if not pupil:
                raise PermissionDenied
            target = pupil.user
            if target.is_superuser:
                raise PermissionDenied
        elif scope != 'self':
            raise PermissionDenied
        request.session['winter_target'] = scope
    elif 'target' in data:
        raise PermissionDenied
    state, _ = WinterCollection.objects.select_for_update().get_or_create(user=target)
    key = data.get('place')
    if action == 'plain':
        state.plain = data.get('plain') == '1'
    elif action == 'all':
        state.preview = list(PLACES)
        state.choices = dict.fromkeys(PLACES, 'winter')
        state.pending = []
        state.room_preview = 100
        state.plain = False
    elif action == 'reset':
        request.session.pop('winter_options', None)
        state.preview, state.pending, state.choices = [], [], {}
        state.room_preview, state.plain = 0, False
    elif action == 'room' and data.get('score') in ('0', '100'):
        state.room_preview = int(data['score'])
    elif key not in PLACES:
        return HttpResponseBadRequest()
    elif action == 'give':
        if key not in state.preview + state.earned:
            state.preview.append(key)
            state.pending.append(key)
    elif action in ('choose', 'dismiss'):
        if action == 'choose':
            request.session['winter_options'] = True
            value = data.get('value')
            if value == 'winter' and key not in state.preview + state.earned:
                raise PermissionDenied
            if value not in ('winter', 'off') and not (key == 'streak' and value == 'fire'):
                return HttpResponseBadRequest()
            state.choices[key] = value
        if key in state.pending:
            state.pending.remove(key)
    else:
        return HttpResponseBadRequest()
    state.save()
    if data.get('return_home'):
        return redirect('home')
    return redirect(reverse('accounts:profile') + '#winter')


ROOM = winter_bank.ROOM


def aplus_active(request):
    from themes.access import room_available
    return room_available(request.user)


def ranked(queryset, *, pilot=False):
    return queryset.filter(user__is_active=True, user__is_staff=False, user__is_superuser=False,
                           user__profile__test_student_for__isnull=not pilot)


def _room_bank(request):
    if not aplus_active(request):
        raise Http404
    return winter_bank.tasks()


def _answer(value):
    return re.sub(r'[\s,;]+', ' ', value.strip().lower().replace('ё', 'е'))


def _correct(task, answer):
    expected = re.sub(r'(?:19|20|21) – ', '', task['answer'])
    return _answer(answer) == _answer(expected)


@never_cache
@require_http_methods(['GET', 'POST'])
def room_square(request):
    if not aplus_active(request):
        raise Http404
    user = request.user
    # The local pilot stays separate when ordinary classes join the quest.
    pilot = getattr(getattr(user, 'profile', None), 'test_student_for_id', None) is not None
    finishers = ranked(WinterFinisher.objects, pilot=pilot)
    own = finishers.filter(user=user).first()
    if request.method == 'POST':
        if user.is_staff or user.is_superuser:
            raise PermissionDenied
        if not own:
            bank = winter_bank.tasks()
            if len(bank) != 100 or not all(
                key in request.POST and _correct(task, request.POST[key])
                for key, task in bank.items()
            ):
                return HttpResponseBadRequest()
            own, _ = WinterFinisher.objects.get_or_create(user=user)
    # The client only needs its own position, even if others finished before unwrapping.
    position = None
    if own:
        from django.db.models import Q
        position = finishers.filter(
            Q(finished_at__lt=own.finished_at) |
            Q(finished_at=own.finished_at, pk__lte=own.pk)
        ).count()
    return JsonResponse({'count': finishers.count(), 'joined': bool(own), 'position': position,
                         'student': not (user.is_staff or user.is_superuser),
                         'csrf': get_token(request)})


@never_cache
@require_http_methods(['GET', 'POST'])
def room_tasks(request):
    bank = _room_bank(request)
    if request.method == 'POST':
        task = bank.get(request.POST.get('task'))
        if not task or task['paper']:
            raise Http404
        return JsonResponse({'correct': _correct(task, request.POST.get('answer', ''))})

    public = []
    for task in bank.values():
        item = {k: task[k] for k in ('id', 'title', 'type', 'paper', 'condition', 'shape')}
        for file in task['files']:
            item['filename'] = winter_bank.attachment(task).name
            url = reverse('accounts:room_task_file', args=[task['id']])
            item['condition'] = item['condition'].replace(file['href'], url)
        public.append(item)
    payload = {'tasks': public, 'csrf': get_token(request)}
    if request.user.is_superuser:
        payload['prizeContents'] = winter_bank.PRIZE_CONTENTS
    return JsonResponse(payload)


@never_cache
def room_task_file(request, task_id):
    task = _room_bank(request).get(task_id)
    if not task or not task['files']:
        raise Http404
    path = winter_bank.attachment(task)
    if not path:
        raise Http404
    return FileResponse(path.open('rb'), as_attachment=True)


@require_POST
def room_run(request, task_id):
    from quizzes.views import queue_code_run
    task = _room_bank(request).get(task_id)
    if not task or task['paper']:
        raise Http404
    return queue_code_run(request, winter_task=task_id)


@never_cache
def room_clip(request, film, clip):
    if not (aplus_active(request)
            and re.fullmatch(r'q[0-9]{2}\.(jpg|mp3|mp4)', clip)):
        raise Http404
    root = (ROOM / 'tv-packs').resolve()
    path = (root / film / 'media' / clip).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        raise Http404
    return FileResponse(path.open('rb'))


@never_cache
def room_ad(request, asset):
    """Видео для рекламных пауз НГ ТВ из папки ads."""
    if not (aplus_active(request) or participant(request)):
        raise Http404
    if not re.fullmatch(r'[a-z0-9-]+\.mp4', asset):
        raise Http404
    root = (ROOM / 'ads').resolve()
    path = (root / asset).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        raise Http404
    return FileResponse(path.open('rb'), content_type='video/mp4')


@never_cache
def room_meme(request, asset):
    """Pictures for the rink and tiles come from the selected meme set."""
    if not (aplus_active(request) or participant(request)):
        raise Http404
    if not re.fullmatch(r'r[123]-\d{3}\.jpg', asset):
        raise Http404
    root = (Path(settings.MEDIA_ROOT) / 'new-year-memes-selected').resolve()
    path = (root / asset).resolve()
    if not path.is_relative_to(root) or not path.is_file():
        raise Http404
    return FileResponse(path.open('rb'), content_type='image/jpeg')


def room(request, asset=None):
    aplus = aplus_active(request)
    board_asset = asset in {'room-stats.js', 'room-stats.css'} and request.user.is_authenticated
    if not board_asset and not participant(request) and not aplus:
        raise Http404
    if asset:
        if asset.casefold() == 'prize-preview.js' and not (aplus and request.user.is_superuser):
            raise Http404
        path = ROOM / asset
        if path.parent != ROOM or path.suffix not in {'.js', '.css', '.png', '.jpg', '.webp', '.svg'} or not path.is_file():
            raise Http404
        response = FileResponse(path.open('rb'))
        # A return trip for every gift reuses the same illustrations and scripts.
        response['Cache-Control'] = 'private, max-age=900'
        response['Vary'] = 'Cookie'
        return response
    return _room_page(request, aplus)


@never_cache
def _room_page(request, aplus):
    html = (ROOM / 'index.html').read_text(encoding='utf-8')
    html = re.sub(r'\.\./\.\./static/([^"]+)', lambda m: static(m[1]), html)
    html = re.sub(r'<!-- demo-start -->.*?<!-- demo-end -->', '', html, flags=re.S)
    state = collection(request)
    score = 0 if aplus else state.room_preview
    if aplus and request.user.is_superuser:
        html = html.replace('<!-- prize-preview -->', '<script src="prize-preview.js"></script>')
    if snow_enabled(state):
        html = html.replace('<div class="winter-gear"', (
            f'<canvas id="winter-snow" aria-hidden="true" data-window-snow></canvas>'
            f'<script defer src="{static("js/winter-snow.js")}"></script>'
            '<div class="winter-gear"'
        ))
    links = ''
    if aplus:
        from themes.registry import get_pack
        pack = get_pack('aplus')
        version = pack.version if pack else ''
        styles = (
            'themes/aplus/fonts.css',
            'themes/aplus/tokens.css',
            'themes/aplus/room.css',
        )
        links = ''.join(
            f'<link rel="stylesheet" href="{static(path)}?v={version}">'
            for path in styles
        )
    body_class = 'student theme-aplus' if aplus else 'student'
    extra = ' data-theme-pack="aplus"' if aplus else ''
    memes = reverse('accounts:room_meme', args=['r1-001.jpg']).rsplit('/', 1)[0] + '/'
    return HttpResponse(
        html.replace('<html lang="ru">',
                     f'<html lang="ru" data-player="{request.user.pk}" data-score="{score}" '
                     f'data-stats-csrf="{get_token(request) if aplus else ""}" '
                     f'data-memes="{memes}">')
            # The room document has no closing </head> (it jumps from its
            # links straight to <main>). Injecting the pack styles at the top
            # of the body keeps them last in the cascade, after the room's
            # own stylesheets.
            .replace('<main>', f'<body class="{body_class}"{extra}>{links}<main>', 1)
    )
