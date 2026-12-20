"""
Самостоятельная работа на уроке с надзором.

Ученик начинает работу со страницы, таймер идёт на сервере, ответы лежат
черновиком здесь же, а уход со страницы замораживает попытку до учителя.
Итог при сдаче пишется в обычные UserResult/UserAnswer: отчёты и разбор
попытки учителя работают без изменений.

Окно класса живёт в QuizAssignment, как у среза: «Начать» – назначение классу
со start=now и end=None, «Закрыть» – end=now. Поэтому check_window и
check_released работают без правок, а «разбор открыт» = quiz.check_released().
"""
from datetime import timedelta
import random

from django.db import transaction
from django.db.models import Count, Q, Sum
from django.urls import reverse
from django.utils import timezone

from accounts import easter_eggs

from . import final_assessment
from .ege_constants import EXAM_ANSWER_GRACE
from .models import ClassworkAttempt, Quiz, QuizAssignment

DEFAULT_MINUTES = 40
BRAINROT_DIR = 'brainrot'


def brainrot_videos():
    """
    Ролики ленты рядом с номерами задач – все .mp4 из media/brainrot/.

    Папку наполняет учитель руками (в git её нет), поэтому список читается с
    диска при каждом открытии работы: положил файл – он в ленте. Только .mp4:
    исходники в других форматах могут лежать рядом, не попадая в ленту.
    """
    import os

    from django.conf import settings

    folder = os.path.join(settings.MEDIA_ROOT, BRAINROT_DIR)
    try:
        names = sorted(n for n in os.listdir(folder) if n.lower().endswith('.mp4'))
    except OSError:
        return []
    return [f'{settings.MEDIA_URL}{BRAINROT_DIR}/{name}' for name in names]


def brainrot_visible(user, quiz=None):
    """
    Единственное правило «показывать ли ленту»: ученик включил пасхалку
    brainrot у себя в профиле, а на самостоятельной (quiz) ещё и учитель
    разрешил на пульте. На практикуме и в тренажёре разрешать некому.
    """
    if quiz is not None and not quiz.classwork_brainrot:
        return False
    return easter_eggs.is_on(user, 'brainrot')


def brainrot_context(user, quiz=None):
    """Контекст партиалов ленты (_brainrot_feed.html) и охоты (_easter_hunt.html).
    quiz – только самостоятельная: на ней секрет не ищут, идёт работа на оценку."""
    return {
        'brainrot': brainrot_visible(user, quiz),
        'brainrot_videos': brainrot_videos(),
        'brainrot_hunt': quiz is None and not easter_eggs.is_found(user, 'brainrot'),
    }


def streak_context(user, allowed=True, request=None):
    """Контекст партиала серии (_streak.html): включена ли, искать ли её ещё и
    показывать ли суперпользователю панель отладки эффектов.

    allowed – только тренировка тренажёра и практикум блока; иначе все флаги
    False, чтобы партиал не появился на экзамене, срезе, самостоятельной и
    варианте – там вердикт скрыт, и огонь его бы выдал.
    """
    from accounts import winter
    if request and winter.participant(request):
        allowed = allowed and not getattr(request, 'winter_excluded', False)
        state = winter.collection(request)
        effect = winter.choice(state, 'streak') if allowed and not state.plain else 'off'
        return {'streak_on': effect != 'off', 'streak_hunt': False,
                'streak_debug': effect != 'off' and user.is_superuser,
                'streak_effect': effect}
    return {
        'streak_on': allowed and easter_eggs.is_on(user, 'streak'),
        'streak_hunt': allowed and not easter_eggs.is_found(user, 'streak'),
        'streak_debug': allowed and user.is_superuser,
    }


def stranger_context(user, key):
    """Контекст заставки «Очень странные задачи» (_stranger_intro.html). key – строка «вид:id работы»,
    по ней страница помнит в localStorage, что заставку этой работы уже показала."""
    on = user.is_authenticated and easter_eggs.is_on(user, 'stranger')
    superuser = user.is_authenticated and user.is_superuser
    return {
        'stranger_on': on or superuser,
        # Свой ключ учителя: его показ на этой машине не съедает показ ученику за ней же.
        'stranger_key': f'teacher:{key}' if superuser else key,
        # Отладка (только по ?intro=1) – пока учитель пасхалку не открыл; открыл и
        # включил – видит её как ученик, иначе включение ничего не меняло бы.
        'stranger_debug': superuser and not on,
    }


