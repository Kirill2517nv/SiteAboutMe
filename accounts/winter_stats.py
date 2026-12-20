"""Shared results for the winter room. Reading never requires opting into a theme."""
import json
from collections import defaultdict
from time import time_ns
from uuid import UUID

from django.contrib.auth.decorators import login_required
from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.http import Http404, HttpResponseBadRequest, JsonResponse
from django.shortcuts import render
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET, require_http_methods

from . import winter, winter_bank
from .models import WinterFinisher, WinterRoomStats


# Only named numeric metrics cross the public boundary. Never serialize roomStore.
SUM = set("""
    treeChanges tableChanges checks wrong pythonRuns cppRuns sausage catSausage
    glasses jars cherries sprats catSprats bread mandarins segments rings syrup
    eaten fake cake crumbs olivier herring catHerring aspic caviar catVisits
    snakeFruit snakeStarts tilesStarts
    lightsStarts tilesWins lightsWins
""".split())
for suffix in (2, 3):
    SUM.update(f'{k}{suffix}' for k in ('races', 'finishes', 'hits', 'perfect', 'bumps'))
for suffix in (0, 1):
    SUM.update(f'ice{k}{suffix}' for k in ('Starts', 'Ends', 'Wins'))

MIN = {'time2', 'time3', 'tiles'}
MAX = set('gifts toys dishes hitRecord2 hitRecord3 iceBest0 iceBest1 album memes snake lights'.split())
FLAGS = {f'food{i}' for i in range(11)} | {'ski', 'ice', 'film', 'discSnake', 'discLights', 'discTiles'}
FILMS = {
    'home': 'Один дома', 'diamond': 'Бриллиантовая рука',
    'narnia': 'Хроники Нарнии. Лев, колдунья и волшебный шкаф',
    'irony': 'Ирония судьбы, или С лёгким паром!', 'ivan': 'Иван Васильевич меняет профессию',
    'stone': 'Гарри Поттер и философский камень', 'dzhentlmeny-udachi': 'Джентльмены удачи',
    'grinch-2000': 'Гринч – похититель Рождества', 'harry-azkaban': 'Гарри Поттер и узник Азкабана',
    'harry-chamber': 'Гарри Поттер и Тайная комната', 'home-alone-2': 'Один дома 2. Затерянный в Нью-Йорке',
    'ice-age': 'Ледниковый период', 'zima-v-prostokvashino': 'Зима в Простоквашино',
}
for film in FILMS:
    SUM.update((film+'Tries', film+'Wins'))
    MAX.update((film+'Best', film+'Last'))
ALLOWED = SUM | MIN | MAX | FLAGS
ATTEMPT_TIMES = {film+'LastAt' for film in FILMS}


def valid_counters(data):
    if not isinstance(data, dict) or data.keys() - ALLOWED:
        return False
    for key, value in data.items():
        if key in MIN - {'tiles'}:
            if type(value) not in (float, int) or not 0 < value <= 86400:
                return False
        elif type(value) is not int or not 0 <= value <= 100_000_000:
            return False
        if key in FLAGS and value > 1:
            return False
        if (key.startswith('hitRecord') or key.endswith(('Last', 'Best'))) and value > 10:
            return False
    for i in ('0', '1'):
        if data.get('iceWins'+i, 0) > data.get('iceEnds'+i, 0) or data.get('iceBest'+i, 0) > 100:
            return False
    for i in ('2', '3'):
        if data.get('hits'+i, 0) > 10 * data.get('finishes'+i, 0):
            return False
    return True


