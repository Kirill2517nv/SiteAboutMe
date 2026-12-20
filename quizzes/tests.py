import json
import re
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import SimpleTestCase, TestCase, TransactionTestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from . import ege_practice, ege_scoring, ege_stats
from .ege_constants import (
    EGE_MAX_PRIMARY, EGE_RECOMMENDED_TIME, EGE_TASK_POINTS, EXAM_ANSWER_GRACE,
    EXAM_MINUTES, MISTAKES_RED_AT, ege_mistakes_color, ege_score_color,
    ege_time_color, test_score_for,
)
from textbook.models import Article, EgeTask, Section
from textbook.templatetags.textbook_tags import plural

from .models import (
    Choice, ClassworkAttempt, CodeSubmission, ExamTaskProgress, MockExamSignup, PracticeItem,
    PracticeSession, Question, QuestionFile, Quiz, QuizAssignment, UserAnswer, UserResult,
    normalize_text_answer,
)
from .tasks import update_practice_item_from_submission as update_practice_from_submission
from .management.commands.load_ege import _create_test_cases, fix_empty_sub_markers
from .management.commands.seed_classwork_block6 import CODE, _run
from .templatetags.ege_filters import render_question_text
from .utils import js_json


class EgeTimeColorTests(SimpleTestCase):
    """Пороги цвета времени общие для результатов варианта, отчёта и профиля."""

    def test_thresholds(self):
        # Задание 17: норма 14 минут (спецификация 2027 от 13.11.2026), полторы нормы – 21.
        self.assertEqual(EGE_RECOMMENDED_TIME[17], 14)
        cases = {
            5 * 60: 'green',
            14 * 60: 'green',    # ровно норма – ещё зелёный
            15 * 60: 'yellow',
            21 * 60: 'yellow',   # полторы нормы ещё не пройдены
            22 * 60: 'red',
        }
        for seconds, expected in cases.items():
            with self.subTest(seconds=seconds):
                self.assertEqual(ege_time_color(seconds, 17), expected)

    def test_no_time_no_color(self):
        self.assertEqual(ege_time_color(0, 17), '')
        self.assertEqual(ege_time_color(None, 17), '')

    def test_unknown_number_falls_back_to_five_minutes(self):
        self.assertNotIn(99, EGE_RECOMMENDED_TIME)
        self.assertEqual(ege_time_color(4 * 60, 99), 'green')
        self.assertEqual(ege_time_color(9 * 60, 99), 'red')


class SessionSizeTests(TestCase):
    """
    Размер сессии считается от норматива, а не задан числом.

    TestCase, а не SimpleTestCase: размер экзамена сверяется со справочником
    заданий (EgeTask.exam_size), то есть ходит в базу даже без записей.

    Подробные границы обоих режимов проверяет SessionModeTests; здесь – общие
    свойства и то, что режим действительно переключает формулу.
    """

    def test_mode_switches_formula(self):
        # 45 минут в учёбе против часа с потолком в пять задач на экзамене.
        self.assertEqual(ege_practice.session_size(1, 'study'), 8)
        self.assertEqual(ege_practice.session_size(1, 'exam'), 5)
        self.assertEqual(ege_practice.session_size(27, 'study'), 1)
        self.assertEqual(ege_practice.session_size(27, 'exam'), 1)

    def test_study_is_default_mode(self):
        self.assertEqual(ege_practice.session_size(1), ege_practice.study_session_size(1))

    def test_unknown_number_uses_default_norm(self):
        # Неизвестный номер – пять минут: 45/5 = 9 в учёбе, но потолок 8;
        # на экзамене 60/5 = 12 упирается в свой потолок 5.
        self.assertEqual(ege_practice.session_size(99, 'study'), 8)
        self.assertEqual(ege_practice.session_size(99, 'exam'), 5)

    def test_never_zero(self):
        for number in range(1, 28):
            for mode in ('study', 'exam'):
                with self.subTest(number=number, mode=mode):
                    self.assertGreaterEqual(ege_practice.session_size(number, mode), 1)


class EffectiveDifficultyTests(SimpleTestCase):
    """
    Сложность: разметка импорта до накопления статистики, факт – после.

    Пороги дублируются в SQL-выражении ege_practice.effective_difficulty_expr(),
    поэтому границы проверяются явно.
    """

    def _q(self, difficulty, solve_rate):
        return Question(difficulty=difficulty, solve_rate=solve_rate)

    def test_no_stats_keeps_manual_value(self):
        self.assertEqual(self._q(3, None).effective_difficulty(), 3)

    def test_boundaries(self):
        cases = {0.9: 1, 0.7: 1, 0.69: 2, 0.4: 2, 0.39: 3, 0.0: 3}
        for rate, expected in cases.items():
            with self.subTest(rate=rate):
                # Ручное значение намеренно противоречит статистике: побеждать
                # должна статистика, иначе автокоррекция бессмысленна.
                self.assertEqual(self._q(1 if expected == 3 else 3, rate).effective_difficulty(), expected)


class ScoreConversionTests(SimpleTestCase):
    """Прогноз балла упирается в шкалу ЕГЭ, а не уходит выше ста."""

    def test_points_sum_to_max(self):
        self.assertEqual(sum(EGE_TASK_POINTS.values()), EGE_MAX_PRIMARY)
        self.assertEqual(EGE_MAX_PRIMARY, 29)

    def test_edges(self):
        self.assertEqual(test_score_for(0), 0)
        self.assertEqual(test_score_for(29), 100)
        self.assertEqual(test_score_for(40), 100)   # выше максимума – всё равно 100
        self.assertEqual(test_score_for(None), 0)


class QuestionSourceTests(SimpleTestCase):
    """Источник задачи из заголовка парсера."""

    def _source(self, title):
        from quizzes.templatetags.ege_filters import question_source
        return question_source(Question(title=title))

    def test_tail_after_dash(self):
        self.assertEqual(self._source('Задание 1 – ЕГКР 18.04.26'), 'ЕГКР 18.04.26')
        # Длинное тире в проекте вне закона, но в импорте оно встречается.
        self.assertEqual(self._source('Задание 17 — Основная волна 19.06.26'),
                         'Основная волна 19.06.26')

    def test_nothing_to_show(self):
        self.assertEqual(self._source('Задача 1'), '')
        self.assertEqual(self._source(''), '')

    def test_author_moves_from_text_to_source(self):
        from quizzes.management.commands.load_ege import split_author
        title, text = split_author('Задание 23 — №31673', '(Л. Шастин) В текстовом файле', 23)
        self.assertEqual(text, 'В текстовом файле')
        self.assertEqual(self._source(title), 'Л. Шастин')
        # Скобки не в начале – это часть условия, не автор.
        self.assertEqual(split_author('Задание 23 — №1', 'Вес (W) ребра', 23),
                         ('Задание 23 – №1', 'Вес (W) ребра'))


class PartialScoreTests(SimpleTestCase):
    """Шкала 0/1/2 в заданиях 26 и 27."""

    def _q(self, number, points=2):
        return Question(ege_number=number, points=points)

    def _grade(self, number, expected, got):
        from quizzes.ege_scoring import grade
        return grade(self._q(number), got, expected)

    def test_26_full_and_partial(self):
        exp = '2326 187'
        self.assertEqual(self._grade(26, exp, '2326 187'), 2)
        self.assertEqual(self._grade(26, exp, '187 2326'), 1)   # перепутаны местами
        self.assertEqual(self._grade(26, exp, '2326 999'), 1)   # верно одно число
        self.assertEqual(self._grade(26, exp, '2326'), 1)       # второго нет
        self.assertEqual(self._grade(26, exp, '1 2'), 0)

    def test_26_ignores_layout(self):
        # Пара через пробел и та же пара в две строки – один и тот же ответ.
        self.assertEqual(self._grade(26, '43656 36', '43656\n36'), 2)

    def test_27_full_and_partial(self):
        # С 2027 года ответ на 27-е – строка из двух чисел, правило то же, что у 26-го.
        exp = '539936 100704'
        self.assertEqual(self._grade(27, exp, '539936 100704'), 2)
        self.assertEqual(self._grade(27, exp, '100704 539936'), 1)  # перепутаны местами
        self.assertEqual(self._grade(27, exp, '539936 1'), 1)       # верно одно число
        self.assertEqual(self._grade(27, exp, '539936'), 1)         # второго нет
        self.assertEqual(self._grade(27, exp, '1 2'), 0)

    def test_27_old_format_falls_back_to_exact_match(self):
        # Задачи 27, импортированные до 2027 года: эталон из двух пар. Частичного
        # балла у них нет, но за точный ответ полный балл ставится по-прежнему.
        exp = '26216 24182\n150891 63754'
        self.assertEqual(self._grade(27, exp, exp), 2)
        self.assertEqual(self._grade(27, exp, '26216 24182\n1 2'), 0)

    def test_other_tasks_keep_binary_scoring(self):
        from quizzes.ege_scoring import grade
        self.assertIsNone(self._grade(17, '5 7', '7 5'))
        # Одного балла за задание мало для частичной шкалы.
        self.assertIsNone(grade(self._q(26, points=1), '1 2', '1 2'))


class OutputMatchTests(SimpleTestCase):
    """
    Сравнение вывода программы с эталоном.

    Числовой ответ проверяется по числам, а не по раскладке: у задания 20 ответ
    из двух чисел, и печатать их в строку или в столбик – дело программы.
    """

    def test_number_layout_does_not_matter(self):
        for output in ('98 293', '98\n293', '  98   293  \n', '98\n\n293\n'):
            with self.subTest(output=output):
                self.assertTrue(ege_scoring.outputs_match(output, '98 293'))

    def test_order_and_values_still_matter(self):
        self.assertFalse(ege_scoring.outputs_match('293 98', '98 293'))
        self.assertFalse(ege_scoring.outputs_match('98', '98 293'))
        self.assertFalse(ege_scoring.outputs_match('98 293 1', '98 293'))
        self.assertFalse(ege_scoring.outputs_match('', '98 293'))

    def test_non_numeric_output_is_compared_as_text(self):
        # Программа, печатающая лишнее, ответом не считается.
        self.assertFalse(ege_scoring.outputs_match('Ответ: 12', '12'))
        self.assertTrue(ege_scoring.outputs_match('ДА\nНЕТ', 'ДА\nНЕТ'))
        self.assertFalse(ege_scoring.outputs_match('ДА НЕТ', 'ДА\nНЕТ'))

    def test_negative_numbers(self):
        self.assertTrue(ege_scoring.outputs_match('-5\n7', '-5 7'))
        self.assertFalse(ege_scoring.outputs_match('5 7', '-5 7'))

    def test_integer_printed_as_float(self):
        # «13.0» – целое, посчитанное через «/»: то же число, что «13».
        for output in ('13.0', '13.00', '13', ' 13.0\n'):
            with self.subTest(output=output):
                self.assertTrue(ege_scoring.outputs_match(output, '13'))
        self.assertTrue(ege_scoring.outputs_match('9.0\n-2.0', '9 -2'))
        self.assertFalse(ege_scoring.outputs_match('13.5', '13'))
        self.assertFalse(ege_scoring.outputs_match('5-3', '5 -3'))


class PartialScoreFlowTests(TestCase):
    """Частичный балл в сессии: задача не решена, но половина засчитана."""

    def setUp(self):
        self.user = get_user_model().objects.create_user('half', password='pwd')
        self.quiz = Quiz.objects.create(title='Банк 26', quiz_type='bank',
                                        slug='bank-26', is_public=True)
        self.question = Question.objects.create(
            quiz=self.quiz, text='две ячейки', question_type='text',
            correct_text_answer='2326 187', ege_number=26, points=2,
        )
        self.session = PracticeSession.objects.create(
            user=self.user, kind='topic', mode='study', ege_number=26,
        )
        self.item = PracticeItem.objects.create(
            session=self.session, question=self.question, order=0,
        )
        self.client.force_login(self.user)

    def _answer(self, text):
        return self.client.post(
            f'/ege/practice/{self.session.pk}/answer/',
            data=json.dumps({'item_id': self.item.pk, 'answer': text}),
            content_type='application/json',
        )

    def test_swapped_numbers_give_one_point_but_not_a_solve(self):
        data = self._answer('187 2326').json()
        self.assertFalse(data['is_correct'])
        self.assertEqual(data['score'], 1)
        self.item.refresh_from_db()
        self.assertFalse(self.item.is_correct)
        self.assertEqual(self.item.score, 1)
        # Задача не закрыта: ученик может дорешать её на полный балл.
        self.assertFalse(self.item.is_locked)

    def test_partial_answer_stays_in_the_mistake_pool(self):
        self._answer('187 2326')
        self.assertEqual(ege_practice.mistake_count(self.user), 1)

    def test_partial_counts_as_half_in_statistics(self):
        self._answer('187 2326')
        row = ege_stats.mode_rows(self.user)[26]['study']
        self.assertEqual(row['attempted'], 1)
        self.assertEqual(row['correct'], 0.5)
        self.assertEqual(row['accuracy'], 50)

    def test_full_answer_scores_two(self):
        data = self._answer('2326 187').json()
        self.assertTrue(data['is_correct'])
        self.assertEqual(data['score'], 2)
        self.item.refresh_from_db()
        self.assertTrue(self.item.is_locked)


class VariantAttemptTests(TestCase):
    """
    Попытки по варианту: проверка кода тоже попытка.

    Раньше счётчик рос только на синхронной проверке текстового ответа, и задача
    на код, отправленная хоть десять раз, оставалась в прогрессе нетронутой –
    ни времени, ни попыток по варианту.
    """

    def setUp(self):
        self.user = get_user_model().objects.create_user('examinee2', password='pwd')
        self.quiz = Quiz.objects.create(title='Вариант 2', quiz_type='exam',
                                        slug='var-2', is_public=True, exam_mode='practice')
        self.code = Question.objects.create(
            quiz=self.quiz, text='напишите программу', question_type='code',
            ege_number=17, points=1,
        )
        self.text = Question.objects.create(
            quiz=self.quiz, text='2 + 2', question_type='text',
            correct_text_answer='4', ege_number=1, points=1,
        )

    def _submit(self, is_correct):
        from quizzes.tasks import update_exam_progress_from_submission
        submission = CodeSubmission.objects.create(
            user=self.user, quiz=self.quiz, question=self.code,
            code='print(1)', status='failed', is_correct=is_correct,
        )
        update_exam_progress_from_submission(submission)
        return submission

    def _progress(self, question):
        return ExamTaskProgress.objects.get(
            user=self.user, quiz=self.quiz, question=question,
        )

    def test_failed_submission_counts_as_an_attempt(self):
        self._submit(False)
        self._submit(False)
        progress = self._progress(self.code)
        self.assertEqual(progress.attempts_to_solve, 2)
        self.assertFalse(progress.is_solved)

    def test_finish_counts_answered_task_once(self):
        self.client.force_login(self.user)
        self.client.post(
            f'/ege/{self.quiz.pk}/finish/',
            data=json.dumps({'answers': {str(self.text.pk): '5'}}),
            content_type='application/json',
        )
        self.assertEqual(self._progress(self.text).attempts_to_solve, 1)

    def test_snapshot_does_not_count_an_attempt(self):
        # Снимок с ответом проверяется по тестам молча, а решает ответ в поле:
        # отправка программы не должна раздувать «с какой попытки решено».
        from quizzes.tasks import update_exam_progress_from_submission
        submission = CodeSubmission.objects.create(
            user=self.user, quiz=self.quiz, question=self.code,
            code='print(1)', status='success', is_correct=True, answer='1',
        )
        update_exam_progress_from_submission(submission)
        self.assertEqual(self._progress(self.code).attempts_to_solve, 0)

    def test_counter_freezes_after_the_task_is_solved(self):
        # Две отправки до успеха – «решено со второй попытки». Дальнейшие
        # эксперименты с кодом счётчик не трогают.
        self._submit(False)
        self._submit(True)
        self._submit(False)
        self._submit(True)
        progress = self._progress(self.code)
        self.assertEqual(progress.attempts_to_solve, 2)
        self.assertTrue(progress.is_solved)

    def test_text_check_counts_every_try_until_solved(self):
        self.client.force_login(self.user)
        for answer in ('5', '6', '4', '4'):
            self.client.post(
                f'/ege/{self.quiz.pk}/check/',
                data=json.dumps({'question_id': self.text.pk, 'answer': answer}),
                content_type='application/json',
            )
        # Неверно, неверно, верно – три попытки; четвёртая проверка уже не в счёт.
        self.assertEqual(self._progress(self.text).attempts_to_solve, 3)

    def test_finish_does_not_add_to_existing_attempts(self):
        # Проверки кода уже посчитаны – завершение варианта не должно
        # добавлять к ним ещё одну.
        self._submit(False)
        self.client.force_login(self.user)
        self.client.post(
            f'/ege/{self.quiz.pk}/finish/',
            data=json.dumps({'answers': {str(self.code.pk): 'print(1)'}}),
            content_type='application/json',
        )
        self.assertEqual(self._progress(self.code).attempts_to_solve, 1)


class EgeResultsMatrixTests(TestCase):
    """Таблица результатов: часть балла за 26/27 и прочерк за неотвеченную."""

    def setUp(self):
        self.pupil = get_user_model().objects.create_user('pupil_matrix', password='pwd')
        self.quiz = Quiz.objects.create(title='Пробный', quiz_type='exam',
                                        exam_mode='exam', slug='probny', is_public=True)
        self.text_q = Question.objects.create(
            quiz=self.quiz, text='2 + 2', question_type='text',
            correct_text_answer='4', ege_number=1, points=1,
        )
        self.code_q = Question.objects.create(
            quiz=self.quiz, text='два числа', question_type='code',
            ege_number=26, points=2,
        )
        from .models import TestCase as TestCaseModel
        TestCaseModel.objects.create(question=self.code_q, input_data='',
                                     output_data='10 20')
        self.skipped_q = Question.objects.create(
            quiz=self.quiz, text='пятое', question_type='text',
            correct_text_answer='5', ege_number=5, points=1,
        )
        result = UserResult.objects.create(user=self.pupil, quiz=self.quiz, score=2)
        UserAnswer.objects.create(user_result=result, question=self.text_q,
                                  text_answer='4', is_correct=True)
        UserAnswer.objects.create(user_result=result, question=self.code_q,
                                  text_answer='20 10', is_correct=False, score=1)
        # Неотвеченную сдача всё равно записывает – но пустой.
        UserAnswer.objects.create(user_result=result, question=self.skipped_q,
                                  text_answer='', is_correct=False)

    def test_partial_score_is_counted(self):
        from quizzes.views import build_ege_results_matrix
        matrix, _, _ = build_ege_results_matrix(self.quiz)
        row = matrix[0]
        self.assertEqual(row['score'], 2)  # 1 за текстовую + 1 из 2 за 26-е
        self.assertEqual(row['correct_count'], 1)
        partial = [r for r in row['task_results'] if r['ege_number'] == 26][0]
        self.assertFalse(partial['correct'])
        self.assertEqual((partial['score'], partial['points']), (1, 2))

    def test_unanswered_task_is_a_dash(self):
        from quizzes.views import build_ege_results_matrix
        matrix, _, _ = build_ege_results_matrix(self.quiz)
        skipped = [r for r in matrix[0]['task_results'] if r['ege_number'] == 5][0]
        self.assertIsNone(skipped['correct'])

    def test_second_attempt_wrong_is_not_a_dash(self):
        # Сдача пишет пустую строку на каждую задачу. Во второй попытке ученик
        # ответил неверно – в отчёте должен быть крест, а не «не открывал».
        second = UserResult.objects.create(user=self.pupil, quiz=self.quiz, score=0)
        UserAnswer.objects.create(user_result=second, question=self.skipped_q,
                                  text_answer='7', is_correct=False)
        from quizzes.views import build_ege_results_matrix
        matrix, _, _ = build_ege_results_matrix(self.quiz)
        fifth = [r for r in matrix[0]['task_results'] if r['ege_number'] == 5][0]
        self.assertIs(fifth['correct'], False)

    def test_answers_visible_to_teacher_only(self):
        # Неверный ответ ученика – «7» в задании 5, таблица 25-го через \n.
        second = UserResult.objects.create(user=self.pupil, quiz=self.quiz, score=0)
        UserAnswer.objects.create(user_result=second, question=self.skipped_q,
                                  text_answer='7\n8 9', is_correct=False)
        teacher = get_user_model().objects.create_superuser('teacher_answers',
                                                            password='pwd')
        task_url = f'/quizzes/question/{self.skipped_q.pk}/solutions/'
        pupil_url = f'/ege/{self.quiz.pk}/results/student/{self.pupil.pk}/'
        self.client.force_login(teacher)
        # В таблице – только значки, ответы текстом – на странице задачи…
        self.assertNotIn('7 / 8 9', self.client.get(f'/ege/{self.quiz.pk}/results/').content.decode())
        html = self.client.get(task_url).content.decode()
        self.assertIn('Ответы участников варианта', html)
        self.assertIn('7 / 8 9', html)
        # …и на странице ученика: его ответы, эталоны и условия.
        html = self.client.get(pupil_url).content.decode()
        self.assertIn('7 / 8 9', html)
        self.assertIn('20 10', html)
        self.assertIn('id="task-26"', html)
        self.assertIn('10 20', html)  # эталон 26-го
        # Ученик: у нерешённой задачи списка нет, страница ученика закрыта.
        self.client.force_login(self.pupil)
        self.assertNotIn('Ответы участников варианта', self.client.get(task_url).content.decode())
        self.assertEqual(self.client.get(pupil_url).status_code, 403)
        # У решённой – список есть, но без ссылок на страницу ученика и с
        # подписью по выбору автора (по умолчанию аноним).
        other = get_user_model().objects.create_user('pupil_other', password='pwd',
                                                     last_name='Соседов')
        UserAnswer.objects.create(
            user_result=UserResult.objects.create(user=other, quiz=self.quiz, score=0),
            question=self.text_q, text_answer='5', is_correct=False)
        html = self.client.get(f'/quizzes/question/{self.text_q.pk}/solutions/').content.decode()
        self.assertIn('Ответы участников варианта', html)
        self.assertNotIn('/results/student/', html)
        self.assertIn('Участник №', html)
        self.assertNotIn('Соседов', html)

    def test_reference_answer_only_for_those_who_see_gallery(self):
        url = f'/quizzes/question/{self.code_q.pk}/solutions/'
        teacher = get_user_model().objects.create_superuser('teacher_ref', password='pwd')
        self.client.force_login(teacher)
        html = self.client.get(url).content.decode()
        self.assertIn('Правильный ответ', html)
        self.assertIn('10 20', html)
        # Ученик с частичным баллом галерею не открыл – эталона не видит.
        self.client.force_login(self.pupil)
        html = self.client.get(url).content.decode()
        self.assertNotIn('Правильный ответ', html)
        self.assertNotIn('10 20', html)

    def test_teacher_opens_solutions_of_unsolved_task(self):
        from quizzes import solutions
        teacher = get_user_model().objects.create_superuser('teacher_matrix',
                                                            password='pwd')
        self.assertTrue(solutions.can_view(teacher, self.code_q))
        self.assertFalse(solutions.can_view(self.pupil, self.code_q))


class EgeListButtonTests(TestCase):
    """Экзамен с результатом не предлагает «Пройти снова»: страница варианта
    всё равно редиректит на результат, и кнопка вела бы в никуда."""

    def setUp(self):
        self.user = get_user_model().objects.create_user('hub_pupil', password='pwd')
        self.client.force_login(self.user)

    def _hub_after_writing(self, exam_mode):
        quiz = Quiz.objects.create(title='Вариант', quiz_type='exam',
                                   exam_mode=exam_mode, is_public=True)
        UserResult.objects.create(user=self.user, quiz=quiz, score=1)
        return self.client.get(reverse('ege:ege_list')).content.decode()

    def test_written_exam_has_no_retake_button(self):
        self.assertNotIn('Пройти снова', self._hub_after_writing('exam'))

    def test_written_practice_can_be_retaken(self):
        self.assertIn('Пройти снова', self._hub_after_writing('practice'))


class VariantSummaryTests(TestCase):
    """Свод по вариантам считается отдельно от статистики по задачам."""

    def setUp(self):
        self.user = get_user_model().objects.create_user('variants', password='pwd')
        self.quiz = Quiz.objects.create(title='Вариант 1', quiz_type='exam',
                                        exam_mode='exam', slug='var-1', is_public=True)
        for points in (1, 2):
            Question.objects.create(
                quiz=self.quiz, text='задача', question_type='text',
                correct_text_answer='1', ege_number=1, points=points,
            )

    def _practice_variant(self):
        practice = Quiz.objects.create(title='Вариант 2 (тренировка)', quiz_type='exam',
                                       exam_mode='practice', slug='var-2', is_public=True)
        Question.objects.create(quiz=practice, text='задача', question_type='text',
                                correct_text_answer='1', ege_number=2, points=1)
        return practice

    def test_empty_until_the_first_attempt(self):
        summary = ege_stats.variant_summary(self.user)
        self.assertEqual(summary['exam']['total'], 1)
        self.assertEqual(summary['exam']['written'], 0)
        self.assertIsNone(summary['exam']['best_test'])
        # Цена варианта известна и до попытки – по ней рисуется шкала.
        self.assertEqual(summary['exam']['rows'][0].max_points, 3)

    def test_best_attempt_wins(self):
        for score in (1, 3):
            UserResult.objects.create(user=self.user, quiz=self.quiz, score=score)
        summary = ege_stats.variant_summary(self.user)['exam']
        self.assertEqual(summary['written'], 1)
        self.assertEqual(summary['attempts'], 2)
        self.assertEqual(summary['best_primary'], 3)
        self.assertEqual(summary['rows'][0].test_score,
                         ege_stats.test_score_for(3))

    def test_modes_are_counted_apart(self):
        # Тренировочный вариант виден в своей группе и никогда не смешивается
        # с экзаменационной: его решают с открытой теорией и без таймера.
        practice = self._practice_variant()
        UserResult.objects.create(user=self.user, quiz=practice, score=1)

        summary = ege_stats.variant_summary(self.user)
        self.assertEqual([row.title for row in summary['exam']['rows']], ['Вариант 1'])
        self.assertEqual(summary['exam']['written'], 0)
        self.assertEqual([row.title for row in summary['study']['rows']],
                         ['Вариант 2 (тренировка)'])
        self.assertEqual(summary['study']['written'], 1)
        self.assertEqual(summary['study']['best_primary'], 1)

    def test_practice_variant_never_reaches_the_forecast(self):
        # Балл тренировочного варианта не измеряет готовность: прогноз по нему
        # обещал бы результат, которого на настоящем экзамене не будет.
        practice = self._practice_variant()
        UserResult.objects.create(user=self.user, quiz=practice, score=1)

        self.assertFalse(ege_stats.variant_summary(self.user)['forecast']['has_data'])

    def test_forecast_takes_the_last_written_variant(self):
        # Первый вариант ученик писал, ещё не зная половины тем – в прогнозе
        # стоит последний результат, а не среднее и не лучший.
        UserResult.objects.create(user=self.user, quiz=self.quiz, score=3,
                                  duration=timedelta(minutes=200))
        UserResult.objects.create(user=self.user, quiz=self.quiz, score=1,
                                  duration=timedelta(minutes=250))

        forecast = ege_stats.variant_summary(self.user)['forecast']
        self.assertTrue(forecast['has_data'])
        self.assertEqual(forecast['primary'], 1)
        self.assertEqual(forecast['primary_max'], 3)   # цена этого варианта
        self.assertEqual(forecast['test'], ege_stats.test_score_for(1))
        self.assertEqual(forecast['minutes'], 250)
        self.assertEqual(forecast['over'], 250 - forecast['limit'])


