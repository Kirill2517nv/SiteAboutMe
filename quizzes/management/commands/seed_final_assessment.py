from collections import Counter, defaultdict
from hashlib import sha256

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from quizzes import classwork, final_assessment
from quizzes.final_assessment_bank import LESSONS
from quizzes.models import Quiz
from textbook.models import ArticleQuiz


SLUG = 'itogovyj-zachet-bloki-1-8'


class Command(BaseCommand):
    help = 'Собрать черновик итогового зачёта по блокам 1–8 из самопроверок.'

    def add_arguments(self, parser):
        parser.add_argument('--dry-run', action='store_true')

    @transaction.atomic
    def handle(self, *args, **options):
        links = (ArticleQuiz.objects.filter(
            quiz__slug__in=LESSONS, quiz__is_self_check=True,
            article__is_published=True, article__track='material',
        ).select_related('quiz', 'article__section')
            .only('quiz__slug', 'article__section__slug', 'article__section__title')
            .prefetch_related('quiz__questions__choices'))
        by_slug = {link.quiz.slug: link for link in links}
        sources = defaultdict(list)
        bank = []
        counts = Counter()
        for slug, (block, levels, expected) in LESSONS.items():
            link = by_slug.get(slug)
            section = link.article.section if link else None
            if not section or section.slug != f'blok-{block}':
                raise CommandError(f'Нет опубликованной самопроверки {slug} в блоке {block}.')
            questions = sorted(link.quiz.questions.all(), key=lambda q: q.pk)
            source = '\0'.join(q.question_type + '\1' + q.text.replace('\r\n', '\n').strip()
                               for q in questions)
            digest = sha256(source.encode()).hexdigest()[:16]
            if len(questions) != len(levels) or digest != expected:
                raise CommandError(f'Изменился состав или текст вопросов самопроверки {slug}. '
                                   'Сверьте вопросы и их сложность перед сборкой зачёта.')
            sources[str(block)].extend(q.id for q in questions)
            for question, rating in zip(questions, levels, strict=True):
                level = int(rating)
                if not level:
                    continue
                valid_choice = (question.question_type == 'choice'
                                and sum(choice.is_correct for choice in question.choices.all()) == 1)
                valid_text = question.question_type == 'text' and (question.correct_text_answer or '').strip()
                if not (valid_choice or valid_text):
                    raise CommandError(f'Проверьте ключ ответа к вопросу {question.pk} ({slug}).')
                bank.append((question, f'{block}. {section.title}', level))
                counts[block, level] += 1

        for block, size in final_assessment.QUOTAS.items():
            if any(counts[block, level] < count for level, count in
                   enumerate(final_assessment.DIFFICULTIES[size], start=1)):
                raise CommandError(f'В блоке {block} мало вопросов нужной сложности.')
        if options['dry_run']:
            self.stdout.write(f'Проверено вопросов: {len(bank)}. '
                              f'Максимум зачёта: {final_assessment.MAX_SCORE} баллов.')
            return

        quiz, created = Quiz.objects.select_for_update().get_or_create(
            slug=SLUG, defaults={'title': 'Итоговый зачёт по блокам 1–8',
                                 'quiz_type': 'classwork', 'check_minutes': 50,
                                 'max_attempts': 1, 'classwork_final': dict(sources)},
        )
        if quiz.quiz_type != 'classwork' or not quiz.classwork_final:
            raise CommandError(f'Адрес {SLUG} уже занят другим тестом.')
        if not created and (quiz.assignments.exists() or quiz.classwork_attempts.exists()):
            self.stdout.write('Зачёт уже назначали или открывали для просмотра. Банк сохранён.')
            return
        quiz.classwork_final = dict(sources)
        quiz.check_minutes = 50
        quiz.save(update_fields=['classwork_final', 'check_minutes'])
        quiz.questions.all().delete()
        for original, topic, level in bank:
            question = classwork.copy_question(original, quiz)
            question.topic, question.difficulty, question.points, question.hint = topic, level, 1, ''
            question.save(update_fields=['topic', 'difficulty', 'points', 'hint'])
        self.stdout.write(self.style.SUCCESS(f'Черновик зачёта: /classwork/{quiz.id}/panel/. '
                                            f'Вопросов в банке: {len(bank)}.'))