def sync(request):
    if not winter.aplus_active(request):
        raise PermissionDenied
    if len(request.body) > 32768:
        return HttpResponseBadRequest()
    try:
        payload = json.loads(request.body)
        if not isinstance(payload, dict) or str(request.user.pk) != payload.get('player'):
            raise PermissionDenied
        device = UUID(str(payload.get('device')))
    except (ValueError, RecursionError):
        return HttpResponseBadRequest()
    data, answers = payload.get('counters'), payload.get('answers', {})
    # Ignore retired metrics from older tabs without losing the other results.
    if isinstance(data, dict):
        data = {k: v for k, v in data.items() if not k.startswith('sled')}
    if not valid_counters(data) or not isinstance(answers, dict):
        return HttpResponseBadRequest()
    bank = winter_bank.tasks() if answers else {}
    solved = {key for key, value in answers.items()
              if key in bank and isinstance(value, str) and winter._correct(bank[key], value)}
    with transaction.atomic():
        row, _ = WinterRoomStats.objects.select_for_update().get_or_create(user=request.user, device=device)
        # Retries and late pagehide requests must not double-count or undo progress.
        merged = combine(row.counters, data, same_device=True)
        # A change elsewhere in the room must not promote an old TV score.
        for film in FILMS:
            tries = film+'Tries'
            if data.get(tries, 0) > row.counters.get(tries, 0):
                merged[film+'LastAt'] = time_ns()
        ids = sorted(set(row.solved) | solved)
        if row.counters != merged or row.solved != ids:
            row.counters, row.solved = merged, ids
            row.save()
    return JsonResponse({'saved': True})


def combine(old, new, *, same_device=False):
    result = {k: v for k, v in old.items() if k in ALLOWED or k in ATTEMPT_TIMES}
    for key, value in new.items():
        if key in ATTEMPT_TIMES:
            result[key] = max(old.get(key, 0), value)
            continue
        if key not in ALLOWED:
            continue
        if key in MIN:
            result[key] = min(result.get(key, value), value)
        elif key in SUM and not same_device:
            result[key] = result.get(key, 0) + value
        elif key.endswith('Last'):
            # A later upload from an idle device should not replace a newer attempt.
            tries = key[:-4]+'Tries'
            if (new.get(tries, 0) >= old.get(tries, 0) if same_device
                    else new.get(key+'At', 0) >= old.get(key+'At', 0)):
                result[key] = value
        else:
            result[key] = max(result.get(key, 0), value)
    return result


@never_cache
@login_required
@require_http_methods(['GET', 'POST'])
def players(request):
    if not winter_bank.INSTALLED:
        raise Http404
    if request.method == 'POST':
        return sync(request)
    bank = winter_bank.tasks()
    # Match QuestBook.groupTasks even if tasks of different types are interleaved.
    groups = [set() for _ in range(4)]
    positions = defaultdict(int)
    for task_id, task in bank.items():
        kind = task['type']
        groups[positions[kind]].add(task_id)
        positions[kind] += 1
    entries = {}
    names = ('user__first_name', 'user__last_name')
    snapshots = winter.ranked(WinterRoomStats.objects).select_related('user').only(
        'solved', 'counters', *names).order_by('updated_at')
    for row in snapshots.iterator():
        item = entries.setdefault(row.user_id, [row.user, {}, set()])
        item[1] = combine(item[1], row.counters)
        item[2].update(row.solved)
    for finish in winter.ranked(WinterFinisher.objects).select_related('user').only(*names).iterator():
        entries.setdefault(finish.user_id, [finish.user, {}, set()])[2].update(bank)
    rows = []
    for user, counters, solved in entries.values():
        for key in ATTEMPT_TIMES:
            counters.pop(key, None)
        name = user.get_full_name() or 'Имя не указано'
        rows.append({'name': name, 'me': user.pk == request.user.pk,
                     'stats': counters, 'variants': [len(solved & group) for group in groups]})
    rows.sort(key=lambda row: (-sum(row['variants']), row['name'].casefold()))
    return JsonResponse({'players': rows, 'films': FILMS})


@never_cache
@login_required
@require_GET
def board(request):
    if not winter_bank.INSTALLED:
        raise Http404
    return render(request, 'registration/room_statistics.html')