class ScaleColorTests(SimpleTestCase):
    """
    Шкала «красный – зелёный» для крупных чисел на хабе.

    Ступеней пять, потому что Tailwind собирается заранее и класса под
    вычисленный на лету оттенок в CSS не будет. Проверяем концы шкалы, её
    середину и то, что счётчик ошибок идёт в обратную сторону.
    """

    def test_score_runs_from_red_to_green(self):
        self.assertEqual(ege_score_color(0), 'red')
        self.assertEqual(ege_score_color(50), 'amber')
        self.assertEqual(ege_score_color(100), 'emerald')
        # Выход за границы шкале не страшен: балл клипуется, а не индексируется.
        self.assertEqual(ege_score_color(None), 'red')
        self.assertEqual(ege_score_color(140), 'emerald')

    def test_mistakes_stay_red_and_only_get_denser(self):
        # Зелёного в долге по ошибкам нет: две задачи – бледно-красный,
        # тридцать – самый насыщенный.
        self.assertEqual(ege_mistakes_color(0), 'red1')
        self.assertEqual(ege_mistakes_color(2), 'red1')
        self.assertEqual(ege_mistakes_color(MISTAKES_RED_AT // 2), 'red3')
        self.assertEqual(ege_mistakes_color(MISTAKES_RED_AT), 'red5')
        self.assertEqual(ege_mistakes_color(MISTAKES_RED_AT * 2), 'red5')
        # Ступени только растут – ни одного отката назад по пути к порогу.
        steps = [ege_mistakes_color(n) for n in range(MISTAKES_RED_AT + 1)]
        self.assertEqual(steps, sorted(steps))


class PluralFilterTests(SimpleTestCase):
    """
    Русские окончания по числу.

    Встроенный pluralize на трёх формах молча отдаёт пустую строку – по всему
    проекту были «2 балл» и «3 блок». Фильтр закрывает именно этот случай,
    поэтому проверяем все три ветки и исключение на 11–19.
    """

    def test_three_forms(self):
        for value, expected in ((1, 'балл'), (2, 'балла'), (5, 'баллов'),
                                (11, 'баллов'), (21, 'балл'), (104, 'балла'),
                                (0, 'баллов')):
            self.assertEqual(f'балл{plural(value, ",а,ов")}', expected, value)

    def test_bad_input_is_silent(self):
        # В шаблоне падать нельзя: пустое окончание хуже неверного, но лучше 500.
        self.assertEqual(plural(None, ',а,ов'), '')
        self.assertEqual(plural(2, 'а,ов'), '')


class DemoOverviewTests(TestCase):
    """
    Пример прогресса для гостя: та же форма данных, что у настоящего свода.

    Форма важнее самих чисел: шаблон молча пропускает недостающий ключ, и
    разъехавшийся пример выглядел бы не ошибкой, а пустым блоком.
    """

    def test_shape_matches_the_real_overview(self):
        demo = ege_stats.demo_overview()
        real = ege_stats.overview(get_user_model().objects.create_user('real', password='x'))
        for key in ('score', 'weak', 'by_task', 'variants'):
            self.assertIn(key, demo)
        self.assertEqual(set(demo['score']), set(real['score']))
        self.assertEqual(set(demo['variants']['exam']), set(real['variants']['exam']))
        self.assertEqual(set(demo['variants']['forecast']),
                         set(ege_stats.variant_forecast(get_user_model()
                                                        .objects.get(username='real'))))

    def test_forecast_agrees_with_its_own_table(self):
        # Карточка прогноза и таблица под ней стоят на одной странице: если
        # балл не сходится с точностью по заданиям, пример перестаёт убеждать.
        demo = ege_stats.demo_overview()
        primary = sum(
            row['exam']['accuracy'] / 100 * ege_stats.EGE_TASK_POINTS[row['number']]
            for row in demo['by_task']['rows']
        )
        self.assertEqual(demo['score']['primary'], round(primary))
        self.assertEqual(demo['score']['covered'], 27)
        self.assertTrue(demo['score']['has_data'])
        self.assertTrue(demo['variants']['forecast']['has_data'])

    def test_demo_variants_have_no_database_id(self):
        # id=None – единственное, по чему шаблон отличает пример от строки БД
        # и не строит для неё ссылку на несуществующий вариант.
        demo = ege_stats.demo_overview()['variants']
        for mode in ('study', 'exam'):
            for row in demo[mode]['rows']:
                self.assertIsNone(row.id)

    def test_guest_sees_the_example_on_the_hub(self):
        response = self.client.get('/ege/')
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Это пример, а не ваши результаты')


class PracticePickTests(TestCase):
    """Отбор задач в сессию: нерешённые вперёд, фильтр сложности, пул ошибок."""

    def setUp(self):
        self.user = get_user_model().objects.create_user('pupil', password='x')
        self.bank = Quiz.objects.create(title='Банк 17', quiz_type='bank', slug='t-bank-17')
        self.easy = Question.objects.create(
            quiz=self.bank, text='лёгкая', question_type='text',
            correct_text_answer='1', ege_number=17, difficulty=1,
        )
        self.hard = Question.objects.create(
            quiz=self.bank, text='трудная', question_type='text',
            correct_text_answer='2', ege_number=17, difficulty=3,
        )

    def _answer(self, question, is_correct):
        session = PracticeSession.objects.create(user=self.user, ege_number=17)
        return PracticeItem.objects.create(
            session=session, question=question, is_correct=is_correct,
            answered_at=timezone.now(),
        )

    def test_difficulty_filter(self):
        self.assertEqual(list(ege_practice.bank_queryset(17, 1)), [self.easy])
        self.assertEqual(list(ege_practice.bank_queryset(17, 3)), [self.hard])

    def test_solve_rate_overrides_manual_difficulty_in_filter(self):
        # Задача помечена «высокой», но решается почти всеми – в выборке
        # «высокая сложность» её быть не должно.
        self.hard.solve_rate = 0.95
        self.hard.save(update_fields=['solve_rate'])
        self.assertNotIn(self.hard, ege_practice.bank_queryset(17, 3))
        self.assertIn(self.hard, ege_practice.bank_queryset(17, 1))

    def test_solved_questions_go_last(self):
        self._answer(self.easy, True)
        picked = ege_practice.pick_topic_questions(self.user, 17, size=1)
        self.assertEqual(picked, [self.hard])

    def test_mistake_pool_tracks_last_outcome(self):
        self._answer(self.easy, False)
        self.assertEqual(ege_practice.mistake_count(self.user), 1)
        self.assertEqual(ege_practice.pick_mistake_questions(self.user), [self.easy])

        # Дорешал позже – долг закрыт, задача уходит из пула.
        self._answer(self.easy, True)
        self.assertEqual(ege_practice.mistake_count(self.user), 0)

    def test_mistake_session_takes_every_mistake(self):
        # Счётчик на кнопке и состав сессии – одно и то же число.
        for i in range(7):
            question = Question.objects.create(
                quiz=self.bank, text='задача %d' % i, question_type='text',
                correct_text_answer='1', ege_number=17,
            )
            self._answer(question, False)
        self.assertEqual(ege_practice.mistake_count(self.user), 7)
        session = ege_practice.build_session(self.user, kind='mistakes')
        self.assertEqual(session.items.count(), 7)

    def test_classroom_mistake_stays_out_of_pool(self):
        # Урок разбирается вместе с учителем – в долг ученика он не идёт.
        lesson = PracticeSession.objects.create(
            user=self.user, ege_number=17, kind='classroom',
        )
        PracticeItem.objects.create(
            session=lesson, question=self.easy, is_correct=False,
            answered_at=timezone.now(),
        )
        self.assertEqual(ege_practice.mistake_count(self.user), 0)

    def test_variant_questions_stay_out_of_practice(self):
        # Вариант и тренировка – разные наборы задач. Задача из собранного
        # варианта не выдаётся на тренировке, не идёт в долг по ошибкам и не
        # считается доступной, даже если номер задания тот же самый.
        variant = Quiz.objects.create(title='Вариант 1', quiz_type='exam', slug='t-var-1')
        from_variant = Question.objects.create(
            quiz=variant, text='из варианта', question_type='text',
            correct_text_answer='3', ege_number=17, difficulty=1,
        )
        self.assertNotIn(from_variant, ege_practice.bank_queryset(17))
        self.assertNotIn(from_variant, ege_practice.pick_topic_questions(self.user, 17))

        self._answer(from_variant, False)
        self.assertEqual(ege_practice.mistake_count(self.user), 0)
        self.assertEqual(ege_practice.pick_mistake_questions(self.user), [])

        counts = ege_practice.available_counts(17, self.user)
        self.assertEqual(counts['total'], 2)   # только две задачи банка

    def test_build_session_returns_none_when_bank_empty(self):
        self.assertIsNone(ege_practice.build_session(self.user, ege_number=3))

    def test_build_session_creates_items(self):
        session = ege_practice.build_session(self.user, ege_number=17, size=2)
        self.assertEqual(session.items.count(), 2)
        self.assertEqual(session.mode, 'study')


class EgeStatsTests(TestCase):
    """Метрики прогресса считаются по журналу тренировок."""

    def setUp(self):
        self.user = get_user_model().objects.create_user('pupil2', password='x')
        self.bank = Quiz.objects.create(title='Банк 26', quiz_type='bank', slug='t-bank-26')
        self.session = PracticeSession.objects.create(user=self.user, ege_number=26)

    def _item(self, is_correct, seconds=60):
        question = Question.objects.create(
            quiz=self.bank, text='задача', question_type='text',
            correct_text_answer='1', ege_number=26, points=2,
        )
        return PracticeItem.objects.create(
            session=self.session, question=question, is_correct=is_correct,
            seconds=seconds, answered_at=timezone.now(),
        )

    def test_accuracy_counts_every_mode(self):
        self._item(True)
        self._item(True)
        self._item(False)
        self.assertAlmostEqual(ege_stats.task_accuracy(self.user)[26], 2 / 3)

    def test_card_counts_tasks_not_attempts(self):
        # Карточка обещает «решено X из Y задач банка», а не число попыток.
        solved_first = self._item(True)
        solved_first.attempts = 1
        solved_first.save(update_fields=['attempts'])

        solved_late = self._item(True)
        solved_late.attempts = 3
        solved_late.save(update_fields=['attempts'])

        self._item(False)          # четвёртая задача банка, ещё не решена
        self._item(None)

        card = [t for t in ege_stats.task_stats(self.user) if t['number'] == 26][0]
        self.assertEqual(card['bank_size'], 4)
        self.assertEqual(card['solved'], 2)
        self.assertEqual(card['first_try'], 1)
        self.assertEqual(card['progress'], 50)

    def test_classroom_pool_stays_off_the_bank_size(self):
        # Классный набор в статистику не идёт – значит, и в «из Y» тоже:
        # иначе прорешанный банк никогда не показал бы «решено Y из Y».
        self._item(True)
        Question.objects.create(
            quiz=self.bank, text='для урока', question_type='text',
            correct_text_answer='1', ege_number=26, points=2, classroom_only=True,
        )
        card = [t for t in ege_stats.task_stats(self.user) if t['number'] == 26][0]
        self.assertEqual((card['solved'], card['bank_size'], card['progress']), (1, 1, 100))

    def test_same_task_solved_twice_counts_once(self):
        item = self._item(True)
        PracticeItem.objects.create(
            session=PracticeSession.objects.create(user=self.user, ege_number=26),
            question=item.question, is_correct=True, attempts=1,
            answered_at=timezone.now(),
        )
        card = [t for t in ege_stats.task_stats(self.user) if t['number'] == 26][0]
        self.assertEqual(card['solved'], 1)

    def test_variant_work_stays_off_the_card(self):
        # Задача из варианта не входит ни в банк, ни в «решено».
        variant = Quiz.objects.create(title='Вариант 9', quiz_type='exam', slug='t-var-9')
        question = Question.objects.create(
            quiz=variant, text='из варианта', question_type='text',
            correct_text_answer='1', ege_number=26, points=2,
        )
        ExamTaskProgress.objects.create(
            user=self.user, quiz=variant, question=question,
            is_solved=True, attempts_to_solve=1, time_spent_seconds=30,
        )
        card = [t for t in ege_stats.task_stats(self.user) if t['number'] == 26][0]
        self.assertEqual((card['bank_size'], card['solved'], card['attempted']), (0, 0, 0))

    def test_score_ignores_training(self):
        # Тренировка прогноза не даёт: на ней можно подсмотреть теорию.
        self._item(True)
        self._item(True)
        score = ege_stats.predicted_score(self.user)
        self.assertEqual(score['primary'], 0)
        self.assertEqual(score['covered'], 0)
        self.assertFalse(score['has_data'])

    def test_score_and_time_come_from_exams(self):
        exam = PracticeSession.objects.create(
            user=self.user, ege_number=26, mode='exam', finished_at=timezone.now(),
        )
        for is_correct in (True, True, False):
            question = Question.objects.create(
                quiz=self.bank, text='задача', question_type='text',
                correct_text_answer='1', ege_number=26, points=2,
            )
            PracticeItem.objects.create(
                session=exam, question=question, is_correct=is_correct,
                seconds=120, answered_at=timezone.now(),
            )

        score = ege_stats.predicted_score(self.user)
        # Задание 26 стоит 2 балла, точность 2/3 → 1.33 → 1 первичный балл.
        self.assertEqual(score['primary'], 1)
        self.assertEqual(score['covered'], 1)
        # Время – сумма средних по заданиям с экзаменом, остальные дают ноль.
        self.assertEqual(score['minutes'], 2)

    def test_anonymous_user_gets_empty_map(self):
        from django.contrib.auth.models import AnonymousUser
        stats = ege_stats.task_stats(AnonymousUser())
        self.assertEqual(len(stats), 27)
        self.assertTrue(all(item['accuracy'] is None for item in stats))


class CodifierChangeTests(TestCase):
    """
    Смена кодификатора: тема номера поменялась.

    Сценарий целиком: ученик решал старую тему задания 2, ФИПИ сменил её,
    старые задачи ушли в архив командой retag_ege, на тот же номер приехал
    новый банк. Проверяем, что после этого номер живёт новой темой, а история
    по старой не подмешивается в точность и прогноз балла.
    """

    def setUp(self):
        self.user = get_user_model().objects.create_user('codifier', password='x')

        self.old_bank = Quiz.objects.create(
            title='Банк задание 2 (логика)', slug='old-bank-2',
            quiz_type='bank', exam_mode='practice', is_public=True,
        )
        self.old = [
            Question.objects.create(
                quiz=self.old_bank, title=f'Старая логика {i}',
                text='таблица истинности', question_type='text',
                correct_text_answer='1', ege_number=2, external_id=f'old-{i}',
            )
            for i in range(3)
        ]

        # Ученик решил все три задачи старой темы верно.
        session = PracticeSession.objects.create(user=self.user, ege_number=2)
        for i, question in enumerate(self.old):
            PracticeItem.objects.create(
                session=session, question=question, order=i,
                is_correct=True, seconds=30, answered_at=timezone.now(),
            )

    def _task2(self):
        # Кеш агрегации живёт на объекте user, в тесте он переиспользуется.
        if hasattr(self.user, '_ege_merged_cache'):
            del self.user._ege_merged_cache
        return {row['number']: row for row in ege_stats.task_stats(self.user)}[2]

    def _archive(self):
        from django.core.management import call_command
        call_command('retag_ege', '--from', '2', '--archive', verbosity=0)

    def test_before_change_old_theme_counts(self):
        stats = self._task2()
        self.assertEqual(stats['attempted'], 3)
        self.assertEqual(stats['accuracy'], 100)
        self.assertEqual(stats['bank_size'], 3)

    def test_archive_clears_number_for_new_theme(self):
        self._archive()
        stats = self._task2()
        # Номер обнулился: ни задач в банке, ни истории попыток.
        self.assertEqual(stats['bank_size'], 0)
        self.assertEqual(stats['attempted'], 0)
        self.assertIsNone(stats['accuracy'])

    def test_archived_questions_and_answers_survive(self):
        self._archive()
        self.assertEqual(Question.objects.filter(external_id__startswith='old-').count(), 3)
        self.assertEqual(
            PracticeItem.objects.filter(question__in=self.old, is_correct=True).count(), 3,
            'ответы учеников по архивным задачам должны сохраниться',
        )

    def test_new_theme_lands_on_same_number(self):
        self._archive()

        new_bank = Quiz.objects.create(
            title='Банк задание 2 (графы)', slug='new-bank-2',
            quiz_type='bank', exam_mode='practice', is_public=True,
        )
        fresh = [
            Question.objects.create(
                quiz=new_bank, title=f'Графы {i}', text='схема дорог',
                question_type='text', correct_text_answer='57',
                ege_number=2, external_id=f'new-{i}',
            )
            for i in range(4)
        ]

        # Тренировка по заданию 2 выдаёт только новые задачи.
        picked = ege_practice.pick_topic_questions(self.user, 2, size=10)
        self.assertTrue(picked)
        self.assertTrue(
            all(question.quiz_id == new_bank.id for question in picked),
            'в выдачу попала архивная задача старой темы',
        )

        # Ученик решает новую тему: одна верно, одна нет.
        session = PracticeSession.objects.create(user=self.user, ege_number=2)
        PracticeItem.objects.create(session=session, question=fresh[0], order=0,
                                    is_correct=True, seconds=40, answered_at=timezone.now())
        PracticeItem.objects.create(session=session, question=fresh[1], order=1,
                                    is_correct=False, seconds=50, answered_at=timezone.now())

        stats = self._task2()
        self.assertEqual(stats['bank_size'], 4)
        self.assertEqual(stats['attempted'], 2, 'старые попытки подмешались в новую тему')
        self.assertEqual(stats['correct'], 1)
        self.assertEqual(stats['accuracy'], 50)


class SessionModeTests(TestCase):
    """
    Учёба и экзамен: размеры, резерв и раздельный учёт.

    Размер учебной сессии считается от норматива без потолка, экзамен –
    фиксированная контрольная из резерва, состав которой ученик не выбирает.
    """

    def setUp(self):
        self.user = get_user_model().objects.create_user('modes', password='x')
        self.bank = Quiz.objects.create(title='Банк 1', quiz_type='bank', slug='m-bank-1')
        self.pool = []      # резерв
        self.common = []    # обычные
        for i in range(12):
            question = Question.objects.create(
                quiz=self.bank, title=f'Задача {i}', text='условие',
                question_type='text', correct_text_answer=str(i),
                ege_number=1, difficulty=1, exam_only=(i < 5),
            )
            (self.pool if i < 5 else self.common).append(question)

    def test_study_size_norm_capped_at_default(self):
        # Норматив задаёт верхнюю границу, потолок в 8 задач – нижнюю:
        # 45/3 = 15 у задания 1 и 45/2 = 22 у задания 4 упираются в потолок,
        # а длинные задания остаются короче него.
        self.assertEqual(ege_practice.study_session_size(1), 8)
        self.assertEqual(ege_practice.study_session_size(4), 8)
        self.assertEqual(ege_practice.study_session_size(17), 3)   # 45/14 → 3
        self.assertEqual(ege_practice.study_session_size(27), 1)   # 45/40 → 1

    def test_study_size_never_exceeds_default_cap(self):
        from .ege_constants import EGE_RECOMMENDED_TIME, STUDY_DEFAULT_SIZE
        for number in EGE_RECOMMENDED_TIME:
            with self.subTest(number=number):
                self.assertLessEqual(ege_practice.study_session_size(number),
                                     STUDY_DEFAULT_SIZE)

    def test_exam_size_fits_one_hour_and_caps_at_five(self):
        self.assertEqual(ege_practice.exam_session_size(1), 5)    # 60/3=20, потолок 5
        self.assertEqual(ege_practice.exam_session_size(17), 4)   # 60/14=4.28 → 4
        self.assertEqual(ege_practice.exam_session_size(27), 1)   # 60/40=1.5 → 1

    def test_exam_size_override_from_admin(self):
        # Учитель ставит своё число в справочнике: по нормативу на задании 1
        # выходит пять, но если задачи номера тяжёлые, хватит и двух.
        EgeTask.objects.filter(number=1).delete()
        task = EgeTask.objects.create(number=1, title='Задание 1', exam_size=2)
        self.assertEqual(ege_practice.exam_session_size(1), 2)
        task.exam_size = None
        task.save(update_fields=['exam_size'])
        self.assertEqual(ege_practice.exam_session_size(1), 5)

    def test_exam_size_never_exceeds_hour(self):
        from .ege_constants import EGE_RECOMMENDED_TIME, EXAM_MINUTES
        for number, norm in EGE_RECOMMENDED_TIME.items():
            with self.subTest(number=number):
                spent = ege_practice.exam_session_size(number) * norm
                self.assertLessEqual(spent, EXAM_MINUTES)

    def test_reserve_hidden_from_study(self):
        picked = ege_practice.pick_topic_questions(self.user, 1, size=12)
        self.assertEqual(len(picked), 7, 'в учёбу попали резервные задачи')
        self.assertFalse(any(question.exam_only for question in picked))

    def test_reserve_excluded_from_form_counts(self):
        counts = ege_practice.available_counts(1)
        self.assertEqual(counts['total'], 7)
        self.assertEqual(ege_practice.exam_pool_size(1), 5)

    def test_exam_takes_reserve_first(self):
        session = ege_practice.build_session(self.user, ege_number=1, mode='exam')
        questions = [item.question for item in session.items.all()]
        self.assertEqual(len(questions), 5)
        self.assertTrue(all(question.exam_only for question in questions))

    def test_exam_ignores_requested_size_and_mix(self):
        # Состав контрольной ученик не выбирает – иначе «экзамен» из двух
        # базовых задач ничего бы не проверял.
        session = ege_practice.build_session(
            self.user, ege_number=1, mode='exam', size=99, mix={1: 2},
        )
        self.assertEqual(session.items.count(), 5)

    def test_second_exam_does_not_repeat_reserve(self):
        first = ege_practice.build_session(self.user, ege_number=1, mode='exam')
        for item in first.items.all():
            item.is_correct = True
            item.answered_at = timezone.now()
            item.save(update_fields=['is_correct', 'answered_at'])
        first.finished_at = timezone.now()
        first.save(update_fields=['finished_at'])

        second = ege_practice.build_session(self.user, ege_number=1, mode='exam')
        repeated = second.items.filter(question__exam_only=True).count()
        self.assertEqual(repeated, 0, 'повторный экзамен выдал те же резервные задачи')

    def test_mix_respects_requested_counts(self):
        for question in self.common[:3]:
            question.difficulty = 3
            question.save(update_fields=['difficulty'])

        session = ege_practice.build_session(self.user, ege_number=1, mix={1: 2, 3: 2})
        levels = sorted(item.question.effective_difficulty() for item in session.items.all())
        self.assertEqual(levels, [1, 1, 3, 3])

    def test_study_and_exam_counted_separately(self):
        # Учёба: одна верно, одна нет. Экзамен: обе верно.
        study = PracticeSession.objects.create(user=self.user, ege_number=1, mode='study')
        for question, ok in zip(self.common[:2], (True, False)):
            PracticeItem.objects.create(session=study, question=question,
                                        is_correct=ok, answered_at=timezone.now())

        exam = PracticeSession.objects.create(user=self.user, ege_number=1, mode='exam',
                                              finished_at=timezone.now())
        for question in self.pool[:2]:
            PracticeItem.objects.create(session=exam, question=question,
                                        is_correct=True, answered_at=timezone.now())

        if hasattr(self.user, '_ege_merged_cache'):
            del self.user._ege_merged_cache
        stats = {row['number']: row for row in ege_stats.task_stats(self.user)}[1]

        self.assertEqual(stats['study']['accuracy'], 50)
        self.assertEqual(stats['study']['sessions'], 1)
        self.assertEqual(stats['exam']['accuracy'], 100)
        self.assertEqual(stats['exam']['sessions'], 1)
        # Общая точность по-прежнему складывает оба режима.
        self.assertEqual(stats['attempted'], 4)

    def test_unfinished_exam_not_counted_as_passed(self):
        PracticeSession.objects.create(user=self.user, ege_number=1, mode='exam')
        stats = {row['number']: row for row in ege_stats.task_stats(self.user)}[1]
        self.assertEqual(stats['exam']['sessions'], 0,
                         'брошенный экзамен не должен считаться пройденным')


class PracticeAttemptTests(TestCase):
    """
    Учёба измеряет решение, а не переписывание ответа.

    До этих правил неверная попытка сразу показывала верный ответ, ученик
    вписывал его и задача уходила в статистику как решённая. Теперь ответ
    отдаёт только кнопка «Показать ответ», и она же закрывает задачу.
    """

    def setUp(self):
        self.user = get_user_model().objects.create_user('practicer', password='pwd')
        self.quiz = Quiz.objects.create(title='Банк 1', quiz_type='bank',
                                        slug='bank-1', is_public=True)
        self.question = Question.objects.create(
            quiz=self.quiz, text='2 + 2', question_type='text',
            correct_text_answer='4', ege_number=1,
        )
        self.session = PracticeSession.objects.create(
            user=self.user, kind='topic', mode='study', ege_number=1,
        )
        self.item = PracticeItem.objects.create(
            session=self.session, question=self.question, order=0,
        )
        self.client.force_login(self.user)

    def _answer(self, text):
        return self.client.post(
            f'/ege/practice/{self.session.pk}/answer/',
            data=json.dumps({'item_id': self.item.pk, 'answer': text}),
            content_type='application/json',
        )

    def _reveal(self):
        return self.client.post(
            f'/ege/practice/{self.session.pk}/reveal/',
            data=json.dumps({'item_id': self.item.pk}),
            content_type='application/json',
        )

    def test_wrong_answer_hides_correct_one(self):
        data = self._answer('5').json()
        self.assertFalse(data['is_correct'])
        self.assertNotIn('correct_answer', data)

    def test_solved_on_second_attempt_counts_as_solved(self):
        self._answer('5')
        self._answer('4')
        self.item.refresh_from_db()
        self.assertTrue(self.item.is_correct)
        self.assertEqual(self.item.attempts, 2)

    def test_solved_task_is_locked(self):
        self._answer('4')
        self.assertEqual(self._answer('5').status_code, 409)
        self.item.refresh_from_db()
        self.assertTrue(self.item.is_correct)
        self.assertEqual(self.item.attempts, 1)

    def test_reveal_gives_answer_and_fails_the_task(self):
        self._answer('5')
        data = self._reveal().json()
        self.assertEqual(data['correct_answer'], '4')
        self.item.refresh_from_db()
        self.assertTrue(self.item.gave_up)
        self.assertFalse(self.item.is_correct)
        # Верный ответ после сдачи задачу уже не спасает.
        self.assertEqual(self._answer('4').status_code, 409)
        self.item.refresh_from_db()
        self.assertFalse(self.item.is_correct)

    def test_reveal_refused_for_solved_task(self):
        self._answer('4')
        self.assertEqual(self._reveal().status_code, 409)

    def test_reveal_refused_on_exam(self):
        self.session.mode = 'exam'
        self.session.save(update_fields=['mode'])
        self.assertEqual(self._reveal().status_code, 403)

    # Рендер страницы: в тестах манифеста collectstatic нет, а ManifestStorage
    # из боевых настроек без него падает на первом же {% static %}.
    @override_settings(STORAGES={
        'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
        'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
    })
    def test_page_does_not_ship_correct_answers(self):
        # Ответ-маркер: искать по нему честнее, чем по имени поля – оно есть
        # в коде Alpine независимо от того, приехали данные или нет.
        self.question.correct_text_answer = 'ANSWERMARKER'
        self.question.save(update_fields=['correct_text_answer'])

        url = f'/ege/practice/{self.session.pk}/'
        self.assertNotIn('ANSWERMARKER', self.client.get(url).content.decode())

        self._reveal()
        # После сдачи ответ уже открыт – перезагрузка страницы его не прячет.
        self.assertIn('ANSWERMARKER', self.client.get(url).content.decode())


class ExamAnswerTests(TestCase):
    """
    На экзамене ответ сохраняется, но исход не сообщается ничем.

    Ни телом ответа на сохранение, ни данными страницы: иначе ученик узнавал бы
    результат по цвету кнопки в сетке задач сразу после перезагрузки.
    """

    def setUp(self):
        self.user = get_user_model().objects.create_user('examinee', password='pwd')
        self.quiz = Quiz.objects.create(title='Банк 2', quiz_type='bank',
                                        slug='bank-2', is_public=True)
        self.question = Question.objects.create(
            quiz=self.quiz, text='2 + 2', question_type='text',
            correct_text_answer='4', ege_number=1,
        )
        self.session = PracticeSession.objects.create(
            user=self.user, kind='topic', mode='exam', ege_number=1,
        )
        self.item = PracticeItem.objects.create(
            session=self.session, question=self.question, order=0,
        )
        self.client.force_login(self.user)

    def _answer(self, text):
        return self.client.post(
            f'/ege/practice/{self.session.pk}/answer/',
            data=json.dumps({'item_id': self.item.pk, 'answer': text}),
            content_type='application/json',
        )

    @override_settings(STORAGES={
        'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
        'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
    })
    def test_easter_hunt_until_found(self):
        from accounts import easter_eggs

        url = f'/ege/practice/{self.session.pk}/'
        response = self.client.get(url)
        self.assertFalse(response.context['brainrot'])
        self.assertContains(response, 'easterHunt(')
        self.assertContains(response, "$dispatch('task-switch')")
        easter_eggs.unlock(self.user, 'brainrot')
        response = self.client.get(url)
        self.assertTrue(response.context['brainrot'])
        self.assertNotContains(response, 'easterHunt(')
        # Срез не трогаем: ни ленты, ни секрета.
        PracticeSession.objects.filter(pk=self.session.pk).update(kind='check')
        response = self.client.get(url)
        self.assertNotIn('brainrot', response.context)

    def test_save_returns_no_verdict(self):
        data = self._answer('4').json()
        self.assertTrue(data['saved'])
        self.assertNotIn('is_correct', data)
        self.item.refresh_from_db()
        self.assertTrue(self.item.is_correct)   # в базе исход есть

    def test_answer_can_be_changed_until_finish(self):
        self._answer('4')
        self.assertEqual(self._answer('5').status_code, 200)
        self.item.refresh_from_db()
        self.assertEqual(self.item.text_answer, '5')
        self.assertFalse(self.item.is_correct)
        # Правки черновика попытками не считаются.
        self.assertEqual(self.item.attempts, 1)

    @override_settings(STORAGES={
        'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
        'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
    })
    def test_page_hides_outcome_after_reload(self):
        self._answer('4')
        html = self.client.get(f'/ege/practice/{self.session.pk}/').content.decode()
        payload = json.loads(re.search(r'items:\s*(\[.*?\]),\n', html, re.S).group(1))
        self.assertIsNone(payload[0]['is_correct'])
        self.assertFalse(payload[0]['locked'])
        self.assertEqual(payload[0]['answer'], '4')


class ExamExitTests(TestCase):
    """С экзамена не уйти: стрелки «назад» нет, а браузер спрашивает при уходе."""

    def setUp(self):
        self.user = get_user_model().objects.create_user('locked', password='pwd')
        self.quiz = Quiz.objects.create(title='Банк 9', quiz_type='bank',
                                        slug='bank-9', is_public=True)
        self.question = Question.objects.create(
            quiz=self.quiz, text='2 + 2', question_type='text',
            correct_text_answer='4', ege_number=1,
        )
        self.client.force_login(self.user)

    def _page(self, mode):
        session = PracticeSession.objects.create(
            user=self.user, kind='topic', mode=mode, ege_number=1,
        )
        PracticeItem.objects.create(session=session, question=self.question, order=0)
        return self.client.get(f'/ege/practice/{session.pk}/').content.decode()

    @override_settings(STORAGES={
        'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
        'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
    })
    def test_exam_has_no_way_back(self):
        html = self._page('exam')
        self.assertNotIn('/ege/task/1/', html)
        self.assertIn('isExam: true', html)

    @override_settings(STORAGES={
        'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
        'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
    })
    def test_study_keeps_the_back_link(self):
        html = self._page('study')
        self.assertIn('/ege/task/1/', html)
        self.assertIn('isExam: false', html)


class ExamBeaconFinishTests(TestCase):
    """Уход с экзамена закрывает попытку и сохраняет недосланные ответы."""

    def setUp(self):
        self.user = get_user_model().objects.create_user('leaver', password='pwd')
        self.quiz = Quiz.objects.create(title='Банк 10', quiz_type='bank',
                                        slug='bank-10', is_public=True)
        self.question = Question.objects.create(
            quiz=self.quiz, text='2 + 2', question_type='text',
            correct_text_answer='4', ege_number=1,
        )
        self.session = PracticeSession.objects.create(
            user=self.user, kind='topic', mode='exam', ege_number=1,
        )
        self.item = PracticeItem.objects.create(
            session=self.session, question=self.question, order=0,
        )
        self.client.force_login(self.user)

    def _beacon(self, answers):
        return self.client.post(
            f'/ege/practice/{self.session.pk}/finish/',
            data={'beacon': '1', 'answers': json.dumps(answers)},
        )

    def test_answer_saved_and_session_closed(self):
        resp = self._beacon([{'item_id': self.item.pk, 'answer': '4'}])
        self.assertEqual(resp.status_code, 204)   # маячок ответа не читает
        self.item.refresh_from_db()
        self.session.refresh_from_db()
        self.assertEqual(self.item.text_answer, '4')
        self.assertTrue(self.item.is_correct)
        self.assertIsNotNone(self.session.finished_at)

    def test_second_beacon_does_not_reopen_or_overwrite(self):
        self._beacon([{'item_id': self.item.pk, 'answer': '4'}])
        closed_at = PracticeSession.objects.get(pk=self.session.pk).finished_at
        self._beacon([{'item_id': self.item.pk, 'answer': '5'}])
        self.item.refresh_from_db()
        self.session.refresh_from_db()
        self.assertEqual(self.item.text_answer, '4')
        self.assertEqual(self.session.finished_at, closed_at)

    def test_foreign_session_is_refused(self):
        get_user_model().objects.create_user('stranger', password='pwd')
        self.client.force_login(get_user_model().objects.get(username='stranger'))
        self.assertEqual(self._beacon([]).status_code, 403)


class ExamSingleAttemptTests(TestCase):
    """Экзамен один за раз: вторая вкладка возвращает в уже идущую попытку."""

    def setUp(self):
        self.user = get_user_model().objects.create_user('twotabs', password='pwd')
        self.quiz = Quiz.objects.create(title='Банк 11', quiz_type='bank',
                                        slug='bank-11', is_public=True)
        self.question = Question.objects.create(
            quiz=self.quiz, text='2 + 2', question_type='text',
            correct_text_answer='4', ege_number=1,
        )
        self.session = PracticeSession.objects.create(
            user=self.user, kind='topic', mode='exam', ege_number=1,
        )
        PracticeItem.objects.create(session=self.session, question=self.question, order=0)
        self.client.force_login(self.user)

    def _start_exam(self):
        return self.client.post('/ege/practice/start/',
                                {'kind': 'topic', 'mode': 'exam', 'ege_number': 1})

    def test_second_exam_redirects_to_the_running_one(self):
        resp = self._start_exam()
        self.assertRedirects(resp, f'/ege/practice/{self.session.pk}/',
                             fetch_redirect_response=False)
        self.assertEqual(PracticeSession.objects.filter(mode='exam').count(), 1)

    def test_expired_attempt_stops_blocking_and_gets_closed(self):
        PracticeSession.objects.filter(pk=self.session.pk).update(
            created_at=timezone.now() - timedelta(minutes=EXAM_MINUTES + 1),
        )
        self.assertIsNone(ege_practice.active_exam(self.user))
        self.session.refresh_from_db()
        self.assertEqual(self.session.finished_at, self.session.deadline)

    def test_study_session_is_not_blocked_by_a_running_exam(self):
        # Тренировка – не экзамен, её запуск ограничивать нечем.
        self.assertIsNotNone(
            ege_practice.build_session(self.user, ege_number=1, mode='study')
        )


class ExamDeadlineTests(TestCase):
    """
    Экзамен закрывается через час сам – и на сервере, а не только в браузере.

    Клиентский отсчёт можно остановить, закрыв вкладку; серверная проверка
    в _owned_session срабатывает при любом следующем обращении к сессии.
    """

    def setUp(self):
        self.user = get_user_model().objects.create_user('timed', password='pwd')
        self.quiz = Quiz.objects.create(title='Банк 3', quiz_type='bank',
                                        slug='bank-3', is_public=True)
        self.question = Question.objects.create(
            quiz=self.quiz, text='2 + 2', question_type='text',
            correct_text_answer='4', ege_number=1,
        )
        self.session = PracticeSession.objects.create(
            user=self.user, kind='topic', mode='exam', ege_number=1,
        )
        self.item = PracticeItem.objects.create(
            session=self.session, question=self.question, order=0,
        )
        self.client.force_login(self.user)

    def _age(self, minutes, seconds=0):
        """Сдвигает начало сессии в прошлое (created_at – auto_now_add)."""
        started = timezone.now() - timedelta(minutes=minutes, seconds=seconds)
        PracticeSession.objects.filter(pk=self.session.pk).update(created_at=started)
        self.session.refresh_from_db()

    def test_deadline_is_one_hour_for_exam_only(self):
        self.assertEqual(self.session.deadline - self.session.created_at,
                         timedelta(minutes=EXAM_MINUTES))
        study = PracticeSession.objects.create(user=self.user, kind='topic', mode='study')
        self.assertIsNone(study.deadline)

    def test_expired_exam_closes_on_next_request(self):
        self._age(EXAM_MINUTES + 1)
        resp = self.client.get(f'/ege/practice/{self.session.pk}/')
        # Саму страницу разбора не тянем: в тестах нет манифеста collectstatic.
        self.assertRedirects(resp, f'/ege/practice/{self.session.pk}/result/',
                             fetch_redirect_response=False)
        self.session.refresh_from_db()
        # Закрыта моментом дедлайна, а не «сейчас»: забытая вкладка не должна
        # приносить в статистику лишние часы.
        self.assertEqual(self.session.finished_at, self.session.deadline)

    def test_expired_exam_rejects_answers(self):
        self._age(EXAM_MINUTES + 1)
        resp = self.client.post(
            f'/ege/practice/{self.session.pk}/answer/',
            data=json.dumps({'item_id': self.item.pk, 'answer': '4'}),
            content_type='application/json',
        )
        self.assertEqual(resp.status_code, 403)
        self.item.refresh_from_db()
        self.assertIsNone(self.item.is_correct)

    def test_answer_in_grace_is_accepted(self):
        # Дедлайн прошёл 10 секунд назад – страница как раз досылает ответы.
        self._age(EXAM_MINUTES, seconds=10)
        resp = self.client.post(
            f'/ege/practice/{self.session.pk}/answer/',
            data=json.dumps({'item_id': self.item.pk, 'answer': '4'}),
            content_type='application/json',
        )
        self.assertEqual(resp.status_code, 200)
        self.item.refresh_from_db()
        self.assertTrue(self.item.is_correct)
        self.session.refresh_from_db()
        self.assertIsNone(self.session.finished_at)

    def test_result_closed_during_grace(self):
        # Разбор печатает верные ответы, а они ещё принимаются – нельзя.
        self._age(EXAM_MINUTES, seconds=10)
        resp = self.client.get(f'/ege/practice/{self.session.pk}/result/')
        self.assertRedirects(resp, f'/ege/practice/{self.session.pk}/',
                             fetch_redirect_response=False)

    def test_finish_in_grace_stamps_deadline(self):
        self._age(EXAM_MINUTES, seconds=10)
        resp = self.client.post(f'/ege/practice/{self.session.pk}/finish/')
        self.assertRedirects(resp, f'/ege/practice/{self.session.pk}/result/',
                             fetch_redirect_response=False)
        self.session.refresh_from_db()
        # В статистику времени поблажка не идёт – сессия закрыта дедлайном.
        self.assertEqual(self.session.finished_at, self.session.deadline)

    def test_answer_after_grace_rejected(self):
        self._age(EXAM_MINUTES, seconds=EXAM_ANSWER_GRACE.seconds + 1)
        resp = self.client.post(
            f'/ege/practice/{self.session.pk}/answer/',
            data=json.dumps({'item_id': self.item.pk, 'answer': '4'}),
            content_type='application/json',
        )
        self.assertEqual(resp.status_code, 403)
        self.item.refresh_from_db()
        self.assertIsNone(self.item.is_correct)

    def test_running_exam_is_not_touched(self):
        self._age(30)
        self.assertFalse(self.session.is_expired)
        resp = self.client.post(
            f'/ege/practice/{self.session.pk}/answer/',
            data=json.dumps({'item_id': self.item.pk, 'answer': '4'}),
            content_type='application/json',
        )
        self.assertEqual(resp.status_code, 200)


class ExamAlwaysOpenTests(TestCase):
    """Экзамен по заданию открыт сразу, без порога в тренировке."""

    def setUp(self):
        self.user = get_user_model().objects.create_user('unlocker', password='pwd')
        self.quiz = Quiz.objects.create(title='Банк 4', quiz_type='bank',
                                        slug='bank-4', is_public=True)
        self.questions = [
            Question.objects.create(quiz=self.quiz, text=f'вопрос {i}',
                                    question_type='text', correct_text_answer=str(i),
                                    ege_number=1)
            for i in range(6)
        ]
        EgeTask.objects.create(number=1, title='Задание 1')
        self.client.force_login(self.user)

    def test_exam_starts_without_study_work(self):
        resp = self.client.post('/ege/practice/start/', {
            'kind': 'topic', 'ege_number': '1', 'mode': 'exam',
        })
        self.assertEqual(resp.status_code, 302)
        self.assertTrue(PracticeSession.objects.filter(
            user=self.user, mode='exam').exists())


class QuestionGroupTests(TestCase):
    """
    Связки 19–21: условие игры описано в 19-м, 20-е и 21-е на него ссылаются.

    Разъединить их нельзя ни при каком отборе – ученик получит задачу про игру,
    которой не видел.
    """

    def setUp(self):
        self.user = get_user_model().objects.create_user('gamer', password='x')
        self.bank = Quiz.objects.create(title='Банк 19-21', quiz_type='bank',
                                        slug='t-bank-19-21')
        self.groups = {}
        for gid in ('g-1', 'g-2'):
            self.groups[gid] = [
                Question.objects.create(
                    quiz=self.bank, text=f'{gid} задание {number}',
                    question_type='text', correct_text_answer='1',
                    ege_number=number, group_id=gid, group_order=order,
                )
                for order, number in enumerate((19, 20, 21))
            ]

    def _session(self, number):
        session = ege_practice.build_session(self.user, ege_number=number)
        return [item.question for item in session.items.select_related('question').order_by('order')]

    def test_session_serves_whole_group_in_order(self):
        for number in (19, 20, 21):
            with self.subTest(number=number):
                picked = self._session(number)
                # Задач всегда кратно трём, и внутри каждой тройки – 19, 20, 21.
                self.assertEqual(len(picked) % 3, 0)
                for start in range(0, len(picked), 3):
                    block = picked[start:start + 3]
                    self.assertEqual([q.ege_number for q in block], [19, 20, 21])
                    self.assertEqual(len({q.group_id for q in block}), 1)

    def test_solved_member_still_comes_with_the_group(self):
        # 19-е уже решено, но без него 20-е нерешаемо – выдаём снова.
        first = self.groups['g-1'][0]
        PracticeItem.objects.create(
            session=PracticeSession.objects.create(user=self.user, ege_number=19),
            question=first, is_correct=True, attempts=1, answered_at=timezone.now(),
        )
        for _ in range(5):
            picked = self._session(20)
            for start in range(0, len(picked), 3):
                self.assertEqual([q.ege_number for q in picked[start:start + 3]], [19, 20, 21])

    def test_ungrouped_questions_are_untouched(self):
        plain = Question.objects.create(
            quiz=self.bank, text='одиночка', question_type='text',
            correct_text_answer='1', ege_number=17,
        )
        self.assertEqual(ege_practice.expand_groups([plain]), [plain])

    def _answer(self, question, is_correct, answer='1'):
        session = PracticeSession.objects.create(user=self.user, ege_number=19)
        return PracticeItem.objects.create(
            session=session, question=question, is_correct=is_correct,
            text_answer=answer, attempts=1, answered_at=timezone.now(),
        )

    def test_solved_member_comes_prefilled_in_mistake_work(self):
        # Решил 19, ошибся в 20 и 21: в работе над ошибками правим только их,
        # а 19-е стоит рядом как условие игры с подставленным ответом.
        group = self.groups['g-1']
        self._answer(group[0], True, answer='42')
        self._answer(group[1], False)
        self._answer(group[2], False)

        work = ege_practice.build_session(self.user, kind='mistakes')
        rows = {i.question.ege_number: i for i in work.items.select_related('question')}
        self.assertTrue(rows[19].carried)
        self.assertEqual(rows[19].text_answer, '42')
        self.assertTrue(rows[19].is_correct)
        self.assertTrue(rows[19].is_locked)          # заново решать нечего
        self.assertFalse(rows[20].carried)
        self.assertFalse(rows[21].carried)

    def test_carried_answer_stays_out_of_statistics(self):
        group = self.groups['g-1']
        self._answer(group[0], True, answer='42')
        self._answer(group[1], False)
        before = [t for t in ege_stats.task_stats(self.user) if t['number'] == 19][0]

        ege_practice.build_session(self.user, kind='mistakes')
        after = [t for t in ege_stats.task_stats(self.user) if t['number'] == 19][0]
        self.assertEqual((before['attempted'], before['solved']),
                         (after['attempted'], after['solved']))
        # И задача не считается решённой второй раз в долге по ошибкам.
        self.assertEqual(ege_practice.mistake_count(self.user), 1)

    def test_mistake_session_keeps_every_mistake(self):
        # Связка не должна вытеснять реальные ошибки: счётчик на кнопке и
        # состав сессии обязаны сойтись.
        plain = [
            Question.objects.create(
                quiz=self.bank, text='одиночка %d' % i, question_type='text',
                correct_text_answer='1', ege_number=17,
            )
            for i in range(5)
        ]
        for question in plain:
            self._answer(question, False)
        self._answer(self.groups['g-1'][1], False)

        self.assertEqual(ege_practice.mistake_count(self.user), 6)
        work = ege_practice.build_session(self.user, kind='mistakes')
        numbers = [i.question.ege_number for i in work.items.select_related('question')]
        self.assertEqual(numbers.count(17), 5)
        self.assertEqual(sorted(n for n in numbers if n != 17), [19, 20, 21])

    def test_retry_keeps_the_group_together(self):
        # Задачи 19–21 решаются кодом, значит их можно переписать. Но и здесь
        # 20-е без условия игры из 19-го переписать нельзя.
        for question in self.groups['g-1']:
            question.question_type = 'code'
            question.save(update_fields=['question_type'])
            self._answer(question, True, answer='ответ %d' % question.ege_number)

        retry = ege_practice.build_retry_session(self.user, self.groups['g-1'][1])
        rows = {i.question.ege_number: i for i in retry.items.select_related('question')}
        self.assertEqual(sorted(rows), [19, 20, 21])
        self.assertFalse(rows[20].carried)       # её и переписываем
        self.assertTrue(rows[19].carried)
        self.assertEqual(rows[19].text_answer, 'ответ 19')
        self.assertTrue(rows[21].carried)

    def test_navigator_rows_split_mixed_session(self):
        from .views_practice import _navigator_rows

        plain = [
            Question.objects.create(
                quiz=self.bank, text='одиночка %d' % i, question_type='text',
                correct_text_answer='1', ege_number=17,
            )
            for i in range(5)
        ]
        session = PracticeSession.objects.create(user=self.user)
        for order, question in enumerate(self.groups['g-1'] + plain):
            PracticeItem.objects.create(session=session, question=question, order=order)

        rows = _navigator_rows(list(session.items.select_related('question').order_by('order')))
        self.assertEqual([(r['linked'], r['cells']) for r in rows],
                         [(True, [0, 1, 2]), (False, [3, 4, 5, 6]), (False, [7])])

    def test_form_size_means_groups(self):
        # Форма связанного задания спрашивает число троек: 2 в поле – 6 задач.
        self.assertEqual(ege_practice.group_span(20), 3)
        self.client.force_login(self.user)
        self.client.post('/ege/practice/start/', {
            'kind': 'topic', 'mode': 'study', 'ege_number': '20', 'size': '2',
        })
        session = PracticeSession.objects.filter(user=self.user).latest('id')
        numbers = [i.question.ege_number for i in session.items.select_related('question').order_by('order')]
        self.assertEqual(numbers, [19, 20, 21, 19, 20, 21])

    def test_group_span_is_one_without_groups(self):
        # У обычного задания множителя нет – размер остаётся числом задач.
        Question.objects.create(
            quiz=self.bank, text='одиночка', question_type='text',
            correct_text_answer='1', ege_number=17,
        )
        self.assertEqual(ege_practice.group_span(17), 1)

    def test_map_marks_the_linked_range(self):
        # Карта обводит связку рамкой: нужны границы и счёт в связках.
        cards = {t['number']: t for t in ege_stats.task_stats(self.user)}
        self.assertEqual(ege_stats.linked_numbers(), {19, 20, 21})
        self.assertTrue(cards[19]['linked_first'])
        self.assertTrue(cards[21]['linked_last'])
        for number in (19, 20, 21):
            self.assertTrue(cards[number]['linked'])
            self.assertEqual(cards[number]['groups'], 2)
        self.assertFalse(cards[17]['linked'])
        self.assertEqual(cards[17]['groups'], 0)

    def test_theory_badge_belongs_to_the_whole_group(self):
        # Разбор у связки один и лежит на 19-м номере, но читают его сразу за
        # три задания: плашка «теория» обязана стоять на всех трёх карточках,
        # а прочитанный разбор – считаться прочитанным у 20 и 21.
        from textbook.models import Article, ArticleProgress

        for number in (19, 20, 21):
            EgeTask.objects.get_or_create(
                number=number, defaults={'title': f'Задание {number}'})
        article = Article.objects.create(
            track='ege', slug='ege-19-teoriya-igr', title='Задания 19-21',
            ege_task=EgeTask.objects.get(number=19), is_published=True,
        )

        cards = {t['number']: t for t in ege_stats.task_stats(self.user)}
        for number in (19, 20, 21):
            self.assertEqual(cards[number]['theory']['total'], 1,
                             f'у задания {number} теория не показана')
            self.assertEqual(cards[number]['theory']['read'], 0)

        ArticleProgress.objects.create(user=self.user, article=article, status='read')
        cards = {t['number']: t for t in ege_stats.task_stats(self.user)}
        for number in (19, 20, 21):
            self.assertEqual(cards[number]['theory']['read'], 1,
                             f'прочитанный разбор не засчитан заданию {number}')
        # Чужому номеру связка ничего не отдаёт.
        self.assertEqual(cards[17]['theory']['total'], 0)

    def test_size_cuts_by_whole_groups(self):
        picked = ege_practice.expand_groups(
            [self.groups['g-1'][1], self.groups['g-2'][1]], size=4,
        )
        # Вторая связка целиком не влезает – берём только первую, а не полторы.
        self.assertEqual(len(picked), 3)
        self.assertEqual({q.group_id for q in picked}, {'g-1'})


class ClassroomPoolTests(TestCase):
    """
    Набор для урока одинаков у всех и не попадается на тренировках.

    Иначе разбирать задачу вместе невозможно: у каждого ученика под номером 1
    своя задача, а половина класса видела её дома.
    """

    def setUp(self):
        self.quiz = Quiz.objects.create(title='Банк 5', quiz_type='bank',
                                        slug='bank-5', is_public=True)
        self.classroom = [
            Question.objects.create(quiz=self.quiz, text=f'урок {i}',
                                    question_type='text', correct_text_answer='1',
                                    ege_number=2, classroom_only=True)
            for i in range(5)
        ]
        self.common = [
            Question.objects.create(quiz=self.quiz, text=f'обычная {i}',
                                    question_type='text', correct_text_answer='1',
                                    ege_number=2)
            for i in range(10)
        ]
        self.a = get_user_model().objects.create_user('pupil-a', password='pwd')
        self.b = get_user_model().objects.create_user('pupil-b', password='pwd')

    def test_same_set_and_order_for_everyone(self):
        first = ege_practice.pick_classroom_questions(2)
        second = ege_practice.pick_classroom_questions(2)
        self.assertEqual([q.id for q in first], [q.id for q in second])
        self.assertEqual(len(first), 5)

    def test_sessions_of_two_pupils_match(self):
        one = ege_practice.build_session(self.a, kind='classroom', ege_number=2)
        two = ege_practice.build_session(self.b, kind='classroom', ege_number=2)
        self.assertEqual(
            [i.question_id for i in one.items.order_by('order')],
            [i.question_id for i in two.items.order_by('order')],
        )
        # Урок идёт с разбором на месте.
        self.assertEqual(one.mode, 'study')

    def test_hidden_from_study_and_counts(self):
        picked = ege_practice.pick_topic_questions(self.a, 2, size=15)
        self.assertEqual(len(picked), 10)
        self.assertFalse([q for q in picked if q.classroom_only])
        self.assertEqual(ege_practice.available_counts(2)['total'], 10)

    def test_hidden_from_exam(self):
        chosen = ege_practice.pick_exam_questions(self.a, 2)
        self.assertFalse([q for q in chosen if q.classroom_only])


class LastExamStatsTests(TestCase):
    """Карточка задания показывает последнюю попытку, а не среднее по всем."""

    def setUp(self):
        self.user = get_user_model().objects.create_user('repeater', password='pwd')
        self.quiz = Quiz.objects.create(title='Банк 6', quiz_type='bank',
                                        slug='bank-6', is_public=True)
        self.questions = [
            Question.objects.create(quiz=self.quiz, text=f'в {i}', question_type='text',
                                    correct_text_answer='1', ege_number=3)
            for i in range(2)
        ]

    def _exam(self, correct, minutes_ago):
        session = PracticeSession.objects.create(
            user=self.user, kind='topic', mode='exam', ege_number=3,
            finished_at=timezone.now() - timedelta(minutes=minutes_ago),
        )
        for i, question in enumerate(self.questions):
            PracticeItem.objects.create(
                session=session, question=question, order=i,
                is_correct=i < correct, attempts=1, answered_at=timezone.now(),
            )
        return session

    def test_last_attempt_wins(self):
        self._exam(correct=0, minutes_ago=60)    # первый блин
        self._exam(correct=2, minutes_ago=1)     # разобрался
        row = ege_stats.mode_rows(self.user)[3]['exam']
        self.assertEqual(row['last'], {'total': 2, 'correct': 2, 'accuracy': 100,
                                       'finished_at': row['last']['finished_at']})
        self.assertEqual(row['sessions'], 2)
        # Общая точность по всем экзаменам осталась прежней – она про другое.
        self.assertEqual(row['accuracy'], 50)

    def test_no_exams_gives_none(self):
        self.assertIsNone(ege_stats.mode_rows(self.user)[3]['exam']['last'])


class ClassroomToggleTests(TestCase):
    """Рубильник набора для урока доступен учителю прямо со страницы задания."""

    def setUp(self):
        self.teacher = get_user_model().objects.create_superuser('teacher', password='pwd')
        self.pupil = get_user_model().objects.create_user('pupil', password='pwd')
        self.task = EgeTask.objects.create(number=5, title='Задание 5')

    def test_teacher_toggles_both_ways(self):
        self.client.force_login(self.teacher)
        self.client.post('/ege/task/5/classroom/')
        self.task.refresh_from_db()
        self.assertTrue(self.task.classroom_enabled)

        self.client.post('/ege/task/5/classroom/')
        self.task.refresh_from_db()
        self.assertFalse(self.task.classroom_enabled)

    def test_pupil_cannot_toggle(self):
        self.client.force_login(self.pupil)
        resp = self.client.post('/ege/task/5/classroom/')
        self.assertEqual(resp.status_code, 403)
        self.task.refresh_from_db()
        self.assertFalse(self.task.classroom_enabled)

    def test_empty_pool_stays_closed_even_when_enabled(self):
        # Рубильник включён, но задач с галочкой нет – открывать нечего.
        self.task.classroom_enabled = True
        self.task.save(update_fields=['classroom_enabled'])
        self.assertFalse(ege_practice.classroom_open(5))


class CoveredToggleTests(TestCase):
    """
    Отметки на карте /ege/: ставит учитель, видят все. По кругу:
    нет → «на следующем уроке» (жёлтая) → «разобрали» (зелёная) → нет.
    """

    def setUp(self):
        self.teacher = get_user_model().objects.create_superuser('teacher', password='pwd')
        self.pupil = get_user_model().objects.create_user('pupil', password='pwd')
        self.task = EgeTask.objects.create(number=5, title='Задание 5')

    def marks(self):
        self.task.refresh_from_db()
        return self.task.next_lesson, self.task.covered

    def test_teacher_cycles_three_states(self):
        self.client.force_login(self.teacher)
        self.client.post('/ege/task/5/covered/')
        self.assertEqual(self.marks(), (True, False))
        self.client.post('/ege/task/5/covered/')
        self.assertEqual(self.marks(), (False, True))
        self.client.post('/ege/task/5/covered/')
        self.assertEqual(self.marks(), (False, False))

    def test_pupil_sees_marks_but_cannot_toggle(self):
        self.task.covered = True
        self.task.save(update_fields=['covered'])
        EgeTask.objects.create(number=6, title='Задание 6', next_lesson=True)
        self.client.force_login(self.pupil)
        self.assertEqual(self.client.post('/ege/task/5/covered/').status_code, 403)
        resp = self.client.get('/ege/')
        self.assertNotContains(resp, 'covered/')
        self.assertContains(resp, "mark: 'covered'")
        self.assertContains(resp, "mark: 'next'")
        self.assertContains(resp, 'уже разобрали на спецкурсе')
        self.assertContains(resp, 'разберём на следующем уроке')

    def test_no_legend_without_marks(self):
        self.client.force_login(self.pupil)
        self.assertNotContains(self.client.get('/ege/'), 'уже разобрали на спецкурсе')

    def test_fetch_gets_json_instead_of_redirect(self):
        self.client.force_login(self.teacher)
        resp = self.client.post('/ege/task/5/covered/', HTTP_ACCEPT='application/json')
        self.assertEqual(resp.json(), {'mark': 'next'})
        self.assertContains(self.client.get('/ege/'), "mark: 'next'")


class NoRepeatTests(TestCase):
    """
    Решённую задачу второй раз не выдаём.

    Для текстовой задачи повтор бессмыслен – ответ уже известен, это ввод
    запомненного числа. Для задачи на код смысл есть: тот же алгоритм можно
    написать быстрее или экономнее, поэтому её ученик берёт сам из решённых.
    """

    def setUp(self):
        self.user = get_user_model().objects.create_user('norepeat', password='pwd')
        self.quiz = Quiz.objects.create(title='Банк 7', quiz_type='bank',
                                        slug='bank-7', is_public=True)
        self.texts = [
            Question.objects.create(quiz=self.quiz, text=f'текст {i}', question_type='text',
                                    correct_text_answer=str(i), ege_number=7)
            for i in range(4)
        ]
        self.code = Question.objects.create(
            quiz=self.quiz, text='код', question_type='code', ege_number=7,
        )
        self.client.force_login(self.user)

    def _solve(self, question):
        session = PracticeSession.objects.create(
            user=self.user, kind='topic', mode='study', ege_number=7,
            finished_at=timezone.now(),
        )
        PracticeItem.objects.create(
            session=session, question=question, order=0, is_correct=True,
            attempts=1, answered_at=timezone.now(),
        )

    def test_solved_text_never_returns(self):
        self._solve(self.texts[0])
        for _ in range(5):
            picked = ege_practice.pick_topic_questions(self.user, 7, size=10)
            self.assertNotIn(self.texts[0].id, [q.id for q in picked])

    def test_solved_code_can_return(self):
        for question in self.texts:
            self._solve(question)
        self._solve(self.code)
        # Текстовые кончились, остаётся только решённая code-задача.
        picked = ege_practice.pick_topic_questions(self.user, 7, size=10)
        self.assertEqual([q.id for q in picked], [self.code.id])

    def test_counts_drop_as_tasks_are_solved(self):
        self.assertEqual(ege_practice.available_counts(7, self.user)['total'], 5)
        self._solve(self.texts[0])
        self.assertEqual(ege_practice.available_counts(7, self.user)['total'], 4)
        # Без ученика счётчик показывает весь банк.
        self.assertEqual(ege_practice.available_counts(7)['total'], 5)

    def test_everything_solved_gives_empty_session(self):
        for question in self.texts:
            self._solve(question)
        picked = ege_practice.pick_topic_questions(self.user, 7, size=10)
        self.assertEqual([q.id for q in picked], [self.code.id])

    def test_retry_only_for_code(self):
        self.assertIsNone(ege_practice.build_retry_session(self.user, self.texts[0]))
        session = ege_practice.build_retry_session(self.user, self.code)
        self.assertEqual([i.question_id for i in session.items.all()], [self.code.id])
        self.assertEqual(session.mode, 'study')

    def test_retry_view_refuses_text_question(self):
        resp = self.client.post(f'/ege/practice/retry/{self.texts[0].pk}/')
        self.assertEqual(resp.status_code, 403)

    def test_retry_view_starts_session_for_code(self):
        resp = self.client.post(f'/ege/practice/retry/{self.code.pk}/')
        session = PracticeSession.objects.filter(user=self.user).latest('created_at')
        self.assertRedirects(resp, f'/ege/practice/{session.pk}/',
                             fetch_redirect_response=False)

    @override_settings(STORAGES={
        'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
        'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
    })
    def test_solved_page_lists_own_solutions(self):
        self._solve(self.texts[0])
        html = self.client.get('/ege/task/7/solved/').content.decode()
        self.assertIn('Ваше решение', html)
        # Чужие решения на страницу не попадают.
        other = get_user_model().objects.create_user('other', password='pwd')
        session = PracticeSession.objects.create(user=other, kind='topic', mode='study',
                                                 ege_number=7)
        PracticeItem.objects.create(session=session, question=self.texts[1], order=0,
                                    is_correct=True, answered_at=timezone.now())
        html = self.client.get('/ege/task/7/solved/').content.decode()
        self.assertEqual(html.count('Ваше решение'), 1)


class RetrySessionTests(TestCase):
    """
    Переписывание решения улучшает показатели, но не пересматривает зачёт.

    Задача уже решена и посчитана. Второй заход – про качество кода: он может
    не пройти тесты, и это не повод объявить задачу нерешённой.
    """

    def setUp(self):
        self.user = get_user_model().objects.create_user('optimizer', password='pwd')
        self.quiz = Quiz.objects.create(title='Банк 8', quiz_type='bank',
                                        slug='bank-8', is_public=True)
        self.question = Question.objects.create(
            quiz=self.quiz, text='напишите код', question_type='code', ege_number=17,
        )
        # Первое, засчитанное решение.
        self.first = PracticeSession.objects.create(
            user=self.user, kind='topic', mode='study', ege_number=17,
            finished_at=timezone.now(),
        )
        PracticeItem.objects.create(
            session=self.first, question=self.question, order=0, is_correct=True,
            attempts=1, answered_at=timezone.now(),
            submission=self._submission(True, cpu=900, memory=5000),
        )

    def _submission(self, is_correct, cpu=None, memory=None):
        return CodeSubmission.objects.create(
            user=self.user, question=self.question, quiz=self.quiz,
            code='print(1)', status='success' if is_correct else 'failed',
            is_correct=is_correct, cpu_time_ms=cpu, memory_kb=memory,
        )

    def _retry_item(self):
        session = ege_practice.build_retry_session(self.user, self.question)
        return session, session.items.first()

    def test_failed_retry_keeps_task_solved(self):
        session, item = self._retry_item()
        update_practice_from_submission(self._submission(False))
        item.refresh_from_db()
        self.assertIsNone(item.is_correct)      # не «неверно», а «нет результата»
        self.assertEqual(item.attempts, 1)
        # Задача по-прежнему числится решённой и не вернётся в выборку.
        self.assertIn(self.question.id,
                      ege_practice._solved_question_ids(self.user, 17))

    def test_successful_retry_is_recorded(self):
        session, item = self._retry_item()
        better = self._submission(True, cpu=120, memory=3000)
        update_practice_from_submission(better)
        item.refresh_from_db()
        self.assertTrue(item.is_correct)
        self.assertEqual(item.submission_id, better.id)

    def test_retry_item_never_locks(self):
        session, item = self._retry_item()
        update_practice_from_submission(self._submission(True, cpu=100))
        item.refresh_from_db()
        # Замка нет: следующий вариант можно отправить сразу.
        self.assertFalse(item.is_locked)

    def test_retry_stays_out_of_statistics(self):
        before = ege_stats.mode_rows(self.user)[17]['study'].copy()
        session, item = self._retry_item()
        update_practice_from_submission(self._submission(True, cpu=100))
        if hasattr(self.user, '_ege_merged_cache'):
            del self.user._ege_merged_cache
        after = ege_stats.mode_rows(self.user)[17]['study']
        self.assertEqual((before['attempted'], before['correct'], before['sessions']),
                         (after['attempted'], after['correct'], after['sessions']))

    def test_best_metrics_may_come_from_different_attempts(self):
        # Быстрее, но прожорливее – и наоборот. Рекорды берутся раздельно.
        self._submission(True, cpu=100, memory=9000)
        self._submission(True, cpu=800, memory=1000)
        self._submission(False, cpu=1, memory=1)      # неверное не считается
        best = ege_practice.best_code_metrics(self.user, [self.question.id])
        [python] = best[self.question.id]
        self.assertEqual(python['best_cpu'], 100)
        self.assertEqual(python['best_memory'], 1000)
        self.assertEqual(python['attempts'], 3)

    def test_best_metrics_are_split_by_language(self):
        # Рекорд C++ не должен перекрывать рекорд Python – иначе оптимизировать
        # решение на Python после одного запуска на C++ становится незачем.
        self._submission(True, cpu=500, memory=9000)
        cpp = self._submission(True, cpu=3, memory=1500)
        cpp.language = 'cpp'
        cpp.save(update_fields=['language'])
        rows = ege_practice.best_code_metrics(self.user, [self.question.id])[self.question.id]
        self.assertEqual([(r['language'], r['best_cpu']) for r in rows],
                         [('python', 500), ('cpp', 3)])
        self.assertEqual(rows[1]['language_label'], 'C++')

    def test_retry_kind_cannot_be_requested_from_the_form(self):
        self.client.force_login(self.user)
        self.client.post('/ege/practice/start/', {
            'kind': 'retry', 'ege_number': '17', 'mode': 'study', 'size': '1',
        })
        self.assertFalse(
            PracticeSession.objects.filter(user=self.user, kind='retry').exists()
        )


class AdminPeekTests(TestCase):
    """
    Учитель видит верный ответ в любой сессии, ученик – нет.

    Панель рендерится на сервере: в JSON страницы ответы не попадают даже
    у суперпользователя, иначе разница между ролями держалась бы на том,
    открыл ли ученик инструменты разработчика.
    """

    STORAGES = {
        'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
        'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
    }

    def setUp(self):
        self.teacher = get_user_model().objects.create_superuser('peeker', password='pwd')
        self.pupil = get_user_model().objects.create_user('nopeek', password='pwd')
        self.quiz = Quiz.objects.create(title='Банк 9', quiz_type='bank',
                                        slug='bank-9', is_public=True)
        self.question = Question.objects.create(
            quiz=self.quiz, text='2 + 2', question_type='text',
            correct_text_answer='ANSWERMARKER', ege_number=9,
        )

    def _page(self, user, mode='study'):
        session = PracticeSession.objects.create(
            user=user, kind='topic', mode=mode, ege_number=9,
        )
        PracticeItem.objects.create(session=session, question=self.question, order=0)
        self.client.force_login(user)
        return self.client.get(f'/ege/practice/{session.pk}/').content.decode()

    @override_settings(STORAGES=STORAGES)
    def test_teacher_sees_answer_in_both_modes(self):
        for mode in ('study', 'exam'):
            with self.subTest(mode=mode):
                html = self._page(self.teacher, mode)
                self.assertIn('ANSWERMARKER', html)

    @override_settings(STORAGES=STORAGES)
    def test_pupil_sees_nothing(self):
        for mode in ('study', 'exam'):
            with self.subTest(mode=mode):
                html = self._page(self.pupil, mode)
                self.assertNotIn('ANSWERMARKER', html)

    @override_settings(STORAGES=STORAGES)
    def test_answer_is_not_in_page_data(self):
        html = self._page(self.teacher)
        payload = json.loads(
            re.search(r'items:\s*(\[.*?\]),\n', html, re.S).group(1))
        self.assertNotIn('correct_answer', payload[0])


class ModeTaskTableTests(TestCase):
    """
    Разбивка по заданиям и проекция «если бы вариант состоял из таких задач».

    Задания без личных замеров идут по нормативу ЕГЭ – иначе сумма времени
    у новичка была бы двадцать минут на весь вариант.
    """

    def setUp(self):
        self.user = get_user_model().objects.create_user('projector', password='pwd')
        self.quiz = Quiz.objects.create(title='Банк 11', quiz_type='bank',
                                        slug='bank-11', is_public=True)
        self.question = Question.objects.create(
            quiz=self.quiz, text='в', question_type='text',
            correct_text_answer='1', ege_number=1,
        )
        EgeTask.objects.create(number=1, title='Задание 1')

    def _answer(self, mode, correct, seconds):
        session = PracticeSession.objects.create(
            user=self.user, kind='topic', mode=mode, ege_number=1,
            finished_at=timezone.now(),
        )
        PracticeItem.objects.create(
            session=session, question=self.question, order=0, is_correct=correct,
            attempts=1, seconds=seconds, answered_at=timezone.now(),
        )

    def test_row_holds_both_modes(self):
        self._answer('study', True, 120)
        self._answer('exam', False, 60)
        table = ege_stats.mode_task_table(self.user)
        row = table['rows'][0]
        self.assertEqual(row['number'], 1)
        self.assertEqual(row['study']['avg_mm_ss'], '2:00')
        self.assertEqual(row['exam']['avg_mm_ss'], '1:00')
        self.assertEqual(row['study']['accuracy'], 100)
        self.assertEqual(row['exam']['accuracy'], 0)

    def test_untouched_tasks_are_not_listed(self):
        self._answer('study', True, 60)
        numbers = [row['number'] for row in ege_stats.mode_task_table(self.user)['rows']]
        self.assertEqual(numbers, [1])


class AverageTimeRuleTests(TestCase):
    """
    Среднее время считается по задачам с замером, а не по всем отвеченным.

    Задача, закрытая без единой замеренной секунды, среднее не разбавляет:
    то же правило стоит в _practice_rows, и расхождение между экранами ученик
    прочитал бы как ошибку в данных.
    """

    def setUp(self):
        self.user = get_user_model().objects.create_user('timing', password='pwd')
        self.quiz = Quiz.objects.create(title='Банк 12', quiz_type='bank',
                                        slug='bank-12', is_public=True)
        self.questions = [
            Question.objects.create(quiz=self.quiz, text=f'в {i}', question_type='text',
                                    correct_text_answer='1', ege_number=13)
            for i in range(3)
        ]
        session = PracticeSession.objects.create(
            user=self.user, kind='topic', mode='study', ege_number=13,
            finished_at=timezone.now(),
        )
        # Две задачи с замером и одна без него.
        for i, seconds in enumerate((60, 120, 0)):
            PracticeItem.objects.create(
                session=session, question=self.questions[i], order=i, is_correct=True,
                attempts=1, seconds=seconds, answered_at=timezone.now(),
            )

    def test_unmeasured_task_is_out_of_the_average(self):
        row = ege_stats.mode_rows(self.user)[13]['study']
        self.assertEqual(row['attempted'], 3)
        self.assertEqual(row['seconds_n'], 2)
        self.assertEqual(row['avg_seconds'], 90)          # 180 / 2, а не 180 / 3
        self.assertEqual(row['avg_mm_ss'], '1:30')

    def test_table_shows_the_same_average(self):
        row = ege_stats.mode_rows(self.user)[13]['study']
        table_row = ege_stats.mode_task_table(self.user)['rows'][0]
        self.assertEqual(table_row['study']['avg_mm_ss'], row['avg_mm_ss'])


class WeeklyDynamicsTests(TestCase):
    """
    Динамика разведена по источникам: тренировка, экзамен, готовый вариант.

    Общий столбик прятал бы, чем именно ученик занимался на неделе, а это
    разная работа: разминка, контрольная и полный вариант.
    """

    def setUp(self):
        self.user = get_user_model().objects.create_user('weeks', password='pwd')
        self.quiz = Quiz.objects.create(title='Банк 13', quiz_type='bank',
                                        slug='bank-13', is_public=True)

    def _items(self, mode, correct, total):
        session = PracticeSession.objects.create(
            user=self.user, kind='topic', mode=mode, ege_number=1,
            finished_at=timezone.now(),
        )
        for i in range(total):
            question = Question.objects.create(
                quiz=self.quiz, text=f'{mode} {i}', question_type='text',
                correct_text_answer='1', ege_number=1,
            )
            PracticeItem.objects.create(
                session=session, question=question, order=i, is_correct=i < correct,
                attempts=1, seconds=30, answered_at=timezone.now(),
            )

    def test_bars_split_by_source(self):
        self._items('study', correct=3, total=4)
        self._items('exam', correct=1, total=2)

        week = ege_stats.weekly_dynamics(self.user)[-1]
        bars = {bar['key']: bar for bar in week['bars']}
        self.assertEqual((bars['study']['correct'], bars['study']['attempted']), (3, 4))
        self.assertEqual((bars['exam']['correct'], bars['exam']['attempted']), (1, 2))
        self.assertEqual(bars['variant']['attempted'], 0)
        # Итог по неделе – сумма всех трёх.
        self.assertEqual((week['correct'], week['attempted']), (4, 6))

    def test_heights_share_one_scale(self):
        self._items('study', correct=4, total=4)
        self._items('exam', correct=1, total=2)
        bars = {bar['key']: bar for bar in ege_stats.weekly_dynamics(self.user)[-1]['bars']}
        # Пик – четыре задачи тренировки; экзамен вдвое ниже, а не тоже 100%.
        self.assertEqual(bars['study']['height_pct'], 100)
        self.assertEqual(bars['exam']['height_pct'], 50)

    def test_classroom_and_retry_stay_out(self):
        self._items('study', correct=1, total=1)
        for kind in ('classroom', 'retry'):
            session = PracticeSession.objects.create(
                user=self.user, kind=kind, mode='study', ege_number=1,
            )
            question = Question.objects.create(
                quiz=self.quiz, text=kind, question_type='text',
                correct_text_answer='1', ege_number=1,
            )
            PracticeItem.objects.create(
                session=session, question=question, order=0, is_correct=True,
                attempts=1, seconds=30, answered_at=timezone.now(),
            )
        week = ege_stats.weekly_dynamics(self.user)[-1]
        self.assertEqual(week['attempted'], 1)


class QuestionCheckViewTests(TestCase):
    """Проверка одного текстового ответа: вердикт есть, записи в БД нет."""

    def setUp(self):
        self.user = get_user_model().objects.create_user('checker', password='x')
        self.quiz = Quiz.objects.create(title='Практикум', is_public=True)
        QuizAssignment.objects.create(user=self.user, quiz=self.quiz)
        self.question = Question.objects.create(
            quiz=self.quiz, text='2+2?', question_type='text', correct_text_answer='4',
        )
        self.url = f'/quizzes/question/{self.question.id}/check/'
        self.client.force_login(self.user)

    def _post(self, answer):
        return self.client.post(self.url, json.dumps({'answer': answer}),
                                content_type='application/json')

    def test_verdict_without_saving(self):
        self.assertJSONEqual(self._post(' 4 ').content, {'is_correct': True})
        self.assertJSONEqual(self._post('5').content, {'is_correct': False})
        # Балл ставит только finish_quiz_view – проверка ничего не записывает.
        self.assertFalse(UserResult.objects.filter(user=self.user).exists())

    def test_empty_answer_rejected(self):
        self.assertEqual(self._post('   ').status_code, 400)

    def test_code_question_rejected(self):
        code_q = Question.objects.create(quiz=self.quiz, text='код', question_type='code')
        resp = self.client.post(f'/quizzes/question/{code_q.id}/check/',
                                json.dumps({'answer': 'x'}), content_type='application/json')
        self.assertEqual(resp.status_code, 400)

    def test_foreign_quiz_forbidden(self):
        closed = Quiz.objects.create(title='Чужой', is_public=False)
        q = Question.objects.create(quiz=closed, text='?', question_type='text',
                                    correct_text_answer='4')
        resp = self.client.post(f'/quizzes/question/{q.id}/check/',
                                json.dumps({'answer': '4'}), content_type='application/json')
        self.assertEqual(resp.status_code, 403)


class VariantByNumberTests(TestCase):
    """
    Плашка «По номерам заданий» на вкладке вариантов считает только варианты.

    Тренировка меряет разбор одной задачи с теорией под рукой, вариант – темп
    за 235 минут. Подмешанные тренировочные минуты покрасили бы номер не тем
    цветом, а решённые в тренажёре задачи – завысили бы «решено X из Y».
    """

    def setUp(self):
        self.user = get_user_model().objects.create_user('variant-time', password='pwd')
        self.variant = Quiz.objects.create(title='Вариант 7', quiz_type='exam',
                                           exam_mode='exam', slug='var-7', is_public=True)
        self.q1, self.q2 = [
            Question.objects.create(quiz=self.variant, text=f'в {i}', question_type='text',
                                    correct_text_answer='1', ege_number=1)
            for i in range(2)
        ]
        # Банк того же номера – в плашку он попасть не должен.
        bank = Quiz.objects.create(title='Банк 1', quiz_type='bank', slug='bank-1',
                                   is_public=True)
        bank_q = Question.objects.create(quiz=bank, text='банк', question_type='text',
                                         correct_text_answer='1', ege_number=1)
        session = PracticeSession.objects.create(user=self.user, kind='topic', mode='study',
                                                 ege_number=1, finished_at=timezone.now())
        PracticeItem.objects.create(session=session, question=bank_q, order=0,
                                    is_correct=True, attempts=1, seconds=600,
                                    answered_at=timezone.now())

    def _rows(self):
        return ege_stats.variant_summary(self.user)['by_number']

    def _row(self):
        return next(row for row in self._rows() if row['number'] == 1)

    def test_practice_does_not_leak_into_the_variant_row(self):
        # В тренажёре задача решена, в вариантах ученик к номеру не прикасался –
        # строки быть не должно вовсе, иначе тренировка выглядела бы работой
        # в варианте.
        self.assertEqual(self._rows(), [])

    def test_average_uses_only_measured_solved_tasks(self):
        ExamTaskProgress.objects.create(user=self.user, quiz=self.variant, question=self.q1,
                                        is_solved=True, time_spent_seconds=120)
        ExamTaskProgress.objects.create(user=self.user, quiz=self.variant, question=self.q2,
                                        is_solved=True, time_spent_seconds=0)
        row = self._row()['exam']
        self.assertEqual(row['total'], 2)           # две задачи варианта, банк не в счёт
        self.assertEqual(row['solved'], 2)
        self.assertEqual(row['avg_seconds'], 120)   # 120 / 1, а не 120 / 2
        self.assertEqual(row['avg_mm_ss'], '2:00')
        self.assertEqual(row['color'], 'green')     # цель по заданию 1 – 3 минуты

    def test_modes_keep_their_own_columns(self):
        # Один и тот же номер в тренировочном и экзаменационном варианте –
        # это две колонки одной строки, а не одно среднее: 20 минут разбора с
        # теорией под рукой не должны красить экзаменационный темп.
        practice = Quiz.objects.create(title='Вариант 8', quiz_type='exam',
                                       exam_mode='practice', slug='var-8', is_public=True)
        slow = Question.objects.create(quiz=practice, text='тренировочная',
                                       question_type='text', correct_text_answer='1',
                                       ege_number=1)
        ExamTaskProgress.objects.create(user=self.user, quiz=practice, question=slow,
                                        is_solved=True, time_spent_seconds=1200)
        ExamTaskProgress.objects.create(user=self.user, quiz=self.variant, question=self.q1,
                                        is_solved=True, time_spent_seconds=120)

        row = self._row()
        self.assertEqual(row['exam']['avg_seconds'], 120)
        self.assertEqual(row['exam']['color'], 'green')
        self.assertEqual(row['study']['avg_seconds'], 1200)
        self.assertEqual(row['study']['color'], 'red')

    def test_unsolved_task_still_gets_a_row(self):
        # Неверный ответ – тоже работа в варианте: строка нужна, иначе номер,
        # на котором ученик стабильно ошибается, просто исчезнет из таблицы.
        ExamTaskProgress.objects.create(user=self.user, quiz=self.variant, question=self.q1,
                                        is_solved=False, attempts_to_solve=2,
                                        time_spent_seconds=300)
        row = self._row()['exam']
        self.assertEqual(row['solved'], 0)
        self.assertEqual(row['total'], 2)
        self.assertEqual(row['avg_seconds'], 0)   # среднее – только по решённым
        self.assertEqual(row['color'], '')


class BankPoolViewTests(TestCase):
    """
    Страница банка: учитель читает условие и раскладывает задачи по наборам.

    Проверяем то, что нельзя увидеть глазами: чужого сюда не пускают,
    а связка 19–21 переезжает целиком, даже если тронули одну её задачу.
    """

    def setUp(self):
        User = get_user_model()
        self.teacher = User.objects.create_superuser('teacher', password='x')
        self.student = User.objects.create_user('pupil', password='x')
        self.bank = Quiz.objects.create(title='Банк 17', quiz_type='bank', slug='b-17')
        self.plain = Question.objects.create(
            quiz=self.bank, text='одиночка', question_type='text',
            correct_text_answer='1', ege_number=17,
        )
        self.group = [
            Question.objects.create(
                quiz=self.bank, text=f'связка {number}', question_type='text',
                correct_text_answer='1', ege_number=number,
                group_id='g-1', group_order=order,
            )
            for order, number in enumerate((19, 20, 21))
        ]

    def _post(self, number, data):
        self.client.force_login(self.teacher)
        return self.client.post(f'/ege/task/{number}/bank/', data)

    def test_student_is_not_allowed(self):
        self.client.force_login(self.student)
        self.assertEqual(self.client.get('/ege/task/17/bank/').status_code, 403)

    def test_page_shows_hidden_pools_too(self):
        # Задача в резерве экзамена не выдаётся в тренировке, но учитель
        # должен видеть её здесь – иначе вернуть её обратно неоткуда.
        self.plain.exam_only = True
        self.plain.save(update_fields=['exam_only'])
        self.client.force_login(self.teacher)
        response = self.client.get('/ege/task/17/bank/')
        self.assertContains(response, 'одиночка')

    def test_pool_switch_saves(self):
        self._post(17, {f'pool_{self.plain.id}': 'classroom'})
        self.plain.refresh_from_db()
        self.assertTrue(self.plain.classroom_only)
        self.assertFalse(self.plain.exam_only)

        self._post(17, {f'pool_{self.plain.id}': 'study'})
        self.plain.refresh_from_db()
        self.assertFalse(self.plain.classroom_only)

    def test_group_moves_whole(self):
        # Тронули только 20-е; 19-е и 21-е обязаны уехать за ним, иначе
        # тренировка выдаст тройку без условия игры.
        data = {f'pool_{q.id}': 'study' for q in self.group}
        data[f'pool_{self.group[1].id}'] = 'classroom'
        self._post(19, data)
        for question in self.group:
            question.refresh_from_db()
            self.assertTrue(question.classroom_only, question.ege_number)


class ClassTableTests(TestCase):
    """
    Таблица класса и чужой прогресс: цифры те же, доступ – учительский.

    Главное здесь не вёрстка, а совпадение чисел. Таблица считается пачкой на
    весь класс (class_rows), личная вкладка – по одному ученику (predicted_score,
    mistake_count), и это два разных запроса к базе. Разойдись они – учитель
    увидел бы у ученика один балл в таблице и другой на его же странице.
    """

    def setUp(self):
        self.teacher = get_user_model().objects.create_superuser(
            'teacher', password='pwd')
        self.student = get_user_model().objects.create_user(
            'pupil', password='pwd', last_name='Иванов')
        self.quiz = Quiz.objects.create(title='Банк 17', quiz_type='bank',
                                        slug='bank-17', is_public=True)
        self.questions = [
            Question.objects.create(quiz=self.quiz, text=f'в{i}', question_type='text',
                                    correct_text_answer='1', ege_number=17)
            for i in range(3)
        ]
        EgeTask.objects.create(number=17, title='Задание 17')

    def _answer(self, question, mode, correct):
        session = PracticeSession.objects.create(
            user=self.student, kind='topic', mode=mode, ege_number=17,
            finished_at=timezone.now(),
        )
        PracticeItem.objects.create(
            session=session, question=question, order=0, is_correct=correct,
            attempts=1, seconds=60, answered_at=timezone.now(),
        )

    def _row(self):
        rows = ege_stats.class_rows([self.student])
        return rows[0]

    def test_forecast_matches_the_personal_page(self):
        self._answer(self.questions[0], 'exam', True)
        self._answer(self.questions[1], 'exam', False)
        self.assertEqual(self._row()['score']['test'],
                         ege_stats.predicted_score(self.student)['test'])

    def test_training_does_not_reach_the_forecast(self):
        # Тренировка идёт с открытой теорией – в прогнозе ей места нет.
        self._answer(self.questions[0], 'study', True)
        row = self._row()
        self.assertFalse(row['score']['has_data'])
        # Но в графике активности она видна: это работа, и она была.
        self.assertEqual(row['dynamics'][-1]['attempted'], 1)

    def test_mistakes_page_shows_the_same_tasks(self):
        # Счётчик в таблице ведёт на эту страницу – числа обязаны совпасть.
        self._answer(self.questions[0], 'study', False)
        self._answer(self.questions[1], 'study', False)
        self._answer(self.questions[2], 'study', True)
        self.client.login(username='teacher', password='pwd')
        response = self.client.get(f'/ege/student/{self.student.id}/mistakes/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.context['total'], self._row()['mistakes'])
        self.assertEqual([group['number'] for group in response.context['groups']], [17])

    def test_mistakes_page_is_closed_for_a_student(self):
        self.client.login(username='pupil', password='pwd')
        response = self.client.get(f'/ege/student/{self.student.id}/mistakes/')
        self.assertNotEqual(response.status_code, 200)

    def test_solved_task_is_not_listed_on_the_mistakes_page(self):
        self._answer(self.questions[0], 'study', False)
        self._answer(self.questions[0], 'study', True)
        self.client.login(username='teacher', password='pwd')
        response = self.client.get(f'/ege/student/{self.student.id}/mistakes/')
        self.assertEqual(response.context['total'], 0)

    def test_dynamics_share_one_scale_across_the_class(self):
        # Масштаб общий на класс: у того, кто решал вдвое меньше, и столбик вдвое
        # ниже. Свой масштаб на ученика нарисовал бы обоим одинаковые столбики.
        other = get_user_model().objects.create_user('pupil2', password='pwd')
        for question in self.questions:
            self._answer(question, 'study', True)
        session = PracticeSession.objects.create(
            user=other, kind='topic', mode='study', ege_number=17,
            finished_at=timezone.now(),
        )
        PracticeItem.objects.create(
            session=session, question=self.questions[0], order=0, is_correct=True,
            attempts=1, seconds=60, answered_at=timezone.now(),
        )
        rows = {row['user'].id: row for row in
                ege_stats.class_rows([self.student, other])}
        strong = rows[self.student.id]['dynamics'][-1]['bars'][0]
        weak = rows[other.id]['dynamics'][-1]['bars'][0]
        self.assertEqual(strong['height_pct'], 100)
        self.assertEqual(weak['height_pct'], 33)

    def test_mistakes_match_the_counter_on_the_hub(self):
        self._answer(self.questions[0], 'study', False)
        self._answer(self.questions[1], 'study', True)
        self.assertEqual(self._row()['mistakes'],
                         ege_practice.mistake_count(self.student))

    def test_solved_task_leaves_the_debt(self):
        # Побеждает последняя попытка: вчерашний провал сегодняшним решением закрыт.
        self._answer(self.questions[0], 'study', False)
        self._answer(self.questions[0], 'study', True)
        self.assertEqual(self._row()['mistakes'], 0)

    def test_weak_holds_only_attempted_tasks(self):
        self._answer(self.questions[0], 'study', False)
        weak = self._row()['weak']
        self.assertEqual([item['number'] for item in weak], [17])
        self.assertEqual(weak[0]['accuracy'], 0)

    def test_class_page_is_closed_for_a_student(self):
        self.client.login(username='pupil', password='pwd')
        self.assertNotEqual(self.client.get('/ege/class/').status_code, 200)

    def test_teacher_opens_the_class_page(self):
        self.client.login(username='teacher', password='pwd')
        self.assertEqual(self.client.get('/ege/class/?group=all').status_code, 200)

    def test_class_tab_filters_the_table(self):
        from accounts.models import Profile, StudentGroup
        group = StudentGroup.objects.create(name='9А')
        Profile.objects.update_or_create(user=self.student, defaults={'group': group})
        other = get_user_model().objects.create_user('pupil3', password='pwd')
        self.client.login(username='teacher', password='pwd')

        response = self.client.get(f'/ege/class/?group={group.id}')
        listed = [row['user'].id for row in response.context['rows']]
        self.assertIn(self.student.id, listed)
        self.assertNotIn(other.id, listed)

        # Без класса – своя вкладка: ученик, которого ещё никуда не записали,
        # не должен пропадать из таблицы совсем.
        response = self.client.get('/ege/class/?group=none')
        listed = [row['user'].id for row in response.context['rows']]
        self.assertIn(other.id, listed)
        self.assertNotIn(self.student.id, listed)

    def test_foreign_progress_is_closed_for_a_student(self):
        self.client.login(username='pupil', password='pwd')
        response = self.client.get(f'/ege/?student={self.teacher.id}')
        self.assertEqual(response.status_code, 403)

    def test_teacher_sees_the_student_numbers(self):
        self._answer(self.questions[0], 'study', False)
        self.client.login(username='teacher', password='pwd')
        response = self.client.get(f'/ege/?student={self.student.id}')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.context['student'], self.student)
        self.assertEqual(response.context['overview']['mistakes'],
                         ege_practice.mistake_count(self.student))


class QuestionRenderTests(TestCase):
    """
    Условие задачи выглядит одинаково всюду, где его показывают.

    Два обещания, и оба легко сломать незаметно. Первое: банк учителя рисует
    задачу тем же партиалом, что и сессия ученика, – иначе вычитка банка ловит
    не то, что увидит ученик. Второе: формулы набираются на всех этих страницах,
    а не только на странице варианта, – пока конфиг MathJax был скопирован в
    четыре шаблона, сессии тренировки он просто не достался, и ученик читал
    «\\(F = \\neg x\\)» вместо формулы.
    """

    STORAGES = {
        'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
        'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
    }

    def setUp(self):
        self.teacher = get_user_model().objects.create_superuser('mathteacher', password='pwd')
        self.pupil = get_user_model().objects.create_user('mathpupil', password='pwd')
        self.quiz = Quiz.objects.create(title='Банк 9', quiz_type='bank',
                                        slug='bank-9', is_public=True)
        self.question = Question.objects.create(
            quiz=self.quiz, text=r'Функция \(F = \neg x\) задана таблицей',
            question_type='text', correct_text_answer='1', ege_number=9,
        )
        self.solved_q = Question.objects.create(
            quiz=self.quiz, text='вторая', question_type='text',
            correct_text_answer='1', ege_number=9,
        )
        EgeTask.objects.create(number=9, title='Задание 9')

        # Одна задача решена, вторая провалена: страницам архива и разбора
        # ошибок нужно по строке, иначе они отрисуют пустое состояние.
        session = PracticeSession.objects.create(
            user=self.pupil, kind='topic', mode='study', ege_number=9)
        PracticeItem.objects.create(
            session=session, question=self.solved_q, order=0, is_correct=True,
            attempts=1, answered_at=timezone.now())
        PracticeItem.objects.create(
            session=session, question=self.question, order=1, is_correct=False,
            attempts=1, text_answer='2', answered_at=timezone.now())
        self.session = session

    @override_settings(STORAGES=STORAGES)
    def test_every_page_with_a_condition_loads_mathjax(self):
        self.client.force_login(self.teacher)
        pages = {
            'сессия': f'/ege/practice/{self.session.pk}/',
            'банк': '/ege/task/9/bank/',
            'решённые': '/ege/task/9/solved/',
            'ошибки': f'/ege/student/{self.pupil.id}/mistakes/',
        }
        for name, url in pages.items():
            with self.subTest(page=name):
                html = self.client.get(url).content.decode()
                self.assertIn('tex-chtml.js', html)
                # Конфиг ровно один: две копии на странице переопределяют
                # друг друга, и разделители начинают зависеть от порядка.
                self.assertEqual(html.count('window.MathJax'), 1)

    @override_settings(STORAGES=STORAGES)
    def test_teacher_panel_shows_the_expected_output(self):
        """
        У задачи на код ответ – это ожидаемый вывод теста, и учитель обязан его
        видеть. Проверка нужна именно шаблонная: неизвестный атрибут Django в
        шаблоне не считает ошибкой, он подставляет пустую строку, поэтому опечатка
        в имени поля выглядит как «у задачи нет ответа» и живёт годами.
        """
        from .models import TestCase as TestCaseModel

        code_q = Question.objects.create(
            quiz=self.quiz, text='напечатать ответ', question_type='code', ege_number=9)
        TestCaseModel.objects.create(question=code_q, input_data='', output_data='OUTPUTMARKER')

        session = PracticeSession.objects.create(
            user=self.teacher, kind='topic', mode='study', ege_number=9)
        PracticeItem.objects.create(session=session, question=code_q, order=0)
        mistake = PracticeSession.objects.create(
            user=self.pupil, kind='topic', mode='study', ege_number=9)
        PracticeItem.objects.create(
            session=mistake, question=code_q, order=0, is_correct=False,
            attempts=1, answered_at=timezone.now())

        self.client.force_login(self.teacher)
        pages = {
            'сессия': f'/ege/practice/{session.pk}/',
            'банк': '/ege/task/9/bank/',
            'ошибки': f'/ege/student/{self.pupil.id}/mistakes/',
        }
        for name, url in pages.items():
            with self.subTest(page=name):
                self.assertIn('OUTPUTMARKER', self.client.get(url).content.decode())

    @override_settings(STORAGES=STORAGES)
    def test_pupil_never_sees_the_expected_output(self):
        from .models import TestCase as TestCaseModel

        code_q = Question.objects.create(
            quiz=self.quiz, text='напечатать ответ', question_type='code', ege_number=9)
        TestCaseModel.objects.create(question=code_q, input_data='', output_data='OUTPUTMARKER')
        session = PracticeSession.objects.create(
            user=self.pupil, kind='topic', mode='study', ege_number=9)
        PracticeItem.objects.create(session=session, question=code_q, order=0)

        self.client.force_login(self.pupil)
        html = self.client.get(f'/ege/practice/{session.pk}/').content.decode()
        self.assertNotIn('OUTPUTMARKER', html)

    @override_settings(STORAGES=STORAGES)
    def test_bank_renders_the_condition_exactly_like_the_session(self):
        from django.template.loader import render_to_string

        fragment = render_to_string(
            'quizzes/_ege_question_body.html', {'question': self.question}).strip()
        self.client.force_login(self.teacher)
        for url in (f'/ege/practice/{self.session.pk}/', '/ege/task/9/bank/'):
            with self.subTest(url=url):
                self.assertIn(fragment, self.client.get(url).content.decode())
class QuestionTableRenderTests(SimpleTestCase):
    """
    Пустая ячейка в конце строки – это ячейка, а не конец таблицы.

    В задании 4 кодовое слово одного цвета нарочно пустое – его и ищет
    ученик. rstrip() срезал хвостовой таб, строка уезжала в абзац, и одна
    таблица превращалась в две с текстом посередине.
    """

    def test_trailing_tab_keeps_row_in_table(self):
        text = 'Цвет\tКод\nБелый\t0\nСиний\t\nЧёрный\t10'
        html = render_question_text(text)
        self.assertEqual(html.count('<table'), 1)
        self.assertEqual(html.count('<tr>'), 4)
        self.assertNotIn('<p', html)

    def test_empty_sub_marker_repaired_on_import(self):
        """
        Парсер отдаёт «q0[sub:]» вместо «q[sub:0]» – цифра снаружи, маркер
        пустой. Пустой маркер фильтр не ловит, и в таблице задания 12 ученик
        читал «q0[sub:]». Чиним на импорте, иначе следующий банк принесёт то же.
        """
        text = fix_empty_sub_markers('\ta0[sub:]\ta1[sub:]\nq0[sub:]\tкоманда\tкоманда')
        self.assertNotIn('[sub:]', text)
        html = render_question_text(text)
        self.assertIn('a<sub>0</sub>', html)
        self.assertIn('q<sub>0</sub>', html)

    def test_task2_has_no_row_header_column(self):
        """В задании 2 тёмная только шапка: тёмный левый столбец путал учеников."""
        from types import SimpleNamespace
        text = '\t\t\t\tF\n\t0\t1\t0\t0\n0\t\t\t0\t0'
        def q(n):
            return SimpleNamespace(ege_number=n, images=SimpleNamespace(all=lambda: []))
        task2 = render_question_text(text, q(2))
        self.assertEqual(task2.count('<th '), 5)  # только первая строка
        other = render_question_text(text, q(5))
        self.assertEqual(other.count('<th '), 7)  # + первый столбец двух строк


class TestCaseDedupeTests(TestCase):
    """
    Одинаковый кейс не заводится дважды.

    В заданиях 17 и 26 парсер отдаёт один и тот же ответ двумя кейсами – в
    строку и в столбик, – а раскладку чисел проверка и так не смотрит. Второй
    кейс не проверяет ничего, зато на каждой отправке поднимает ещё один
    контейнер и прогоняет решение по файлу данных заново.
    """

    def _load(self, cases):
        quiz = Quiz.objects.create(title='Банк 17', quiz_type='bank', slug='b17', is_public=True)
        q = Question.objects.create(quiz=quiz, text='условие', question_type='code', ege_number=17)
        _create_test_cases(q, {'test_cases': cases})
        return list(q.test_cases.all())

    def test_same_answer_in_another_layout_is_dropped(self):
        kept = self._load([
            {'input_data': '', 'output_data': '2508 104796'},
            {'input_data': '', 'output_data': '2508\n104796'},
        ])
        self.assertEqual([tc.output_data for tc in kept], ['2508 104796'])

    def test_different_answer_stays(self):
        kept = self._load([
            {'input_data': '', 'output_data': '2508 104796'},
            {'input_data': '', 'output_data': '104796 2508'},
            {'input_data': '5', 'output_data': '2508 104796'},
        ])
        self.assertEqual(len(kept), 3)

    def test_escaped_newline_becomes_real_one(self):
        # Банки 25 и 27: `\n` двумя символами делал задачу нерешаемой.
        kept = self._load([{'input_data': '', 'output_data': '20065 11921\\n11 5'}])
        self.assertEqual(kept[0].output_data, '20065 11921\n11 5')


@override_settings(STORAGES={
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
})
class ResultPageLockTests(TestCase):
    """
    Разбор сессии закрыт, пока сессия идёт.

    Иначе экзамен обходился второй вкладкой: ответить наугад, открыть
    /result/, прочитать верный ответ (страница печатает его у неверных задач)
    и вернуться его вписать – ответы экзамена правятся до самого конца.
    В тренировке та же дыра выдавала бы ответ мимо «Показать ответ».
    """

    def setUp(self):
        self.user = get_user_model().objects.create_user('peeker', password='pwd')
        self.quiz = Quiz.objects.create(title='Банк 26', quiz_type='bank',
                                        slug='bank-26', is_public=True)
        self.question = Question.objects.create(
            quiz=self.quiz, text='2 + 2', question_type='text',
            correct_text_answer='СЕКРЕТ42', ege_number=1,
        )
        self.client.force_login(self.user)

    def _session(self, mode):
        session = PracticeSession.objects.create(
            user=self.user, kind='topic', mode=mode, ege_number=1,
        )
        item = PracticeItem.objects.create(
            session=session, question=self.question, order=0,
        )
        self.client.post(
            f'/ege/practice/{session.pk}/answer/',
            data=json.dumps({'item_id': item.pk, 'answer': 'мимо'}),
            content_type='application/json',
        )
        return session

    def test_running_exam_result_redirects(self):
        session = self._session('exam')
        response = self.client.get(f'/ege/practice/{session.pk}/result/')
        self.assertRedirects(response, f'/ege/practice/{session.pk}/')

    def test_running_study_result_redirects(self):
        session = self._session('study')
        response = self.client.get(f'/ege/practice/{session.pk}/result/')
        self.assertRedirects(response, f'/ege/practice/{session.pk}/')

    def test_finished_session_shows_answer(self):
        session = self._session('exam')
        session.finished_at = timezone.now()
        session.save(update_fields=['finished_at'])
        html = self.client.get(
            f'/ege/practice/{session.pk}/result/'
        ).content.decode()
        self.assertIn('СЕКРЕТ42', html)


class JsJsonEscapeTests(SimpleTestCase):
    """
    Данные страницы уходят в сырой <script>, а пишет их ученик.

    В items_json попадает его ответ, в last_submissions_json – его код.
    json.dumps не трогает «<» и «>», поэтому «</script>» закрывал бы тег,
    и остаток строки становился разметкой на странице, которую открывает
    учитель под своей учётной записью.
    """

    def test_script_tag_cannot_escape(self):
        payload = js_json({'code': '</script><img src=x onerror=alert(1)>'})
        self.assertNotIn('<', payload)
        self.assertNotIn('>', payload)
        self.assertEqual(
            json.loads(payload)['code'],
            '</script><img src=x onerror=alert(1)>',
        )

    def test_plain_text_survives(self):
        self.assertEqual(json.loads(js_json({'a': 'ответ 42'}))['a'], 'ответ 42')


@override_settings(STORAGES={
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
})
class ClassTableGroupFilterTests(TestCase):
    """?group= приходит из адреса – нечисловой мусор не должен ронять страницу."""

    def setUp(self):
        self.teacher = get_user_model().objects.create_superuser(
            'teacher-groups', 'teacher-groups@example.com', 'pwd',
        )
        self.client.force_login(self.teacher)

    def test_garbage_group_falls_back_to_all(self):
        response = self.client.get('/ege/class/?group=; DROP TABLE')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.context['current_group'], 'all')

    def test_group_out_of_stats_is_hidden(self):
        from accounts.models import Profile, StudentGroup
        old = StudentGroup.objects.create(name='Старый', in_stats=False)
        new = StudentGroup.objects.create(name='Новый')
        for name, group in (('old-kid', old), ('new-kid', new)):
            user = get_user_model().objects.create_user(name, f'{name}@example.com', 'pwd')
            Profile.objects.create(user=user, group=group)
        response = self.client.get('/ege/class/?group=all')
        self.assertEqual([g.name for g in response.context['groups']], ['Новый'])
        self.assertEqual([r['user'].username for r in response.context['rows']], ['new-kid'])


class SandboxLimitsTests(SimpleTestCase):
    """Ограничения контейнера с кодом ученика.

    Проверено пробой изнутри контейнера: без cap_drop у кода дефолтный набор
    capabilities и uid 0, без pids_limit форк-бомба выедает таблицу процессов
    сервера, а не контейнера, без RLIMIT_FSIZE цикл записи забивает диск. Всё
    это – одна строка в словаре, которую легко потерять при правке, а увидеть
    пропажу можно только заглянув внутрь работающей песочницы.
    """

    def test_container_limits_are_set(self):
        from .utils import (
            CONTAINER_SECURITY, CONTAINER_WORKDIR, CONTAINER_FSIZE_LIMIT, RUNNER_PY,
        )

        self.assertTrue(CONTAINER_SECURITY['network_disabled'])
        self.assertEqual(CONTAINER_SECURITY['user'], 'nobody')
        self.assertEqual(CONTAINER_SECURITY['cap_drop'], ['ALL'])
        self.assertIn('no-new-privileges', CONTAINER_SECURITY['security_opt'])
        self.assertGreater(CONTAINER_SECURITY['pids_limit'], 0)
        # Песочница уступает CPU сайту – иначе в пик проверок тормозят страницы.
        self.assertLess(CONTAINER_SECURITY['cpu_shares'], 1024)
        # Каталог, созданный ключом working_dir, принадлежит root с правами
        # 755 – nobody не создаст в нём файл. Права 1777 есть только у /tmp.
        self.assertEqual(CONTAINER_WORKDIR, '/tmp')
        # Число в раннер подставляется заменой – шаблон не должен остаться.
        self.assertIn(f'({CONTAINER_FSIZE_LIMIT}, {CONTAINER_FSIZE_LIMIT})', RUNNER_PY)

    def test_cpp_runner_keeps_the_limits(self):
        # Бинарник C++ – отдельный процесс: лимиты ставит раннер, и ребёнок их
        # наследует. restore_signals=False – иначе Python вернёт ребёнку SIGXFSZ
        # и цикл записи убьёт программу молча (проба: exit 153 вместо ошибки).
        from .utils import CONTAINER_FSIZE_LIMIT, CPP_COMPILE_CMD, CPP_STACK_LIMIT, RUNNER_CPP

        self.assertIn(f'({CONTAINER_FSIZE_LIMIT}, {CONTAINER_FSIZE_LIMIT})', RUNNER_CPP)
        self.assertIn('restore_signals=False', RUNNER_CPP)
        # Метрики меряет сама программа: RUSAGE_CHILDREN отдавал пик раннера (~13 МБ).
        self.assertNotIn('RUSAGE_CHILDREN', RUNNER_CPP)
        self.assertIn('metrics.cpp', CPP_COMPILE_CMD)
        self.assertIn(str(CPP_STACK_LIMIT), RUNNER_CPP)
        self.assertNotIn('__', RUNNER_CPP.replace('__CPU_TIME_MS__', '').replace('__MEMORY_KB__', ''))
        self.assertIn('-std=c++17', CPP_COMPILE_CMD)

    def test_cpp_binary_is_executable_in_the_archive(self):
        import tarfile
        from .utils import create_tar_from_files

        with tarfile.open(fileobj=create_tar_from_files({'a.out': b'x', 'stdin.txt': ''})) as tar:
            self.assertEqual(tar.getmember('a.out').mode, 0o755)
            self.assertEqual(tar.getmember('stdin.txt').mode, 0o644)

    def test_python_needs_no_compilation(self):
        from .utils import compile_code

        self.assertEqual(compile_code('print(1)', 'python'), ('print(1)', None))


class SubmissionStopTests(TestCase):
    """«Остановить»: проверка обрывается сразу и считается неверной попыткой."""

    def setUp(self):
        self.user = get_user_model().objects.create_user('stop-student', password='pwd')
        self.quiz = Quiz.objects.create(title='Вариант', quiz_type='exam',
                                        slug='var-stop', is_public=True, exam_mode='practice')
        self.question = Question.objects.create(quiz=self.quiz, text='цикл', question_type='code',
                                                ege_number=17, points=1)
        self.client.force_login(self.user)

    def _sub(self, status):
        return CodeSubmission.objects.create(user=self.user, quiz=self.quiz, question=self.question,
                                             code='while True: pass', status=status)

    def _stop(self, sub):
        from unittest import mock
        with mock.patch('quizzes.views.stop_submission') as kill:
            resp = self.client.post(f'/quizzes/submission/{sub.pk}/stop/')
        sub.refresh_from_db()
        return resp, kill

    def test_queued_submission_closes_at_once_and_the_task_skips_it(self):
        from .tasks import check_code_task
        from .utils import STOPPED_MESSAGE

        sub = self._sub('pending')
        self._stop(sub)
        self.assertEqual((sub.status, sub.is_correct, sub.error_log), ('failed', False, STOPPED_MESSAGE))
        # Воркер взял задачу позже – проверять уже нечего, вердикт не перезаписан.
        self.assertEqual(check_code_task.run(sub.pk)['status'], 'skipped')
        sub.refresh_from_db()
        self.assertEqual(sub.error_log, STOPPED_MESSAGE)

    def test_running_submission_kills_its_containers(self):
        sub = self._sub('running')
        _, kill = self._stop(sub)
        kill.assert_called_once_with(sub.pk)
        self.assertEqual(sub.status, 'running')  # вердикт напишет сама проверка

    def test_finished_submission_is_left_alone(self):
        sub = self._sub('success')
        _, kill = self._stop(sub)
        kill.assert_not_called()
        self.assertEqual(sub.status, 'success')

    def test_foreign_submission_is_404(self):
        sub = self._sub('running')
        self.client.force_login(get_user_model().objects.create_user('other', password='pwd'))
        resp, kill = self._stop(sub)
        self.assertEqual(resp.status_code, 404)
        kill.assert_not_called()


class CodeLanguageTests(TestCase):
    """Язык решения выбирает ученик; по умолчанию – Python."""

    def setUp(self):
        self.user = get_user_model().objects.create_user('cpp-student', password='pwd')
        self.quiz = Quiz.objects.create(title='Вариант C++', quiz_type='exam',
                                        slug='var-cpp', is_public=True, exam_mode='practice')
        self.question = Question.objects.create(
            quiz=self.quiz, text='напишите программу', question_type='code',
            ege_number=17, points=1,
        )
        self.client.force_login(self.user)

    def _submit(self, payload):
        from unittest import mock
        with mock.patch('quizzes.views.check_code_task.delay') as delay:
            delay.return_value.id = 'task'
            self.client.post(
                f'/quizzes/{self.quiz.pk}/question/{self.question.pk}/submit/',
                data=json.dumps(payload), content_type='application/json',
            )
        return CodeSubmission.objects.get(question=self.question)

    def test_submission_keeps_the_chosen_language(self):
        self.assertEqual(self._submit({'code': 'int main(){}', 'language': 'cpp'}).language, 'cpp')

    def test_language_defaults_to_python(self):
        self.assertEqual(self._submit({'code': 'print(1)'}).language, 'python')

    def test_unknown_language_falls_back_to_python(self):
        # Значение приходит от клиента: всё, что не C++, проверяется как Python.
        self.assertEqual(self._submit({'code': 'x', 'language': 'rust'}).language, 'python')

    def test_finish_creates_submission_in_the_chosen_language(self):
        # Экзамен: снимок кода делается при завершении, рядом с ответом из
        # поля, и язык должен приехать вместе с кодом.
        from unittest import mock
        with mock.patch('quizzes.tasks.check_code_task.delay') as delay:
            delay.return_value.id = 'task'
            self.client.post(
                f'/ege/{self.quiz.pk}/finish/',
                data=json.dumps({
                    'answers': {str(self.question.pk): '42'},
                    'codes': {str(self.question.pk): 'int main(){}'},
                    'languages': {str(self.question.pk): 'cpp'},
                }),
                content_type='application/json',
            )
        sub = CodeSubmission.objects.get(question=self.question)
        self.assertEqual((sub.language, sub.answer), ('cpp', '42'))

    def test_last_submission_reports_its_language(self):
        # Редактор открывается в языке последней отправки – иначе код C++
        # подсветился бы как Python и ушёл бы на проверку как Python.
        CodeSubmission.objects.create(user=self.user, quiz=self.quiz, question=self.question,
                                      code='int main(){}', language='cpp', status='failed')
        response = self.client.get(f'/ege/{self.quiz.pk}/')
        self.assertIn('"language": "cpp"', response.context['last_submissions_json'])


class QuestionFileDownloadTests(TestCase):
    """Запись о файле переживает сам файл: seed-команды учебника сносят старый
    файл из хранилища, чтобы имя не разъехалось с условием задачи."""

    def test_missing_file_gives_404(self):
        user = get_user_model().objects.create_user('file-student', 'f@example.com', 'pwd')
        self.client.force_login(user)
        quiz = Quiz.objects.create(title='Практикум', slug='praktikum-files')
        question = Question.objects.create(
            quiz=quiz, question_type='code', text='Прочитайте файл',
        )
        ghost = QuestionFile.objects.create(
            question=question, file='question_files/ghost-never-written.txt',
        )
        response = self.client.get(f'/quizzes/question-file/{ghost.id}/download/')
        self.assertEqual(response.status_code, 404)


class TaskStudentsTests(TestCase):
    """
    Таблица задания и разбор ответов ученика глазами учителя.

    Счётчики таблицы считаются пачкой на класс (task_student_rows), карточка
    ученика – по одному (task_stats), разбор – своим циклом по
    PracticeItem. Три подсчёта одного и того же обязаны совпасть.
    """

    def setUp(self):
        self.teacher = get_user_model().objects.create_superuser('teacher', password='pwd')
        self.student = get_user_model().objects.create_user(
            'pupil', password='pwd', last_name='Иванов')
        self.quiz = Quiz.objects.create(title='Банк 17', quiz_type='bank',
                                        slug='bank-17', is_public=True)
        self.questions = [
            Question.objects.create(quiz=self.quiz, text=f'в{i}', question_type='text',
                                    correct_text_answer='1', ege_number=17)
            for i in range(3)
        ]
        EgeTask.objects.create(number=17, title='Задание 17')

    def _answer(self, question, correct, mode='study', kind='topic', attempts=1, answer='5'):
        session = PracticeSession.objects.create(
            user=self.student, kind=kind, mode=mode, ege_number=17,
            finished_at=timezone.now(),
        )
        return PracticeItem.objects.create(
            session=session, question=question, order=0, is_correct=correct,
            attempts=attempts, text_answer=answer, answered_at=timezone.now(),
        )

    def _row(self):
        return ege_stats.task_student_rows([self.student], [17])[0]

    def test_closed_for_a_student(self):
        self.client.login(username='pupil', password='pwd')
        self.assertEqual(self.client.get('/ege/task/17/students/').status_code, 403)
        self.assertEqual(
            self.client.get(f'/ege/task/17/students/{self.student.id}/').status_code, 403)

    def test_row_matches_the_student_card(self):
        self._answer(self.questions[0], True, attempts=3)
        self._answer(self.questions[1], True)
        self._answer(self.questions[2], False)
        row = self._row()
        part = row['parts'][0]
        card = {s['number']: s for s in ege_stats.task_stats(self.student)}[17]
        self.assertEqual((part['solved'], part['first_try'], part['bank_size']),
                         (card['solved'], card['first_try'], card['bank_size']))
        self.assertEqual(row['mistakes'], ege_practice.mistake_count(self.student))

    def test_last_exam_matches_the_card(self):
        self._answer(self.questions[0], True, mode='exam')
        exam = self._row()['exam']
        last = ege_stats.mode_rows(self.student)[17]['exam']['last']
        self.assertEqual((exam['correct'], exam['total']), (last['correct'], last['total']))

    def test_errors_page_matches_the_counter(self):
        self._answer(self.questions[0], False)
        self._answer(self.questions[1], False)
        self._answer(self.questions[1], True)
        self._answer(self.questions[2], True)
        self.client.login(username='teacher', password='pwd')
        url = f'/ege/task/17/students/{self.student.id}/'
        response = self.client.get(url + '?errors=1')
        self.assertEqual(len(response.context['entries']), self._row()['mistakes'])
        self.assertEqual(len(self.client.get(url).context['entries']), 3)

    def test_failed_retry_does_not_reopen_a_solved_task(self):
        # Неудачное переписывание решённую задачу решённой и оставляет.
        self._answer(self.questions[0], True)
        self._answer(self.questions[0], False, kind='retry')
        self.client.login(username='teacher', password='pwd')
        response = self.client.get(f'/ege/task/17/students/{self.student.id}/?errors=1')
        self.assertEqual(response.context['entries'], [])
        self.assertEqual(self._row()['mistakes'], 0)

    def test_answers_and_all_code_submissions_are_shown(self):
        self._answer(self.questions[0], False, answer='42')
        code_q = Question.objects.create(quiz=self.quiz, text='код', question_type='code',
                                         ege_number=17)
        for code in ('print(1)', 'print(2)'):
            CodeSubmission.objects.create(user=self.student, question=code_q, quiz=self.quiz,
                                          code=code, status='failed', is_correct=False)
        self._answer(code_q, False, answer='')
        self.client.login(username='teacher', password='pwd')
        response = self.client.get(f'/ege/task/17/students/{self.student.id}/')
        self.assertContains(response, '42')
        self.assertContains(response, 'print(1)')
        self.assertContains(response, 'print(2)')

    def test_classroom_work_is_hidden(self):
        self._answer(self.questions[0], False, kind='classroom')
        self.client.login(username='teacher', password='pwd')
        response = self.client.get(f'/ege/task/17/students/{self.student.id}/')
        self.assertEqual(response.context['total'], 0)

    def _timed(self, seconds, mode='study', correct=True):
        item = self._answer(self.questions[0], correct, mode=mode)
        PracticeItem.objects.filter(pk=item.pk).update(seconds=seconds)

    def test_average_time_matches_mode_rows(self):
        # Ноль – время не засечено, в среднее не идёт, как у ученика.
        for seconds, mode in ((60, 'study'), (180, 'study'), (0, 'study'), (300, 'exam')):
            self._timed(seconds, mode)
        part = self._row()['parts'][0]
        modes = ege_stats.mode_rows(self.student)[17]
        self.assertEqual(part['study_time']['mm_ss'], modes['study']['avg_mm_ss'])
        self.assertEqual(part['exam_time']['mm_ss'], modes['exam']['avg_mm_ss'])
        self.assertEqual(part['study_time']['mm_ss'], '2:00')

    def test_detail_shows_total_time_per_task(self):
        self._timed(90, correct=False)
        self._timed(45, correct=False)
        self.client.login(username='teacher', password='pwd')
        response = self.client.get(f'/ege/task/17/students/{self.student.id}/')
        self.assertEqual(response.context['entries'][0]['mm_ss'], '2:15')
        self.assertContains(response, '1:30')

    def test_linked_task_is_split_by_number(self):
        # Связка: по строке на номер, как карточки на странице задания, и цвет
        # времени – по нормативу своего номера (19 – 5 мин, 21 – 10 мин).
        numbers = (19, 20, 21)
        for n in numbers:
            EgeTask.objects.create(number=n, title=f'Задание {n}')
        trio = [Question.objects.create(quiz=self.quiz, text=f'{n}', question_type='code',
                                        ege_number=n, group_id='g1', group_order=i)
                for i, n in enumerate(numbers)]
        self._answer(trio[0], True)
        item = self._answer(trio[2], False)
        PracticeItem.objects.filter(pk=item.pk).update(seconds=9 * 60)
        parts = ege_stats.task_student_rows([self.student], list(numbers))[0]['parts']
        card = {s['number']: s for s in ege_stats.task_stats(self.student)}
        self.assertEqual([p['number'] for p in parts], [19, 20, 21])
        self.assertEqual([p['solved'] for p in parts], [card[n]['solved'] for n in numbers])
        self.assertEqual([p['mistakes'] for p in parts], [0, 0, 1])
        self.assertEqual(parts[2]['study_time']['color'], 'green')

    def test_table_lists_the_student(self):
        self.client.login(username='teacher', password='pwd')
        response = self.client.get('/ege/task/17/students/?group=all')
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, f'/ege/task/17/students/{self.student.id}/')


