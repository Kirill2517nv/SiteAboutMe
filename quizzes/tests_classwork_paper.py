"""Самостоятельная с листком: баллы учителя, шкала с плюсами, калькулятор."""
import io
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import SimpleTestCase, TestCase, override_settings

from quizzes import classwork
from quizzes.models import ClassworkAttempt, Question, Quiz, UserAnswer

STATIC = {
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
}


class FineScaleTests(SimpleTestCase):
    """Шкала, утверждённая для 15 баллов: каждая строка таблицы."""

    def test_every_score_of_fifteen(self):
        expected = {15: '5', 14: '5', 13: '5-', 12: '4+', 11: '4', 10: '4-',
                    9: '3+', 8: '3', 7: '3-', 6: '2+', 5: '2', 4: '2',
                    3: '2-', 2: '2-', 1: '1', 0: '1'}
        for points, grade in expected.items():
            with self.subTest(points=points):
                self.assertEqual(classwork.auto_grade(points, 15, fine=True), grade)

    def test_ordinary_works_keep_the_old_scale(self):
        self.assertEqual(classwork.auto_grade(13, 15), 5)
        self.assertEqual(classwork.auto_grade(6, 15), 2)


@override_settings(STORAGES=STATIC)
class PaperClassworkTests(TestCase):

    def setUp(self):
        from accounts.models import Profile, StudentGroup

        User = get_user_model()
        self.group = StudentGroup.objects.create(name='10В')
        self.pupil = User.objects.create_user('pupil', password='pwd', last_name='Иванов')
        Profile.objects.create(user=self.pupil, group=self.group)
        self.teacher = User.objects.create_superuser('teacher', password='pwd')
        self.work = Quiz.objects.create(
            title='Листок', quiz_type='classwork', slug='cw-paper',
            description='Буква $V$ – объём', classwork_manual_points=2)
        self.q1 = Question.objects.create(quiz=self.work, text='Первая', title='Первая',
                                          question_type='text', correct_text_answer='16')
        self.q2 = Question.objects.create(quiz=self.work, text='Вторая', title='Вторая',
                                          question_type='text', correct_text_answer='90')

    def _finish(self):
        self.client.force_login(self.teacher)
        self.client.post(f'/classwork/{self.work.pk}/control/',
                         {'action': 'start', 'group': self.group.pk})
        self.client.force_login(self.pupil)
        self.client.post(f'/classwork/{self.work.pk}/start/')
        attempt = ClassworkAttempt.objects.get(user=self.pupil, quiz=self.work)
        attempt.answers = {str(self.q1.id): '16', str(self.q2.id): '5'}
        attempt.save()
        classwork.finalize(attempt)
        attempt.refresh_from_db()
        return attempt

    def test_work_page_shows_legend_and_calculator_only_with_manual_points(self):
        self.client.force_login(self.teacher)
        self.client.post(f'/classwork/{self.work.pk}/control/',
                         {'action': 'start', 'group': self.group.pk})
        self.client.force_login(self.pupil)
        self.client.post(f'/classwork/{self.work.pk}/start/')
        attempt = ClassworkAttempt.objects.get(user=self.pupil, quiz=self.work)
        html = self.client.get(f'/classwork/a/{attempt.pk}/').content.decode()
        self.assertIn('paper-calc.js', html)
        self.assertIn('paper-legend', html)

        self.work.classwork_manual_points = 0
        self.work.save()
        html = self.client.get(f'/classwork/a/{attempt.pk}/').content.decode()
        self.assertNotIn('paper-calc.js', html)
        self.assertNotIn('Буква', html)

    def test_teacher_points_add_up_and_set_the_grade(self):
        attempt = self._finish()
        self.assertEqual(classwork.attempt_max(attempt), 6)
        self.assertEqual(classwork.score(attempt.result), 1)

        answers = {a.question_id: a for a in attempt.result.answers.all()}
        self.client.force_login(self.teacher)
        page = self.client.get(f'/quizzes/attempt/{attempt.result_id}/').content.decode()
        self.assertIn(f'name="tp_{answers[self.q1.id].id}"', page)
        self.assertIn('не проверено', page)

        # 9 зажимается до максимума 2, пустое поле – «не проверено».
        self.client.post(f'/classwork/a/{attempt.pk}/points/', {
            f'tp_{answers[self.q1.id].id}': '9',
            f'tp_{answers[self.q2.id].id}': '',
        })
        self.assertEqual(UserAnswer.objects.get(pk=answers[self.q1.id].pk).teacher_points, 2)
        self.assertIsNone(UserAnswer.objects.get(pk=answers[self.q2.id].pk).teacher_points)
        attempt.result.refresh_from_db()
        self.assertEqual(attempt.result.score, 3)

        rows = self.client.get(f'/classwork/{self.work.pk}/rows/?group={self.group.pk}')
        self.assertContains(rows, 'листок не проверен')
        self.assertNotContains(rows, 'data-grade-url')

        self.client.post(f'/classwork/a/{attempt.pk}/points/', {
            f'tp_{answers[self.q1.id].id}': '2',
            f'tp_{answers[self.q2.id].id}': '1',
        })
        attempt.refresh_from_db()
        self.assertEqual(classwork.score(attempt.result), 4)   # 4 из 6 = 67 %
        self.assertEqual(classwork.final_grade(attempt), '4-')
        rows = self.client.get(f'/classwork/{self.work.pk}/rows/?group={self.group.pk}')
        self.assertNotContains(rows, 'листок не проверен')
        self.assertContains(rows, '4-')

    def test_student_cannot_set_points(self):
        attempt = self._finish()
        answer = attempt.result.answers.first()
        self.client.force_login(self.pupil)
        self.client.post(f'/classwork/a/{attempt.pk}/points/', {f'tp_{answer.id}': '2'})
        answer.refresh_from_db()
        self.assertIsNone(answer.teacher_points)

    def test_student_result_counts_answers_and_shows_the_check_status(self):
        attempt = self._finish()
        self.client.force_login(self.pupil)
        url = f'/classwork/a/{attempt.pk}/result/'

        # Барабан – только ответы: 1 из 2, а не из 6; итога до проверки нет.
        response = self.client.get(url)
        self.assertEqual((response.context['score'], response.context['max']), (1, 2))
        self.assertContains(response, 'Учитель ещё не проверил листок')
        self.assertNotContains(response, 'Итог:')
        state = self.client.get(f'/classwork/a/{attempt.pk}/score/').json()
        self.assertEqual((state['score'], state['max']), (1, 2))

        for answer in attempt.result.answers.all():
            answer.teacher_points = 2
            answer.save()
        response = self.client.get(url)
        self.assertContains(response, 'Учитель проверил листок')
        self.assertEqual(response.context['paper']['score'], 5)     # 1 + 2 + 2 из 6
        self.assertEqual(response.context['paper']['grade'], '4+')  # 83 %
        self.assertEqual(response.context['score'], 1)              # барабан не меняется

    def test_scale_rows_match_the_grade_function(self):
        for maximum in (6, 15, 20):
            for grade, need in classwork.fine_scale_rows(maximum):
                with self.subTest(maximum=maximum, grade=grade):
                    self.assertEqual(classwork.auto_grade(need, maximum, fine=True), grade)
                    if need:
                        self.assertNotEqual(classwork.auto_grade(need - 1, maximum, fine=True), grade)

    def test_intro_shows_the_criteria(self):
        self.client.force_login(self.teacher)
        self.client.post(f'/classwork/{self.work.pk}/control/',
                         {'action': 'start', 'group': self.group.pk})
        self.client.force_login(self.pupil)
        response = self.client.get(f'/classwork/{self.work.pk}/')
        self.assertContains(response, 'Как оценивается')
        self.assertContains(response, 'Всего – 6 баллов')