def za_warudo_context(user, kind, obj_id, allowed=True):
    """Контекст партиала «Заваруду» (_za_warudo.html).

    allowed – разрешил ли учитель способность на этой работе: у среза и
    самостоятельной это Quiz.za_warudo_allowed, у экзамена тренажёра и
    варианта разрешать некому. Секрет же ищется на любой работе с таймером,
    поэтому zawarudo_hunt от allowed не зависит: открыть пасхалку можно и на
    срезе, который учитель ещё не разрешил.
    """
    profile = getattr(user, 'profile', None)
    ready = easter_eggs.za_warudo_ready_at(profile)
    return {
        # Учитель видит кнопку без пасхалки – проверить, как она работает у
        # ученика; сервер пускает его без перезарядки.
        'zawarudo_on': allowed and (user.is_superuser or easter_eggs.is_on(user, 'zawarudo')),
        'zawarudo_hunt': not easter_eggs.is_found(user, 'zawarudo'),
        'zawarudo_kind': kind,
        'zawarudo_id': obj_id,
        'zawarudo_seconds': easter_eggs.za_warudo_seconds(profile),
        'zawarudo_ready_at': ready.isoformat() if ready else '',
    }


# Шкала одна на все работы; править здесь.
GRADE_SCALE = ((85, 5), (65, 4), (45, 3))  # процент от максимума -> оценка, ниже – 2
# Работа с листком (classwork_manual_points > 0): школьная шкала с плюсами и
# минусами. Пороги подобраны под 15 баллов (5 задач по 1 + 2) и записаны в
# процентах, чтобы другой максимум не ломал её: 14–15 → 5, 13 → 5-, … 0–1 → 1.
FINE_SCALE = ((93, '5'), (86, '5-'), (80, '4+'), (73, '4'), (66, '4-'),
              (60, '3+'), (53, '3'), (46, '3-'), (40, '2+'), (26, '2'), (13, '2-'))
DRAFT_LIMIT = 20000


def minutes(quiz):
    """Минуты на работу: заданные учителем или 40 по умолчанию."""
    return quiz.check_minutes or DEFAULT_MINUTES


def pick(quiz, rng=random):
    """
    Набор задач банка для одного ученика – n разных, по темам как можно ровнее.

    Берём по одной задаче из каждой темы по кругу, а не «перемешать всё и
    взять n»: при простом перемешивании одному ученику могло достаться пять
    задач одной темы и ни одной другой, и соседи по парте решали бы не разное,
    а несопоставимое. Круг даёт всем варианты одной трудности, пока темы не
    кончились; когда тема опустела, её просто пропускаем, а лишние задачи
    догоняются следующими кругами по оставшимся темам.

    Результат – в порядке банка (_sort_questions), а не в порядке выбора:
    нумерация «Задача 1..n» у ученика должна идти как в банке, иначе две
    работы с одним набором выглядели бы по-разному и сверять их было бы не с
    чем. Пустая тема – тоже тема: задачи без темы перемешиваются между собой.
    """
    from .views import _sort_questions

    questions = list(quiz.questions.all())
    _sort_questions(quiz, questions)
    n = quiz.classwork_size
    if not n or n >= len(questions):
        return [question.id for question in questions]

    groups = {}
    for question in questions:
        groups.setdefault((question.topic or '').strip(), []).append(question)

    topics = list(groups)
    rng.shuffle(topics)
    for topic in topics:
        rng.shuffle(groups[topic])

    chosen = []
    depth = 0
    while len(chosen) < n:
        added = False
        for topic in topics:
            bucket = groups[topic]
            if depth < len(bucket):
                chosen.append(bucket[depth])
                added = True
                if len(chosen) == n:
                    break
        if not added:
            break
        depth += 1

    position = {question.id: index for index, question in enumerate(questions)}
    return sorted((question.id for question in chosen), key=position.get)