class SolutionGalleryTests(TestCase):
    """
    «Решения других»: доступ только решившим, имя – по выбору автора.

    Проверяется HTML целиком, а не контекст: имя анонима не должно попасть в
    страницу ни текстом, ни атрибутом, ни инициалом аватара.
    """

    NAME = 'Секретов'

    def setUp(self):
        from accounts.models import Profile, StudentGroup

        User = get_user_model()
        self.group_a = StudentGroup.objects.create(name='10А')
        self.group_b = StudentGroup.objects.create(name='10Б')

        def make(username, group=None, **extra):
            user = User.objects.create_user(username, password='pwd', **extra)
            Profile.objects.create(user=user, group=group)
            return user

        self.author = make('author', self.group_a, last_name=self.NAME, first_name='Автор')
        self.classmate = make('classmate', self.group_a)
        self.stranger = make('stranger', self.group_b)
        self.teacher = User.objects.create_superuser('teacher', password='pwd')

        self.quiz = Quiz.objects.create(title='Банк 5', quiz_type='bank', slug='bank-5', is_public=True)
        self.question = Question.objects.create(
            quiz=self.quiz, text='напишите программу', question_type='code', ege_number=5,
        )
        self._solve(self.author, code='print("AUTHOR_CODE")')
        self.url = f'/quizzes/question/{self.question.pk}/solutions/'

    def _solve(self, user, question=None, code='print(1)'):
        return CodeSubmission.objects.create(
            user=user, quiz=self.quiz, question=question or self.question,
            code=code, status='success', is_correct=True, cpu_time_ms=12.0, memory_kb=900,
        )

    def _page(self, viewer):
        self.client.force_login(viewer)
        return self.client.get(self.url).content.decode()

    def _set_visibility(self, value):
        self.author.profile.solution_name_visibility = value
        self.author.profile.save()

    # --- доступ ---

    def test_locked_until_solved(self):
        html = self._page(self.stranger)
        self.assertNotIn('AUTHOR_CODE', html)
        self.assertIn('Решите задачу, чтобы увидеть решения других', html)

    def test_gave_up_and_partial_do_not_open(self):
        session = PracticeSession.objects.create(user=self.stranger, kind='topic', mode='study', ege_number=5)
        PracticeItem.objects.create(session=session, question=self.question, is_correct=False, gave_up=True)
        CodeSubmission.objects.create(user=self.stranger, quiz=self.quiz, question=self.question,
                                      code='x', status='failed', is_correct=False, score=1)
        self.assertNotIn('AUTHOR_CODE', self._page(self.stranger))

    def test_exam_opens_only_after_finish(self):
        session = PracticeSession.objects.create(user=self.stranger, kind='topic', mode='exam', ege_number=5)
        PracticeItem.objects.create(session=session, question=self.question, is_correct=True)
        self.assertNotIn('AUTHOR_CODE', self._page(self.stranger))
        session.finished_at = timezone.now()
        session.save(update_fields=['finished_at'])
        self.assertIn('AUTHOR_CODE', self._page(self.stranger))

    # --- имя ---

    def test_anonymous_by_default(self):
        self._solve(self.classmate)
        html = self._page(self.classmate)
        self.assertIn('AUTHOR_CODE', html)
        self.assertNotIn(self.NAME, html)
        self.assertIn('Ученик №', html)

    def test_class_only(self):
        self._set_visibility('class')
        self._solve(self.classmate)
        self._solve(self.stranger)
        self.assertIn(self.NAME, self._page(self.classmate))
        self.assertNotIn(self.NAME, self._page(self.stranger))

    def test_everyone(self):
        self._set_visibility('all')
        self._solve(self.stranger)
        self.assertIn(self.NAME, self._page(self.stranger))

    def test_per_solution_override_beats_profile(self):
        from .models import SharedSolution

        self._set_visibility('all')
        SharedSolution.objects.create(user=self.author, question=self.question, name_visibility='anon')
        self._solve(self.stranger)
        self.assertNotIn(self.NAME, self._page(self.stranger))

    def test_teacher_sees_name_always(self):
        self.assertIn(self.NAME, self._page(self.teacher))

    def test_pseudonym_per_question(self):
        from . import solutions

        with self.settings(SECRET_KEY='fixed-for-test'):
            one = solutions.pseudonyms('q1', [5, 7])
            self.assertEqual(one[5], solutions.pseudonyms('q1', [5])[5])
            self.assertNotEqual(one[5], solutions.pseudonyms('q2', [5])[5])

    # --- учитель, лайки, разбор ---

    def test_teacher_hides_solution(self):
        from .models import SharedSolution

        self._solve(self.classmate)
        self._page(self.classmate)  # галерея создаёт записи
        solution = SharedSolution.objects.get(user=self.author, question=self.question)
        self.client.force_login(self.teacher)
        self.client.post(f'/quizzes/solution/{solution.pk}/moderate/', {'field': 'hidden'})
        self.assertNotIn('AUTHOR_CODE', self._page(self.classmate))
        self.assertIn('AUTHOR_CODE', self._page(self.teacher))
        self.assertIn('AUTHOR_CODE', self._page(self.author))  # своё видно, с пометкой

    def test_student_cannot_moderate(self):
        from .models import SharedSolution

        solution = SharedSolution.objects.create(user=self.author, question=self.question)
        self.client.force_login(self.classmate)
        self.client.post(f'/quizzes/solution/{solution.pk}/moderate/', {'field': 'hidden'})
        solution.refresh_from_db()
        self.assertFalse(solution.hidden)

    def test_like_rules(self):
        from .models import SharedSolution

        solution = SharedSolution.objects.create(user=self.author, question=self.question)
        like = f'/quizzes/solution/{solution.pk}/like/'

        self.client.force_login(self.stranger)  # не решал
        self.assertEqual(self.client.post(like).status_code, 403)
        self.client.force_login(self.author)  # своё
        self.assertEqual(self.client.post(like).status_code, 403)

        self._solve(self.classmate)
        self.client.force_login(self.classmate)
        self.assertEqual(self.client.post(like).json(), {'liked': True, 'like_count': 1})
        self.assertEqual(self.client.post(like).json(), {'liked': False, 'like_count': 0})

    def test_text_task_shows_notes_only(self):
        text = Question.objects.create(quiz=self.quiz, text='2+2', question_type='text',
                                       correct_text_answer='4', ege_number=1)
        for user in (self.author, self.classmate):
            session = PracticeSession.objects.create(user=user, kind='topic', mode='study', ege_number=1)
            PracticeItem.objects.create(session=session, question=text, is_correct=True)
        self.client.force_login(self.author)
        self.client.post(f'/quizzes/question/{text.pk}/solutions/mine/', {'comment': 'РАЗБОР_АВТОРА'})
        from .models import SharedSolution  # разбор публикуется после учителя
        self.client.force_login(self.teacher)
        self.client.post(f'/quizzes/solution/{SharedSolution.objects.get(question=text).pk}/review/',
                         {'action': 'approve', 'comment': 'РАЗБОР_АВТОРА'})

        self.client.force_login(self.classmate)
        html = self.client.get(f'/quizzes/question/{text.pk}/solutions/').content.decode()
        self.assertIn('РАЗБОР_АВТОРА', html)
        self.assertNotIn(self.NAME, html)

    def test_unsolved_cannot_attach(self):
        from .models import SharedSolution

        self.client.force_login(self.stranger)
        self.client.post(f'/quizzes/question/{self.question.pk}/solutions/mine/', {'comment': 'спам'})
        self.assertFalse(SharedSolution.objects.filter(user=self.stranger).exists())

    def test_old_solution_url_redirects_without_author(self):
        variant = Quiz.objects.create(title='Вариант', quiz_type='exam', slug='v-1', is_public=True)
        question = Question.objects.create(quiz=variant, text='x', question_type='code', ege_number=5)
        self.client.force_login(self.classmate)
        response = self.client.get(f'/ege/{variant.pk}/task/5/solution/{self.author.pk}/')
        self.assertRedirects(response, f'/quizzes/question/{question.pk}/solutions/',
                             fetch_redirect_response=False)

    # --- таблица результатов варианта ---

    def test_variant_results_table_respects_choice(self):
        variant = Quiz.objects.create(title='Вариант', quiz_type='exam', slug='v-2', is_public=True)
        question = Question.objects.create(quiz=variant, text='x', question_type='text',
                                           correct_text_answer='1', ege_number=1)
        for user in (self.author, self.classmate):
            result = UserResult.objects.create(user=user, quiz=variant, score=1)
            result.answers.create(question=question, text_answer='1', is_correct=True)

        self.client.force_login(self.stranger)
        html = self.client.get(f'/ege/{variant.pk}/results/').content.decode()
        self.assertNotIn(self.NAME, html)
        self.assertNotIn(f'"{self.author.pk}"', html)
        self.assertIn('Участник №', html)

        self._set_visibility('all')
        self.assertIn(self.NAME, self.client.get(f'/ege/{variant.pk}/results/').content.decode())

    def test_condition_rendered_like_for_the_solver(self):
        """Практикум учебника – Markdown (как в quiz_detail), ЕГЭ – партиал сессии."""
        practicum = Quiz.objects.create(title='Практикум', is_self_check=True)
        question = Question.objects.create(
            quiz=practicum, question_type='code',
            text='Задача 1. Приветствие\n**Ввод:** имя.\n\n```text\nАня\n```',
        )
        self._solve(self.classmate, question=question)
        self.client.force_login(self.classmate)
        html = self.client.get(f'/quizzes/question/{question.pk}/solutions/').content.decode()
        self.assertIn('<strong>Ввод:</strong>', html)
        self.assertNotIn('```', html)
        self.assertNotIn('<details class="bg-white', html)  # условие не сворачивается

        self._solve(self.classmate)
        html = self._page(self.classmate)
        self.assertIn(str(render_question_text(self.question.get_body(), self.question)), html)

    def test_language_filter(self):
        CodeSubmission.objects.create(user=self.author, quiz=self.quiz, question=self.question,
                                      code='CPP_ONLY_MARK', language='cpp', status='success', is_correct=True)
        self._solve(self.classmate, code='print("MATE_PY")')
        self._solve(self.stranger)
        self.client.force_login(self.stranger)  # своя карточка – в превью, смотрим чужие

        html = self.client.get(self.url + '?lang=cpp&sort=cpu').content.decode()
        self.assertIn('CPP_ONLY_MARK', html)
        self.assertNotIn('AUTHOR_CODE', html)   # Python-версия того же автора скрыта
        self.assertNotIn('MATE_PY', html)       # у одноклассника C++ нет – карточки нет
        self.assertIn('?sort=cpu&amp;lang=python', html)  # фильтр языка сохраняет сортировку

        html = self.client.get(self.url).content.decode()
        self.assertIn('CPP_ONLY_MARK', html)
        self.assertIn('MATE_PY', html)

    def test_own_card_in_preview_and_in_list(self):
        self._solve(self.classmate)
        html = self._page(self.author)
        self.assertIn('Моё решение', html)
        self.assertIn('Решения других учеников', html)
        self.assertIn('1 решение', html)  # одноклассник; своё в счёт не идёт
        self.assertEqual(html.count('AUTHOR_CODE'), 2)  # в превью формы и в общем списке
        data = json.loads(re.search(r'id="preview-data">(.*?)</script>', html).group(1))
        self.assertTrue(data['pseudo'].startswith('Ученик №'))
        self.assertEqual(data['real'], f'{self.NAME} Автор')

    def test_no_metrika_on_gallery(self):
        self._solve(self.classmate)
        with self.settings(YANDEX_METRIKA_ID='12345'):
            self.assertNotIn('mc.yandex.ru', self._page(self.classmate))

    # Профиль рисует картинки пасхалок, а манифеста collectstatic в тестах нет.
    @override_settings(STORAGES={
        'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
        'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
    })
    def test_profile_switch(self):
        from accounts.models import Profile

        self.client.force_login(self.author)
        options = self.client.get('/accounts/profile/').context['name_visibility_options']
        self.assertEqual([o[0] for o in options], [v for v, _ in Profile.NAME_VISIBILITY_CHOICES])
        self.client.post('/accounts/profile/', {'solution_name_visibility': 'class'})
        self.author.profile.refresh_from_db()
        self.assertEqual(self.author.profile.solution_name_visibility, 'class')


