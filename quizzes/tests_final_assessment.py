import json
import random
from collections import Counter
from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone

from accounts.models import Profile, StudentGroup

from . import classwork, final_assessment
from .models import ClassworkAttempt, Question, Quiz, QuizAssignment, UserAnswer, UserResult


@override_settings(STORAGES={
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
})
class FinalAssessmentTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.group = StudentGroup.objects.create(name='10А')
        cls.other = StudentGroup.objects.create(name='10Б')
        cls.teacher = get_user_model().objects.create_superuser('final-teacher')
        cls.student = get_user_model().objects.create_user('final-student')
        Profile.objects.create(user=cls.student, group=cls.group)
        cls.other_student = get_user_model().objects.create_user('other-final-student')
        Profile.objects.create(user=cls.other_student, group=cls.other)
        cls.source_quiz = Quiz.objects.create(title='Самопроверка')
        sources = Question.objects.bulk_create([
            Question(quiz=cls.source_quiz, text=f'Источник {i}') for i in range(20)
        ])
        cls.source_ids = [question.id for question in sources]
        cls.quiz = Quiz.objects.create(
            title='Итоговый зачёт', quiz_type='classwork', check_minutes=50,
            classwork_final={'4': cls.source_ids},
        )
        Question.objects.bulk_create([
            Question(quiz=cls.quiz, topic=f'{block}. Тема', difficulty=level,
                     title=f'Вопрос {block}-{level}-{i}', text='Назовите число.',
                     question_type='text', correct_text_answer='456789')
            for block in final_assessment.QUOTAS for level in (1, 2, 3) for i in range(6)
        ])

    def test_quota_boundaries_and_scale(self):
        self.assertEqual([final_assessment.quota(4, count, 20)
                          for count in (0, 9, 10, 11, 14, 15, 18, 19, 20)],
                         [5, 5, 3, 3, 3, 2, 2, 1, 1])
        for minimum, expected in final_assessment.SCALE:
            self.assertEqual(final_assessment.grade(minimum), expected)
        self.assertEqual(final_assessment.grade(37), '5-')
        self.assertEqual(final_assessment.grade(23), '3-')

    def test_drawing_keeps_difficulty_and_reduces_overlap(self):
        sizes = final_assessment.QUOTAS
        first = final_assessment.pick(self.quiz, sizes, (), random.Random(16))
        second = final_assessment.pick(self.quiz, sizes, [first], random.Random(16))
        self.assertEqual(len(set(second)), 40)
        self.assertLess(len(set(first).intersection(second)), len(first))
        counts = Counter(self.quiz.questions.filter(id__in=second).values_list('topic', 'difficulty'))
        for block, size in sizes.items():
            self.assertEqual(tuple(counts[f'{block}. Тема', level] for level in (1, 2, 3)),
                             final_assessment.DIFFICULTIES[size])

    def test_reopen_preserves_cutoff_and_only_admits_students_without_attempts(self):
        absent = get_user_model().objects.create_user('final-absent')
        unfinished = get_user_model().objects.create_user('final-unfinished')
        Profile.objects.create(user=absent, group=self.group)
        Profile.objects.create(user=unfinished, group=self.group)
        first_start = timezone.now() - timedelta(minutes=5)
        classwork.open_for_group(self.quiz, self.group, start=first_start)
        original = classwork.start(self.student, self.quiz)
        original_result = classwork.finalize(original)
        pending = classwork.start(unfinished, self.quiz)
        old_end = timezone.now()
        window = QuizAssignment.objects.get(quiz=self.quiz, group=self.group)
        window.end_date = old_end
        window.save(update_fields=['end_date'])
        late_result = UserResult.objects.create(user=absent, quiz=self.source_quiz, score=20)
        UserAnswer.objects.bulk_create([
            UserAnswer(user_result=late_result, question_id=qid, is_correct=True)
            for qid in self.source_ids
        ])

        self.assertFalse(classwork.window_open(self.quiz, absent))
        self.client.force_login(self.teacher)
        panel_url = reverse('classwork:panel', args=[self.quiz.pk])
        self.assertContains(self.client.get(panel_url), 'Открыть снова')
        response = self.client.post(reverse('classwork:control', args=[self.quiz.pk]), {
            'action': 'start', 'group': self.group.pk, 'next': panel_url,
        })
        self.assertRedirects(response, panel_url)
        window.refresh_from_db()
        self.assertEqual(window.start_date, first_start)
        self.assertIsNone(window.end_date)
        original.refresh_from_db()
        pending.refresh_from_db()
        self.assertEqual(original.result_id, original_result.pk)
        self.assertEqual(pending.finished_at, old_end)
        self.assertEqual(classwork.start(self.student, self.quiz).pk, original.pk)
        self.assertEqual(classwork.start(unfinished, self.quiz).pk, pending.pk)

        self.client.force_login(absent)
        start_url = reverse('classwork:start', args=[self.quiz.pk])
        response = self.client.post(start_url)
        fresh = ClassworkAttempt.objects.get(quiz=self.quiz, user=absent)
        self.assertRedirects(response, reverse('classwork:work', args=[fresh.pk]))
        self.assertEqual(fresh.self_check_points, 0)
        self.assertAlmostEqual((fresh.deadline - fresh.started_at).total_seconds(), 3000, delta=1)

    def test_student_flow_credits_distinct_answers_from_before_class_opened(self):
        self.client.force_login(self.student)
        start_url = reverse('classwork:start', args=[self.quiz.pk])
        self.assertRedirects(self.client.post(start_url), reverse('classwork:intro', args=[self.quiz.pk]))
        for count in (17, 18):
            result = UserResult.objects.create(user=self.student, quiz=self.source_quiz, score=count)
            UserAnswer.objects.bulk_create([
                UserAnswer(user_result=result, question_id=qid, is_correct=True)
                for qid in self.source_ids[:count]
            ])
        self.client.force_login(self.teacher)
        panel_url = reverse('classwork:panel', args=[self.quiz.pk])
        panel = self.client.get(panel_url)
        self.assertEqual([group.name for group in panel.context['groups']], ['10А', '10Б'])
        response = self.client.post(reverse('classwork:control', args=[self.quiz.pk]), {
            'action': 'start', 'group': self.group.pk, 'next': panel_url,
        })
        self.assertRedirects(response, panel_url)
        self.assertEqual(QuizAssignment.objects.get(quiz=self.quiz).group, self.group)
        self.client.force_login(self.other_student)
        self.assertRedirects(self.client.post(start_url), reverse('classwork:intro', args=[self.quiz.pk]))
        self.assertFalse(self.other_student.classwork_attempts.exists())
        self.client.force_login(self.student)
        classwork.open_for_group(self.quiz, self.other)
        after_open = UserResult.objects.create(user=self.student, quiz=self.source_quiz, score=1)
        UserAnswer.objects.create(user_result=after_open, question_id=self.source_ids[18], is_correct=True)
        window = self.quiz.check_window(self.student)
        self.assertEqual(final_assessment.quotas(self.quiz, self.student, window.start_date)[4], 2)

        response = self.client.get(reverse('classwork:intro', args=[self.quiz.pk]))
        self.assertEqual(response.context['final'], {'count': 37, 'max': 40, 'credit': 3})
        self.assertContains(response, 'Шкала оценок')
        self.assertContains(response, '<dd>38–40</dd>', html=True)
        self.assertContains(response, '<dd>24–25</dd>', html=True)
        self.assertContains(response, '<dd>0–11</dd>', html=True)
        response = self.client.post(start_url)
        attempt = self.student.classwork_attempts.get(quiz=self.quiz)
        work_url = reverse('classwork:work', args=[attempt.pk])
        self.assertRedirects(response, work_url)
        self.assertNotContains(self.client.get(work_url), '456789')
        self.assertEqual(len(attempt.questions), 37)
        self.assertEqual(attempt.self_check_points, 3)
        self.assertAlmostEqual((attempt.deadline - attempt.started_at).total_seconds(), 3000, delta=1)
        self.assertRedirects(self.client.post(start_url), work_url)
        submission = json.dumps({'answers': {str(qid): '456789' for qid in attempt.questions[:21]}})
        finish_url = reverse('classwork:finish', args=[attempt.pk])
        self.assertEqual(self.client.post(finish_url, submission, content_type='application/json').status_code, 200)
        attempt.refresh_from_db()
        result = attempt.result
        self.assertEqual(result.score, 24)
        self.assertEqual(result.answers.count(), 37)
        self.assertEqual(classwork.finalize(attempt).id, result.id)

        result_url = reverse('classwork:result', args=[attempt.pk])
        response = self.client.get(result_url)
        self.assertEqual(response.context['final'], {
            'answers': 21, 'credit': 3, 'total': 24, 'max': 40, 'grade': '3',
        })
        self.assertFalse(response.context['released'])
        self.assertContains(response, 'data-reel')
        self.assertNotContains(response, '456789')
        self.assertContains(self.client.get(reverse('textbook:home')), result_url)
        QuizAssignment.objects.filter(quiz=self.quiz, group=self.group).update(
            end_date=timezone.now() - timedelta(minutes=1))
        response = self.client.get(result_url)
        self.assertTrue(response.context['released'])
        self.assertContains(response, 'Правильный ответ — 456789')
        self.assertFalse(self.quiz.check_released())

        self.client.force_login(self.teacher)
        panel = self.client.get(panel_url)
        self.assertEqual(panel.context['rows'][0]['auto'], '3')
        self.assertContains(self.client.get(reverse('quizzes:attempt_detail', args=[result.pk])), '24 из 40')

    def test_started_attempt_on_old_scale_keeps_its_maximum_and_grade(self):
        question_ids = list(self.quiz.questions.values_list('pk', flat=True)[:40])
        attempt = ClassworkAttempt.objects.create(
            user=self.student, quiz=self.quiz, questions=question_ids, self_check_points=10,
            deadline=timezone.now() + timedelta(minutes=50),
            answers={str(qid): '456789' for qid in question_ids[:28]},
        )
        classwork.finalize(attempt)
        self.client.force_login(self.student)
        response = self.client.get(reverse('classwork:result', args=[attempt.pk]))
        self.assertEqual(response.context['final'], {
            'answers': 28, 'credit': 10, 'total': 38, 'max': 50, 'grade': '4',
        })
        self.assertContains(self.client.get(reverse('textbook:home')), '38 из 50')
        self.assertContains(self.client.get(reverse('accounts:profile')), '38/50')

    def test_teacher_trial_loads_current_wheel(self):
        self.client.force_login(self.teacher)
        self.client.post(reverse('classwork:try', args=[self.quiz.pk]))
        attempt = ClassworkAttempt.objects.get(quiz=self.quiz, user=self.teacher)
        classwork.finalize(attempt)
        response = self.client.get(reverse('classwork:result', args=[attempt.pk]))
        self.assertEqual(response.context['max'], 40)
        self.assertContains(response, 'js/result-reels.js?v=2')
