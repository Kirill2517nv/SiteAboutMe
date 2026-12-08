import io
import os
import tempfile
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import SESSION_KEY
from django.contrib.auth.models import User
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client, RequestFactory, TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from PIL import Image

from accounts import easter_eggs
from accounts.models import Profile, StudentGroup
from quizzes.models import (
    ClassworkAttempt, PracticeItem, PracticeSession, Question, Quiz, QuizAssignment,
    UserAnswer, UserResult,
)
from textbook.models import Article, ArticleProgress, Section
from textbook.services import profile_textbook_stats

# Боевое хранилище статики требует прогнанного collectstatic — тестам он не нужен.
NO_MANIFEST_STATIC = override_settings(STORAGES={
    'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'},
    'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'},
})


@NO_MANIFEST_STATIC
class TestStudentSwitchTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = User.objects.create_superuser('preview-admin')
        cls.student = User.objects.create_user('real-student')

    def setUp(self):
        self.profile = reverse('accounts:profile')
        self.enter = reverse('accounts:enter_test_student')
        self.leave = reverse('accounts:leave_test_student')

    def test_switch_changes_identity_and_keeps_the_same_test_student(self):
        self.client.force_login(self.admin)
        old_session = self.client.session.session_key
        self.assertContains(self.client.get(self.profile), 'Войти как тестовый ученик')
        self.assertRedirects(self.client.post(self.enter, {'user_id': self.student.pk}), self.profile)
        student = Profile.objects.get(test_student_for=self.admin).user
        self.assertFalse(student.is_superuser or student.is_staff or student.has_usable_password())
        self.assertEqual(self.client.session[SESSION_KEY], str(student.pk))
        self.assertNotEqual(self.client.session.session_key, old_session)
        self.assertContains(self.client.get(reverse('textbook:home')), 'Вернуться в профиль администратора')
        self.assertEqual(self.client.get(reverse('accounts:student_profile', args=[self.student.pk])).status_code, 403)
        self.assertRedirects(self.client.post(self.leave), self.profile)
        self.assertEqual(self.client.session[SESSION_KEY], str(self.admin.pk))
        self.assertNotIn('test_student_return', self.client.session)
        self.assertContains(self.client.get(self.profile), 'Настроить класс')
        self.assertRedirects(self.client.post(self.enter), self.profile)
        self.assertEqual(self.client.session[SESSION_KEY], str(student.pk))

    def test_student_cannot_switch_and_get_does_not_start_a_session(self):
        self.client.force_login(self.student)
        self.assertNotContains(self.client.get(self.profile), 'Войти как тестовый ученик')
        self.assertEqual(self.client.post(self.enter).status_code, 403)
        self.assertEqual(self.client.post(self.leave).status_code, 403)
        self.client.force_login(self.admin)
        self.assertEqual(self.client.get(self.enter).status_code, 405)
        self.assertFalse(Profile.objects.filter(test_student_for=self.admin).exists())

    def test_switch_and_return_require_csrf_and_admin_password_is_rechecked(self):
        client = Client(enforce_csrf_checks=True)
        client.force_login(self.admin)
        client.get(self.profile)
        self.assertEqual(client.post(self.enter).status_code, 403)
        self.assertRedirects(client.post(self.enter, {'csrfmiddlewaretoken': client.cookies['csrftoken'].value}), self.profile)
        self.assertEqual(client.get(self.leave).status_code, 405)
        self.assertEqual(client.post(self.leave).status_code, 403)

        self.admin.set_password('replacement-password')
        self.admin.save(update_fields=['password'])
        response = client.post(self.leave, {'csrfmiddlewaretoken': client.cookies['csrftoken'].value})
        self.assertEqual(response.status_code, 403)
        self.assertNotEqual(client.session[SESSION_KEY], str(self.admin.pk))
        self.assertNotIn('test_student_return', client.session)


@NO_MANIFEST_STATIC
class ProfileAccessTests(TestCase):
    """Чужой профиль виден только учителю (суперпользователю)."""

    @classmethod
    def setUpTestData(cls):
        cls.student = User.objects.create_user('student', password='pw')
        cls.other = User.objects.create_user('other', password='pw')
        cls.teacher = User.objects.create_superuser('teacher', password='pw')

    def test_own_profile_ok(self):
        self.client.force_login(self.student)
        self.assertEqual(self.client.get(reverse('accounts:profile')).status_code, 200)

    def test_student_cannot_open_foreign_profile(self):
        self.client.force_login(self.student)
        response = self.client.get(
            reverse('accounts:student_profile', args=[self.other.id])
        )
        self.assertEqual(response.status_code, 403)

    def test_student_can_open_own_profile_by_id(self):
        self.client.force_login(self.student)
        response = self.client.get(
            reverse('accounts:student_profile', args=[self.student.id])
        )
        self.assertEqual(response.status_code, 200)

    def test_teacher_opens_student_profile(self):
        self.client.force_login(self.teacher)
        response = self.client.get(
            reverse('accounts:student_profile', args=[self.student.id])
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.context['profile_user'], self.student)
        self.assertFalse(response.context['is_own'])

    def test_anonymous_redirected(self):
        response = self.client.get(reverse('accounts:profile'))
        self.assertEqual(response.status_code, 302)