class SolutionMigrationTests(TransactionTestCase):
    """
    Перенос лайков и вложений вариантов на SharedSolution (0049–0051).

    Миграция необратима – старые таблицы удаляются, – поэтому проверяется на
    данных: дубль лайка схлопывается, лайк себе пропадает, файл и комментарий
    доезжают до записи (автор, задача).
    """

    def test_likes_and_attachments_move(self):
        from django.db import connection
        from django.db.migrations.executor import MigrationExecutor

        executor = MigrationExecutor(connection)
        executor.migrate([('quizzes', '0049_sharedsolution')])
        old = executor.loader.project_state([('quizzes', '0049_sharedsolution')]).apps
        User = old.get_model('auth', 'User')
        Quiz_ = old.get_model('quizzes', 'Quiz')
        Question_ = old.get_model('quizzes', 'Question')
        Result = old.get_model('quizzes', 'UserResult')
        Answer = old.get_model('quizzes', 'UserAnswer')
        Like = old.get_model('quizzes', 'SolutionLike')
        Attachment = old.get_model('quizzes', 'SolutionAttachment')

        author = User.objects.create(username='author')
        fan = User.objects.create(username='fan')
        quiz = Quiz_.objects.create(title='В', quiz_type='exam', slug='v')
        question = Question_.objects.create(quiz=quiz, text='x', question_type='code', ege_number=5)
        result = Result.objects.create(user=author, quiz=quiz, score=1)
        first = Answer.objects.create(user_result=result, question=question, is_correct=True)
        second = Answer.objects.create(user_result=result, question=question, is_correct=True)
        Like.objects.create(user=fan, answer=first)
        Like.objects.create(user=fan, answer=second)   # дубль – тот же автор и задача
        Like.objects.create(user=author, answer=first)  # себе
        Attachment.objects.create(user=author, quiz=quiz, question=question,
                                  comment='разбор', file='ege/v/solutions/u1/table.xlsx')

        executor = MigrationExecutor(connection)
        executor.loader.build_graph()
        executor.migrate(executor.loader.graph.leaf_nodes())

        from .models import SharedSolution, SolutionLike

        shared = SharedSolution.objects.get(user_id=author.pk, question_id=question.pk)
        self.assertEqual(shared.comment, 'разбор')
        self.assertEqual(shared.file.name, 'ege/v/solutions/u1/table.xlsx')
        self.assertEqual(list(SolutionLike.objects.values_list('user_id', 'solution_id')),
                         [(fan.pk, shared.pk)])


