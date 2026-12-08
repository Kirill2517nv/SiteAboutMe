from collections import Counter, defaultdict

from .models import UserAnswer


QUOTAS = dict.fromkeys(range(1, 9), 5)
DIFFICULTIES = {
    1: (0, 1, 0),
    2: (1, 1, 0),
    3: (1, 1, 1),
    5: (1, 2, 2),
}
MAX_SCORE = sum(QUOTAS.values())
SCALE = ((38, '5'), (36, '5-'), (33, '4+'), (31, '4'), (28, '4-'),
         (26, '3+'), (24, '3'), (21, '3-'), (12, '2'), (0, '1'))
SCALE_50 = ((47, '5'), (44, '5-'), (41, '4+'), (38, '4'), (35, '4-'),
            (32, '3+'), (29, '3'), (26, '3-'), (15, '2'), (0, '1'))


def quota(block, correct, total):
    if total:
        for threshold, size in ((90, 1), (70, 2)):
            if correct * 100 > total * threshold:
                return size
        if correct * 2 >= total:
            return 3
    return QUOTAS[block]


def quotas(quiz, user, cutoff):
    sources = {qid: int(block) for block, ids in quiz.classwork_final.items() for qid in ids}
    totals = Counter(sources.values())
    correct_ids = (UserAnswer.objects.filter(
        question_id__in=sources, is_correct=True, user_result__user=user,
        user_result__date_completed__lte=cutoff,
    ).order_by().values_list('question_id', flat=True).distinct())
    correct = Counter(sources[qid] for qid in correct_ids)
    return {block: quota(block, correct[block], totals[block]) for block in QUOTAS}


def pick(quiz, sizes, previous, rng):
    pools = defaultdict(list)
    for qid, topic, difficulty in quiz.questions.order_by('id').values_list('id', 'topic', 'difficulty'):
        block, _, _ = topic.partition('.')
        pools[int(block), difficulty].append(qid)
    buckets = [(pools[block, difficulty], count) for block, size in sizes.items()
               for difficulty, count in enumerate(DIFFICULTIES[size], start=1) if count]
    previous = [set(ids) for ids in previous]

    def draw():
        return [qid for pool, count in buckets for qid in rng.sample(pool, count)]

    def overlap(ids):
        repeats = [len(prior.intersection(ids)) for prior in previous]
        return max(repeats), sum(repeats)

    # shortcut: 48 draws give a quick local comparison, consider preassigning the whole class if a hard overlap limit is needed.
    chosen = min((draw() for _ in range(48)), key=overlap) if previous else draw()
    return sorted(chosen)


def grade(points, maximum=MAX_SCORE):
    scale = SCALE_50 if maximum == 50 else SCALE
    return next(label for minimum, label in scale if points >= minimum)


def grade_ranges():
    rows = []
    upper = MAX_SCORE
    for minimum, label in SCALE:
        rows.append((label, minimum, upper))
        upper = minimum - 1
    return rows


def breakdown(attempt):
    total = attempt.result.score
    credit = attempt.self_check_points
    maximum = attempt.final_max_score
    return {'answers': total - credit, 'credit': credit, 'total': total,
            'max': maximum, 'grade': grade(total, maximum)}