def _png(color='red', name='pic.png'):
    buffer = io.BytesIO()
    Image.new('RGB', (10, 10), color).save(buffer, 'PNG')
    return SimpleUploadedFile(name, buffer.getvalue(), content_type='image/png')


@NO_MANIFEST_STATIC
@override_settings(MEDIA_ROOT=tempfile.mkdtemp())
class AvatarUploadTests(TestCase):
    """Аватар: файлы не копятся, а не-картинка не проходит."""

    def setUp(self):
        self.student = User.objects.create_user('av', password='pw')
        self.client.force_login(self.student)

    def _avatar_name(self):
        return Profile.objects.get(user=self.student).avatar.name

    def _on_disk(self, name):
        return os.path.exists(os.path.join(settings.MEDIA_ROOT, name))

    def test_old_file_deleted_on_replace(self):
        self.client.post(reverse('accounts:profile'), {'avatar': _png('red')})
        first = self._avatar_name()
        self.client.post(reverse('accounts:profile'), {'avatar': _png('blue')})
        second = self._avatar_name()

        self.assertNotEqual(first, second)
        self.assertFalse(self._on_disk(first), 'старый аватар остался на диске')
        self.assertTrue(self._on_disk(second))

    def test_broken_image_rejected(self):
        response = self.client.post(reverse('accounts:profile'), {
            'avatar': SimpleUploadedFile('evil.png', b'MZ not an image',
                                         content_type='image/png'),
        })
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.context['avatar_error'])
        self.assertEqual(self._avatar_name(), '')

    def test_upload_into_foreign_profile_forbidden(self):
        teacher = User.objects.create_superuser('teacher2', password='pw')
        self.client.force_login(teacher)
        response = self.client.post(
            reverse('accounts:student_profile', args=[self.student.id]),
            {'avatar': _png('green')},
        )
        self.assertEqual(response.status_code, 403)


class TextbookStatsTests(TestCase):
    """Оценка за блок и средний балл считаются от решённых задач практикума."""

    @classmethod
    def setUpTestData(cls):
        cls.student = User.objects.create_user('student', password='pw')

        cls.practicum = Quiz.objects.create(title='Практикум 1')
        cls.questions = [
            Question.objects.create(quiz=cls.practicum, text=f'q{i}', correct_text_answer=str(i))
            for i in range(4)
        ]
        cls.section = Section.objects.create(
            title='Блок 1', slug='block-1', order=1, is_published=True,
            practicum_quiz=cls.practicum,
            grade_3_from=1, grade_4_from=2, grade_5_from=4,
        )
        # Второй блок без порогов — в средний балл попадать не должен.
        cls.ungraded = Section.objects.create(
            title='Блок 2', slug='block-2', order=2, is_published=True,
        )
        cls.article = Article.objects.create(
            track='material', section=cls.section, slug='a1', title='Урок 1', is_published=True,
        )

    def solve(self, count):
        result = UserResult.objects.create(user=self.student, quiz=self.practicum, score=count)
        for question in self.questions[:count]:
            UserAnswer.objects.create(
                user_result=result, question=question,
                text_answer=question.correct_text_answer, is_correct=True,
            )

    def test_untouched_sections_are_not_graded(self):
        stats = profile_textbook_stats(self.student)
        self.assertIsNone(stats['avg_grade'])
        self.assertEqual(stats['graded_count'], 0)

    def test_grade_and_next_step(self):
        self.solve(2)
        stats = profile_textbook_stats(self.student)
        block = next(s for s in stats['sections'] if s['section'] == self.section)

        self.assertEqual(block['practicum_done'], 2)
        self.assertEqual(block['grade'], 4)
        self.assertEqual(block['next_step'], {'grade': 5, 'left': 2})
        # Средний балл — только по блоку с порогами, второй блок не в счёт.
        self.assertEqual(stats['avg_grade'], 4)
        self.assertEqual(stats['graded_count'], 1)
        self.assertIn(block, stats['focus'])

    def test_completed_practicum_leaves_focus(self):
        self.solve(4)
        stats = profile_textbook_stats(self.student)
        block = next(s for s in stats['sections'] if s['section'] == self.section)

        self.assertEqual(block['grade'], 5)
        self.assertIsNone(block['next_step'])
        self.assertEqual(stats['focus'], [])

    def test_solve_time_sums_attempts_and_ignores_foreign_quizzes(self):
        UserResult.objects.create(
            user=self.student, quiz=self.practicum, score=1, duration=timedelta(minutes=10),
        )
        UserResult.objects.create(
            user=self.student, quiz=self.practicum, score=2, duration=timedelta(minutes=5),
        )
        # Тест вне учебника — его время в блок «Учебник» попадать не должно.
        outside = Quiz.objects.create(title='Вариант ЕГЭ', quiz_type='exam')
        UserResult.objects.create(
            user=self.student, quiz=outside, score=0, duration=timedelta(hours=2),
        )

        self.assertEqual(profile_textbook_stats(self.student)['solve_seconds'], 15 * 60)

    def test_read_lessons_counted(self):
        ArticleProgress.objects.create(user=self.student, article=self.article, status='read')
        stats = profile_textbook_stats(self.student)

        self.assertEqual(stats['lessons_done'], 1)
        self.assertEqual(stats['lessons_total'], 1)
        self.assertEqual(stats['lessons_pct'], 100)