def attempt_questions(attempt):
    """
    Задачи попытки в её порядке – единственное место, где это решается.

    Пустой список – попытка до банка: у неё были все задачи работы. Задачу,
    которую успели удалить из банка, пропускаем: ответ на неё уже никому не
    нужен, а падать из-за неё странице незачем.
    """
    from .views import _sort_questions

    quiz = attempt.quiz
    ids = []
    for value in attempt.questions or []:
        try:
            ids.append(int(value))
        except (TypeError, ValueError):
            continue

    if not ids:
        questions = list(quiz.questions.all())
        _sort_questions(quiz, questions)
        return questions

    found = {
        question.id: question
        for question in quiz.questions.filter(id__in=ids)
    }
    return [found[pk] for pk in ids if pk in found]


def attempt_max(attempt, manual=True):
    """Максимум попытки – сумма баллов доставшихся задач, а не всего банка.

    У работы с листком к каждой задаче прибавляются баллы учителя; manual=False
    – только то, что проверяет сайт (барабан ученика).
    """
    if manual and attempt.quiz.classwork_final:
        return attempt.final_max_score
    extra = attempt.quiz.classwork_manual_points if manual else 0
    return sum(question.points + extra for question in attempt_questions(attempt))


def topic_counts(quiz):
    """
    Темы банка по числу задач – для подписей учителю на «Задачах» и в
    предпросмотре. Порядок – как в банке, чтобы подпись не прыгала между
    страницами; задачи без темы идут под своей строкой.
    """
    from .views import _sort_questions

    questions = list(quiz.questions.all())
    _sort_questions(quiz, questions)
    counts = {}
    for question in questions:
        topic = (question.topic or '').strip()
        counts[topic] = counts.get(topic, 0) + 1
    return [{'topic': topic, 'label': topic or 'без темы', 'count': count}
            for topic, count in counts.items()]


def window_open(quiz, user):
    """Окно ученика открыто прямо сейчас."""
    if quiz.classwork_final and not getattr(getattr(user, 'profile', None), 'group_id', None):
        return False
    window = quiz.check_window(user)
    if not window:
        return False
    now = timezone.now()
    return bool(window.start_date and window.start_date <= now
                and (window.end_date is None or window.end_date > now))


def review_released(attempt):
    if attempt.quiz.classwork_final:
        window = attempt.quiz.check_window(attempt.user)
        return bool(window and window.end_date
                    and window.end_date + EXAM_ANSWER_GRACE <= timezone.now())
    return attempt.quiz.check_released()


def open_works(user):
    """
    Работы, доступные ученику прямо сейчас, – для плашки в учебнике.

    Сданные выпадают: «Начать» второй раз нечего. Учителю список пуст –
    баннер ему не нужен, а окна он видит в панели.
    """
    if user.is_superuser:
        return []
    done = ClassworkAttempt.objects.filter(
        user=user, finished_at__isnull=False).values('quiz_id')
    works = Quiz.objects.filter(quiz_type='classwork').exclude(id__in=done)
    return [quiz for quiz in works if window_open(quiz, user)]


def final_results(user):
    if not user.is_authenticated or user.is_superuser:
        return []
    return (ClassworkAttempt.objects.filter(user=user, finished_at__isnull=False)
            .exclude(quiz__classwork_final={}).select_related('quiz', 'result'))


def section_cards(user, section):
    """
    Самостоятельные блока для боковой панели статьи.

    Учитель видит все работы блока, включая черновик, который ещё набирается.
    Ученику показываем только назначенное: окно класса или начатую попытку.
    Черновик учителя не светим – иначе ученик ждал бы работу, которой ещё нет,
    и видел бы её название раньше времени.

    Попытки достаются одним запросом на весь блок, а не по работе: карточек в
    панели единицы, но лишние запросы на каждой статье ни к чему.
    """
    if section is None:
        return []
    quizzes = (Quiz.objects.filter(quiz_type='classwork', section=section)
               .order_by('title'))

    if user.is_superuser:
        return [{
            'quiz': quiz,
            'role': 'teacher',
            'url': reverse('classwork:panel', kwargs={'quiz_id': quiz.id}),
            'edit_url': reverse('classwork:edit', kwargs={'quiz_id': quiz.id}),
            'preview_url': reverse('classwork:preview', kwargs={'quiz_id': quiz.id}),
            'count': quiz.questions.count(),
        } for quiz in quizzes]

    attempts = {
        attempt.quiz_id: attempt
        for attempt in (ClassworkAttempt.objects.filter(
            user=user, quiz__section=section, quiz__quiz_type='classwork')
            .select_related('result'))
    }
    now = timezone.now()
    cards = []
    for quiz in quizzes:
        attempt = attempts.get(quiz.id)
        window = None
        if attempt is None:
            window = quiz.check_window(user)
            # Не назначенная работа ученику не видна: черновик – не задание.
            if window is None:
                continue

        card = {'quiz': quiz, 'role': 'student', 'url': None,
                'score': None, 'max': None, 'starts_at': None}
        if attempt and attempt.finished_at:
            card.update(
                state='finished',
                url=reverse('classwork:result', kwargs={'pk': attempt.pk}),
                score=score(attempt.result),
                # max_score нужен только сданной карточке: остальным он ни к чему.
                # Считаем по набору попытки: у каждого ученика свой максимум.
                max=attempt_max(attempt),
            )
        elif attempt:
            card.update(state='writing',
                        url=reverse('classwork:work', kwargs={'pk': attempt.pk}))
        elif window.start_date and window.start_date > now:
            card.update(state='scheduled', starts_at=window.start_date)
        elif window.end_date and window.end_date <= now:
            card.update(state='missed')
        else:
            card.update(state='open',
                        url=reverse('classwork:intro', kwargs={'quiz_id': quiz.id}))
        cards.append(card)
    return cards