class SolutionModerationTests(TestCase):
    """
    Разбор в «Решениях других» публикуется только после учителя.

    Пока правка на проверке, остальные видят прежнюю одобренную версию; первый
    разбор не видит никто, кроме автора и учителя. Проверяется HTML страницы
    одноклассника целиком – текст, картинка и ссылка на файл.
    """

    GIF = (b'GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff!\xf9\x04\x01\x00\x00\x00\x00,'
           b'\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;')

    def setUp(self):
        import tempfile
        from accounts.models import Profile, StudentGroup

        self.media = tempfile.mkdtemp()
        self.override = override_settings(MEDIA_ROOT=self.media)
        self.override.enable()

        User = get_user_model()
        group = StudentGroup.objects.create(name='10А')
        self.author = User.objects.create_user('author', password='pwd')
        self.mate = User.objects.create_user('mate', password='pwd')
        for user in (self.author, self.mate):
            Profile.objects.create(user=user, group=group)
        self.teacher = User.objects.create_superuser('teacher', password='pwd')

        quiz = Quiz.objects.create(title='Банк', quiz_type='bank', slug='bank-m', is_public=True)
        self.question = Question.objects.create(quiz=quiz, text='2+2', question_type='text',
                                                correct_text_answer='4', ege_number=1)
        for user in (self.author, self.mate):
            session = PracticeSession.objects.create(user=user, kind='topic', mode='study', ege_number=1)
            PracticeItem.objects.create(session=session, question=self.question, is_correct=True)
        self.gallery = f'/quizzes/question/{self.question.pk}/solutions/'
        self.mine = f'/quizzes/question/{self.question.pk}/solutions/mine/'

    def tearDown(self):
        import shutil
        self.override.disable()
        shutil.rmtree(self.media, ignore_errors=True)

    def _send(self, **data):
        self.client.force_login(self.author)
        return self.client.post(self.mine, data)

    def _mate_sees(self):
        self.client.force_login(self.mate)
        return self.client.get(self.gallery).content.decode()

    def _solution(self):
        from .models import SharedSolution
        return SharedSolution.objects.get(user=self.author, question=self.question)

    def _decide(self, action, **data):
        self.client.force_login(self.teacher)
        return self.client.post(f'/quizzes/solution/{self._solution().pk}/review/', {'action': action, **data})

    def test_first_notes_hidden_until_approved(self):
        from django.core.files.uploadedfile import SimpleUploadedFile

        self._send(comment='ЧЕРНОВИК_1', image=SimpleUploadedFile('draft.gif', self.GIF, 'image/gif'))
        self.assertEqual(self._solution().review_status, 'pending')
        html = self._mate_sees()
        self.assertNotIn('ЧЕРНОВИК_1', html)
        self.assertNotIn('draft', html)

        self._decide('approve', comment='ЧЕРНОВИК_1')
        html = self._mate_sees()
        self.assertIn('ЧЕРНОВИК_1', html)
        self.assertIn('draft', html)  # картинка опубликована
        self.assertEqual(self._solution().review_status, 'approved')

    def test_pending_edit_keeps_approved_version(self):
        self._send(comment='ОДОБРЕНО')
        self._decide('approve', comment='ОДОБРЕНО')
        self._send(comment='НОВАЯ_ПРАВКА')
        html = self._mate_sees()
        self.assertIn('ОДОБРЕНО', html)
        self.assertNotIn('НОВАЯ_ПРАВКА', html)

    def test_reject_keeps_text_for_author_and_deletes_files(self):
        import os
        from django.core.files.uploadedfile import SimpleUploadedFile

        self._send(comment='ГРУБОСТЬ', image=SimpleUploadedFile('bad.gif', self.GIF, 'image/gif'))
        path = self._solution().draft_image.path
        self._decide('reject', note='Без грубостей')
        solution = self._solution()
        self.assertEqual(solution.review_status, 'rejected')
        self.assertFalse(os.path.exists(path))
        self.assertNotIn('ГРУБОСТЬ', self._mate_sees())

        self.client.force_login(self.author)
        html = self.client.get(self.gallery).content.decode()
        self.assertIn('Без грубостей', html)
        self.assertIn('ГРУБОСТЬ', html)  # текст остался в форме – поправить и отправить снова

    def test_teacher_edit_is_published_and_marked(self):
        self._send(comment='черновик с ошибкой')
        self._decide('approve', comment='ИСПРАВЛЕНО_УЧИТЕЛЕМ', note='поправил формулировку')
        self.assertEqual(self._solution().review_status, 'edited')
        self.assertIn('ИСПРАВЛЕНО_УЧИТЕЛЕМ', self._mate_sees())
        self.client.force_login(self.author)
        self.assertIn('поправил формулировку', self.client.get(self.gallery).content.decode())
        self.assertNotIn('поправил формулировку', self._mate_sees())  # слово учителя – только автору

    def test_removal_and_name_choice_skip_review(self):
        self._send(comment='ОДОБРЕНО')
        self._decide('approve', comment='ОДОБРЕНО')
        self._send(comment='', name_visibility='all')
        solution = self._solution()
        self.assertEqual(solution.review_status, 'approved')
        self.assertEqual(solution.name_visibility, 'all')
        self.assertNotIn('ОДОБРЕНО', self._mate_sees())

    def test_author_is_notified(self):
        from accounts.models import Notification

        self._send(comment='первый')
        self._decide('reject', note='Без спойлеров')
        self._send(comment='второй')
        self._decide('approve', comment='второй исправленный')
        texts = list(Notification.objects.filter(user=self.author).order_by('pk').values_list('text', flat=True))
        self.assertEqual(len(texts), 2)
        self.assertIn('отклонил', texts[0])
        self.assertIn('Без спойлеров', texts[0])
        self.assertIn('с правками', texts[1])
        statuses = list(Notification.objects.filter(user=self.author).order_by('pk').values_list('status', flat=True))
        self.assertEqual(statuses, ['rejected', 'accepted'])  # красная, потом зелёная плашка
        self.assertFalse(Notification.objects.filter(user=self.mate).exists())

        self.client.force_login(self.teacher)
        page = self.client.get(self.gallery)
        self.assertNotIn('UNREAD_NOTIFICATIONS', page.context)  # у учителя колокольчика нет

    def test_queue_and_badge_are_teacher_only(self):
        self._send(comment='НА_ПРОВЕРКУ')
        self.client.force_login(self.mate)
        response = self.client.get('/quizzes/solutions/review/')
        self.assertNotEqual(response.status_code, 200)
        self.assertNotIn('PENDING_NOTES', response.context or {})
        self._decide_as(self.mate)  # ученик не может принять – статус не меняется

        self.client.force_login(self.teacher)
        response = self.client.get('/quizzes/solutions/review/')
        self.assertContains(response, 'НА_ПРОВЕРКУ')
        self.assertEqual(response.context['PENDING_NOTES'], 1)

    def _decide_as(self, user):
        self.client.force_login(user)
        self.client.post(f'/quizzes/solution/{self._solution().pk}/review/', {'action': 'approve'})
        self.assertEqual(self._solution().review_status, 'pending')