@NO_MANIFEST_STATIC
class AlumniTests(TestCase):
    """Архив выпускников: закрыт для всех, кроме учителя, и только класс с годом выпуска."""

    @classmethod
    def setUpTestData(cls):
        cls.teacher = User.objects.create_superuser('teacher', password='pw')
        cls.graduated = StudentGroup.objects.create(name='11А', graduation_year=2025)
        cls.active = StudentGroup.objects.create(name='10Б')
        cls.alum = User.objects.create_user('alum', password='pw',
                                            last_name='Петров', first_name='Иван')
        Profile.objects.create(user=cls.alum, group=cls.graduated,
                               alumni_place='НГУ', alumni_about='Учусь на ФИТ.')
        cls.pupil = User.objects.create_user('pupil', password='pw', last_name='Сидоров')
        Profile.objects.create(user=cls.pupil, group=cls.active)

    def test_page_closed_to_everyone_but_teacher(self):
        """Страница внутренняя: и ученик, и гость получают 403."""
        self.assertEqual(self.client.get(reverse('alumni')).status_code, 403)

        self.client.force_login(self.pupil)
        self.assertEqual(self.client.get(reverse('alumni')).status_code, 403)

    def test_no_link_in_site_header(self):
        """Ссылка живёт только в профиле учителя – в шапке её быть не должно."""
        self.assertNotIn('/alumni/', self.client.get(reverse('home')).content.decode())

    def test_link_lives_in_teacher_profile(self):
        self.client.force_login(self.teacher)
        page = self.client.get(reverse('accounts:profile')).content.decode()

        self.assertIn(reverse('alumni'), page)

    def test_teacher_sees_graduated_class_only(self):
        self.client.force_login(self.teacher)
        response = self.client.get(reverse('alumni'))
        self.assertEqual(response.status_code, 200)
        page = response.content.decode()

        self.assertIn('Иван', page)
        self.assertIn('Учусь на ФИТ.', page)
        # Карточка подписана именем и годом: ни фамилии, ни номера класса.
        self.assertNotIn('Петров', page, 'фамилия выпускника на странице')
        self.assertNotIn('11А', page, 'номер класса на странице')
        self.assertNotIn('Сидоров', page, 'действующий класс попал в архив')

    def test_first_cohort_marked(self):
        earlier = StudentGroup.objects.create(name='11В', graduation_year=2024)
        self.client.force_login(self.teacher)
        response = self.client.get(reverse('alumni'))
        flags = {g.name: g.is_first for g in response.context['groups']}

        self.assertEqual(flags, {earlier.name: True, self.graduated.name: False})
        self.assertIn('Первый выпуск', response.content.decode())

    def test_student_fills_own_card(self):
        self.client.force_login(self.alum)
        self.client.post(reverse('accounts:profile'), {
            'alumni_place': 'НГТУ', 'alumni_about': 'Работаю.',
        })
        profile = Profile.objects.get(user=self.alum)

        self.assertEqual(profile.alumni_place, 'НГТУ')
        self.assertEqual(profile.alumni_about, 'Работаю.')
        # Аватар второй формой не затёрло.
        self.assertEqual(profile.avatar.name, '')

    def test_alumni_badge_in_name(self):
        from accounts.templatetags.profile_tags import student_name

        self.assertEqual(student_name(self.alum), 'Петров Иван 🎓 2025')
        self.assertEqual(student_name(self.pupil), 'Сидоров')

    def test_stats_visibility_is_the_checkbox_not_graduation(self):
        from textbook.services import visible_group_ids

        request = RequestFactory().get('/')
        request.user = User.objects.create_superuser('t', password='pw')
        StudentGroup.objects.filter(pk=self.active.pk).update(in_stats=False)

        # Выпуск в статистике остаётся, пока учитель сам не снимет галочку.
        self.assertEqual(visible_group_ids(request), [self.graduated.id])


