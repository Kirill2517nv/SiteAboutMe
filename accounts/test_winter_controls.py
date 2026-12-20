"""Exercise the existing assessment contracts under the pilot settings."""
from django.contrib.auth.models import User
from django.test import override_settings
from quizzes import tests as assessment

from .models import Profile, WinterCollection
from .winter import PLACES


class WinterMode:
    def setUp(self):
        super().setUp()
        teacher = getattr(self, 'teacher', None) or User.objects.create_superuser('winter-teacher')
        pupil = getattr(self, 'pupil', None) or self.user
        Profile.objects.update_or_create(user=pupil, defaults={'test_student_for': teacher, 'theme_pack': 'off'})
        WinterCollection.objects.create(user=pupil, preview=list(PLACES),
                                        choices=dict.fromkeys(PLACES, 'winter'), pending=['house'])
        self.enterContext(override_settings(DEBUG=True, WINTER_TEACHER=teacher.pk,
                                           ALLOWED_HOSTS=['127.0.0.1', 'testserver']))
        self.client.defaults['HTTP_HOST'] = '127.0.0.1'

    def assert_blind(self, response):
        self.assertContains(response, 'ny-lights ny-bulbs')
        for token in ('ny-seal', 'streakFx(', 'ny-gift', 'ny-spark'):
            self.assertNotContains(response, token)


class WinterExamTests(WinterMode, assessment.ExamAnswerTests):
    def test_both_outcomes_are_blind(self):
        for answer in ['4', '5']:
            self._answer(answer)
            response = self.client.get(f'/ege/practice/{self.session.pk}/')
            self.assert_blind(response)
            self.assertContains(response, '"is_correct": null')


class WinterClassworkTests(WinterMode, assessment.ClassworkStudentPagesTests):
    def test_no_effects_before_grading(self):
        self._open()
        self.client.force_login(self.pupil)
        response = self.client.post(f'/classwork/{self.work.pk}/start/', follow=True)
        self.assert_blind(response)


class WinterCheckTests(WinterMode, assessment.CheckWorkTests):
    def test_no_effects_during_check(self):
        self._start(self.pupil)
        session = assessment.PracticeSession.objects.get(user=self.pupil, check_quiz=self.check)
        self.assert_blind(self.client.get(f'/ege/practice/{session.pk}/'))