class SimilarityTests(TestCase):
    """
    «Похожие решения»: что считается копией, что каноном, кому видна страница.

    Код решений – настоящие школьные задачи: имена переменных и оформление
    меняются, идея нет.
    """

    ORIGINAL = (
        'n = int(input())\n'
        'total = 0\n'
        'for a in range(1, n + 1):\n'
        '    for b in range(a, n + 1):\n'
        '        if (a * b) % 7 == 0 and a != b:\n'
        '            total += a + b\n'
        'print(total)\n'
    )
    RENAMED = (
        '# моё решение\n'
        'N=int(input())\n'
        's=0\n'
        'for x in range(1,N+1):\n'
        '    for y in range(x,N+1):\n'
        '        if (x*y)%7==0 and x!=y:\n'
        '            s+=x+y\n'
        'print(s)\n'
    )
    OTHER = (
        'from itertools import combinations\n'
        'n = int(input())\n'
        'pairs = [p for p in combinations(range(1, n + 1), 2) if p[0] * p[1] % 7 == 0]\n'
        'print(sum(map(sum, pairs)))\n'
    )

    def setUp(self):
        from accounts.models import Profile, StudentGroup

        User = get_user_model()
        self.group = StudentGroup.objects.create(name='10А')
        self.users = []
        for i in range(8):
            user = User.objects.create_user(f's{i}', password='pwd', last_name=f'Ученик{i}')
            Profile.objects.create(user=user, group=self.group)
            self.users.append(user)
        self.teacher = User.objects.create_superuser('teacher', password='pwd')
        self.quiz = Quiz.objects.create(title='Банк 5', quiz_type='bank', slug='bank-5', is_public=True)
        self.question = Question.objects.create(
            quiz=self.quiz, text='задача', question_type='code', ege_number=5, external_id='kp-1')

    def _solve(self, user, code, minutes_ago=0):
        sub = CodeSubmission.objects.create(
            user=user, quiz=self.quiz, question=self.question, code=code, status='success', is_correct=True)
        CodeSubmission.objects.filter(pk=sub.pk).update(
            created_at=timezone.now() - timedelta(minutes=minutes_ago))
        return sub

    def _score(self, a, b, language='python'):
        from .similarity import grams, similarity, tokens
        return similarity(set(grams(tokens(a, language))), set(grams(tokens(b, language))))

    def test_renaming_and_formatting_do_not_hide_a_copy(self):
        self.assertEqual(self._score(self.ORIGINAL, self.RENAMED), 1.0)

    def test_different_idea_is_not_similar(self):
        from .similarity import SHOW_FROM
        self.assertLess(self._score(self.ORIGINAL, self.OTHER), SHOW_FROM)

    def test_cpp_copy_is_found(self):
        a = ('#include <iostream>\nint main(){ long long n,s=0; std::cin>>n; '
             'for(int i=1;i<=n;i++) if(i%7==0) s+=i; std::cout<<s; }')
        b = ('#include <bits/stdc++.h>\n// copy\nint main(){\n long long k,t=0;\n std::cin>>k;\n'
             ' for(int j=1;j<=k;j++)\n  if(j%7==0) t+=j;\n std::cout<<t;\n}')
        self.assertEqual(self._score(a, b, 'cpp'), 1.0)

    def test_pair_of_classmates(self):
        from .similarity import question_pairs
        self._solve(self.users[0], self.ORIGINAL, minutes_ago=5)
        self._solve(self.users[1], self.RENAMED)
        self._solve(self.users[2], self.OTHER)
        [pair] = question_pairs(self.question)
        self.assertEqual({pair['a']['user'], pair['b']['user']}, {self.users[0], self.users[1]})
        self.assertTrue(pair['same_group'] and pair['identical'])

    def test_first_correct_solution_is_compared(self):
        """Переписал после галереи «Решения других» – это учёба, пары нет."""
        from .similarity import question_pairs
        self._solve(self.users[0], self.ORIGINAL, minutes_ago=60)
        self._solve(self.users[1], self.OTHER, minutes_ago=30)
        self._solve(self.users[1], self.RENAMED)
        self.assertEqual(question_pairs(self.question), [])

    def test_canon_is_discounted_but_a_ring_of_copies_is_not(self):
        from .similarity import question_pairs
        body = 'from itertools import product\nfor w in product("abc", repeat=4):\n    s = "".join(w)\n'
        tails = ['    if s.count("a") == 2: k += 1\n', '    print(s) if s[0] != s[-1] else None\n',
                 '    c = c + (s > "b")\n', '    lst.append(s[::-1])\n',
                 '    if "ab" in s and "ca" not in s: q -= 2\n']
        for user, tail in zip(self.users, tails):
            self._solve(user, 'k = 0\n' + body + tail)
        self.assertEqual(question_pairs(self.question), [], 'общий канон не делает пары')
        # Трое сдали одну и ту же программу – их всё равно видно, хотя
        # одинаковых решений у задачи теперь больше всего.
        for user in self.users[5:8]:
            self._solve(user, self.ORIGINAL)
        pairs = question_pairs(self.question)
        self.assertEqual(len(pairs), 3)
        self.assertTrue(all(p['identical'] for p in pairs))

    def test_page_is_for_the_teacher_only(self):
        self._solve(self.users[0], self.ORIGINAL)
        self._solve(self.users[1], self.RENAMED)
        urls = ['/ege/task/5/similar/?group=all', f'/quizzes/{self.quiz.pk}/similar/?group=all']

        self.client.force_login(self.users[0])
        for url in urls:
            self.assertEqual(self.client.get(url).status_code, 403, url)

        self.client.force_login(self.teacher)
        for url in urls:
            html = self.client.get(url).content.decode()
            self.assertIn('Ученик1', html)
            self.assertIn('тот же код', html)


class AdminCleanupTests(TestCase):
    """Фильтр «Роль теста» и то, что каждый список админки открывается."""

    def setUp(self):
        from textbook.models import Section
        User = get_user_model()
        self.admin = User.objects.create_superuser('boss', 'b@x.ru', 'pw')
        self.client.force_login(self.admin)
        self.quizzes = {
            'standard': Quiz.objects.create(title='Контрольная-А'),
            'selfcheck': Quiz.objects.create(title='Самопроверка-Б', is_self_check=True),
            'practicum': Quiz.objects.create(title='Практикум-В', is_self_check=True),
            'bank': Quiz.objects.create(title='Банк-Г', quiz_type='bank'),
            'exam': Quiz.objects.create(title='Вариант-Д', quiz_type='exam'),
        }
        Section.objects.create(title='Блок', slug='blok', practicum_quiz=self.quizzes['practicum'])

    def test_role_filter_picks_exactly_its_quizzes(self):
        for role, quiz in self.quizzes.items():
            html = self.client.get(f'/admin/quizzes/quiz/?role={role}').content.decode()
            for other in self.quizzes.values():
                (self.assertIn if other == quiz else self.assertNotIn)(other.title, html, role)

    def test_every_changelist_opens(self):
        from django.contrib import admin
        for model in admin.site._registry:
            url = f'/admin/{model._meta.app_label}/{model._meta.model_name}/'
            self.assertEqual(self.client.get(url).status_code, 200, url)
        self.assertEqual(self.client.get('/admin/quizzes/question/?role=practicum').status_code, 200)


class CheckWorkTests(TestCase):
    """
    Срезовая работа: свежие задачи по пройденным номерам, по одной на номер.

    До конца окна задачи среза не видны нигде, кроме самого среза; после –
    это обычный банк. Ответы идут в экзаменационную статистику по номерам.
    """

    def setUp(self):
        from accounts.models import Profile, StudentGroup

        User = get_user_model()
        group = StudentGroup.objects.create(name='10А')
        self.pupil = User.objects.create_user('pupil', password='pwd')
        Profile.objects.create(user=self.pupil, group=group)
        self.outsider = User.objects.create_user('outsider', password='pwd')
        Profile.objects.create(user=self.outsider)
        self.teacher = User.objects.create_superuser('teacher', password='pwd')

        bank = Quiz.objects.create(title='Банк 4', quiz_type='bank', slug='b4', is_public=True)
        self.common = Question.objects.create(quiz=bank, text='старая', question_type='text',
                                              correct_text_answer='1', ege_number=4)
        now = timezone.now()
        self.group = group
        # Свои даты у среза не читаются: окно – только в назначении.
        self.check = Quiz.objects.create(title='Срез 1', quiz_type='check', slug='check-1')
        self.fresh = [
            Question.objects.create(quiz=self.check, text=f'свежая 4-{i}', question_type='text',
                                    correct_text_answer='44', ege_number=4)
            for i in range(2)
        ] + [Question.objects.create(quiz=self.check, text='свежая 7', question_type='text',
                                     correct_text_answer='77', ege_number=7)]
        self.window = QuizAssignment.objects.create(
            quiz=self.check, group=group,
            start_date=now - timedelta(hours=1), end_date=now + timedelta(hours=1),
        )

    def _release(self):
        QuizAssignment.objects.filter(quiz=self.check).update(
            end_date=timezone.now() - timedelta(minutes=1))

    def _start(self, user):
        self.client.force_login(user)
        return self.client.post(f'/ege/checks/{self.check.pk}/start/')

    def _write(self, answers):
        """Начать срез, ответить {номер: ответ} и сдать."""
        self._start(self.pupil)
        session = PracticeSession.objects.get(user=self.pupil, check_quiz=self.check)
        for item in session.items.select_related('question'):
            self.client.post(
                f'/ege/practice/{session.pk}/answer/',
                data=json.dumps({'item_id': item.pk,
                                 'answer': answers.get(item.question.ege_number, '0')}),
                content_type='application/json',
            )
        self.client.post(f'/ege/practice/{session.pk}/finish/')
        return session

    def test_hidden_from_practice_until_window_closes(self):
        fresh_ids = {q.id for q in self.fresh}
        everything = ege_practice.bank_queryset(include_exam_only=True, include_classroom=True)
        self.assertFalse(fresh_ids & set(everything.values_list('id', flat=True)))
        self._release()
        self.assertTrue(fresh_ids <= set(ege_practice.bank_queryset().values_list('id', flat=True)))

    def test_one_question_per_number_one_attempt(self):
        response = self._start(self.pupil)
        session = PracticeSession.objects.get(user=self.pupil, check_quiz=self.check)
        self.assertRedirects(response, f'/ege/practice/{session.pk}/',
                             fetch_redirect_response=False)
        self.assertEqual((session.kind, session.mode), ('check', 'exam'))
        items = list(session.items.select_related('question'))
        self.assertEqual(sorted(i.question.ege_number for i in items), [4, 7])
        self.assertTrue(all(i.question.quiz_id == self.check.id for i in items))
        # Повторный старт – в ту же попытку, второй не бывает.
        self._start(self.pupil)
        self.assertEqual(PracticeSession.objects.filter(check_quiz=self.check).count(), 1)

    def test_start_refused_without_assignment_or_window(self):
        self.assertEqual(self._start(self.outsider).status_code, 403)
        self._release()
        self.assertEqual(self._start(self.pupil).status_code, 403)

    def test_deadline_is_minutes_but_not_past_window(self):
        self.check.check_minutes = 30
        self.check.save(update_fields=['check_minutes'])
        session = ege_practice.build_check_session(self.pupil, self.check)
        self.assertEqual(session.deadline, session.created_at + timedelta(minutes=30))
        self.window.end_date = session.created_at + timedelta(minutes=10)
        self.window.save(update_fields=['end_date'])
        session = PracticeSession.objects.get(pk=session.pk)
        self.assertEqual(session.deadline, self.window.end_date)
        # Без своих минут – сумма нормативов номеров.
        self.check.check_minutes = None
        self.assertEqual(self.check.check_duration(),
                         EGE_RECOMMENDED_TIME[4] + EGE_RECOMMENDED_TIME[7])

    def test_counts_as_exam_in_forecast(self):
        self._write({4: '44', 7: '0'})
        modes = ege_stats.mode_rows(self.pupil)
        self.assertEqual(modes[4]['exam']['accuracy'], 100)
        self.assertEqual(modes[7]['exam']['accuracy'], 0)
        self.assertEqual(ege_stats.predicted_score(self.pupil)['covered'], 2)
        # Варианты срез не трогает.
        self.assertFalse(ege_stats.variant_forecast(self.pupil)['has_data'])

    def test_mistakes_appear_only_after_release(self):
        self._write({4: '44', 7: '0'})
        self.assertEqual(ege_practice.mistake_count(self.pupil), 0)
        self._release()
        self.assertEqual(ege_practice.mistake_count(self.pupil), 1)

    def test_result_hides_answers_until_release(self):
        # Две цифры могут случайно встретиться в id или CSRF-токене страницы.
        answer = '731905248162'
        self.fresh[2].correct_text_answer = answer
        self.fresh[2].save(update_fields=['correct_text_answer'])
        session = self._write({4: '0', 7: '0'})
        page = self.client.get(f'/ege/practice/{session.pk}/result/')
        self.assertNotContains(page, answer)
        self.assertContains(page, 'Верные ответы откроются')
        self._release()
        self.assertContains(self.client.get(f'/ege/practice/{session.pk}/result/'), answer)

    def test_solutions_closed_until_release(self):
        from .solutions import can_view

        session = self._write({4: '44', 7: '77'})
        question = session.items.first().question
        self.assertFalse(can_view(self.pupil, question))
        self._release()
        self.assertTrue(can_view(self.pupil, Question.objects.get(pk=question.pk)))

    def test_assignment_does_not_open_quiz_page_or_answer_check(self):
        self.client.force_login(self.pupil)
        self.assertEqual(self.client.get(f'/quizzes/{self.check.pk}/').status_code, 302)
        response = self.client.post(f'/quizzes/question/{self.fresh[2].pk}/check/',
                                    data=json.dumps({'answer': '77'}),
                                    content_type='application/json')
        self.assertEqual(response.status_code, 403)

    def test_hub_banner_only_for_assigned(self):
        self.client.force_login(self.pupil)
        self.assertContains(self.client.get('/ege/'), f'/ege/checks/{self.check.pk}/start/')
        self.client.force_login(self.outsider)
        self.assertNotContains(self.client.get('/ege/'), 'Срез 1')

    def test_teacher_report(self):
        self._write({4: '44', 7: '0'})
        self.client.force_login(self.teacher)
        page = self.client.get(f'/ege/checks/{self.check.pk}/?group=all')
        self.assertContains(page, '✓')
        self.assertContains(page, '✗')
        row = next(r for r in page.context['rows'] if r['user'] == self.pupil)
        self.assertEqual(row['primary'], EGE_TASK_POINTS[4])
        self.client.force_login(self.pupil)
        self.assertEqual(self.client.get(f'/ege/checks/{self.check.pk}/').status_code, 403)

    def test_release_waits_for_last_class_window(self):
        from accounts.models import StudentGroup

        later = QuizAssignment.objects.create(
            quiz=self.check, group=StudentGroup.objects.create(name='10Б'),
            start_date=timezone.now() + timedelta(days=2),
            end_date=timezone.now() + timedelta(days=2, hours=1),
        )
        self.window.end_date = timezone.now() - timedelta(minutes=1)
        self.window.save(update_fields=['end_date'])
        # 10А дописал, 10Б пишет в четверг – задачи ещё не в банке.
        self.assertFalse(self.check.check_released())
        self.assertFalse(ege_practice.bank_queryset(4).filter(quiz=self.check).exists())
        later.end_date = timezone.now() - timedelta(minutes=1)
        later.save(update_fields=['end_date'])
        self.assertTrue(self.check.check_released())
        self.assertTrue(ege_practice.bank_queryset(4).filter(quiz=self.check).exists())

    def test_unassigned_check_never_released(self):
        self.window.delete()
        self.assertFalse(self.check.check_released())
        self.assertFalse(ege_practice.bank_queryset(4).filter(quiz=self.check).exists())

    def test_invisible_without_dates(self):
        # Назначения нет вовсе – срез нигде не виден и не стартует.
        self.window.delete()
        self.client.force_login(self.pupil)
        self.assertNotContains(self.client.get('/ege/'), 'Срез 1')
        self.assertEqual(self._start(self.pupil).status_code, 403)
        # Назначение без дат (так его можно завести в админке) – тоже закрыт.
        QuizAssignment.objects.create(quiz=self.check, group=self.group)
        self.assertNotContains(self.client.get('/ege/'), 'Срез 1')
        self.assertEqual(self._start(self.pupil).status_code, 403)
        self.assertEqual(ege_practice.open_checks(self.pupil), [])

    def test_check_file_only_for_who_got_the_task(self):
        import shutil
        import tempfile
        from django.core.files.uploadedfile import SimpleUploadedFile

        media = tempfile.mkdtemp()
        try:
            with override_settings(MEDIA_ROOT=media):
                qf = QuestionFile.objects.create(
                    question=self.fresh[2], file=SimpleUploadedFile('data7.txt', b'1 2 3'))
                url = f'/quizzes/question-file/{qf.pk}/download/'

                def status():
                    response = self.client.get(url)
                    # FileResponse держит файл открытым; response.close() не
                    # годится – он шлёт request_finished и рвёт соединение базы.
                    if getattr(response, 'file_to_stream', None):
                        response.file_to_stream.close()
                    return response.status_code

                self.client.force_login(self.outsider)
                self.assertEqual(status(), 404)
                self._start(self.pupil)  # №7 в пачке один – достаётся точно
                self.assertEqual(status(), 200)
                self._release()
                self.client.force_login(self.outsider)
                self.assertEqual(status(), 200)
        finally:
            shutil.rmtree(media, ignore_errors=True)

    def test_assign_form_garbage_is_not_500(self):
        self.client.force_login(self.teacher)
        url = f'/ege/checks/{self.check.pk}/assign/'
        self.assertEqual(self.client.post(url, {'action': 'remove', 'assignment': 'abc'}).status_code, 302)
        self.assertEqual(self.client.post(url, {'action': 'minutes', 'minutes': '99999'}).status_code, 302)
        self.check.refresh_from_db()
        self.assertEqual(self.check.check_minutes, 235)
        self.assertEqual(self.client.post(url, {'action': 'assign', 'group': 'x',
                                                'start': 'вчера', 'end': '2026-13-45T99:99'}).status_code, 302)

    def test_window_not_started_yet(self):
        self.window.start_date = timezone.now() + timedelta(hours=1)
        self.window.save(update_fields=['start_date'])
        self.assertEqual(self._start(self.pupil).status_code, 403)
        self.assertEqual(ege_practice.open_checks(self.pupil), [])

    def test_teacher_assigns_class_window_on_site(self):
        from accounts.models import StudentGroup

        other = StudentGroup.objects.create(name='10Б')
        self.client.force_login(self.teacher)
        url = f'/ege/checks/{self.check.pk}/assign/'
        self.client.post(url, {'action': 'assign', 'group': other.pk,
                               'start': '2026-10-15T09:00', 'end': '2026-10-15T09:45'})
        window = QuizAssignment.objects.get(quiz=self.check, group=other)
        self.assertEqual(timezone.localtime(window.start_date).strftime('%d %H:%M'), '15 09:00')
        # Конец раньше начала – не назначаем.
        third = StudentGroup.objects.create(name='10В')
        self.client.post(url, {'action': 'assign', 'group': third.pk,
                               'start': '2026-10-15T10:00', 'end': '2026-10-15T09:00'})
        self.assertFalse(QuizAssignment.objects.filter(group=third).exists())
        self.client.post(url, {'action': 'minutes', 'minutes': '25'})
        self.check.refresh_from_db()
        self.assertEqual(self.check.check_duration(), 25)
        self.client.post(url, {'action': 'remove', 'assignment': window.pk})
        self.assertFalse(QuizAssignment.objects.filter(pk=window.pk).exists())
        self.client.force_login(self.pupil)
        self.assertEqual(self.client.post(url, {'action': 'minutes', 'minutes': '5'}).status_code, 403)

    def test_teacher_sees_all_tasks_and_can_try_repeatedly(self):
        self.client.force_login(self.teacher)
        page = self.client.get(f'/ege/checks/{self.check.pk}/tasks/')
        # Все задачи пачки, а не одна на номер, – с ответами учителю.
        self.assertEqual([len(qs) for _, qs in page.context['blocks']], [2, 1])
        self.assertContains(page, '44')
        self.assertContains(page, '77')
        self.client.force_login(self.pupil)
        self.assertEqual(self.client.get(f'/ege/checks/{self.check.pk}/tasks/').status_code, 403)

        self._start(self.teacher)
        first = PracticeSession.objects.get(user=self.teacher, check_quiz=self.check)
        self.client.post(f'/ege/practice/{first.pk}/finish/')
        self._start(self.teacher)
        self.assertEqual(PracticeSession.objects.filter(user=self.teacher).count(), 2)

    def test_load_ege_refuses_question_already_in_bank(self):
        import os
        import tempfile
        from django.core.management import CommandError, call_command

        self.common.external_id = 'k-1'
        self.common.save(update_fields=['external_id'])
        data = {'quiz': {'title': 'Срез 2', 'quiz_type': 'check', 'slug': 'check-2'},
                'questions': [{'text': 'т', 'question_type': 'text', 'ege_number': 4,
                               'correct_text_answer': '1', 'external_id': 'k-1'}]}
        with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False,
                                         encoding='utf-8') as f:
            json.dump(data, f)
        try:
            with self.assertRaisesMessage(CommandError, 'для среза нужна новая'):
                call_command('load_ege', f.name, stdout=open(os.devnull, 'w'))
        finally:
            os.unlink(f.name)
        self.assertFalse(Quiz.objects.filter(slug='check-2').exists())


class KompegeImagesTests(TestCase):
    """Картинка, которую парсер выбросил вместе с местом в тексте, встаёт
    после фразы, стоящей перед ней в оригинале, а файл ложится рядом с
    картинками load_ege."""

    GIF = 'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

    def test_restores_lost_data_image(self):
        import tempfile
        from unittest import mock
        from django.core.management import call_command
        quiz = Quiz.objects.create(title='Банк 12', quiz_type='bank')
        q = Question.objects.create(
            quiz=quiz, ege_number=12, question_type='text', external_id='kompege-12-1',
            text='Программа работы исполнителя:\n\nПосле выполнения программы ответ.')
        source = ('<p>Программа работы исполнителя:<br /><img src="data:image/gif;base64,'
                  f'{self.GIF}" /></p><p>После выполнения программы ответ.</p>')
        api = mock.Mock(**{'json.return_value': {'text': source}})
        with override_settings(MEDIA_ROOT=tempfile.mkdtemp()), \
                mock.patch('quizzes.management.commands.kompege_images.requests.get', return_value=api):
            call_command('kompege_images', '12', stdout=mock.Mock())
            call_command('kompege_images', '12', stdout=mock.Mock())  # повтор ничего не дублирует
        q.refresh_from_db()
        self.assertEqual(q.text, 'Программа работы исполнителя:\n\n[img:1]\n\nПосле выполнения программы ответ.')
        self.assertEqual([i.image.name for i in q.images.all()], ['ege/bank-12/images/bank-12_1_12_1.gif'])


class CodeAnswerFieldTests(TestCase):
    """
    Задачи с кодом в тренажёре ЕГЭ: оценивается ответ в поле (или таблице),
    код – снимок к нему. «Запустить» ничего не оценивает.
    """

    def setUp(self):
        from unittest import mock
        self.user = get_user_model().objects.create_user('runner', password='pwd')
        self.bank = Quiz.objects.create(title='Банк 25', quiz_type='bank', slug='bank-25', is_public=True)
        self.question = Question.objects.create(
            quiz=self.bank, text='маски', question_type='code', ege_number=25, points=1)
        self.question.test_cases.create(input_data='', output_data='100 5\n200 7\n')
        self.session = PracticeSession.objects.create(
            user=self.user, kind='topic', mode='study', ege_number=25)
        self.item = PracticeItem.objects.create(session=self.session, question=self.question, order=0)
        self.client.force_login(self.user)
        patcher = mock.patch('quizzes.tasks.check_code_task.delay')
        self.delay = patcher.start()
        self.delay.return_value.id = 'task'
        self.addCleanup(patcher.stop)

    def _answer(self, answer, code=''):
        return self.client.post(
            f'/ege/practice/{self.session.pk}/answer/',
            data=json.dumps({'item_id': self.item.pk, 'answer': answer, 'code': code}),
            content_type='application/json',
        ).json()

    def test_shape_comes_from_the_expected_output(self):
        self.assertEqual(ege_scoring.answer_shape(self.question), [2, 2])
        one = Question.objects.create(quiz=self.bank, text='x', question_type='code', ege_number=5)
        one.test_cases.create(input_data='', output_data='42')
        self.assertIsNone(ege_scoring.answer_shape(one))
        pair = Question.objects.create(quiz=self.bank, text='x', question_type='text',
                                       ege_number=18, correct_text_answer='2575 466')
        self.assertEqual(ege_scoring.answer_shape(pair), [1, 2])

    def test_table_answer_is_compared_by_numbers(self):
        self.assertEqual(ege_scoring.check_answer(self.question, '100 5\n200 7'), (True, None))
        self.assertFalse(ege_scoring.check_answer(self.question, '100 5\n200 8')[0])
        pair = Question.objects.create(quiz=self.bank, text='x', question_type='text',
                                       ege_number=18, correct_text_answer='2575 466')
        self.assertTrue(ege_scoring.check_answer(pair, '2575  466')[0])

    def test_shape_reaches_the_page_but_the_numbers_do_not(self):
        page = self.client.get(f'/ege/practice/{self.session.pk}/').content.decode()
        self.assertIn('"shape": [2, 2]', page)
        self.assertNotIn('200 7', page)

    def test_answer_decides_the_task_and_code_becomes_a_snapshot(self):
        data = self._answer('100 5\n200 7', code='print(1)')
        self.assertTrue(data['is_correct'])
        self.item.refresh_from_db()
        self.assertTrue(self.item.is_correct)
        sub = CodeSubmission.objects.get(question=self.question)
        self.assertEqual((sub.code, sub.answer), ('print(1)', '100 5\n200 7'))
        self.assertEqual(self.item.submission, sub)
        self.delay.assert_called_once_with(sub.id)

    def test_answer_without_code_is_allowed(self):
        self.assertTrue(self._answer('100 5\n200 7')['is_correct'])
        self.assertFalse(CodeSubmission.objects.exists())

    def _check_snapshot(self, answer, run_result):
        from unittest import mock
        from .tasks import check_code_task
        sub = CodeSubmission.objects.create(user=self.user, quiz=self.bank, question=self.question,
                                            code='print(1)', answer=answer)
        with mock.patch('quizzes.utils.compile_code', return_value=('print(1)', None)), \
                mock.patch('quizzes.utils.run_code_in_docker', return_value=run_result), \
                mock.patch('quizzes.tasks.send_ws_notification'):
            check_code_task.run(sub.id)
        sub.refresh_from_db()
        return sub

    def test_snapshot_ignores_the_output(self):
        # Задание 2 печатает таблицу истинности, а не ответ: это честное решение.
        sub = self._check_snapshot('100 5\n200 7', ('x y z\n0 0 1', None, 12.0, 900))
        self.assertTrue(sub.is_correct)
        self.assertEqual((sub.cpu_time_ms, sub.memory_kb), (12.0, 900))

    def test_snapshot_needs_a_clean_run_and_a_right_answer(self):
        self.assertFalse(self._check_snapshot('100 5\n200 7', ('', 'Traceback', None, None)).is_correct)
        self.assertFalse(self._check_snapshot('1 2', ('100 5\n200 7', None, 1.0, 1)).is_correct)

    def test_snapshot_does_not_touch_the_practice_item(self):
        self._answer('100 5\n200 7')
        self._check_snapshot('9', ('', 'boom', None, None))
        self.item.refresh_from_db()
        self.assertTrue(self.item.is_correct)

    def test_exam_codes_are_saved_on_finish(self):
        self.session.mode = 'exam'
        self.session.save()
        self._answer('100 5\n200 7', code='ignored during exam')
        self.assertFalse(CodeSubmission.objects.exists())
        self.client.post(f'/ege/practice/{self.session.pk}/finish/', {
            'codes': json.dumps({str(self.item.pk): {'code': 'print(2)', 'language': 'cpp'}}),
        })
        sub = CodeSubmission.objects.get(question=self.question)
        self.assertEqual((sub.code, sub.language, sub.answer), ('print(2)', 'cpp', '100 5\n200 7'))

    def test_run_is_not_stored_and_its_token_is_personal(self):
        from unittest import mock
        with mock.patch('quizzes.views._acquire_run_lock', return_value=True), \
                mock.patch('quizzes.tasks.run_code_task.apply_async') as apply_async:
            resp = self.client.post(f'/quizzes/question/{self.question.pk}/run/',
                                    data=json.dumps({'code': 'print(1)', 'stdin': '5'}),
                                    content_type='application/json')
        token = resp.json()['token']
        self.assertEqual(apply_async.call_args.kwargs['args'][:3], ['print(1)', 'python', '5'])
        self.assertFalse(CodeSubmission.objects.exists())
        other = get_user_model().objects.create_user('other', password='pwd')
        self.client.force_login(other)
        self.assertEqual(self.client.get(f'/quizzes/run/{token}/').status_code, 404)

    def test_run_refuses_a_second_run_and_non_ege_questions(self):
        from unittest import mock
        with mock.patch('quizzes.views._acquire_run_lock', return_value=False):
            resp = self.client.post(f'/quizzes/question/{self.question.pk}/run/',
                                    data=json.dumps({'code': 'print(1)'}), content_type='application/json')
        self.assertEqual(resp.status_code, 409)
        lesson = Quiz.objects.create(title='Практикум', quiz_type='standard', slug='pr')
        q = Question.objects.create(quiz=lesson, text='x', question_type='code')
        resp = self.client.post(f'/quizzes/question/{q.pk}/run/',
                                data=json.dumps({'code': 'print(1)'}), content_type='application/json')
        self.assertEqual(resp.status_code, 404)

    def test_cleanup_waits_for_snapshots_much_longer(self):
        from unittest import mock
        from .tasks import cleanup_stale_submissions
        hour_ago = timezone.now() - timedelta(hours=1)
        snap = CodeSubmission.objects.create(user=self.user, quiz=self.bank, question=self.question,
                                             code='print(1)', answer='1')
        old = CodeSubmission.objects.create(user=self.user, quiz=self.bank, question=self.question,
                                            code='print(1)')
        CodeSubmission.objects.filter(pk__in=[snap.pk, old.pk]).update(created_at=hour_ago)
        with mock.patch('quizzes.tasks.send_ws_notification'):
            cleanup_stale_submissions()
        snap.refresh_from_db()
        old.refresh_from_db()
        self.assertEqual((snap.status, old.status), ('pending', 'error'))

    def _snap(self, answer, status, is_correct):
        return CodeSubmission.objects.create(user=self.user, quiz=self.bank, question=self.question,
                                             code='print(1)', answer=answer, status=status,
                                             is_correct=is_correct)

    def test_right_answer_with_broken_code_is_a_signal(self):
        self._snap('100 5\n200 7', 'failed', False)
        self.assertEqual(ege_stats.broken_code_answers([self.user], [25]), {self.user.id: {self.question.id}})
        # Довёл код до рабочего – сигнал снят.
        self._snap('100 5\n200 7', 'success', True)
        self.assertEqual(dict(ege_stats.broken_code_answers([self.user], [25])), {})

    def test_wrong_answer_or_system_error_is_not_a_signal(self):
        self._snap('1 2', 'failed', False)
        self._snap('100 5\n200 7', 'error', None)
        self.assertEqual(dict(ege_stats.broken_code_answers([self.user], [25])), {})

    def test_teacher_sees_the_signal(self):
        self._snap('100 5\n200 7', 'failed', False)
        # Сигнал – только учителю: ученик не должен знать, что его код «на заметке».
        self.assertEqual(self.client.get('/ege/task/25/students/').status_code, 403)
        self.assertEqual(self.client.get(
            f'/ege/task/25/students/{self.user.id}/?code=broken').status_code, 403)
        teacher = get_user_model().objects.create_superuser('t', password='pwd')
        self.client.force_login(teacher)
        table = self.client.get('/ege/task/25/students/?group=all').content.decode()
        self.assertIn('без рабочего кода: 1', table)
        self._answer_as(self.user, '100 5\n200 7')
        self.client.force_login(teacher)
        page = self.client.get(f'/ege/task/25/students/{self.user.id}/?code=broken').content.decode()
        self.assertIn('Ответ без рабочего кода · 1', page)
        self.assertIn('ответ верный, код не отработал', page)

    def _answer_as(self, user, answer):
        self.client.force_login(user)
        self._answer(answer)

    def test_exam_closed_by_the_clock_still_keeps_the_code(self):
        # Страница жмёт «Завершить» на нуле, а сессия к этому моменту уже закрыта
        # по часам (_owned_session). Код терял каждый, кто писал до конца.
        self.session.mode = 'exam'
        self.session.save()
        self._answer('100 5\n200 7')
        PracticeSession.objects.filter(pk=self.session.pk).update(
            created_at=timezone.now() - timedelta(minutes=61))
        self.client.post(f'/ege/practice/{self.session.pk}/finish/', {
            'codes': json.dumps({str(self.item.pk): {'code': 'print(3)'}}),
        })
        self.assertEqual(CodeSubmission.objects.get(question=self.question).code, 'print(3)')

    # Страница экзамена несёт партиал «Заваруду» с картинками сцены, а
    # манифеста collectstatic в тестах нет.
    @override_settings(STORAGES={
        'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
        'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
    })
    def test_exam_page_carries_no_verdict_of_an_old_snapshot(self):
        self._snap('100 5\n200 7', 'success', True)
        self.session.mode = 'exam'
        self.session.save()
        page = self.client.get(f'/ege/practice/{self.session.pk}/').content.decode()
        self.assertIn('"code": "print(1)"', page)
        self.assertNotIn('"is_correct": true', page)

    def test_run_lock_is_released_when_the_queue_is_down(self):
        from unittest import mock
        with mock.patch('quizzes.views._acquire_run_lock', return_value=True), \
                mock.patch('quizzes.views._release_run_lock') as release, \
                mock.patch('quizzes.tasks.run_code_task.apply_async', side_effect=OSError):
            resp = self.client.post(f'/quizzes/question/{self.question.pk}/run/',
                                    data=json.dumps({'code': 'print(1)'}), content_type='application/json')
        self.assertEqual(resp.status_code, 503)
        release.assert_called_once_with(self.user.id)
        resp = self.client.post(f'/quizzes/question/{self.question.pk}/run/',
                                data=json.dumps(['not', 'a', 'dict']), content_type='application/json')
        self.assertEqual(resp.status_code, 400)

    def test_variant_check_grades_the_answer_and_snapshots_the_code(self):
        variant = Quiz.objects.create(title='Вариант', quiz_type='exam', slug='v-25',
                                      is_public=True, exam_mode='practice')
        q = Question.objects.create(quiz=variant, text='x', question_type='code', ege_number=25, points=1)
        q.test_cases.create(input_data='', output_data='100 5')
        data = self.client.post(f'/ege/{variant.pk}/check/', data=json.dumps(
            {'question_id': q.pk, 'answer': '100 5', 'code': 'print(1)'}),
            content_type='application/json').json()
        self.assertTrue(data['is_solved'])
        self.assertEqual(CodeSubmission.objects.get(question=q).answer, '100 5')