@NO_MANIFEST_STATIC
class NameFormTests(TestCase):
    """Фамилию и имя ученик вписывает сам – один раз, дальше правит только учитель."""

    def setUp(self):
        self.user = User.objects.create_user('kid', password='pw')
        self.client.force_login(self.user)
        self.url = reverse('accounts:profile')

    def test_fills_empty_names_once(self):
        self.assertContains(self.client.get(self.url), 'id="name-form"')
        self.client.post(self.url, {'last_name': '  иванов ', 'first_name': 'пётр'})
        self.user.refresh_from_db()
        self.assertEqual((self.user.last_name, self.user.first_name), ('Иванов', 'Пётр'))

        self.client.post(self.url, {'last_name': 'Бэтмен', 'first_name': 'Брюс'})
        self.user.refresh_from_db()
        self.assertEqual((self.user.last_name, self.user.first_name), ('Иванов', 'Пётр'),
                         'заполненное имя запросом в обход страницы не переписать')
        page = self.client.get(self.url)
        self.assertNotContains(page, 'id="name-form"')
        self.assertNotContains(page, 'Заполните фамилию и имя')

    def test_only_empty_field_is_accepted(self):
        """Фамилию вписал учитель – ученик дописывает имя, но фамилию не трогает."""
        self.user.last_name = 'Петров'
        self.user.save()
        self.client.post(self.url, {'last_name': 'Шутник', 'first_name': 'Олег'})
        self.user.refresh_from_db()
        self.assertEqual((self.user.last_name, self.user.first_name), ('Петров', 'Олег'))

    def test_blank_is_rejected_and_reminder_stays(self):
        self.client.post(self.url, {'last_name': '   ', 'first_name': 'Олег'})
        self.user.refresh_from_db()
        self.assertEqual(self.user.last_name, '')
        self.assertContains(self.client.get('/'), 'Заполните фамилию и имя')


@NO_MANIFEST_STATIC
class JoinByCodeTests(TestCase):
    """Вход по коду класса: код → регистрация → ученик сразу активен и в классе."""

    def setUp(self):
        self.group = StudentGroup.objects.create(name='10А')
        self.group.issue_join_code()
        self.teacher = User.objects.create_superuser('teacher', 't@x.ru', 'pw')

    def _join(self, code, username='ivanov', last_name='Заявкин'):
        return self.client.post(reverse('accounts:join'), {
            'code': code, 'last_name': last_name, 'first_name': 'Пётр',
            'username': username, 'password1': 'secret-pass-1', 'password2': 'secret-pass-1',
        })

    def _login(self, password='secret-pass-1', username='ivanov'):
        return self.client.post(reverse('login'), {'username': username, 'password': password})

    def test_full_path(self):
        # Регистр, пробелы и дефис в коде не важны
        code = self.group.join_code.lower()
        response = self._join(f' {code[:4]}-{code[4:]} ')
        self.assertContains(response, 'Готово')
        user = User.objects.get(username='ivanov')
        self.assertTrue(user.is_active)
        self.assertEqual(user.profile.group, self.group)
        self.assertFalse(user.profile.is_ege)

        self.assertEqual(self._login().status_code, 302)
        self.assertContains(self._login('wrong-pass'), 'Неверный логин или пароль')

    def test_dead_and_reissued_code(self):
        old = self.group.join_code
        self.group.issue_join_code()
        self.assertContains(self._join(old), 'Код не подошёл')
        self.group.join_code_until = timezone.now() - timedelta(minutes=1)
        self.group.save()
        self.assertContains(self._join(self.group.join_code), 'Код не подошёл')
        self.group.issue_join_code()
        self.group.close_join_code()
        self.assertContains(self._join(old), 'Код не подошёл')
        self.assertFalse(User.objects.filter(username='ivanov').exists())

    def test_link_prefills_code(self):
        # По такой ссылке ведёт QR с объявления: код уже вписан в форму
        response = self.client.get(reverse('accounts:join'),
                                   {'code': self.group.join_code})
        self.assertContains(response, f'value="{self.group.join_code}"')

    def test_ege_flag_comes_from_class(self):
        ege = StudentGroup.objects.create(name='ЕГЭ', is_ege_class=True)
        ege.issue_join_code()
        self._join(ege.join_code, username='a')
        self._join(self.group.join_code, username='b')
        self.assertTrue(Profile.objects.get(user__username='a').is_ege)
        self.assertFalse(Profile.objects.get(user__username='b').is_ege)

    def test_disabled_account_gets_clear_message(self):
        user = User.objects.create_user('off', password='secret-pass-1', is_active=False)
        Profile.objects.create(user=user)
        self.assertContains(self._login(username='off'), 'Учётная запись отключена')

    def test_teacher_sets_own_code(self):
        self.client.force_login(self.teacher)
        url = reverse('admin:accounts_studentgroup_change', args=[self.group.pk])
        data = {'name': '10А', 'join_code': '7б-2027', 'join_code_until_0': '', 'join_code_until_1': ''}
        self.client.post(url, data)
        self.group.refresh_from_db()
        self.assertEqual(self.group.join_code, '7Б2027')
        self.assertGreater(self.group.join_code_until, timezone.now())
        # Тот же код у второго класса – ошибка, а не молчаливая замена
        self.client.post(reverse('admin:accounts_studentgroup_add'),
                         {'name': '10Б', 'join_code': '7Б2027'})
        self.assertEqual(StudentGroup.objects.filter(join_code='7Б2027').count(), 1)

    def test_issue_code_action(self):
        self.client.force_login(self.teacher)
        old = self.group.join_code
        self.client.post(reverse('admin:accounts_studentgroup_changelist'),
                         {'action': 'issue_code', '_selected_action': [self.group.pk]})
        self.group.refresh_from_db()
        self.assertNotEqual(self.group.join_code, old)