@transaction.atomic
def start(user, quiz):
    """Открыть попытку или вернуть уже идущую. Повторный «Начать» время не продлевает."""
    if quiz.classwork_final:
        quiz = Quiz.objects.select_for_update().get(pk=quiz.pk)
    attempt = ClassworkAttempt.objects.filter(user=user, quiz=quiz).first()
    if attempt:
        return attempt
    if not window_open(quiz, user):
        return None
    if quiz.classwork_final:
        window = quiz.check_window(user)
        sizes = final_assessment.quotas(quiz, user, window.start_date)
        previous = ClassworkAttempt.objects.filter(
            quiz=quiz, user__profile__group_id=user.profile.group_id,
            user__is_superuser=False,
        ).values_list('questions', flat=True)
        return ClassworkAttempt.objects.create(
            user=user, quiz=quiz, deadline=timezone.now() + timedelta(minutes=minutes(quiz)),
            questions=final_assessment.pick(quiz, sizes, previous, random),
            self_check_points=final_assessment.MAX_SCORE - sum(sizes.values()),
        )
    attempt, _ = ClassworkAttempt.objects.get_or_create(
        user=user, quiz=quiz,
        defaults={
            'deadline': timezone.now() + timedelta(minutes=minutes(quiz)),
            'questions': pick(quiz),
        },
    )
    return attempt


def max_score(quiz):
    if quiz.classwork_final:
        return final_assessment.MAX_SCORE
    return quiz.questions.aggregate(total=Sum('points'))['total'] or 0


def score_parts(result):
    """
    Баллы попытки одним запросом: auto – за верные ответы (ставит сайт),
    manual – учителя за листок, unchecked – задач без баллов учителя.

    Один агрегат, а не три: пульт зовёт это на каждую строку раз в 4 с.
    """
    if result is None:
        return {'auto': 0, 'manual': 0, 'unchecked': 0}
    row = result.answers.aggregate(
        auto=Sum('question__points', filter=Q(is_correct=True)),
        manual=Sum('teacher_points'),
        unchecked=Count('id', filter=Q(teacher_points__isnull=True)),
    )
    return {key: value or 0 for key, value in row.items()}


def score(result, manual=True):
    """Балл попытки – сумма points верно решённых задач плюс баллы учителя.

    manual=False – только баллы за ответы, которые ставит сайт.
    """
    if manual and result is not None and result.quiz.classwork_final:
        return result.score
    parts = score_parts(result)
    return parts['auto'] + (parts['manual'] if manual else 0)