class ClassworkTests(TestCase):
    """
    Самостоятельная работа на уроке: таймер, заморозка, черновик и сдача.

    Страницы ещё нет, поэтому проверяется только серверная часть: обходные
    пути закрыты, черновик переживает закрытую вкладку, а итог ложится в
    обычные UserResult/UserAnswer – ради отчётов и разбора попытки.
    """

    def setUp(self):
        from accounts.models import Profile, StudentGroup

        User = get_user_model()
        self.group = StudentGroup.objects.create(name='10В')
        self.pupil = User.objects.create_user('pupil', password='pwd')
        Profile.objects.create(user=self.pupil, group=self.group)
        self.other = User.objects.create_user('other', password='pwd')
        Profile.objects.create(user=self.other)
        self.teacher = User.objects.create_superuser('teacher', password='pwd')

        self.work = Quiz.objects.create(title='Самостоятельная', quiz_type='classwork',
                                        check_minutes=30, slug='cw-1')
        self.choice_q = Question.objects.create(
            quiz=self.work, text='Выбери', question_type='choice', points=1)
        self.right = Choice.objects.create(question=self.choice_q, text='да', is_correct=True)
        Choice.objects.create(question=self.choice_q, text='нет')
        self.text_q = Question.objects.create(
            quiz=self.work, text='Посчитай', question_type='text',
            correct_text_answer='42', points=2)
        self.code_q = Question.objects.create(
            quiz=self.work, text='Напиши', question_type='code', points=3)
        self.code_q.test_cases.create(input_data='', output_data='42')

    # --- помощники ---

    def _open(self):
        self.client.force_login(self.teacher)
        self.client.post(f'/classwork/{self.work.pk}/control/',
                         {'action': 'start', 'group': self.group.pk})

    def _start(self, user=None):
        self.client.force_login(user or self.pupil)
        return self.client.post(f'/classwork/{self.work.pk}/start/')

    def _attempt(self, user=None):
        return ClassworkAttempt.objects.get(user=user or self.pupil, quiz=self.work)

    def _save(self, attempt, answers):
        return self.client.post(
            f'/classwork/a/{attempt.pk}/save/',
            data=json.dumps({'answers': answers}), content_type='application/json')

    def _finish(self, attempt, answers):
        return self.client.post(
            f'/classwork/a/{attempt.pk}/finish/',
            data=json.dumps({'answers': answers}), content_type='application/json')

    # --- начало ---

    def test_start_needs_open_window_and_keeps_time(self):
        self.assertRedirects(self._start(), f'/classwork/{self.work.pk}/',
                             fetch_redirect_response=False)
        self.assertFalse(ClassworkAttempt.objects.exists())

        self._open()
        response = self._start()
        attempt = self._attempt()
        self.assertRedirects(response, f'/classwork/a/{attempt.pk}/',
                             fetch_redirect_response=False)
        self.assertAlmostEqual(
            (attempt.deadline - attempt.started_at).total_seconds(), 30 * 60, delta=2)

        deadline = attempt.deadline
        self.assertRedirects(self._start(), f'/classwork/a/{attempt.pk}/',
                             fetch_redirect_response=False)
        attempt.refresh_from_db()
        self.assertEqual(attempt.deadline, deadline)

    def test_side_doors_are_closed(self):
        from .views import get_effective_quiz_settings

        self.assertIsNone(get_effective_quiz_settings(self.pupil, self.work))
        self.client.force_login(self.pupil)
        self.assertEqual(self.client.get(f'/quizzes/{self.work.pk}/').status_code, 302)

        self._open()
        self._start()
        self.client.force_login(self.other)
        response = self.client.post(
            f'/quizzes/question/{self.code_q.pk}/run/',
            data=json.dumps({'code': 'print(1)'}), content_type='application/json')
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()['error'], 'Работа не идёт')

    # --- заморозка ---

    def test_leave_freezes_save_and_only_teacher_unfreezes(self):
        self._open()
        self._start()
        attempt = self._attempt()
        self.assertEqual(self._save(
            attempt, {str(self.choice_q.pk): str(self.right.pk)}).status_code, 200)
        attempt.refresh_from_db()
        self.assertEqual(attempt.answers, {str(self.choice_q.pk): str(self.right.pk)})

        self.assertEqual(self.client.post(
            f'/classwork/a/{attempt.pk}/event/', {'kind': 'leave'}).status_code, 204)
        attempt.refresh_from_db()
        self.assertTrue(attempt.is_frozen)

        response = self._save(attempt, {})
        self.assertEqual(response.status_code, 409)
        self.assertTrue(response.json()['frozen'])

        self.client.force_login(self.teacher)
        self.client.post(f'/classwork/a/{attempt.pk}/unfreeze/')

        self.client.force_login(self.pupil)
        self.assertEqual(self._save(attempt, {str(self.text_q.pk): '42'}).status_code, 200)
        attempt.refresh_from_db()
        self.assertFalse(attempt.is_frozen)
        self.assertEqual([event['kind'] for event in attempt.events], ['leave', 'unfreeze'])

    # --- сдача ---

    def test_finish_writes_result_and_is_idempotent(self):
        self._open()
        self._start()
        attempt = self._attempt()
        payload = {str(self.choice_q.pk): str(self.right.pk), str(self.text_q.pk): '42'}
        self.assertEqual(self._finish(attempt, payload).status_code, 200)

        attempt.refresh_from_db()
        self.assertIsNotNone(attempt.finished_at)
        self.assertEqual(attempt.result.score, 3)
        self.assertLessEqual(attempt.result.duration, timedelta(minutes=30))
        self.assertEqual(UserAnswer.objects.filter(user_result=attempt.result).count(), 3)
        # Пропущенный код виден в разборе как нерешённая задача.
        self.assertFalse(UserAnswer.objects.get(
            user_result=attempt.result, question=self.code_q).is_correct)

        self._finish(attempt, payload)
        self.assertEqual(UserResult.objects.filter(user=self.pupil, quiz=self.work).count(), 1)

    def test_frozen_work_finishes_from_the_saved_draft(self):
        from unittest import mock

        self._open()
        self._start()
        attempt = self._attempt()
        self.client.post(
            f'/classwork/a/{attempt.pk}/save/',
            data=json.dumps({
                'answers': {str(self.choice_q.pk): str(self.right.pk),
                            str(self.code_q.pk): 'print(42)'},
                'languages': {str(self.code_q.pk): 'cpp'},
            }),
            content_type='application/json')
        self.client.post(f'/classwork/a/{attempt.pk}/event/', {'kind': 'leave'})

        with mock.patch('quizzes.tasks.check_code_task.delay') as delay:
            delay.return_value.id = 'task-1'
            # Проверка ставится в очередь после коммита, а не внутри транзакции.
            with self.captureOnCommitCallbacks(execute=True):
                self._finish(attempt, {str(self.text_q.pk): '42'})

        attempt.refresh_from_db()
        # Присланное после заморозки не приняли: балл только за выбор.
        self.assertEqual(attempt.result.score, 1)
        submission = CodeSubmission.objects.get(question=self.code_q)
        self.assertEqual((submission.status, submission.language), ('pending', 'cpp'))
        delay.assert_called_once_with(submission.pk)

    # --- время ---

    def test_expired_state_finalizes_and_grace_still_accepts(self):
        self._open()
        self._start()
        attempt = self._attempt()
        ClassworkAttempt.objects.filter(pk=attempt.pk).update(
            started_at=timezone.now() - timedelta(minutes=31),
            deadline=timezone.now() - timedelta(minutes=1))
        self.assertTrue(self.client.get(f'/classwork/a/{attempt.pk}/state/').json()['finished'])
        self.assertTrue(self._attempt().is_finished)

        # Второй ученик – в пределах поблажки: ответ ещё принимается.
        late = ClassworkAttempt.objects.create(
            user=self.other, quiz=self.work,
            deadline=timezone.now() - timedelta(seconds=10))
        self.client.force_login(self.other)
        self.assertEqual(self._save(
            late, {str(self.choice_q.pk): str(self.right.pk)}).status_code, 200)

    def test_close_finishes_the_class_and_releases_review(self):
        self._open()
        self._start()
        attempt = self._attempt()
        self._save(attempt, {str(self.text_q.pk): '42'})

        self.client.force_login(self.teacher)
        self.client.post(f'/classwork/{self.work.pk}/control/',
                         {'action': 'close', 'group': self.group.pk})
        attempt.refresh_from_db()
        self.assertTrue(attempt.is_finished)
        self.assertEqual(attempt.result.score, 2)
        self.assertTrue(self.work.check_released())

        self.client.force_login(self.pupil)
        data = self.client.get(f'/classwork/a/{attempt.pk}/score/').json()
        self.assertEqual({key: data[key] for key in ('score', 'max', 'pending', 'released')},
                         {'score': 2, 'max': 6, 'pending': False, 'released': True})
        # После закрытия опрос несёт и разбор: список на странице живой.
        self.assertTrue(data['tasks'])
        self.assertNotIn('pending', [task['status'] for task in data['tasks']])

    def test_score_is_closed_before_finish(self):
        self._open()
        self._start()
        response = self.client.get(f'/classwork/a/{self._attempt().pk}/score/')
        self.assertEqual(response.status_code, 409)

    # --- оценка и решения ---

    def test_auto_grade_scale_and_teacher_override(self):
        from . import classwork

        self.assertEqual([classwork.auto_grade(points, 100) for points in (100, 70, 50, 10)],
                         [5, 4, 3, 2])
        self.assertIsNone(classwork.auto_grade(0, 0))

        attempt = ClassworkAttempt.objects.create(
            user=self.pupil, quiz=self.work, deadline=timezone.now())
        attempt.grade = 5
        self.assertEqual(classwork.final_grade(attempt), 5)

    def test_solutions_open_only_after_the_window_closes(self):
        from . import solutions

        self._open()
        self._start()
        attempt = self._attempt()
        self._finish(attempt, {str(self.text_q.pk): '42'})
        self.assertFalse(solutions.can_view(self.pupil, self.text_q))

        self.client.force_login(self.teacher)
        self.client.post(f'/classwork/{self.work.pk}/control/',
                         {'action': 'close', 'group': self.group.pk})
        self.assertTrue(solutions.can_view(self.pupil, self.text_q))


@override_settings(STORAGES={
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
})
class ClassworkPanelTests(TestCase):
    """
    Пульт учителя: страницы входа, окно класса и живая таблица.

    Страницы рендерятся в тестах без collectstatic, поэтому манифест
    подменён обычным хранилищем – как в тестах таблицы класса.
    """

    def setUp(self):
        from accounts.models import Profile, StudentGroup

        User = get_user_model()
        self.group = StudentGroup.objects.create(name='10В')
        self.pupil = User.objects.create_user(
            'pupil', password='pwd', last_name='Иванов', first_name='Пётр')
        Profile.objects.create(user=self.pupil, group=self.group)
        self.teacher = User.objects.create_superuser('teacher', password='pwd')

        self.work = Quiz.objects.create(title='Контрольная на уроке',
                                        quiz_type='classwork', check_minutes=30,
                                        slug='cw-panel')
        self.text_q = Question.objects.create(
            quiz=self.work, text='Посчитай', question_type='text',
            correct_text_answer='42', points=2)

    def _open(self):
        self.client.force_login(self.teacher)
        self.client.post(f'/classwork/{self.work.pk}/control/',
                         {'action': 'start', 'group': self.group.pk})

    def _start(self):
        self.client.force_login(self.pupil)
        self.client.post(f'/classwork/{self.work.pk}/start/')
        return ClassworkAttempt.objects.get(user=self.pupil, quiz=self.work)

    def _rows(self):
        self.client.force_login(self.teacher)
        return self.client.get(f'/classwork/{self.work.pk}/rows/')

    def test_student_never_reaches_the_teacher_pages(self):
        self.client.force_login(self.pupil)
        for url in ('/classwork/', f'/classwork/{self.work.pk}/panel/'):
            with self.subTest(url=url):
                response = self.client.get(url)
                self.assertEqual(response.status_code, 302)
                self.assertIn('/accounts/login/', response['Location'])

    def test_list_and_panel_show_the_work_and_the_class(self):
        self.client.force_login(self.teacher)
        response = self.client.get('/classwork/')
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Контрольная на уроке')

        response = self.client.get(f'/classwork/{self.work.pk}/panel/?group={self.group.pk}')
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Иванов Пётр')
        self.assertContains(response, 'Начать')

        self._open()
        response = self.client.get(f'/classwork/{self.work.pk}/panel/?group={self.group.pk}')
        self.assertContains(response, 'Закрыть работу')

    def test_rows_show_the_frozen_student_and_the_unfreeze_url(self):
        self._open()
        attempt = self._start()
        self.client.post(f'/classwork/a/{attempt.pk}/event/', {'kind': 'leave'})

        html = self._rows().content.decode()
        self.assertIn('Разморозить', html)
        self.assertIn(f'/classwork/a/{attempt.pk}/unfreeze/', html)

    def test_expired_attempt_is_finished_by_the_rows_request(self):
        self._open()
        attempt = self._start()
        ClassworkAttempt.objects.filter(pk=attempt.pk).update(
            deadline=timezone.now() - timedelta(minutes=1))

        self._rows()

        attempt.refresh_from_db()
        self.assertIsNotNone(attempt.finished_at)

    def test_finished_row_shows_score_and_the_review_link(self):
        self._open()
        attempt = self._start()
        self.client.post(
            f'/classwork/a/{attempt.pk}/finish/',
            data=json.dumps({'answers': {str(self.text_q.pk): '42'}}),
            content_type='application/json')

        attempt.refresh_from_db()
        html = self._rows().content.decode()
        self.assertIn('из', html)
        self.assertIn(f'/quizzes/attempt/{attempt.result_id}/', html)


@override_settings(STORAGES={
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
})
class ClassworkStudentPagesTests(TestCase):
    """Страницы ученика: вход, работа с надзором и итог с барабаном."""

    def setUp(self):
        import shutil
        import tempfile

        from django.core.files.uploadedfile import SimpleUploadedFile

        from accounts.models import Profile, StudentGroup

        # Свой MEDIA_ROOT: иначе вопрос получает имя data_XXXX.txt, если
        # такой файл уже лежит в media от прошлого прогона.
        self.media = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.media, ignore_errors=True)
        media_override = override_settings(MEDIA_ROOT=self.media)
        media_override.enable()
        self.addCleanup(media_override.disable)

        User = get_user_model()
        self.group = StudentGroup.objects.create(name='10В')
        self.pupil = User.objects.create_user('pupil', password='pwd')
        Profile.objects.create(user=self.pupil, group=self.group)
        self.other = User.objects.create_user('other', password='pwd')
        Profile.objects.create(user=self.other)
        self.teacher = User.objects.create_superuser('teacher', password='pwd')

        self.work = Quiz.objects.create(title='Контрольная на уроке',
                                        quiz_type='classwork', check_minutes=30,
                                        slug='cw-pages')
        self.text_q = Question.objects.create(
            quiz=self.work, title='Задача про файл', text='Посчитай',
            question_type='text', correct_text_answer='SECRET-42', points=2)
        QuestionFile.objects.create(
            question=self.text_q,
            file=SimpleUploadedFile('data.txt', b'123'))

    def _open(self):
        self.client.force_login(self.teacher)
        self.client.post(f'/classwork/{self.work.pk}/control/',
                         {'action': 'start', 'group': self.group.pk})

    def _start(self):
        self.client.force_login(self.pupil)
        self.client.post(f'/classwork/{self.work.pk}/start/')
        return ClassworkAttempt.objects.get(user=self.pupil, quiz=self.work)

    def _finish(self, attempt, answers=None):
        return self.client.post(
            f'/classwork/a/{attempt.pk}/finish/',
            data=json.dumps({'answers': answers or {}}),
            content_type='application/json')

    def test_intro_depends_on_the_window_and_sends_the_teacher_to_the_panel(self):
        self.client.force_login(self.pupil)
        response = self.client.get(f'/classwork/{self.work.pk}/')
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Работа сейчас не идёт')
        self.assertNotContains(response, 'Начать работу')

        self._open()
        self.client.force_login(self.pupil)
        response = self.client.get(f'/classwork/{self.work.pk}/')
        self.assertContains(response, 'Правила')
        self.assertContains(response, 'Начать работу')
        self.assertContains(response, f'/classwork/{self.work.pk}/start/')

    def test_teacher_does_not_see_the_student_intro(self):
        self.client.force_login(self.teacher)
        self.assertRedirects(self.client.get(f'/classwork/{self.work.pk}/'),
                             f'/classwork/{self.work.pk}/panel/',
                             fetch_redirect_response=False)

    def test_start_redirects_to_work_and_the_page_keeps_answers_secret(self):
        self._open()
        self.client.force_login(self.pupil)
        response = self.client.post(f'/classwork/{self.work.pk}/start/')
        attempt = ClassworkAttempt.objects.get(user=self.pupil, quiz=self.work)
        self.assertRedirects(response, f'/classwork/a/{attempt.pk}/',
                             fetch_redirect_response=False)

        response = self.client.get(f'/classwork/a/{attempt.pk}/')
        self.assertEqual(response.status_code, 200)
        html = response.content.decode()
        self.assertIn('Задача про файл', html)
        self.assertIn('data.txt', html)
        # Правильный ответ и признак верности в страницу не попадают.
        self.assertNotIn('SECRET-42', html)
        self.assertNotIn('is_correct', html)

    def test_foreign_attempt_is_not_found(self):
        self._open()
        attempt = self._start()
        self.client.force_login(self.other)
        self.assertEqual(self.client.get(f'/classwork/a/{attempt.pk}/').status_code, 404)
        self.assertEqual(
            self.client.get(f'/classwork/a/{attempt.pk}/result/').status_code, 404)

    def test_expired_work_is_finished_and_sent_to_the_result(self):
        self._open()
        attempt = self._start()
        ClassworkAttempt.objects.filter(pk=attempt.pk).update(
            deadline=timezone.now() - timedelta(minutes=1))

        response = self.client.get(f'/classwork/a/{attempt.pk}/')
        self.assertRedirects(response, f'/classwork/a/{attempt.pk}/result/',
                             fetch_redirect_response=False)
        attempt.refresh_from_db()
        self.assertTrue(attempt.is_finished)

    def test_result_hides_the_review_until_the_teacher_closes(self):
        self._open()
        attempt = self._start()
        self._finish(attempt, {str(self.text_q.pk): 'SECRET-42'})

        response = self.client.get(f'/classwork/a/{attempt.pk}/result/')
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Разбор задач появится')
        self.assertNotIn('Задача про файл', response.content.decode())
        self.assertNotIn('Посчитай', response.content.decode())

        self.client.force_login(self.teacher)
        self.client.post(f'/classwork/{self.work.pk}/control/',
                         {'action': 'close', 'group': self.group.pk})

        self.client.force_login(self.pupil)
        response = self.client.get(f'/classwork/a/{attempt.pk}/result/')
        # Разбор приходит данными (его же потом обновляет опрос барабана).
        tasks = json.loads(response.context['tasks_json'])
        self.assertIn('Задача про файл', [task['title'] for task in tasks])
        self.assertIn('ok', [task['status'] for task in tasks])
        self.assertContains(response, 'верно')
        # После звонка – условие, свой ответ и вход в «Решения других».
        self.assertContains(response, 'Посчитай')
        self.assertContains(response, 'SECRET-42')
        solutions = f'/quizzes/question/{self.text_q.pk}/solutions/'
        self.assertContains(response, solutions)
        gallery = self.client.get(solutions)
        self.assertEqual(gallery.status_code, 200)
        # Условие в галерее – Markdown, как на работе, а не сырой текст в pre-wrap.
        self.assertContains(gallery, 'class="task-text')

    def test_brainrot_feed_needs_teacher_and_profile(self):
        import os

        from accounts import easter_eggs

        folder = os.path.join(self.media, 'brainrot')
        os.makedirs(folder)
        for name in ('a.mp4', 'source.webm'):
            open(os.path.join(folder, name), 'wb').close()

        self._open()
        attempt = self._start()
        state_url = f'/classwork/a/{attempt.pk}/state/'
        response = self.client.get(f'/classwork/a/{attempt.pk}/')
        self.assertFalse(response.context['brainrot'])
        # В ленту идут только .mp4: исходник рядом в неё не попадает.
        self.assertEqual(response.context['brainrot_videos'], ['/media/brainrot/a.mp4'])
        # Секрет на самостоятельной не ищут: идёт работа на оценку.
        self.assertFalse(response.context['brainrot_hunt'])
        self.assertNotContains(response, 'easterHunt(')

        self.client.force_login(self.teacher)
        self.client.post(f'/classwork/{self.work.pk}/control/', {'action': 'brainrot', 'on': '1'})
        self.client.force_login(self.pupil)
        # Учитель разрешил, а у ученика пасхалка не найдена – ленты нет.
        self.assertFalse(self.client.get(state_url).json()['brainrot'])
        easter_eggs.unlock(self.pupil, 'brainrot')
        self.assertTrue(self.client.get(state_url).json()['brainrot'])

        self.client.force_login(self.teacher)
        self.client.post(f'/classwork/{self.work.pk}/control/', {'action': 'brainrot', 'on': '0'})
        self.client.force_login(self.pupil)
        self.assertFalse(self.client.get(state_url).json()['brainrot'])

    def test_textbook_banner_follows_the_window(self):
        self.client.force_login(self.pupil)
        self.assertNotContains(self.client.get('/textbook/'), 'Идёт самостоятельная работа')

        self._open()
        self.client.force_login(self.pupil)
        response = self.client.get('/textbook/')
        self.assertContains(response, 'Идёт самостоятельная работа')
        self.assertContains(response, 'Контрольная на уроке')

        attempt = self._start()
        self._finish(attempt)
        self.assertNotContains(self.client.get('/textbook/'), 'Идёт самостоятельная работа')


@override_settings(STORAGES={
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
})
class ClassworkTeacherTests(TestCase):
    """
    Учитель ведёт самостоятельные с сайта: создаёт, набирает задачи из блока,
    смотрит ответы, назначает время и проходит работу как ученик.

    Блок – то, из чего берутся задачи: практикум блока (с предупреждением,
    что его решали дома), самопроверки его статей и другие самостоятельные.
    Копирование, а не ссылка: у задачи один тест, и правка работы не должна
    менять практикум.
    """

    def setUp(self):
        import shutil
        import tempfile

        from django.core.files.uploadedfile import SimpleUploadedFile

        from accounts.models import Profile, StudentGroup
        from textbook.models import Article, ArticleQuiz, Section

        # Своё медиа: иначе у файла задачи окажется имя от прошлого прогона.
        self.media = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.media, ignore_errors=True)
        media_override = override_settings(MEDIA_ROOT=self.media)
        media_override.enable()
        self.addCleanup(media_override.disable)

        User = get_user_model()
        self.group = StudentGroup.objects.create(name='10В')
        self.pupil = User.objects.create_user(
            'pupil', password='pwd', last_name='Иванов', first_name='Пётр')
        Profile.objects.create(user=self.pupil, group=self.group)
        self.teacher = User.objects.create_superuser('teacher', password='pwd')

        self.section = Section.objects.create(title='Графы', slug='grafy', order=3)

        self.practicum = Quiz.objects.create(title='Практикум графов',
                                             quiz_type='standard')
        self.section.practicum_quiz = self.practicum
        self.section.save(update_fields=['practicum_quiz'])
        self.practicum_q = Question.objects.create(
            quiz=self.practicum, title='Задача практикума', text='Условие',
            question_type='choice', points=2)
        Choice.objects.create(question=self.practicum_q, text='неверный',
                              is_correct=False)
        Choice.objects.create(question=self.practicum_q, text='верный',
                              is_correct=True)
        self.practicum_file = QuestionFile.objects.create(
            question=self.practicum_q,
            file=SimpleUploadedFile('data.txt', b'123'))

        article = Article.objects.create(
            track='material', section=self.section, slug='grafy-urok',
            title='Урок про графы', order=1)
        self.selfcheck = Quiz.objects.create(
            title='Самопроверка урока', quiz_type='standard', is_self_check=True)
        ArticleQuiz.objects.create(article=article, quiz=self.selfcheck)
        self.selfcheck_q = Question.objects.create(
            quiz=self.selfcheck, title='Вопрос самопроверки', text='Сколько?',
            question_type='text', correct_text_answer='PREVIEW-SECRET')
        from .models import TestCase as QuizTestCase
        self.code_q = Question.objects.create(
            quiz=self.selfcheck, title='Код', text='Напишите',
            question_type='code')
        QuizTestCase.objects.create(question=self.code_q, input_data='2',
                                    output_data='OUT-UNIQUE')

        self.work = Quiz.objects.create(
            title='Работа по графам', quiz_type='classwork', section=self.section,
            check_minutes=30, slug='cw-teacher')

    def _login(self):
        self.client.force_login(self.teacher)

    def _panel(self):
        return f'/classwork/{self.work.pk}/panel/?group={self.group.pk}'

    def test_student_never_reaches_the_teacher_pages(self):
        self.client.force_login(self.pupil)
        urls = (
            '/classwork/',
            '/classwork/new/',
            '/classwork/import/',
            f'/classwork/{self.work.pk}/edit/',
            f'/classwork/{self.work.pk}/preview/',
            f'/classwork/{self.work.pk}/try/',
        )
        for url in urls:
            with self.subTest(url=url):
                response = self.client.get(url)
                self.assertEqual(response.status_code, 302)
                self.assertIn('/accounts/login/', response['Location'])

    def test_create_makes_a_classwork_with_section_and_minutes(self):
        self._login()
        response = self.client.post('/classwork/new/', {
            'title': 'Новая работа', 'section': self.section.pk, 'minutes': '25',
        })
        quiz = Quiz.objects.get(title='Новая работа')
        self.assertEqual(quiz.quiz_type, 'classwork')
        self.assertEqual(quiz.section_id, self.section.pk)
        self.assertEqual(quiz.check_minutes, 25)
        self.assertEqual(quiz.max_attempts, 1)
        self.assertRedirects(response, f'/classwork/{quiz.pk}/edit/',
                             fetch_redirect_response=False)

        # Пустое название работу не создаёт.
        before = Quiz.objects.filter(quiz_type='classwork').count()
        response = self.client.post('/classwork/new/', {'title': '  '})
        self.assertRedirects(response, '/classwork/', fetch_redirect_response=False)
        self.assertEqual(Quiz.objects.filter(quiz_type='classwork').count(), before)

    def test_import_creates_the_work_and_keeps_the_section(self):
        from django.core.files.uploadedfile import SimpleUploadedFile

        payload = {
            'quiz': {'title': 'Из JSON'},
            'questions': [
                {'text': 'Выбери', 'question_type': 'choice',
                 'choices': [{'text': 'да', 'is_correct': True}]},
                {'text': 'Ответь', 'question_type': 'text',
                 'correct_text_answer': '42'},
            ],
        }
        upload = SimpleUploadedFile(
            'work.json',
            json.dumps(payload, ensure_ascii=False).encode('utf-8'),
            content_type='application/json')
        self._login()
        response = self.client.post('/classwork/import/', {
            'file': upload, 'section': self.section.pk,
        })
        quiz = Quiz.objects.get(title='Из JSON')
        self.assertEqual(quiz.quiz_type, 'classwork')
        self.assertEqual(quiz.section_id, self.section.pk)
        self.assertEqual(quiz.questions.count(), 2)
        self.assertRedirects(response, f'/classwork/{quiz.pk}/edit/',
                             fetch_redirect_response=False)

    def test_broken_json_does_not_create_a_work(self):
        from django.core.files.uploadedfile import SimpleUploadedFile

        before = Quiz.objects.count()
        upload = SimpleUploadedFile('bad.json', b'{not json',
                                    content_type='application/json')
        self._login()
        response = self.client.post('/classwork/import/', {'file': upload},
                                    follow=True)
        self.assertContains(response, 'не читается как JSON')
        self.assertEqual(Quiz.objects.count(), before)

    def test_edit_lists_the_block_sources_with_the_practicum_warning(self):
        self._login()
        response = self.client.get(f'/classwork/{self.work.pk}/edit/')
        self.assertContains(response, 'Практикум блока')
        self.assertContains(response, 'Задачи практикума ученики решали дома')
        self.assertContains(response, 'Самопроверка: Урок про графы')

    def test_add_copies_the_question_and_leaves_the_source_intact(self):
        self._login()
        response = self.client.post(f'/classwork/{self.work.pk}/edit/', {
            'action': 'add', 'add': [self.practicum_q.pk, self.selfcheck_q.pk],
        })
        self.assertRedirects(response, f'/classwork/{self.work.pk}/edit/',
                             fetch_redirect_response=False)

        copy = Question.objects.get(quiz=self.work, title='Задача практикума')
        self.assertNotEqual(copy.pk, self.practicum_q.pk)
        self.assertEqual(copy.quiz_id, self.work.pk)
        self.assertEqual(list(copy.choices.values_list('text', flat=True)),
                         ['неверный', 'верный'])
        self.assertEqual(copy.choices.filter(is_correct=True).count(), 1)
        # Флаги банка ЕГЭ не переносятся.
        self.assertFalse(copy.classroom_only or copy.exam_only)
        self.assertEqual(copy.external_id, '')
        # Оригинал не тронут.
        self.assertEqual(self.practicum_q.choices.count(), 2)
        self.assertEqual(self.work.questions.count(), 2)

    def test_copy_question_shares_the_file_reference(self):
        from . import classwork

        copy = classwork.copy_question(self.practicum_q, self.work)
        copied_file = QuestionFile.objects.get(question=copy)
        self.assertEqual(copied_file.file.name, self.practicum_file.file.name)
        # Файл не переписан: та же запись на диске на месте.
        self.assertTrue(self.practicum_file.file.storage.exists(
            self.practicum_file.file.name))

    def test_remove_deletes_the_question_until_the_work_is_written(self):
        from . import classwork

        copy = classwork.copy_question(self.practicum_q, self.work)
        self._login()
        response = self.client.post(f'/classwork/{self.work.pk}/edit/', {
            'action': 'remove', 'question': copy.pk,
        })
        self.assertRedirects(response, f'/classwork/{self.work.pk}/edit/',
                             fetch_redirect_response=False)
        self.assertFalse(Question.objects.filter(pk=copy.pk).exists())

        kept = Question.objects.create(quiz=self.work, text='Остаётся',
                                       question_type='text')
        ClassworkAttempt.objects.create(
            user=self.pupil, quiz=self.work,
            deadline=timezone.now() + timedelta(minutes=10))
        response = self.client.post(f'/classwork/{self.work.pk}/edit/', {
            'action': 'remove', 'question': kept.pk,
        }, follow=True)
        self.assertContains(response, 'Работу уже писали')
        self.assertTrue(Question.objects.filter(pk=kept.pk).exists())

    def test_teacher_probe_does_not_count_as_answers(self):
        from . import classwork

        copy = classwork.copy_question(self.practicum_q, self.work)
        self._login()
        self.client.post(f'/classwork/{self.work.pk}/try/')

        # Проба учителя – не ответы учеников: задача убирается.
        self.assertFalse(classwork.has_answers(self.work))
        response = self.client.post(f'/classwork/{self.work.pk}/edit/', {
            'action': 'remove', 'question': copy.pk,
        })
        self.assertRedirects(response, f'/classwork/{self.work.pk}/edit/',
                             fetch_redirect_response=False)
        self.assertFalse(Question.objects.filter(pk=copy.pk).exists())

        # Попытка ученика запирает банк.
        ClassworkAttempt.objects.create(
            user=self.pupil, quiz=self.work,
            deadline=timezone.now() + timedelta(minutes=10))
        self.assertTrue(classwork.has_answers(self.work))

    def test_preview_shows_the_answers(self):
        from . import classwork

        classwork.copy_question(self.practicum_q, self.work)
        classwork.copy_question(self.selfcheck_q, self.work)
        classwork.copy_question(self.code_q, self.work)

        self._login()
        response = self.client.get(f'/classwork/{self.work.pk}/preview/')
        html = response.content.decode()
        self.assertIn('PREVIEW-SECRET', html)
        self.assertIn('OUT-UNIQUE', html)
        self.assertIn('верный', html)
        self.assertIn('неверный', html)

    def test_try_replaces_the_teacher_attempt_and_marks_the_page(self):
        self._login()
        response = self.client.post(f'/classwork/{self.work.pk}/try/')
        attempt = ClassworkAttempt.objects.get(user=self.teacher, quiz=self.work)
        self.assertRedirects(response, f'/classwork/a/{attempt.pk}/',
                             fetch_redirect_response=False)
        self.assertGreater(attempt.deadline, timezone.now())
        first_pk = attempt.pk

        # Старая попытка и её результат стираются: в пульте учителя нет.
        self.client.post(f'/classwork/a/{first_pk}/finish/',
                         data=json.dumps({'answers': {}}),
                         content_type='application/json')
        result_id = ClassworkAttempt.objects.get(pk=first_pk).result_id
        self.assertIsNotNone(result_id)

        self.client.post(f'/classwork/{self.work.pk}/try/')
        self.assertFalse(ClassworkAttempt.objects.filter(pk=first_pk).exists())
        self.assertFalse(UserResult.objects.filter(pk=result_id).exists())
        attempt = ClassworkAttempt.objects.get(user=self.teacher, quiz=self.work)
        self.assertNotEqual(attempt.pk, first_pk)

        response = self.client.get(f'/classwork/a/{attempt.pk}/')
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'как ученик')

    def test_schedule_opens_the_window_later_and_cancel_removes_it(self):
        from . import classwork

        self._login()
        start = timezone.localtime(
            timezone.now() + timedelta(hours=1)).strftime('%Y-%m-%dT%H:%M')
        response = self.client.post(f'/classwork/{self.work.pk}/control/', {
            'action': 'schedule', 'group': self.group.pk, 'start': start,
            'next': self._panel(),
        })
        self.assertRedirects(response, self._panel(),
                             fetch_redirect_response=False)
        assignment = QuizAssignment.objects.get(quiz=self.work, group=self.group)
        self.assertGreater(assignment.start_date, timezone.now())
        self.assertIsNone(assignment.end_date)
        self.assertFalse(classwork.window_open(self.work, self.pupil))

        response = self.client.get(self._panel())
        self.assertContains(response, 'Запланирована')
        self.assertContains(response, 'Отменить')

        self.client.post(f'/classwork/{self.work.pk}/control/', {
            'action': 'cancel', 'group': self.group.pk, 'next': self._panel(),
        })
        self.assertFalse(QuizAssignment.objects.filter(
            quiz=self.work, group=self.group).exists())

    def test_schedule_rejects_the_end_before_the_start(self):
        self._login()
        start = timezone.localtime(
            timezone.now() + timedelta(hours=2)).strftime('%Y-%m-%dT%H:%M')
        end = timezone.localtime(
            timezone.now() + timedelta(hours=1)).strftime('%Y-%m-%dT%H:%M')
        response = self.client.post(f'/classwork/{self.work.pk}/control/', {
            'action': 'schedule', 'group': self.group.pk, 'start': start,
            'end': end, 'next': self._panel(),
        }, follow=True)
        self.assertContains(response, 'Конец раньше начала')
        self.assertFalse(QuizAssignment.objects.filter(quiz=self.work).exists())

    def test_cancel_refuses_a_started_work(self):
        self._login()
        self.client.post(f'/classwork/{self.work.pk}/control/', {
            'action': 'start', 'group': self.group.pk,
        })
        ClassworkAttempt.objects.create(
            user=self.pupil, quiz=self.work,
            deadline=timezone.now() + timedelta(minutes=10))

        response = self.client.post(f'/classwork/{self.work.pk}/control/', {
            'action': 'cancel', 'group': self.group.pk, 'next': self._panel(),
        }, follow=True)
        self.assertContains(response, 'её можно только закрыть')
        self.assertTrue(QuizAssignment.objects.filter(
            quiz=self.work, group=self.group).exists())