@NO_MANIFEST_STATIC
class EasterEggTests(TestCase):
    """Пасхалки: секрет открывает и включает, профиль переключает, учитель не правит."""

    def setUp(self):
        self.student = User.objects.create_user('egg', password='pw')
        self.teacher = User.objects.create_superuser('egg-teacher', password='pw')
        self.client.force_login(self.student)

    def _eggs(self):
        return Profile.objects.get(user=self.student).easter_eggs

    def test_hidden_card_shows_hint_until_found(self):
        html = self.client.get(reverse('accounts:profile')).content.decode()
        self.assertIn('???', html)
        self.assertIn('Не задерживайся ни на одной задаче', html)
        self.assertNotIn('Чемпион по пролистыванию', html)

    def test_debug_toggle_superuser_only(self):
        url = reverse('accounts:profile')
        # Ученику отладка закрыта.
        self.assertEqual(self.client.post(url, {'easter_egg_debug': 'streak'}).status_code, 403)
        self.assertEqual(self._eggs(), {})
        self.client.force_login(self.teacher)
        self.assertIn('Открыть (отладка)', self.client.get(url).content.decode())
        eggs = lambda: Profile.objects.get(user=self.teacher).easter_eggs
        self.client.post(url, {'easter_egg_debug': 'streak'})
        self.assertEqual(eggs(), {'streak': True})
        self.assertIn('Закрыть (отладка)', self.client.get(url).content.decode())
        self.client.post(url, {'easter_egg_debug': 'streak'})
        self.assertEqual(eggs(), {})
        # Забытая открывается заново включённой, как в первый раз.
        self.client.post(url, {'easter_egg_debug': 'streak'})
        self.assertEqual(eggs(), {'streak': True})

    def test_found_turns_on_once(self):
        url = reverse('accounts:easter_egg_found', args=['brainrot'])
        data = self.client.post(url).json()
        self.assertTrue(data['new'])
        # Тост показывает ту же картинку, что карточка в профиле.
        self.assertEqual(data['image'], '/static/img/easter-eggs/brainrot.png')
        self.assertEqual(self._eggs(), {'brainrot': True})
        # Выключил в профиле – повторный секрет не включает обратно.
        # Переключатель в профиле – fetch без перезагрузки страницы.
        response = self.client.post(reverse('accounts:profile'), {'easter_egg': 'brainrot', 'on': '0'},
                                    headers={'X-Requested-With': 'fetch'})
        self.assertEqual(response.status_code, 204)
        self.assertFalse(self.client.post(url).json()['new'])
        self.assertEqual(self._eggs(), {'brainrot': False})
        html = self.client.get(reverse('accounts:profile')).content.decode()
        self.assertIn('Чемпион по пролистыванию', html)
        self.assertIn('x-data="{ on: false }"', html)

    def test_switch_cannot_open_unfound(self):
        self.client.post(reverse('accounts:profile'), {'easter_egg': 'brainrot', 'on': '1'})
        self.assertEqual(self._eggs(), {})

    def test_unknown_key_and_get(self):
        self.assertEqual(self.client.post(reverse('accounts:easter_egg_found', args=['nope'])).status_code, 404)
        self.assertEqual(self.client.get(reverse('accounts:easter_egg_found', args=['brainrot'])).status_code, 405)

    def test_teacher_does_not_switch_foreign(self):
        self.client.post(reverse('accounts:easter_egg_found', args=['brainrot']))
        self.client.force_login(self.teacher)
        url = reverse('accounts:student_profile', args=[self.student.id])
        self.assertNotIn('id="easter-eggs"', self.client.get(url).content.decode())
        self.assertEqual(self.client.post(url, {'easter_egg': 'brainrot', 'on': '0'}).status_code, 403)
        self.assertEqual(self._eggs(), {'brainrot': True})

    def test_visible_needs_profile_and_teacher(self):
        from quizzes.classwork import brainrot_visible
        work = Quiz(quiz_type='classwork', classwork_brainrot=True)
        self.assertFalse(brainrot_visible(self.student))
        self.client.post(reverse('accounts:easter_egg_found', args=['brainrot']))
        self.student.refresh_from_db()
        self.assertTrue(brainrot_visible(self.student))
        self.assertTrue(brainrot_visible(self.student, work))
        work.classwork_brainrot = False
        self.assertFalse(brainrot_visible(self.student, work))

    def test_streak_card_hidden_until_found(self):
        html = self.client.get(reverse('accounts:profile')).content.decode()
        self.assertIn('Не ошибайся несколько раз подряд', html)
        self.assertNotIn('Огонь за задачи подряд', html)

    def test_streak_unlock_from_secret(self):
        data = self.client.post(reverse('accounts:easter_egg_found', args=['streak'])).json()
        self.assertTrue(data['new'])
        self.assertEqual(data['title'], 'Серия')
        self.assertEqual(data['image'], '/static/img/easter-eggs/streak.png')
        self.assertEqual(self._eggs(), {'streak': True})
        html = self.client.get(reverse('accounts:profile')).content.decode()
        self.assertIn('Огонь за задачи подряд', html)

    def test_streak_context_only_in_study_practice(self):
        study = PracticeSession.objects.create(
            user=self.student, kind='topic', mode='study', ege_number=1,
        )
        response = self.client.get(reverse('ege:ege_practice', args=[study.pk]))
        self.assertTrue(response.context['streak_hunt'])
        self.assertFalse(response.context['streak_on'])

        exam = PracticeSession.objects.create(
            user=self.student, kind='topic', mode='exam', ege_number=1,
        )
        response = self.client.get(reverse('ege:ege_practice', args=[exam.pk]))
        self.assertFalse(response.context['streak_hunt'])
        self.assertFalse(response.context['streak_on'])

        self.client.post(reverse('accounts:easter_egg_found', args=['streak']))
        response = self.client.get(reverse('ege:ege_practice', args=[study.pk]))
        self.assertTrue(response.context['streak_on'])
        self.assertFalse(response.context['streak_hunt'])

    def test_streak_partial_only_on_section_practicum(self):
        practicum = Quiz.objects.create(title='Практикум серии')
        Question.objects.create(quiz=practicum, text='1+1?', correct_text_answer='2')
        Section.objects.create(
            title='Блок серии', slug='blok-serii', order=50, is_published=True,
            practicum_quiz=practicum,
        )
        QuizAssignment.objects.create(quiz=practicum, user=self.student)
        html = self.client.get(reverse('quizzes:quiz_detail', args=[practicum.id])).content.decode()
        self.assertIn('streakFx', html)

        ordinary = Quiz.objects.create(title='Обычный тест серии')
        Question.objects.create(quiz=ordinary, text='2+2?', correct_text_answer='4')
        QuizAssignment.objects.create(quiz=ordinary, user=self.student)
        html = self.client.get(reverse('quizzes:quiz_detail', args=[ordinary.id])).content.decode()
        self.assertNotIn('streakFx', html)

    def test_streak_debug_panel_superuser_only(self):
        from quizzes.classwork import streak_context
        admin = User.objects.create_superuser('streak_admin', password='x')
        self.assertTrue(streak_context(admin)['streak_debug'])
        self.assertFalse(streak_context(admin, allowed=False)['streak_debug'])
        self.assertFalse(streak_context(self.student)['streak_debug'])

    def test_preview_of_all_egg_views_superuser_only(self):
        from accounts.easter_eggs import EGGS_BY_KEY
        streak = EGGS_BY_KEY['streak']
        html = self.client.get(reverse('accounts:profile')).content.decode()
        self.assertNotIn('Предпросмотр всех видов', html)

        admin = User.objects.create_superuser('egg_admin', password='x')
        self.client.force_login(admin)
        html = self.client.get(reverse('accounts:profile')).content.decode()
        self.assertIn('Предпросмотр всех видов', html)
        for text in (streak.hint, streak.blurb, streak.toast):
            self.assertIn(text, html)

    def test_found_response_carries_toast_text(self):
        data = self.client.post(reverse('accounts:easter_egg_found', args=['streak'])).json()
        self.assertEqual(data['toast'], 'Три задачи подряд без ошибки – сайт это заметил.')


