from time import time

from .models import Question


SPECIAL_REVEAL_MS = 1600


class MoveError(ValueError):
    pass


def require(condition, message='Это действие сейчас недоступно.'):
    if not condition:
        raise MoveError(message)


def make_board(pack):
    rounds, questions = {}, {}
    links = pack.pack_categories.select_related('category').prefetch_related(
        'category__questions__media_files',
    ).order_by('round_number', 'order', 'pk')
    for link in links:
        cells = []
        for question in link.category.questions.all():
            if question.points <= 0:
                raise MoveError('Проверьте стоимость вопросов в пакете.')
            media, answer_media = [], []
            for item in question.media_files.all():
                if item.file:
                    (answer_media if item.is_answer else media).append(dict(type=item.media_type, url=item.file.url))
            cells.append(dict(id=question.pk, points=question.points))
            questions[str(question.pk)] = dict(
                id=question.pk, title=link.category.title, points=question.points,
                kind=question.kind, text=question.text, code=question.code,
                answer=question.answer, host_note=question.host_note, media=media, answer_media=answer_media,
            )
        if cells:
            rounds.setdefault(link.round_number, []).append(dict(title=link.category.title, cells=cells))
    require(rounds, 'В пакете пока нет вопросов.')
    return dict(
        rounds=list(rounds.values()), questions=questions, round=0, stage='lobby',
        revision=0, used=[], current=None, chooser=None, requests={}, buzz_id=0,
    )


def team_by_id(teams, team_id):
    return next((team for team in teams if team['id'] == team_id), None)


def captain_team(teams, user_id):
    return next((team for team in teams if team['captain'] == user_id), None)


def snapshot(board, teams, role, user_id):
    active = board['current']
    result = dict(
        stage=board['stage'], revision=board['revision'], round=board['round'] + 1,
        total_rounds=len(board['rounds']), chooser=board['chooser'],
        teams=[{key: team[key] for key in ('id', 'name', 'score')} for team in teams],
    )
    if role != 'captain':
        result.update(categories=board['rounds'][board['round']], used=board['used'])
    if role == 'host':
        result['teams'] = teams
        result['requests'] = list(board['requests'].values())
    if role == 'captain':
        team = captain_team(teams, user_id)
        result['team'] = team['id'] if team else None
        result['pending'] = board['requests'].get(str(user_id), {}).get('team')
        result['can_buzz'] = bool(team and active and board['stage'] == 'buzz' and team['id'] not in active['wrong'])
    if active:
        question = board['questions'][str(active['id'])]
        current = {key: active[key] for key in ('id', 'responding', 'value')}
        current.update(kind=question['kind'], buzz_id=board['buzz_id'])
        if role != 'captain':
            current.update(title=question['title'], points=question['points'], buzzed=active.get('buzzed', False), revealed=active['revealed'])
            if board['stage'] == 'special':
                current.update(special_ms=special_remaining(active), special_duration_ms=SPECIAL_REVEAL_MS)
            if role == 'host' or active['revealed'] or question['kind'] == Question.Kind.NORMAL or active['responding'] is not None:
                current.update({key: question[key] for key in ('text', 'code', 'media')})
            if role == 'host' or active['revealed']:
                current.update(answer=question['answer'], answer_media=question['answer_media'])
            current.update(audio=active['audio'], audio_paused=active.get('audio_paused', False))
        if role == 'host':
            current.update(wrong=active['wrong'], host_note=question.get('host_note', ''))
        result['current'] = current
    return result


def special_remaining(active):
    return max(0, active.get('special_until_ms', 0) - int(time() * 1000))


def move(board, teams, role, user, data):
    action = data.get('action')
    stage, active = board['stage'], board['current']
    team_id = data.get('team')
    team = team_by_id(teams, team_id) if type(team_id) is int else None
    question = board['questions'][str(active['id'])] if active else None

    if action == 'join' and role == 'captain':
        require(stage != 'finished' and team and not captain_team(teams, user.pk))
        board['requests'][str(user.pk)] = dict(user=user.pk, name=user.get_full_name() or user.username, team=team_id)
    elif action == 'buzz' and role == 'captain':
        captain = captain_team(teams, user.pk)
        require(captain and stage == 'buzz' and data.get('question') == active['id']
                and data.get('window') == board['buzz_id'] and captain['id'] not in active['wrong'],
                'Кнопка уже закрыта или право ответа получила другая команда.')
        active['responding'] = captain['id']
        active['buzzed'] = True
        board['stage'] = 'answering'
    else:
        require(role == 'host' and (stage != 'finished' or action == 'change_score'))
        if action in {'skip_special', 'assign', 'arm', 'pick', 'judge', 'skip', 'reveal', 'close', 'audio', 'pause_audio'}:
            require(active and data.get('question') == active['id'], 'На табло уже другой вопрос.')
        _host_move(board, teams, action, data, team, question)
    board['revision'] += 1