@override_settings(STORAGES={
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
})
class ClassworkSidebarTests(TestCase):
    """Карточки самостоятельных блока в боковой панели статьи учебника."""

    def setUp(self):
        from accounts.models import Profile, StudentGroup

        User = get_user_model()
        self.group = StudentGroup.objects.create(name='10Г')
        self.pupil = User.objects.create_user('sidebar_pupil', password='pwd')
        Profile.objects.create(user=self.pupil, group=self.group)
        self.loner = User.objects.create_user('sidebar_loner', password='pwd')
        Profile.objects.create(user=self.loner)
        self.teacher = User.objects.create_superuser('sidebar_teacher', password='pwd')

        self.section = Section.objects.create(
            title='Графы', slug='sidebar-graphs', order=1, is_published=True)
        self.article = Article.objects.create(
            section=self.section, slug='sidebar-lesson', title='Урок про графы',
            order=1, is_published=True)
        self.work = Quiz.objects.create(
            title='Графы на уроке', quiz_type='classwork', section=self.section,
            check_minutes=30, slug='cw-sidebar')
        self.q1 = Question.objects.create(
            quiz=self.work, text='Раз', question_type='text',
            correct_text_answer='1', points=2)
        self.q2 = Question.objects.create(
            quiz=self.work, text='Два', question_type='text',
            correct_text_answer='2', points=3)

    # --- помощники ---

    def _window(self, start=None, end=None):
        return QuizAssignment.objects.create(
            quiz=self.work, group=self.group,
            start_date=start or timezone.now() - timedelta(minutes=1), end_date=end)

    def _cards(self, user=None):
        from . import classwork

        return classwork.section_cards(user or self.pupil, self.section)

    def _attempt(self, user=None, finished=False, result=None):
        return ClassworkAttempt.objects.create(
            user=user or self.pupil, quiz=self.work,
            deadline=timezone.now() + timedelta(minutes=30),
            finished_at=timezone.now() if finished else None, result=result)

    # --- section_cards ---

    def test_unassigned_work_is_hidden(self):
        self.assertEqual(self._cards(), [])

    def test_open_window_is_open(self):
        self._window()
        card, = self._cards()
        self.assertEqual(card['state'], 'open')
        self.assertEqual(card['url'], f'/classwork/{self.work.pk}/')
        self.assertIsNone(card['score'])

    def test_future_window_is_scheduled(self):
        window = self._window(start=timezone.now() + timedelta(hours=2))
        card, = self._cards()
        self.assertEqual(card['state'], 'scheduled')
        self.assertIsNone(card['url'])
        self.assertEqual(card['starts_at'], window.start_date)

    def test_started_attempt_is_writing(self):
        self._window()
        attempt = self._attempt()
        card, = self._cards()
        self.assertEqual(card['state'], 'writing')
        self.assertEqual(card['url'], f'/classwork/a/{attempt.pk}/')

    def test_finished_attempt_has_score_and_max(self):
        from . import classwork

        self._window()
        result = UserResult.objects.create(user=self.pupil, quiz=self.work, score=0)
        UserAnswer.objects.create(user_result=result, question=self.q2, is_correct=True)
        attempt = self._attempt(finished=True, result=result)

        card, = self._cards()
        self.assertEqual(card['state'], 'finished')
        self.assertEqual(card['url'], f'/classwork/a/{attempt.pk}/result/')
        self.assertEqual(card['score'], 3)
        self.assertEqual(card['max'], 5)
        self.assertEqual(card['score'], classwork.score(result))

    def test_closed_window_without_attempt_is_missed(self):
        now = timezone.now()
        self._window(start=now - timedelta(hours=2), end=now - timedelta(hours=1))
        card, = self._cards()
        self.assertEqual(card['state'], 'missed')
        self.assertIsNone(card['url'])

    def test_superuser_sees_the_work_without_assignment(self):
        card, = self._cards(self.teacher)
        self.assertEqual(card['role'], 'teacher')
        self.assertEqual(card['count'], 2)
        self.assertEqual(card['url'], f'/classwork/{self.work.pk}/panel/')
        self.assertEqual(card['edit_url'], f'/classwork/{self.work.pk}/edit/')
        self.assertEqual(card['preview_url'], f'/classwork/{self.work.pk}/preview/')

    # --- страница статьи ---

    def _html(self):
        return self.client.get(self.article.get_absolute_url()).content.decode()

    def test_student_sees_assigned_work_in_sidebar(self):
        self._window()
        self.client.force_login(self.pupil)
        html = self._html()
        self.assertIn('Графы на уроке', html)
        self.assertIn('Идёт сейчас – начать', html)

    def test_student_without_assignment_sees_no_card(self):
        self.client.force_login(self.loner)
        html = self._html()
        self.assertNotIn('Графы на уроке', html)
        self.assertNotIn('Самостоятельная работа', html)

    def test_teacher_gets_the_create_link(self):
        self.client.force_login(self.teacher)
        html = self._html()
        self.assertIn('+ Самостоятельная по блоку', html)
        self.assertIn('?section=sidebar-graphs', html)
        self.assertIn('Пульт', html)


@override_settings(STORAGES={
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
})
class ClassworkBankTests(TestCase):
    """
    Банк задач и жеребьёвка самостоятельной.

    У работы есть банк, а каждый ученик получает свой случайный набор из n
    задач, разложенный по темам как можно ровнее. Набор фиксируется при старте
    и не меняется при перезагрузке: соседи по парте решают разное, и сверять
    работы можно по одним и тем же номерам.
    """

    def setUp(self):
        from accounts.models import Profile, StudentGroup

        User = get_user_model()
        self.group = StudentGroup.objects.create(name='10Б')
        self.pupil = User.objects.create_user('bank_pupil', password='pwd')
        Profile.objects.create(user=self.pupil, group=self.group)
        self.other = User.objects.create_user('bank_other', password='pwd')
        Profile.objects.create(user=self.other, group=self.group)
        self.teacher = User.objects.create_superuser('bank_teacher', password='pwd')

        self.work = Quiz.objects.create(title='Банк', quiz_type='classwork',
                                        check_minutes=30, slug='cw-bank')
        self.questions = []
        # Четыре темы по пять задач – ровно столько, чтобы круговой отбор было
        # на чём проверить. Баллы разные: максимум попытки – сумма её задач.
        for topic in ('AND/OR', 'Сдвиги', 'Циклы', 'Строки'):
            for index in range(5):
                self.questions.append(Question.objects.create(
                    quiz=self.work, title=f'{topic} {index}', text=f'{topic} {index}',
                    question_type='text', correct_text_answer=str(index),
                    topic=topic, points=index + 1))

    # --- помощники ---

    def _open(self):
        self.client.force_login(self.teacher)
        self.client.post(f'/classwork/{self.work.pk}/control/',
                         {'action': 'start', 'group': self.group.pk})

    def _start(self, user=None, seed=None):
        from unittest import mock

        from . import classwork

        self.client.force_login(user or self.pupil)
        if seed is not None:
            import random

            rng = random.Random(seed)
            with mock.patch.object(classwork.random, 'shuffle', new=rng.shuffle):
                self.client.post(f'/classwork/{self.work.pk}/start/')
        else:
            self.client.post(f'/classwork/{self.work.pk}/start/')
        return ClassworkAttempt.objects.get(user=user or self.pupil, quiz=self.work)

    def _bank_order(self):
        from .views import _sort_questions

        questions = list(self.work.questions.all())
        _sort_questions(self.work, questions)
        return [question.id for question in questions]

    def _topic_of(self, ids):
        from collections import Counter

        topics = dict(self.work.questions.values_list('id', 'topic'))
        return Counter(topics[pk] for pk in ids)

    def _size(self, number):
        """Размер жеребьёвки – в базу: вьюха читает работу заново."""
        self.work.classwork_size = number
        self.work.save(update_fields=['classwork_size'])

    # --- pick ---

    def test_pick_spreads_the_six_tasks_over_the_topics(self):
        import random

        from . import classwork

        self._size(6)
        ids = classwork.pick(self.work, random.Random(1))

        self.assertEqual(len(ids), 6)
        self.assertEqual(len(set(ids)), 6)
        # Четыре темы по одной плюс две темы по второй задаче.
        self.assertEqual(sorted(self._topic_of(ids).values()), [1, 1, 2, 2])

    def test_pick_one_per_topic_when_size_equals_the_topic_count(self):
        import random

        from . import classwork

        self._size(4)
        ids = classwork.pick(self.work, random.Random(1))

        self.assertEqual(sorted(self._topic_of(ids).values()), [1, 1, 1, 1])

    def test_pick_returns_the_whole_bank_in_bank_order(self):
        import random

        from . import classwork

        self._size(None)
        self.assertEqual(classwork.pick(self.work, random.Random(1)), self._bank_order())

        # Больше банка – тоже весь банк: число правят до того, как он набран.
        self._size(25)
        self.assertEqual(classwork.pick(self.work, random.Random(1)), self._bank_order())

    def test_questions_without_topic_are_their_own_group(self):
        import random

        from . import classwork

        quiz = Quiz.objects.create(title='Без тем', quiz_type='classwork')
        for topic in ('A', 'B'):
            for index in range(2):
                Question.objects.create(quiz=quiz, text=f'{topic}{index}',
                                        question_type='text', topic=topic)
        for index in range(2):
            Question.objects.create(quiz=quiz, text=f'нет{index}',
                                    question_type='text', topic='')
        quiz.classwork_size = 3

        ids = classwork.pick(quiz, random.Random(3))
        topics = dict(quiz.questions.values_list('id', 'topic'))
        self.assertEqual(sorted(topics[pk] for pk in ids), ['', 'A', 'B'])

    # --- старт и страница работы ---

    def test_start_fixes_the_set_and_reloading_does_not_change_it(self):
        self._size(6)
        self._open()
        attempt = self._start(seed=1)
        chosen = list(attempt.questions)
        self.assertEqual(len(chosen), 6)

        self.client.force_login(self.pupil)
        self.client.get(f'/classwork/a/{attempt.pk}/')
        self.client.get(f'/classwork/a/{attempt.pk}/')
        attempt.refresh_from_db()
        self.assertEqual(attempt.questions, chosen)

    def test_two_students_get_different_sets(self):
        self._size(6)
        self._open()
        first = self._start(self.pupil, seed=1)
        second = self._start(self.other, seed=2)
        self.assertNotEqual(set(first.questions), set(second.questions))

    def test_work_page_shows_only_the_students_own_tasks(self):
        self._size(6)
        self._open()
        attempt = self._start(seed=1)
        own = set(attempt.questions)

        self.client.force_login(self.pupil)
        html = self.client.get(f'/classwork/a/{attempt.pk}/').content.decode()
        for question in self.questions:
            with self.subTest(question=question.title):
                if question.id in own:
                    self.assertIn(question.get_title(), html)
                else:
                    self.assertNotIn(question.get_title(), html)

    # --- черновик, сдача и балл ---

    def test_draft_discards_the_answer_to_a_task_outside_the_set(self):
        self._size(6)
        self._open()
        attempt = self._start(seed=1)
        foreign = next(question for question in self.questions
                       if question.id not in attempt.questions)

        self.client.force_login(self.pupil)
        self.client.post(
            f'/classwork/a/{attempt.pk}/save/',
            data=json.dumps({'answers': {str(foreign.pk): '42'}}),
            content_type='application/json')

        attempt.refresh_from_db()
        self.assertEqual(attempt.answers, {})

    def test_finish_writes_answers_only_for_the_set_and_max_counts_them(self):
        from . import classwork

        self._size(6)
        self._open()
        attempt = self._start(seed=1)
        questions = classwork.attempt_questions(attempt)
        expected_max = sum(question.points for question in questions)

        answers = {str(question.id): question.correct_text_answer for question in questions}
        self.client.force_login(self.pupil)
        self.client.post(f'/classwork/a/{attempt.pk}/finish/',
                         data=json.dumps({'answers': answers}),
                         content_type='application/json')

        attempt.refresh_from_db()
        rows = UserAnswer.objects.filter(user_result=attempt.result)
        self.assertEqual(rows.count(), len(questions))
        self.assertEqual(set(rows.values_list('question_id', flat=True)),
                         set(attempt.questions))

        payload = self.client.get(f'/classwork/a/{attempt.pk}/score/').json()
        self.assertEqual(payload['max'], expected_max)

    def test_old_attempt_without_a_set_uses_the_whole_work(self):
        self._open()
        attempt = ClassworkAttempt.objects.create(
            user=self.other, quiz=self.work,
            deadline=timezone.now() + timedelta(minutes=10))

        self.client.force_login(self.other)
        self.client.post(f'/classwork/a/{attempt.pk}/finish/',
                         data=json.dumps({'answers': {}}),
                         content_type='application/json')

        attempt.refresh_from_db()
        self.assertEqual(
            UserAnswer.objects.filter(user_result=attempt.result).count(), 20)

    # --- учительская страница задач ---

    def test_edit_saves_the_draw_size(self):
        self.client.force_login(self.teacher)
        response = self.client.post(f'/classwork/{self.work.pk}/edit/', {
            'action': 'meta', 'title': 'Банк', 'minutes': '30', 'classwork_size': '6',
        })
        self.assertRedirects(response, f'/classwork/{self.work.pk}/edit/',
                             fetch_redirect_response=False)
        self.work.refresh_from_db()
        self.assertEqual(self.work.classwork_size, 6)

        # 0 и мусор значат «все».
        self.client.post(f'/classwork/{self.work.pk}/edit/', {
            'action': 'meta', 'title': 'Банк', 'classwork_size': '0',
        })
        self.work.refresh_from_db()
        self.assertIsNone(self.work.classwork_size)

    def test_edit_saves_topics_and_points(self):
        first, second = self.questions[0], self.questions[1]
        self.client.force_login(self.teacher)
        response = self.client.post(f'/classwork/{self.work.pk}/edit/', {
            'action': 'topics',
            f'topic_{first.pk}': '  Новая тема  ',
            f'points_{first.pk}': '7',
            f'topic_{second.pk}': '',
            f'points_{second.pk}': '10',
        })
        self.assertRedirects(response, f'/classwork/{self.work.pk}/edit/',
                             fetch_redirect_response=False)
        first.refresh_from_db()
        second.refresh_from_db()
        self.assertEqual(first.topic, 'Новая тема')
        self.assertEqual(first.points, 7)
        self.assertEqual(second.topic, '')
        self.assertEqual(second.points, 10)

    # --- импорт ---

    def test_import_reads_topic_points_and_the_draw_size(self):
        from . import classwork

        payload = {
            'quiz': {'title': 'Из JSON с банком', 'classwork_size': 2},
            'questions': [
                {'text': 'Один', 'question_type': 'text',
                 'correct_text_answer': '1', 'topic': 'Графы', 'points': 3},
                {'text': 'Два', 'question_type': 'text',
                 'correct_text_answer': '2'},
            ],
        }
        quiz = classwork.import_json(payload, None)
        self.assertEqual(quiz.classwork_size, 2)
        first, second = quiz.questions.order_by('id')
        self.assertEqual((first.topic, first.points), ('Графы', 3))
        self.assertEqual((second.topic, second.points), ('', 1))


class ClassworkSeedBlock6Tests(TestCase):
    """Первый банк самостоятельной: 20 задач с кодом, 4 темы, каждому 5."""

    def setUp(self):
        self.section = Section.objects.create(slug='blok-6', title='Блок 6')

    def test_bank_is_complete_and_idempotent(self):
        call_command('seed_classwork_block6')
        quiz = Quiz.objects.get(slug='classwork-blok-6')
        questions = quiz.questions.all()

        self.assertEqual(questions.count(), 20)
        self.assertEqual(
            set(questions.values_list('topic', flat=True)),
            {'AND, OR, XOR, NOT', 'Сдвиги', 'Маски', 'Быстрые вычисления'})
        self.assertEqual(questions.filter(question_type='code').count(), 20)
        self.assertEqual(questions.filter(question_type='text').count(), 0)
        self.assertEqual(
            sum(questions.values_list('points', flat=True)), 20)
        self.assertEqual(quiz.classwork_size, 5)
        self.assertEqual(quiz.section, self.section)

        call_command('seed_classwork_block6')
        self.assertEqual(Quiz.objects.filter(slug='classwork-blok-6').count(), 1)
        self.assertEqual(quiz.questions.count(), 20)

    def test_short_tasks_have_one_test_without_input(self):
        call_command('seed_classwork_block6')
        quiz = Quiz.objects.get(slug='classwork-blok-6')

        question = quiz.questions.get(title='Побитовое И')
        self.assertEqual(question.question_type, 'code')
        self.assertIsNone(question.correct_text_answer)
        self.assertIsNone(question.alternative_answers)
        tests = list(question.test_cases.all())
        self.assertEqual(len(tests), 1)
        self.assertEqual(tests[0].input_data, '')
        # Столбик из 45, 27 и 45 & 27: ожидание собираем format, а не руками.
        self.assertEqual(tests[0].output_data, '\n'.join(
            format(value, '08b') for value in (45, 27, 45 & 27)))
        self.assertNotIn(tests[0].output_data, question.text)

        self.assertTrue(ege_scoring.outputs_match(
            quiz.questions.get(
                title='Умножение сдвигом').test_cases.get().output_data, '5 3'))
        self.assertTrue(ege_scoring.outputs_match(
            quiz.questions.get(
                title='Сдвиг вправо').test_cases.get().output_data, '8'))

    def test_input_tasks_keep_four_tests(self):
        call_command('seed_classwork_block6')
        quiz = Quiz.objects.get(slug='classwork-blok-6')

        question = quiz.questions.get(title='Общие флаги')
        self.assertEqual(question.test_cases.count(), 4)
        first = question.test_cases.order_by('id').first()
        self.assertEqual(
            first.output_data, _run(CODE['Общие флаги'], first.input_data))

    def test_hint_tasks_print_the_bit_columns(self):
        call_command('seed_classwork_block6')
        quiz = Quiz.objects.get(slug='classwork-blok-6')

        outputs = {
            'Исключающее ИЛИ': '00110100\n00010011\n00100111',
            'Побитовое НЕ': '00100101\n11011010',
            'Погасить младшую единицу': '01101100\n01100000',
        }
        for title, expected in outputs.items():
            with self.subTest(title=title):
                question = quiz.questions.get(title=title)
                self.assertEqual(question.test_cases.get().output_data, expected)
                self.assertIn("format(x, '08b')", question.text)

    def test_flags_task_explains_itself_without_the_neighbour(self):
        call_command('seed_classwork_block6')
        question = Quiz.objects.get(slug='classwork-blok-6').questions.get(
            title='Флаги не у всех')
        self.assertNotIn('Теперь', question.text)

    def test_teacher_probe_does_not_freeze_the_tests(self):
        call_command('seed_classwork_block6')
        quiz = Quiz.objects.get(slug='classwork-blok-6')
        old = quiz.questions.get(title='Побитовое И').test_cases.get()

        User = get_user_model()
        ClassworkAttempt.objects.create(
            user=User.objects.create_superuser('seed_teacher', password='pwd'),
            quiz=quiz, deadline=timezone.now() + timedelta(minutes=10))
        call_command('seed_classwork_block6')
        question = quiz.questions.get(title='Побитовое И')
        self.assertNotEqual(question.test_cases.get().pk, old.pk)

        ClassworkAttempt.objects.create(
            user=User.objects.create_user('seed_pupil', password='pwd'),
            quiz=quiz, deadline=timezone.now() + timedelta(minutes=10))
        current = question.test_cases.get().pk
        call_command('seed_classwork_block6')
        self.assertEqual(
            quiz.questions.get(title='Побитовое И').test_cases.get().pk,
            current)


NO_MANIFEST_STATIC = override_settings(STORAGES={
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
})


@NO_MANIFEST_STATIC
class MockExamTests(TestCase):
    """Пробник: вариант открывается по времени, окно спрашивает и напоминает."""

    def setUp(self):
        from django.urls import reverse
        from accounts.models import Profile, StudentGroup

        User = get_user_model()
        self.reverse = reverse
        self.key_group = StudentGroup.objects.create(
            name='Пробник', join_code='ЕГЭ',
            join_code_until=timezone.now() + timedelta(days=7))
        self.class_a = StudentGroup.objects.create(name='10А')
        self.quiz = Quiz.objects.create(
            title='Пробный ЕГЭ №1', quiz_type='exam', exam_mode='exam', is_public=True,
            signup_text='Пробник в пятницу. Ответьте, пожалуйста.',
            signup_group=self.key_group,
            start_date=timezone.now() + timedelta(days=2))
        self.user = User.objects.create_user('pupil', password='pw')
        Profile.objects.create(user=self.user, group=self.class_a)
        self.key_user = User.objects.create_user('key_pupil', password='pw')
        Profile.objects.create(user=self.key_user, group=self.key_group)
        self.teacher = User.objects.create_superuser('mock_teacher', 't@x.ru', 'pw')

    def test_closed_until_start(self):
        self.client.force_login(self.user)
        url = self.reverse('ege:ege_detail', args=[self.quiz.id])
        # Страница и все эндпоинты решения закрыты до открытия
        self.assertEqual(self.client.get(url).status_code, 302)
        for name in ('ege:ege_finish', 'ege:ege_check', 'ege:ege_save_time'):
            response = self.client.post(self.reverse(name, args=[self.quiz.id]),
                                        data='{}', content_type='application/json')
            self.assertEqual(response.status_code, 403, name)
        # Учитель проходит всегда
        self.client.force_login(self.teacher)
        self.assertEqual(self.client.get(url).status_code, 200)

    def test_open_after_start(self):
        self.quiz.start_date = timezone.now() - timedelta(minutes=1)
        self.quiz.save(update_fields=['start_date'])
        self.client.force_login(self.user)
        response = self.client.get(self.reverse('ege:ege_detail', args=[self.quiz.id]))
        self.assertEqual(response.status_code, 200)

    def test_started_attempt_survives_end_date(self):
        # До сдачи ответы живут только в браузере: 403 на «Завершить» после
        # end_date стёр бы весь экзамен у того, кто сел за минуту до конца.
        self.quiz.start_date = timezone.now() - timedelta(hours=5)
        self.quiz.end_date = timezone.now() - timedelta(minutes=1)
        self.quiz.save(update_fields=['start_date', 'end_date'])
        self.client.force_login(self.user)
        detail = self.reverse('ege:ege_detail', args=[self.quiz.id])

        # Попытки нет – вход закрыт, как прежде
        self.assertEqual(self.client.get(detail).status_code, 302)

        # Попытка начата – страница и завершение открыты
        session = self.client.session
        session[f'ege_{self.quiz.id}_start'] = timezone.now().isoformat()
        session.save()
        self.assertEqual(self.client.get(detail).status_code, 200)
        response = self.client.post(
            self.reverse('ege:ege_finish', args=[self.quiz.id]),
            data='{"answers": {}}', content_type='application/json')
        self.assertEqual(response.status_code, 200)
        self.assertTrue(UserResult.objects.filter(user=self.user, quiz=self.quiz).exists())

    def test_signup_saved_and_can_change(self):
        url = self.reverse('ege:ege_mock_signup', args=[self.quiz.id])
        # Чужому классу окно не показывают и ответ не принимают
        self.client.force_login(self.user)
        self.assertEqual(self.client.post(url, {'answer': 'yes'}).status_code, 403)
        self.client.force_login(self.key_user)
        self.assertEqual(self.client.post(url, {'answer': 'yes'}).status_code, 200)
        self.assertEqual(MockExamSignup.objects.get(quiz=self.quiz, user=self.key_user).answer, 'yes')
        self.client.post(url, {'answer': 'no'})
        self.assertEqual(MockExamSignup.objects.get(quiz=self.quiz, user=self.key_user).answer, 'no')
        self.assertEqual(self.client.post(url, {'answer': 'maybe'}).status_code, 400)

    def test_modal_context(self):
        # Окно видит только ученик класса-ключа: остальным пробник не объявлен
        self.client.force_login(self.user)
        self.assertNotIn('MOCK_EXAM', self.client.get('/').context)

        self.client.force_login(self.key_user)
        response = self.client.get('/')
        self.assertEqual(response.context['MOCK_EXAM']['answer'], '')
        self.assertFalse(response.context['MOCK_EXAM']['is_open'])

        # «Буду» убирает вопрос и включает плашку-напоминание под шапкой
        url = self.reverse('ege:ege_mock_signup', args=[self.quiz.id])
        self.client.post(url, {'answer': 'yes'})
        response = self.client.get('/')
        self.assertEqual(response.context['MOCK_EXAM']['answer'], 'yes')
        self.assertContains(response, 'Перейти к варианту')
        self.assertNotContains(response, 'Не смогу')
        self.client.post(url, {'answer': 'no'})
        self.assertNotIn('MOCK_EXAM', self.client.get('/').context)

        # Учитель окна не видит
        self.client.force_login(self.teacher)
        self.assertNotIn('MOCK_EXAM', self.client.get('/').context)

    def test_admin_data_counts(self):
        from .mock_exam import admin_data
        MockExamSignup.objects.create(quiz=self.quiz, user=self.user, answer='yes')
        data = admin_data(self.quiz)
        # не ответивший ученик класса-ключа – в «будут» не попадает
        self.assertEqual((data['will'], data['pending'], data['wont']), (1, 1, 0))
        self.assertEqual({row['user'].id: row['answer'] for row in data['rows']},
                         {self.key_user.id: 'none', self.user.id: 'yes'})
        MockExamSignup.objects.create(quiz=self.quiz, user=self.key_user, answer='no')
        data = admin_data(self.quiz)
        self.assertEqual((data['will'], data['pending'], data['wont']), (1, 0, 1))

    def test_teacher_with_result_still_opens_settings(self):
        # Учитель настраивает пробник на странице варианта, даже если уже писал его
        UserResult.objects.create(user=self.teacher, quiz=self.quiz, score=0)
        self.client.force_login(self.teacher)
        response = self.client.get(self.reverse('ege:ege_detail', args=[self.quiz.id]))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, 'Пробник')

    def test_teacher_sets_date_and_group(self):
        url = self.reverse('ege:ege_mock_settings', args=[self.quiz.id])
        self.client.force_login(self.teacher)
        self.client.post(url, {
            'start_date': '2026-11-13T15:30',
            'signup_group': str(self.key_group.id),
            'signup_text': 'Приходите в пятницу',
        })
        self.quiz.refresh_from_db()
        local = timezone.localtime(self.quiz.start_date)
        self.assertEqual((local.year, local.month, local.day, local.hour, local.minute),
                         (2026, 11, 13, 15, 30))
        self.assertEqual(self.quiz.signup_group, self.key_group)
        self.assertEqual(self.quiz.signup_text, 'Приходите в пятницу')

        # Ученику настройки недоступны
        self.client.force_login(self.user)
        self.assertEqual(self.client.post(url, {'signup_text': 'x'}).status_code, 403)


class RetagScopeTests(TestCase):
    """
    retag_ege --quiz: номер сменил тему не везде (КИМ-2027 от 13.11.2026 –
    варианты kompege уже в раскладке 2026, банки ещё нет). Переезжают только
    задачи названных квизов, а сессии тренажёра – вместе со своими задачами.
    """

    def setUp(self):
        self.user = get_user_model().objects.create_user('retag', password='x')
        self.bank = Quiz.objects.create(title='Банк 10', slug='bank-10', quiz_type='bank',
                                        exam_mode='practice', is_public=True)
        self.variant = Quiz.objects.create(title='Вариант', slug='variant-k', quiz_type='exam',
                                           exam_mode='exam', is_public=True)
        self.mask = Question.objects.create(quiz=self.bank, title='Маска', text='маска',
                                            question_type='text', correct_text_answer='1',
                                            ege_number=10)
        self.text = Question.objects.create(quiz=self.variant, title='Поиск', text='слово',
                                            question_type='text', correct_text_answer='1',
                                            ege_number=10)
        self.session = PracticeSession.objects.create(user=self.user, ege_number=10, mode='exam',
                                                      finished_at=timezone.now())
        PracticeItem.objects.create(session=self.session, question=self.mask, order=0,
                                    is_correct=True, answered_at=timezone.now())
        self.empty = PracticeSession.objects.create(user=self.user, ege_number=10)

    def _retag(self, *args):
        from io import StringIO
        from django.core.management import call_command
        call_command('retag_ege', '--from', '10', *args, '--quiz', 'bank-10', stdout=StringIO())

    def test_only_named_quiz_moves_with_its_sessions(self):
        self._retag('--to', '13')
        self.mask.refresh_from_db()
        self.text.refresh_from_db()
        self.session.refresh_from_db()
        self.empty.refresh_from_db()
        self.assertEqual(self.mask.ege_number, 13)
        self.assertEqual(self.text.ege_number, 10, 'вариант не назван – не трогается')
        self.assertEqual(self.session.ege_number, 13, 'последний экзамен едет за темой')
        self.assertEqual(self.empty.ege_number, 10, 'сессия без перенесённых задач остаётся')
        self.assertIn(13, ege_stats._last_exam_by_number(self.user))

    def test_archive_unnumbers_sessions(self):
        self._retag('--archive')
        self.session.refresh_from_db()
        self.assertIsNone(self.session.ege_number)
        self.assertTrue(PracticeItem.objects.filter(question=self.mask).exists())

    def test_unknown_quiz_is_an_error(self):
        from django.core.management import CommandError, call_command
        with self.assertRaises(CommandError):
            call_command('retag_ege', '--from', '10', '--to', '13', '--quiz', 'nope', verbosity=0)