def fine_scale_rows(maximum):
    """Шкала с плюсами в баллах этого максимума: [('5', 14), ('5-', 13), …].

    Порог в баллах – наименьшее целое, при котором процент дотягивает до
    порога FINE_SCALE, то есть ровно то, что потом посчитает auto_grade.
    При маленьком максимуме у соседних оценок порог совпадает – младшая тогда
    недостижима (при 6 баллах «5» и «5-» обе от 6), и в шкалу она не идёт.
    """
    rows = []
    for threshold, grade in FINE_SCALE:
        need = -(-threshold * maximum // 100)
        if not rows or need < rows[-1][1]:
            rows.append((grade, need))
    return rows


def paper_status(attempt):
    """
    Работа с листком глазами ученика: проверил ли учитель и что вышло.

    None – работа обычная. checked – у каждой задачи стоят баллы учителя;
    до этого итог и оценку не показываем: 3 из 15 до проверки листка
    напугали бы ученика, у которого всё решено верно.
    """
    manual = attempt.quiz.classwork_manual_points
    if not manual or not attempt.result_id:
        return None
    parts = score_parts(attempt.result)
    checked = not parts['unchecked']
    points = [question.points for question in attempt_questions(attempt)]
    maximum = sum(points) + manual * len(points)   # то же, что attempt_max
    total = parts['auto'] + parts['manual']
    return {
        'manual': manual,
        'points': min(points) if points else 1,
        'checked': checked,
        'score': total if checked else None,
        'max': maximum,
        'grade': (attempt.grade if attempt.grade is not None
                  else auto_grade(total, maximum, fine=True)) if checked else None,
        'scale': fine_scale_rows(maximum),
    }


def auto_grade(points, maximum, fine=False):
    """Оценка по проценту; fine – шкала с плюсами и минусами (строка)."""
    if not maximum:
        return None
    percent = points * 100 / maximum
    for threshold, grade in (FINE_SCALE if fine else GRADE_SCALE):
        if percent >= threshold:
            return grade
    return '1' if fine else 2


def final_grade(attempt):
    if attempt.quiz.classwork_final:
        return (final_assessment.grade(attempt.result.score, attempt.final_max_score)
                if attempt.result_id else None)
    if attempt.grade is not None:
        return attempt.grade
    if not attempt.result_id:
        return None
    return auto_grade(score(attempt.result), attempt_max(attempt),
                      fine=bool(attempt.quiz.classwork_manual_points))


def set_teacher_points(result, values):
    """
    Баллы учителя за ход решения: {answer_id: строка из формы}.

    Пустое поле – «ещё не проверено» (None), число зажимается в 0..максимум
    работы. После записи пересчитывается UserResult.score – его читают
    отчёты, которые о самостоятельной ничего не знают.
    """
    from .models import UserAnswer

    limit = result.quiz.classwork_manual_points
    answers = list(result.answers.all())
    for answer in answers:
        value = (values.get(answer.id) or '').strip()
        # isdecimal, а не isdigit: «²» – digit, и int() на нём падает.
        answer.teacher_points = min(int(value), limit) if value.isdecimal() else None
    UserAnswer.objects.bulk_update(answers, ['teacher_points'])
    result.score = score(result)
    result.save(update_fields=['score'])


def accepts_answers(attempt, now=None):
    """Работа идёт: не сдана, не заморожена, время и окно не вышли."""
    if attempt.finished_at or attempt.frozen_at:
        return False
    return not is_expired(attempt, now)


def is_expired(attempt, now=None):
    """Пора сдавать по часам или учитель закрыл окно класса."""
    now = now or timezone.now()
    if attempt.finished_at:
        return False
    if now > attempt.deadline + EXAM_ANSWER_GRACE:
        return True
    window = attempt.quiz.check_window(attempt.user)
    end = window.end_date if window else None
    return bool(end and now > end + EXAM_ANSWER_GRACE)


def log(attempt, kind, seconds=0, now=None):
    """
    Дописать событие в журнал надзора.

    Под select_for_update: событие «ушёл» с автосохранением приходят от
    разных запросов почти одновременно, и без блокировки одно из них терялось.
    """
    now = now or timezone.now()
    with transaction.atomic():
        row = ClassworkAttempt.objects.select_for_update().get(pk=attempt.pk)
        events = list(row.events or [])
        events.append({'kind': kind, 'at': now.isoformat(), 'seconds': int(seconds)})
        row.events = events
        row.save(update_fields=['events'])
    attempt.events = row.events


def leave(attempt, now=None):
    """Ученик ушёл со страницы: замораживаем попытку до учителя."""
    if attempt.finished_at:
        return
    now = now or timezone.now()
    if not attempt.frozen_at:
        # Условный UPDATE, а не save(): второй уход не должен сдвигать время
        # первой заморозки, с которого учитель считает отсутствие.
        ClassworkAttempt.objects.filter(pk=attempt.pk, frozen_at__isnull=True).update(frozen_at=now)
        attempt.frozen_at = now
    log(attempt, 'leave', now=now)


def unfreeze(attempt):
    ClassworkAttempt.objects.filter(pk=attempt.pk).update(frozen_at=None)
    attempt.frozen_at = None
    log(attempt, 'unfreeze')


def save_draft(attempt, answers, languages):
    """
    Сохранить черновик. Принимаем только id вопросов этой работы и годные языки.

    UPDATE по колонкам, а не save(update_fields): журнал и заморозка живут в
    той же строке, и черновик не должен приносить с собой устаревшую копию.
    """
    if not accepts_answers(attempt):
        return False
    if not isinstance(answers, dict):
        answers = {}
    if not isinstance(languages, dict):
        languages = {}
    valid = {str(question.id) for question in attempt_questions(attempt)}
    clean_answers = {
        key: value[:DRAFT_LIMIT]
        for key, value in answers.items()
        if str(key) in valid and isinstance(value, str)
    }
    clean_languages = {
        key: value for key, value in languages.items()
        if str(key) in valid and value in ('python', 'cpp')
    }
    ClassworkAttempt.objects.filter(pk=attempt.pk).update(
        answers=clean_answers, languages=clean_languages)
    attempt.answers = clean_answers
    attempt.languages = clean_languages
    return True


def _queue(submission_id):
    """
    Поставить снимок в очередь на проверку.

    Зовётся только после коммита: Celery берёт задачу сразу, и если
    транзакция ещё не закрылась, CodeSubmission для неё не существует.
    """
    from .models import CodeSubmission
    from .tasks import check_code_task

    try:
        task = check_code_task.delay(submission_id)
    except Exception:
        CodeSubmission.objects.filter(pk=submission_id).update(
            status='error',
            error_log='Сервер проверки временно недоступен',
            completed_at=timezone.now(),
        )
        return
    CodeSubmission.objects.filter(pk=submission_id).update(celery_task_id=task.id)


def finalize(attempt, now=None):
    """
    Сдать работу: черновик превращается в UserResult с ответами.

    Идемпотентно – страница жмёт «Сдана» на нуле таймера, а учитель в это же
    время может закрыть работу. finished_at = min(now, deadline): поблажка на
    досылку ответов не идёт в длительность работы.
    """
    from .models import Choice, CodeSubmission, UserAnswer, UserResult

    now = now or timezone.now()
    with transaction.atomic():
        row = (ClassworkAttempt.objects.select_for_update(of=('self',))
               .select_related('quiz', 'user').get(pk=attempt.pk))
        if row.finished_at:
            return row.result

        finished_at = min(now, row.deadline)
        result = UserResult.objects.create(
            user=row.user, quiz=row.quiz, score=0,
            duration=finished_at - row.started_at,
        )
        answers = row.answers or {}
        languages = row.languages or {}
        batch = []
        queued = []
        for question in attempt_questions(row):
            value = str(answers.get(str(question.id)) or '')
            selected = None
            text_answer = None
            code_answer = None
            submission = None
            is_correct = False
            if question.question_type == 'choice':
                if value.isdigit():
                    selected = Choice.objects.filter(id=int(value), question=question).first()
                    is_correct = bool(selected and selected.is_correct)
            elif question.question_type == 'text':
                text_answer = value[:500] or None
                if value:
                    is_correct = question.check_text_answer(value)
            elif question.question_type == 'code' and value:
                # Та же ветка, что в finish_quiz_view: проверку ведёт Celery,
                # is_correct выставит update_user_answer_from_submission.
                # ponytail: дубль осознан – объединять, если появится третий потребитель.
                language = languages.get(str(question.id))
                submission = CodeSubmission.objects.create(
                    user=row.user, quiz=row.quiz, question=question, code=value,
                    language=language if language in ('python', 'cpp') else 'python',
                    status='pending',
                )
                queued.append(submission.id)
                code_answer = value
            batch.append(UserAnswer(
                user_result=result, question=question, selected_choice=selected,
                text_answer=text_answer, code_answer=code_answer,
                is_correct=is_correct, submission=submission,
            ))
        UserAnswer.objects.bulk_create(batch)
        if row.quiz.classwork_final:
            result.score = score(result, manual=False) + row.self_check_points
        else:
            result.score = score(result)
        result.save(update_fields=['score'])
        row.result = result
        row.finished_at = finished_at
        row.save(update_fields=['result', 'finished_at'])

        # Только после коммита: иначе Celery может взяться за проверку, пока
        # отправки ещё не видны другим соединениям. Каждый id – своим
        # аргументом, чтобы лямбда не взяла последний из цикла.
        for submission_id in queued:
            transaction.on_commit(lambda sid=submission_id: _queue(sid))

    attempt.result = result
    attempt.finished_at = finished_at
    return result


def expire(quiz):
    """
    Сдать все просроченные попытки работы.

    Зовёт панель учителя при каждом опросе: закрытая вкладка ученика иначе
    оставляла бы работу висеть незакрытой до ручного вмешательства.
    """
    for attempt in (ClassworkAttempt.objects.filter(quiz=quiz, finished_at__isnull=True)
                    .select_related('quiz', 'user')):
        if is_expired(attempt):
            finalize(attempt)


@transaction.atomic
def close(quiz, group, now=None):
    """Закрыть окно класса и сразу сдать всех, кто ещё пишет."""
    if quiz.classwork_final:
        Quiz.objects.select_for_update().get(pk=quiz.pk)
    now = now or timezone.now()
    QuizAssignment.objects.filter(quiz=quiz, group=group, user=None).update(end_date=now)
    for attempt in (ClassworkAttempt.objects.filter(
            quiz=quiz, user__profile__group=group, finished_at__isnull=True)
            .select_related('quiz', 'user')):
        finalize(attempt, now)


@transaction.atomic
def open_for_group(quiz, group, start=None, end=None):
    """
    Назначить окно классу: «Начать сейчас» (start по умолчанию now, конца нет)
    или запланированное окно с началом и необязательным концом.
    """
    if quiz.classwork_final:
        Quiz.objects.select_for_update().get(pk=quiz.pk)
        window = QuizAssignment.objects.filter(quiz=quiz, group=group, user=None).first()
        now = timezone.now()
        if window and window.start_date and window.start_date <= now:
            if start is None and window.end_date and window.end_date <= now:
                close(quiz, group, now=window.end_date)
                # Первая дата старта остаётся границей учёта самопроверок.
                window.end_date = None
                window.save(update_fields=['end_date'])
            return
    QuizAssignment.objects.update_or_create(
        quiz=quiz, group=group, user=None,
        defaults={'start_date': start or timezone.now(), 'end_date': end},
    )


@transaction.atomic
def cancel(quiz, group):
    """
    Снять назначение класса.

    Только пока никто не начал: запланированную по ошибке работу отменяют,
    а начатую закрывают – иначе у пишущих учеников пропало бы окно, а их
    черновики остались бы висеть без способа сдать.
    """
    if quiz.classwork_final:
        Quiz.objects.select_for_update().get(pk=quiz.pk)
    started = ClassworkAttempt.objects.filter(
        quiz=quiz, user__profile__group=group).exists()
    if started:
        return False
    QuizAssignment.objects.filter(quiz=quiz, group=group, user=None).delete()
    return True


def has_answers(quiz):
    """
    Работу уже писали: задачи убирать нельзя, ответы учеников ушли бы каскадом.

    Проба учителя («Пройти как ученик») – не ответы учеников: она не должна
    запирать ни удаление задачи на странице «Задачи», ни пересоздание тестов
    сидом.
    """
    return ClassworkAttempt.objects.filter(
        quiz=quiz, user__is_superuser=False).exists()


def copy_question(question, quiz):
    """
    Копия задачи в другую работу.

    Копия, а не ссылка: у Question один quiz, и правка задачи самостоятельной
    не должна менять практикум блока. Флаги банка ЕГЭ не переносим – задача
    внутри работы не участвует в отборе тренировок и экзамена. Картинки и
    файлы ссылаются на тот же файл на диске: физическая копия тут не нужна,
    файл у работ общий и неизменный.
    """
    from .models import Choice, Question, QuestionFile, QuestionImage, TestCase

    # Все поля модели, кроме самого вопроса и флагов банка ЕГЭ.
    skip = {'id', 'quiz', 'classroom_only', 'exam_only', 'external_id',
            'group_id', 'solve_rate'}
    values = {field.name: getattr(question, field.name)
              for field in Question._meta.fields if field.name not in skip}

    with transaction.atomic():
        copy = Question.objects.create(quiz=quiz, **values)
        for choice in question.choices.all():
            Choice.objects.create(question=copy, text=choice.text,
                                  is_correct=choice.is_correct)
        for case in question.test_cases.all():
            TestCase.objects.create(question=copy, input_data=case.input_data,
                                    output_data=case.output_data)
        for image in question.images.all():
            QuestionImage.objects.create(question=copy, image=image.image.name,
                                         alt_text=image.alt_text, order=image.order)
        for file in question.files.all():
            QuestionFile.objects.create(question=copy, file=file.file.name,
                                        description=file.description, order=file.order)
    return copy


def sources(quiz):
    """
    Откуда набрать задачи самостоятельной: тесты того же блока учебника.

    Практикум помечен warn: его ученики решали дома, и ответы у них уже есть –
    для проверки знаний на уроке такая задача слабее. Остальные источники –
    самопроверки статей блока и другие самостоятельные по этому блоку.
    """
    from textbook.models import ArticleQuiz

    section = quiz.section
    if section is None:
        return []

    groups = []

    practicum = section.practicum_quiz
    if practicum:
        questions = list(practicum.questions.order_by('id'))
        if questions:
            groups.append({'label': 'Практикум блока', 'warn': True,
                           'questions': questions})

    pairs = (ArticleQuiz.objects.filter(article__section=section)
             .select_related('article', 'quiz').order_by('article__order', 'order'))
    for pair in pairs:
        questions = list(pair.quiz.questions.order_by('id'))
        if questions:
            groups.append({'label': f'Самопроверка: {pair.article.title}',
                           'warn': False, 'questions': questions})

    others = (Quiz.objects.filter(quiz_type='classwork', section=section)
              .exclude(pk=quiz.pk).order_by('title'))
    for other in others:
        questions = list(other.questions.order_by('id'))
        if questions:
            groups.append({'label': f'Самостоятельная: {other.title}',
                           'warn': False, 'questions': questions})

    return groups


def try_as_teacher(user, quiz):
    """
    Пройти работу глазами ученика.

    Прежняя попытка учителя стирается вместе с её UserResult: пересматривать
    работу можно сколько угодно раз, а вторая строка того же человека в пульте
    и отчётах не нужна – там видны только ученики.
    """
    if not user.is_superuser:
        return None
    with transaction.atomic():
        old = ClassworkAttempt.objects.filter(user=user, quiz=quiz).first()
        if old:
            result = old.result
            old.delete()
            if result:
                result.delete()
        questions = (final_assessment.pick(quiz, final_assessment.QUOTAS, (), random)
                     if quiz.classwork_final else pick(quiz))
        return ClassworkAttempt.objects.create(
            user=user, quiz=quiz,
            deadline=timezone.now() + timedelta(minutes=minutes(quiz)),
            questions=questions,
        )


def import_json(data, section, user=None):
    """
    Загрузить самостоятельную из JSON формата load_quiz.

    Работа заводится той же функцией, что и обычный тест, поэтому формат
    один и тот же; отличаются только тип, блок и минуты. Ошибка разбора –
    ValueError с текстом для учителя: страница показывает его сообщением,
    а не пятисоткой.
    """
    from django.core.management.base import CommandError

    from .management.commands.load_quiz import load_quiz_from_data

    try:
        quiz = load_quiz_from_data(data)
    except KeyError as exc:
        raise ValueError(f'В файле нет обязательного поля {exc}. '
                         'Формат – как у fixtures/quiz_template.json.') from exc
    except CommandError as exc:
        raise ValueError(str(exc)) from exc
    except (TypeError, ValueError) as exc:
        raise ValueError(f'Не удалось разобрать файл: {exc}') from exc

    quiz.quiz_type = 'classwork'
    quiz.section = section
    raw = data.get('quiz', {}).get('minutes') if isinstance(data, dict) else None
    quiz.check_minutes = int(raw) if str(raw).isdigit() and 1 <= int(raw) <= 235 else None
    quiz.save(update_fields=['quiz_type', 'section', 'check_minutes'])
    return quiz


def pending(result):
    """Проверка кода ещё идёт – балл может вырасти, барабан ждёт."""
    if result is None:
        return False
    return result.answers.filter(submission__status__in=('pending', 'running')).exists()