@NO_MANIFEST_STATIC
class StrangerEggTests(TestCase):
    """«Очень странные задачи»: 11 различных задач, закрытых в работе над ошибками."""

    def setUp(self):
        self.student = User.objects.create_user('stranger', password='pw')
        self.client.force_login(self.student)
        self.bank = Quiz.objects.create(title='Банк странных', quiz_type='bank',
                                        slug='bank-stranger')
        self.questions = [
            Question.objects.create(
                quiz=self.bank, text=f'задача {i}', question_type='text',
                correct_text_answer='1', ege_number=1,
            )
            for i in range(11)
        ]

    def _eggs(self):
        profile = Profile.objects.filter(user=self.student).first()
        return profile.easter_eggs if profile else {}

    def _solve(self, count, kind='mistakes', **fields):
        """Закрыть count различных задач в одной сессии указанного вида."""
        session = PracticeSession.objects.create(
            user=self.student, kind=kind, mode='study', finished_at=timezone.now(),
        )
        for question in self.questions[:count]:
            PracticeItem.objects.create(
                session=session, question=question, is_correct=True,
                gave_up=False, carried=False, answered_at=timezone.now(),
                **fields,
            )
        return session

    def test_ten_closed_are_not_enough(self):
        self._solve(10)
        self.assertFalse(easter_eggs.check_stranger(self.student))
        self.assertEqual(self._eggs(), {})
        self.assertFalse(easter_eggs.is_found(self.student, 'stranger'))

    def test_eleven_closed_unlock_once(self):
        self._solve(11)
        self.assertTrue(easter_eggs.check_stranger(self.student))
        self.assertEqual(self._eggs(), {'stranger': True})
        # Повторный разбор той же работы пасхалку второй раз не открывает.
        self.assertFalse(easter_eggs.check_stranger(self.student))
        self.assertEqual(self._eggs(), {'stranger': True})

    def test_carried_gave_up_duplicates_and_other_kinds_do_not_count(self):
        self._solve(9)
        session = PracticeSession.objects.create(
            user=self.student, kind='mistakes', mode='study')
        PracticeItem.objects.create(session=session, question=self.questions[9],
                                    is_correct=True, gave_up=True)
        PracticeItem.objects.create(session=session, question=self.questions[10],
                                    is_correct=True, carried=True)
        # Та же задача, закрытая второй раз, – всё ещё одна.
        again = PracticeSession.objects.create(
            user=self.student, kind='mistakes', mode='study')
        PracticeItem.objects.create(session=again, question=self.questions[0],
                                    is_correct=True)
        self.assertEqual(easter_eggs.mistakes_closed(self.student), 9)
        self.assertFalse(easter_eggs.check_stranger(self.student))

        # Тренировка по теме в изнанку не идёт, даже когда задач одиннадцать.
        self._solve(11, kind='topic')
        self.assertEqual(easter_eggs.mistakes_closed(self.student), 9)
        self.assertFalse(easter_eggs.is_found(self.student, 'stranger'))

    def test_review_counts_together_with_mistakes(self):
        """Повторение пройденного (ege_plan) – та же изнанка, что работа над ошибками."""
        self._solve(5)
        review = PracticeSession.objects.create(
            user=self.student, kind='review', mode='study', finished_at=timezone.now())
        for question in self.questions[5:11]:
            PracticeItem.objects.create(session=review, question=question, is_correct=True,
                                        answered_at=timezone.now())
        self.assertEqual(easter_eggs.mistakes_closed(self.student), 11)
        html = self.client.get(
            reverse('ege:ege_practice_result', args=[review.pk])).content.decode()
        self.assertIn('Найдена пасхалка', html)
        self.assertEqual(self._eggs(), {'stranger': True})

    def test_result_page_finds_the_egg(self):
        session = self._solve(11)
        html = self.client.get(
            reverse('ege:ege_practice_result', args=[session.pk])).content.decode()
        self.assertIn('Найдена пасхалка', html)
        self.assertIn('Очень странные задачи', html)
        self.assertEqual(self._eggs(), {'stranger': True})

    def test_intro_script_only_when_found(self):
        session = PracticeSession.objects.create(
            user=self.student, kind='topic', mode='study', ege_number=1)
        PracticeItem.objects.create(session=session, question=self.questions[0], order=0)
        url = reverse('ege:ege_practice', args=[session.pk])

        self.assertNotIn('stranger-intro.js', self.client.get(url).content.decode())

        profile, _ = Profile.objects.get_or_create(user=self.student)
        profile.easter_eggs = {'stranger': True}
        profile.save(update_fields=['easter_eggs'])

        html = self.client.get(url).content.decode()
        self.assertIn('stranger-intro.js', html)
        self.assertIn(f'data-key="practice:{session.pk}"', html)

    def test_teacher_with_egg_on_sees_it_as_student(self):
        """Учитель без пасхалки – отладка по ?intro=1; открыл и включил – заставка как у ученика,
        но под своим ключом, чтобы не съесть показ ученику на той же машине."""
        teacher = User.objects.create_superuser('stranger-teacher', password='pw')
        self.client.force_login(teacher)
        session = PracticeSession.objects.create(
            user=teacher, kind='topic', mode='study', ege_number=1)
        PracticeItem.objects.create(session=session, question=self.questions[0], order=0)
        url = reverse('ege:ege_practice', args=[session.pk])

        html = self.client.get(url).content.decode()
        self.assertIn('data-debug="1"', html)

        easter_eggs.unlock(teacher, 'stranger')
        html = self.client.get(url).content.decode()
        self.assertIn('data-debug="0"', html)
        self.assertIn(f'data-key="teacher:practice:{session.pk}"', html)