def _host_move(board, teams, action, data, team, question):
    stage, active = board['stage'], board['current']
    if action == 'add_team':
        name = data.get('name')
        require(stage == 'lobby' and len(teams) < 6 and isinstance(name, str) and 1 <= len(name.strip()) <= 40)
        require(not any(t['name'].casefold() == name.strip().casefold() for t in teams), 'Это название уже занято.')
        team_id = max((t['id'] for t in teams), default=0) + 1
        teams.append(dict(id=team_id, name=name.strip(), score=0, captain=None, captain_name=''))
    elif action == 'remove_team':
        require(stage == 'lobby' and team)
        teams.remove(team)
        board['requests'] = {key: item for key, item in board['requests'].items() if item['team'] != team['id']}
    elif action in {'approve', 'reject'}:
        request = board['requests'].get(str(data.get('user')))
        require(request)
        if action == 'approve':
            requested_team = team_by_id(teams, request['team'])
            require(requested_team and not captain_team(teams, request['user']))
            requested_team.update(captain=request['user'], captain_name=request['name'])
        del board['requests'][str(request['user'])]
    elif action == 'remove_captain':
        require(team and team['captain'])
        team.update(captain=None, captain_name='')
    elif action == 'change_score':
        score = data.get('score')
        require(team and type(score) is int and -1_000_000 <= score <= 1_000_000,
                'Введите целое число от −1 000 000 до 1 000 000.')
        require(data.get('previous_score') == team['score'],
                'Счёт уже изменился. Откройте правку ещё раз.')
        team['score'] = score
    elif action == 'start':
        require(stage == 'lobby' and len(teams) >= 3 and team, 'Добавьте от 3 до 6 команд и выберите, кто начнёт.')
        board.update(stage='round_intro', chooser=team['id'])
    elif action == 'show_board':
        require(stage == 'round_intro' and data.get('round') == board['round'] + 1)
        board['stage'] = 'board'
    elif action == 'open':
        question_id = data.get('question')
        require(stage == 'board' and type(question_id) is int and question_id not in board['used'])
        require(any(cell['id'] == question_id for category in board['rounds'][board['round']] for cell in category['cells']))
        selected = board['questions'][str(question_id)]
        board['current'] = dict(id=question_id, wrong=[], responding=None, value=selected['points'], revealed=False, audio=0)
        board['stage'] = 'ready' if selected['kind'] == Question.Kind.NORMAL else 'special'
        if board['stage'] == 'special':
            board['current']['special_until_ms'] = int(time() * 1000) + SPECIAL_REVEAL_MS
    elif action == 'skip_special':
        require(stage == 'special')
        active.pop('special_until_ms', None)
    elif action == 'assign':
        require(stage == 'special' and not special_remaining(active) and team)
        if question['kind'] == Question.Kind.CAT:
            require(team['id'] != board['chooser'], 'Передайте «кота» другой команде.')
        else:
            stake = data.get('stake')
            require(type(stake) is int and question['points'] <= stake <= max(question['points'], team['score']),
                    'Ставка должна быть от цены клетки до счёта команды. Если счёт ниже, поставьте цену клетки.')
            active['value'] = stake
        active['responding'] = team['id']
        board['stage'] = 'answering'
    elif action == 'arm':
        require(stage == 'ready')
        board['buzz_id'] += 1
        board['stage'] = 'buzz'
    elif action == 'pick':
        require(stage in {'ready', 'buzz'} and team and team['id'] not in active['wrong'])
        active['responding'] = team['id']
        board['stage'] = 'answering'
    elif action == 'judge':
        correct = data.get('correct')
        require(stage == 'answering' and team and active['responding'] == team['id'] and type(correct) is bool)
        team['score'] += active['value'] if correct else -active['value']
        if correct:
            board['chooser'] = team['id']
        else:
            active['wrong'].append(team['id'])
        if correct or question['kind'] != Question.Kind.NORMAL or len(active['wrong']) == len(teams):
            board['stage'] = 'resolved'
        else:
            active['responding'] = None
            active.pop('buzzed', None)
            board['buzz_id'] += 1
            board['stage'] = 'buzz'
    elif action == 'skip':
        require(stage in {'special', 'ready', 'buzz', 'answering'})
        board['stage'] = 'resolved'
    elif action == 'reveal':
        require(stage in {'special', 'ready', 'buzz', 'answering', 'resolved'})
        board['stage'] = 'resolved'
        active['revealed'] = True
    elif action == 'close':
        require(stage == 'resolved')
        board['used'].append(active['id'])
        board.update(current=None, stage='board')
    elif action == 'advance':
        require(stage == 'board' and data.get('round') == board['round'] + 1)
        if board['round'] + 1 == len(board['rounds']):
            board['stage'] = 'finished'
        else:
            board['round'] += 1
            board['stage'] = 'round_intro'
    elif action in {'audio', 'pause_audio'}:
        require(stage != 'special' and any(media['type'] == 'audio' for media in question['media']))
        active['audio'] += 1
        active['audio_paused'] = action == 'pause_audio'
    else:
        raise MoveError('Неизвестное действие.')