class SeedBlock7Tests(TestCase):

    def test_seed_is_idempotent_and_checks_its_answers(self):
        from textbook.models import Section

        Section.objects.create(title='Блок 7', slug='blok-7', order=7)
        call_command('seed_classwork_block7', stdout=io.StringIO())
        call_command('seed_classwork_block7', stdout=io.StringIO())
        quiz = Quiz.objects.get(slug='classwork-blok-7')
        self.assertEqual(quiz.questions.count(), 10)
        self.assertEqual(quiz.classwork_manual_points, 2)
        self.assertEqual(quiz.classwork_size, 5)


class ResultReelsTests(SimpleTestCase):
    """Колесо итога встаёт на свой сектор и тормозит без рывка.

    Физика живёт в JS (static/js/result-reels.js), поэтому проверка – на JS
    (quizzes/tests_result_reels.js), запускаемая через node. Без node тест
    пропускается: на проде node нет, а тесты там гоняют.
    """

    def test_wheel_lands_on_the_score_smoothly(self):
        import shutil
        import subprocess

        node = shutil.which('node')
        if not node:
            self.skipTest('node не установлен')
        result = subprocess.run(
            [node, 'quizzes/tests_result_reels.js', 'static/js/result-reels.js'],
            capture_output=True, text=True, encoding='utf-8', timeout=60)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


@override_settings(STORAGES=STATIC)
class ReelsDebugPageTests(TestCase):

    def test_only_teacher_opens_it(self):
        User = get_user_model()
        self.client.force_login(User.objects.create_user('pupil', password='pwd'))
        self.assertEqual(self.client.get('/classwork/reels/').status_code, 302)
        self.client.force_login(User.objects.create_superuser('teacher', password='pwd'))
        response = self.client.get('/classwork/reels/')
        self.assertContains(response, 'result-reels.js')


@override_settings(STORAGES=STATIC)
class TeacherPointsInputTests(PaperClassworkTests.__base__):
    """Мусор в форме баллов не роняет страницу и не трогает обычные работы."""

    def setUp(self):
        PaperClassworkTests.setUp(self)

    def test_superscript_digit_is_ignored_not_500(self):
        attempt = PaperClassworkTests._finish(self)
        answer = attempt.result.answers.first()
        self.client.force_login(self.teacher)
        response = self.client.post(f'/classwork/a/{attempt.pk}/points/',
                                    {f'tp_{answer.id}': '²', 'tp_²': '1'})
        self.assertEqual(response.status_code, 302)
        answer.refresh_from_db()
        self.assertIsNone(answer.teacher_points)

    def test_ordinary_work_refuses_points(self):
        attempt = PaperClassworkTests._finish(self)
        self.work.classwork_manual_points = 0
        self.work.save()
        self.client.force_login(self.teacher)
        response = self.client.post(f'/classwork/a/{attempt.pk}/points/', {})
        self.assertEqual(response.status_code, 404)