@NO_MANIFEST_STATIC
class ZaWarudoTests(TestCase):
    """Пасхалка «Заваруду»: открытие, растущие секунды, кулдаун и настоящий сдвиг дедлайна."""

    def setUp(self):
        self.student = User.objects.create_user('dio', password='pw')
        self.teacher = User.objects.create_superuser('dio-teacher', password='pw')
        self.client.force_login(self.student)
        self.url = reverse('accounts:za_warudo_use')
        self.found = reverse('accounts:easter_egg_found', args=['zawarudo'])

    def _unlock(self, user=None):
        self.client.force_login(user or self.student)
        return self.client.post(self.found)

    def _use(self, kind, obj_id, user=None):
        self.client.force_login(user or self.student)
        return self.client.post(self.url, {'kind': kind, 'id': obj_id})

    def _profile(self, user=None):
        return Profile.objects.get(user=user or self.student)

    def _exam(self, user=None, **kwargs):
        return PracticeSession.objects.create(
            user=user or self.student, kind='topic', mode='exam', ege_number=1, **kwargs)

    def _ready(self, user=None):
        """Снять кулдаун, не трогая счётчик применений."""
        Profile.objects.filter(user=user or self.student).update(za_warudo_used_at=None)

    def test_unlock_from_finishing_click(self):
        data = self._unlock().json()
        self.assertTrue(data['new'])
        self.assertEqual(data['title'], 'Заваруду')
        self.assertEqual(data['image'], '/static/img/easter-eggs/zawarudo.png')
        self.assertEqual(data['toast'], 'ZA WARUDO! Время остановлено.')
        self.assertEqual(self._profile().easter_eggs, {'zawarudo': True})
        html = self.client.get(reverse('accounts:profile')).content.decode()
        self.assertIn('Остановка времени на работе с таймером, раз в сутки', html)

    def test_not_enabled_is_forbidden(self):
        session = self._exam()
        self.assertEqual(self._use('practice', session.pk).status_code, 403)

    def test_seconds_grow_to_the_cap(self):
        self._unlock()
        session = self._exam()
        first = self._use('practice', session.pk).json()
        self.assertEqual(first['seconds'], 15)
        self.assertEqual(first['next_seconds'], 18)
        self._ready()
        self.assertEqual(self._use('practice', session.pk).json()['seconds'], 18)
        Profile.objects.filter(user=self.student).update(
            za_warudo_uses=50, za_warudo_used_at=None)
        self.assertEqual(self._use('practice', session.pk).json()['seconds'], 60)

    def test_cooldown_and_teacher_has_none(self):
        self._unlock()
        session = self._exam()
        self.assertEqual(self._use('practice', session.pk).status_code, 200)
        again = self._use('practice', session.pk)
        self.assertEqual(again.status_code, 409)
        self.assertEqual(again.json()['error'], 'cooldown')
        self.assertIn('ready_at', again.json())

        # Учителю не нужны ни пасхалка, ни кулдаун – он проверяет способность.
        session = self._exam(user=self.teacher)
        self.assertEqual(self._use('practice', session.pk, user=self.teacher).status_code, 200)
        self.assertEqual(self._use('practice', session.pk, user=self.teacher).status_code, 200)
        self.client.force_login(self.teacher)
        html = self.client.get(reverse('ege:ege_practice', args=[session.pk])).content.decode()
        self.assertIn('@click="use()"', html)

    def test_exam_deadline_moves_by_seconds(self):
        self._unlock()
        session = self._exam()
        before = session.deadline
        data = self._use('practice', session.pk).json()
        session.refresh_from_db()
        self.assertEqual(session.frozen_seconds, data['seconds'])
        self.assertEqual(session.deadline - before, timedelta(seconds=data['seconds']))
        self.assertEqual(data['deadline'], session.deadline.isoformat())

    def test_study_and_finished_are_not_running(self):
        self._unlock()
        study = PracticeSession.objects.create(
            user=self.student, kind='topic', mode='study', ege_number=1)
        self.assertEqual(self._use('practice', study.pk).status_code, 409)
        exam = self._exam()
        exam.finished_at = timezone.now()
        exam.save(update_fields=['finished_at'])
        self.assertEqual(self._use('practice', exam.pk).status_code, 409)

    def test_check_needs_teacher_permission(self):
        self._unlock()
        quiz = Quiz.objects.create(title='Срез', quiz_type='check', slug='check-zw')
        session = PracticeSession.objects.create(
            user=self.student, kind='check', mode='exam', check_quiz=quiz)
        self.assertEqual(self._use('practice', session.pk).status_code, 403)
        quiz.za_warudo_allowed = True
        quiz.save(update_fields=['za_warudo_allowed'])
        self.assertEqual(self._use('practice', session.pk).status_code, 200)

    def test_classwork_deadline_moves_when_allowed(self):
        self._unlock()
        quiz = Quiz.objects.create(title='Работа', quiz_type='classwork',
                                   za_warudo_allowed=True)
        attempt = ClassworkAttempt.objects.create(
            user=self.student, quiz=quiz,
            deadline=timezone.now() + timedelta(minutes=20))
        before = attempt.deadline
        data = self._use('classwork', attempt.pk).json()
        attempt.refresh_from_db()
        self.assertEqual(attempt.deadline - before, timedelta(seconds=data['seconds']))

    def test_classwork_needs_teacher_permission(self):
        self._unlock()
        quiz = Quiz.objects.create(title='Без разрешения', quiz_type='classwork')
        attempt = ClassworkAttempt.objects.create(
            user=self.student, quiz=quiz,
            deadline=timezone.now() + timedelta(minutes=20))
        self.assertEqual(self._use('classwork', attempt.pk).status_code, 403)

    def test_variant_needs_started_session(self):
        self._unlock()
        quiz = Quiz.objects.create(title='Вариант', quiz_type='exam',
                                   exam_mode='exam', is_public=True)
        self.assertEqual(self._use('variant', quiz.pk).status_code, 409)
        session = self.client.session
        session[f'ege_{quiz.id}_start'] = timezone.now().isoformat()
        session.save()
        data = self._use('variant', quiz.pk).json()
        self.assertEqual(data['seconds'], 15)
        self.assertIsNone(data['deadline'])

    def test_script_only_on_exam_page(self):
        self._unlock()
        exam = self._exam()
        html = self.client.get(reverse('ege:ege_practice', args=[exam.pk])).content.decode()
        self.assertIn('js/za-warudo.js', html)
        study = PracticeSession.objects.create(
            user=self.student, kind='topic', mode='study', ege_number=1)
        html = self.client.get(reverse('ege:ege_practice', args=[study.pk])).content.decode()
        self.assertNotIn('js/za-warudo.js', html)
