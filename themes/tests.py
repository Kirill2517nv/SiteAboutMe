from django.contrib.auth.models import User
from django.contrib.staticfiles import finders
from django.template.loader import render_to_string
from django.test import Client, RequestFactory, TestCase, override_settings
from django.urls import resolve

from accounts import winter
from accounts.models import Profile, WinterCollection

from .context_processors import theme_pack
from .registry import get_pack, load_packs


@override_settings(DEBUG=True, ALLOWED_HOSTS=['127.0.0.1', 'testserver'])
class ThemePackTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.teacher = User.objects.create_superuser('teacher')
        cls.pupil = User.objects.create_user('pupil')
        Profile.objects.create(user=cls.pupil, test_student_for=cls.teacher)
        cls.other = User.objects.create_user('other')
        Profile.objects.create(user=cls.other)

    def setUp(self):
        self.client = Client(HTTP_HOST='127.0.0.1')
        self.client.force_login(self.teacher)

    def request(self, path='/', user=None):
        request = RequestFactory().get(path, HTTP_HOST='127.0.0.1')
        request.resolver_match = resolve(request.path)
        request.session = self.client.session
        request.user = user or self.teacher
        return request

    def test_manifest_and_static_assets_are_present(self):
        self.assertIn('aplus', load_packs())
        pack = get_pack('aplus')
        self.assertEqual(
            pack.slots,
            (
                'site-header', 'course-map', 'ege-catalog', 'task-nav', 'result',
                'streak', 'profile-panel', 'theme-picker', 'frame', 'reading-view',
                'exam-shell',
            ),
        )
        self.assertTrue(pack.description)
        self.assertIn('themes/aplus/tokens.css', pack.styles)
        for path in pack.styles:
            self.assertIsNotNone(finders.find(path), path)
        self.assertIsNotNone(finders.find('themes/theme-picker.css'))
        self.assertIsNotNone(finders.find('themes/aplus/primitives.css'))

    def test_winter_art_for_every_block_and_ege_task(self):
        from hashlib import sha256
        from pathlib import Path

        images = set()
        for kind, count in [('block', 20), ('ege', 27)]:
            for number in range(1, count + 1):
                html = render_to_string('themes/_illustration.html', {
                    'kind': kind, 'number': number,
                })
                for style in ('paper', 'glass'):
                    name = f'themes/aplus/img/winter/{style}-{kind}-{number}.webp'
                    self.assertIn(name, html)
                    images.add(sha256(Path(finders.find(name)).read_bytes()).digest())
            self.assertNotIn('ap-illustration', render_to_string(
                'themes/_illustration.html', {'kind': kind, 'number': count + 1},
            ))
        self.assertEqual(len(images), 94)

    def test_theme_defaults_to_aplus_for_all_accounts(self):
        ctx = theme_pack(self.request())
        self.assertTrue(ctx['theme_pack_available'])
        self.assertEqual({item['id'] for item in ctx['theme_pack_options']}, {'aplus'})
        with self.settings(WINTER_TEACHER=0, DEBUG=False):
            self.assertTrue(theme_pack(self.request())['theme_pack_available'])

        other = theme_pack(self.request(user=self.other))
        self.assertEqual(other['theme_pack_id'], 'aplus')
        self.assertTrue(other['theme_room_available'])
        self.assertEqual(ctx['theme_pack_id'], 'aplus')
        test_student = theme_pack(self.request(user=self.pupil))
        self.assertTrue(test_student['theme_pack_available'])

    def test_guest_theme_on_public_pages(self):
        self.client.logout()
        for url in ('/', '/about/', '/accounts/login/', '/accounts/join/'):
            with self.subTest(url=url):
                page = self.client.get(url)
                self.assertContains(page, 'data-theme-pack="aplus"')
                self.assertContains(page, 'themes/aplus/tokens.css')
                self.assertNotContains(page, 'class="ap-room-door"')
        self.assertEqual(self.client.get('/accounts/winter/room/').status_code, 404)

    def test_activation_is_server_side_and_suspends_old_winter(self):
        response = self.client.post('/themes/select/', {'action': 'aplus'})
        self.assertEqual(response.status_code, 302)
        self.assertEqual(Profile.objects.get(user=self.teacher).theme_pack, 'aplus')

        with self.settings(WINTER_TEACHER=self.teacher.pk):
            request = self.request()
            old = winter.context(request)
            self.assertTrue(old['winter'])
            active = theme_pack(request)
            self.assertEqual(active['theme_pack_id'], 'aplus')
            self.assertFalse(active['winter'])
            self.assertFalse(active['winter_scene'])
            self.assertFalse(active['winter_snow'])
            self.assertEqual(active['winter_classes'], '')

        page = self.client.get('/about/')
        self.assertEqual(page.status_code, 200)
        self.assertContains(page, 'theme-aplus')
        self.assertContains(page, '/static/themes/aplus/tokens.css')
        self.assertNotContains(page, 'css/winter.css')

    def test_profile_theme_switch_is_available_to_all_accounts(self):
        self.client.post('/themes/select/', {'action': 'off'})
        page = self.client.get('/accounts/profile/')
        self.assertContains(page, 'data-theme-slot="theme-picker"')
        self.assertContains(page, 'action="/themes/select/"', count=1)
        self.assertContains(page, 'name="action" value="aplus"', count=1)
        self.assertContains(page, 'Включить зимнюю тему')

        self.client.post('/themes/select/', {'action': 'aplus'})
        page = self.client.get('/accounts/profile/')
        self.assertContains(page, 'action="/themes/select/"', count=1)
        self.assertContains(page, 'name="action" value="off"', count=1)
        self.assertContains(page, 'Выключить зимнюю тему')

        self.client.force_login(self.pupil)
        page = self.client.get('/accounts/profile/')
        self.assertContains(page, 'data-theme-slot="theme-picker"')

        self.client.force_login(self.other)
        page = self.client.get('/accounts/profile/')
        self.assertContains(page, 'data-theme-slot="theme-picker"')
        self.assertContains(page, 'Выключить зимнюю тему')
        self.assertContains(page, '/accounts/winter/room/"')

    def test_test_student_can_toggle_pack(self):
        self.client.force_login(self.pupil)
        response = self.client.post('/themes/select/', {'action': 'aplus'})
        self.assertEqual(response.status_code, 302)
        self.assertEqual(Profile.objects.get(user=self.pupil).theme_pack, 'aplus')

        response = self.client.post('/themes/select/', {'action': 'off'})
        self.assertEqual(response.status_code, 302)
        self.assertEqual(Profile.objects.get(user=self.pupil).theme_pack, 'off')

    def test_ordinary_user_can_opt_out_and_back_in(self):
        self.client.force_login(self.other)
        self.assertContains(self.client.get('/'), 'theme-aplus')
        self.client.post('/themes/select/', {'action': 'off'})
        self.client.logout()
        self.assertContains(self.client.get('/'), 'theme-aplus')
        self.client.force_login(self.other)
        self.assertNotContains(self.client.get('/'), 'theme-aplus')
        self.assertEqual(self.client.post('/themes/select/', {'action': 'aplus'}).status_code, 302)
        self.assertContains(self.client.get('/'), 'theme-aplus')
        self.assertEqual(self.client.get('/accounts/winter/room/').status_code, 200)

    def test_guests_and_bad_actions_are_rejected(self):
        self.client.logout()
        self.assertEqual(
            self.client.post('/themes/select/', {'action': 'aplus'}).status_code, 403
        )

        self.client.force_login(self.teacher)
        self.assertEqual(
            self.client.post('/themes/select/', {'action': 'missing'}).status_code, 400
        )
        self.assertEqual(
            self.client.post('/themes/select/', {}).status_code, 400
        )

    def test_off_returns_to_plain_site_and_keeps_collection(self):
        collection = WinterCollection.objects.create(
            user=self.teacher, earned=['lights'], choices={'lights': 'winter'},
        )
        with self.settings(WINTER_TEACHER=self.teacher.pk):
            self.client.post('/themes/select/', {'action': 'aplus'})
            page = self.client.post('/themes/select/', {'action': 'off'}, follow=True)
            self.assertContains(page, 'Включить зимнюю тему')
            self.assertNotContains(page, 'id="winter"')
            self.assertNotContains(page, 'theme-aplus')
            self.assertNotContains(page, 'css/winter.css')
            self.assertNotContains(self.client.get('/'), 'ny-lights')
        collection.refresh_from_db()
        self.assertEqual(collection.earned, ['lights'])
        self.assertEqual(collection.choices, {'lights': 'winter'})

    def test_profile_choice_persists_across_sessions(self):
        self.client.post('/themes/select/', {'action': 'aplus'})
        self.client.logout()
        fresh = Client(HTTP_HOST='127.0.0.1')
        fresh.force_login(self.teacher)
        page = fresh.get('/about/')
        self.assertContains(page, 'theme-aplus')

    def test_room_is_open_for_an_active_pack_without_winter_env(self):
        self.client.post('/themes/select/', {'action': 'aplus'})
        with self.settings(WINTER_TEACHER=0):
            page = self.client.get('/accounts/winter/room/')
            self.assertEqual(page.status_code, 200)
            self.assertContains(page, 'data-theme-pack="aplus"')
            self.assertContains(page, 'student theme-aplus')
            self.assertContains(page, 'themes/aplus/room.css')
            self.assertContains(page, 'data-score="0"')

            self.client.force_login(self.other)
            self.assertEqual(self.client.get('/accounts/winter/room/').status_code, 200)

    def test_room_task_bank_and_attachments(self):
        url = '/accounts/winter/room/tasks/'
        self.client.post('/themes/select/', {'action': 'aplus'})
        self.assertNotContains(self.client.get('/accounts/winter/room/'), 'school/tasks-data.js')
        tasks = self.client.get(url).json()['tasks']
        self.assertEqual(len({task['id'] for task in tasks}), 100)
        self.assertEqual(sum(task['paper'] for task in tasks), 4)
        files = 0
        for task in tasks:
            self.assertNotIn('answer', task)
            self.assertNotIn('solution', task)
            if 'href=' in task['condition']:
                file_url = url + task['id'] + '/file/'
                self.assertIn(file_url, task['condition'])
                response = self.client.get(file_url)
                self.assertEqual(response.status_code, 200)
                self.assertTrue(response['Content-Disposition'].startswith('attachment'))
                files += 1
        self.assertEqual(files, sum(1 for task in winter.winter_bank.tasks().values() if task['files']))
        for task, answer, correct in [('P02','YWZX',True), ('D05','10',False),
                                      ('D05','0010',True), ('P05','24 44 45 42',True),
                                      ('C07','2798',False)]:
            self.assertEqual(self.client.post(url, {'task':task,'answer':answer}).json()['correct'], correct)
        self.assertEqual(self.client.get(url + 'P02/file/').status_code, 404)
        self.client.force_login(self.other)
        self.assertEqual(self.client.get(url).status_code, 200)
        self.assertEqual(self.client.get(url + 'B05/file/').status_code, 200)

    def test_room_memes_are_served_from_the_selected_set(self):
        from pathlib import Path
        from django.conf import settings

        image = Path(settings.MEDIA_ROOT) / 'new-year-memes-selected' / 'r1-001.jpg'
        if not image.is_file():
            self.skipTest('selected meme set is not present in media')
        self.client.post('/themes/select/', {'action': 'aplus'})
        page = self.client.get('/accounts/winter/room/')
        self.assertContains(page, 'data-memes="/accounts/winter/room/memes/"')
        self.assertContains(page, 'src="room.bundle.js"')
        bundle = self.client.get('/accounts/winter/room/room.bundle.js')
        self.assertContains(bundle, 'r3-464.jpg')
        response = self.client.get('/accounts/winter/room/memes/r1-001.jpg')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Content-Type'], 'image/jpeg')
        self.assertEqual(int(response['Content-Length']), image.stat().st_size)
        for name in ('r1-002.jpg', 'answers.md', '..%2Fsecret.jpg'):
            self.assertEqual(
                self.client.get('/accounts/winter/room/memes/' + name).status_code, 404, name)
        script = self.client.get('/accounts/winter/room/memes.js')
        self.assertEqual(script.status_code, 200)
        self.assertContains(script, 'r3-464.jpg')
        self.client.force_login(self.other)
        self.assertEqual(
            self.client.get('/accounts/winter/room/memes/r1-001.jpg').status_code, 200)

    def test_square_counts_each_finisher_once(self):
        import re
        url = '/accounts/winter/room/square/'
        answers = {key: re.sub(r'(?:19|20|21) – ', '', task['answer'])
                   for key, task in winter.winter_bank.tasks().items()}
        self.client.post('/themes/select/', {'action': 'aplus'})
        self.assertEqual(self.client.post(url, answers).status_code, 403)
        self.client.force_login(self.other)
        self.assertEqual(self.client.get(url).status_code, 200)
        self.client.force_login(self.pupil)
        self.client.post('/themes/select/', {'action': 'aplus'})
        self.assertEqual(self.client.get(url).json()['count'], 0)
        self.assertEqual(self.client.post(url, {**answers, 'P01': '0'}).status_code, 400)
        self.assertEqual(self.client.post(url, {**answers, 'P02': '0'}).status_code, 400)
        self.assertEqual(self.client.post(url, {'count': 100}).status_code, 400)
        for _ in range(2):
            result = self.client.post(url, answers).json()
            self.assertTrue(result['joined'])
            self.assertEqual(result['count'], 1)
        another = User.objects.create_superuser('another')
        Profile.objects.filter(user=self.other).update(test_student_for=another, theme_pack='aplus')
        self.client.force_login(self.other)
        self.assertFalse(self.client.get(url).json()['joined'])
        second = self.client.post(url, answers).json()
        self.assertEqual((second['count'], second['position']), (2, 2))
        self.client.force_login(self.pupil)
        first = self.client.get(url).json()
        self.assertEqual((first['count'], first['position']), (2, 1))

    def test_tv_files_for_signed_in_students_with_winter_theme(self):
        self.client.force_login(self.other)
        self.client.post('/themes/select/', {'action': 'off'})
        media = '/accounts/winter/room/tv-packs/diamond/media/'
        self.assertEqual(self.client.get(media+'q03.jpg').status_code, 404)
        self.client.post('/themes/select/', {'action': 'aplus'})
        for clip in ('q03.jpg', 'q05.mp3', 'q07.mp4'):
            response = self.client.get(media+clip)
            self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get(media+'answers.md').status_code, 404)
        page = self.client.get('/accounts/winter/room/')
        self.assertContains(page, 'room.bundle.js')
        bundle = self.client.get('/accounts/winter/room/room.bundle.js')
        self.assertContains(bundle, 'tv-extra.js')
        with self.settings(DEBUG=False):
            page = self.client.get('/accounts/winter/room/')
            self.assertContains(page, 'room.bundle.js')
            bundle = self.client.get('/accounts/winter/room/room.bundle.js')
            self.assertContains(bundle, 'tv-films.js')
            self.assertEqual(self.client.get(media+'q03.jpg', REMOTE_ADDR='192.0.2.1').status_code, 200)
        self.client.logout()
        self.assertEqual(self.client.get(media+'q03.jpg').status_code, 404)

    def test_room_ads_are_served_for_the_pack(self):
        self.client.post('/themes/select/', {'action': 'off'})
        import re

        url = '/accounts/winter/room/ads/'
        with self.settings(WINTER_TEACHER=0):
            self.assertEqual(self.client.get(url + 'coca-cola-1999.mp4').status_code, 404)
        self.client.post('/themes/select/', {'action': 'aplus'})
        source = (winter.ROOM / 'tv-ads.js').read_text(encoding='utf-8')
        names = re.findall(r"'ads/([^']+\.mp4)'", source)
        self.assertEqual(len(names), 12)
        for name in names:
            response = self.client.get(url + name)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response['Content-Type'], 'video/mp4')
            # response.close() шлёт request_finished и рвёт соединение базы.
            if getattr(response, 'file_to_stream', None):
                response.file_to_stream.close()
        for name in ('coca-cola-1990.mp4', 'README.md'):
            self.assertEqual(self.client.get(url + name).status_code, 404)
        self.client.force_login(self.other)
        self.assertEqual(self.client.get(url + names[0]).status_code, 200)

    def test_prize_contents_only_for_superuser(self):
        url = '/accounts/winter/room/tasks/'
        self.client.post('/themes/select/', {'action': 'aplus'})
        room_url = '/accounts/winter/room/'
        self.assertContains(self.client.get(room_url), 'src="prize-preview.js"')
        self.assertEqual(self.client.get(room_url + 'prize-preview.js').status_code, 200)
        contents = self.client.get(url).json()['prizeContents']
        self.assertEqual(len(contents), 28)
        self.assertEqual([contents[str(n)] for n in (5, 7, 15, 20, 30, 40)], [
            'Змейка за мандаринами', 'Санки', 'Зимние пятнашки',
            'Лыжи и биатлон', 'Гирлянда', 'Коньки'])
        self.client.force_login(self.pupil)
        self.client.post('/themes/select/', {'action': 'aplus'})
        self.assertNotIn('prizeContents', self.client.get(url + '?admin=1').json())
        self.assertNotContains(self.client.get(room_url + '?preview=100&gift=1'), 'src="prize-preview.js"')
        self.assertEqual(self.client.get(room_url + 'prize-preview.js').status_code, 404)

    def test_room_python_uses_only_the_selected_file_and_never_grades(self):
        self.client.post('/themes/select/', {'action': 'off'})
        from unittest.mock import patch
        from quizzes.models import CodeSubmission
        from quizzes.tasks import run_code_task

        url = '/accounts/winter/room/tasks/B05/run/'
        payload = {'code': 'print(input())', 'stdin': '41', 'language': 'python', 'files': ['other.txt']}
        self.assertEqual(self.client.post(url, payload, content_type='application/json').status_code, 404)
        self.client.post('/themes/select/', {'action': 'aplus'})
        for task in ['P01', 'missing']:
            self.assertEqual(self.client.post(url.replace('B05', task), payload,
                                              content_type='application/json').status_code, 404)
        with patch('quizzes.views._acquire_run_lock', return_value=True), \
                patch('quizzes.tasks.run_code_task.apply_async') as queue:
            response = self.client.post(url, payload, content_type='application/json')
        self.assertIn('token', response.json())
        call = queue.call_args.kwargs
        self.assertEqual(call['args'][:4], ['print(input())', 'python', '41', None])
        self.assertEqual(call['kwargs'], {'winter_task': 'B05'})
        with patch('redis.Redis.from_url'), \
                patch('quizzes.utils.run_code_in_docker', return_value=('41', None, 1, 12)) as run:
            result = run_code_task.run(*call['args'], **call['kwargs'])
        self.assertEqual(result['output'], '41')
        self.assertEqual(list(run.call_args.args[2]), ['b05_garlands.ods'])
        self.assertFalse(CodeSubmission.objects.exists())
        with patch('quizzes.views._acquire_run_lock', return_value=False):
            self.assertEqual(self.client.post(url, payload, content_type='application/json').status_code, 409)

    def test_home_shows_the_seasonal_door_only_with_the_pack(self):
        self.client.post('/themes/select/', {'action': 'off'})
        with self.settings(WINTER_TEACHER=0):
            self.assertNotContains(self.client.get('/'), 'class="ap-room-door"')
            self.client.post('/themes/select/', {'action': 'aplus'})
            page = self.client.get('/')
            self.assertContains(page, 'class="ap-room-door"')
            self.assertContains(page, '/accounts/winter/room/')

    def test_primitives_board_requires_the_preview_audience(self):
        self.client.post('/themes/select/', {'action': 'off'})
        page = self.client.get('/themes/primitives/')
        self.assertEqual(page.status_code, 200)
        self.assertContains(page, 'Сначала включите A+')

        self.client.post('/themes/select/', {'action': 'aplus'})
        page = self.client.get('/themes/primitives/')
        self.assertContains(page, 'Гирлянда')
        self.assertContains(page, 'themes/aplus/primitives.css')
        self.assertContains(page, 'data-theme-slot="primitives-lab"')

        self.client.force_login(self.other)
        self.assertEqual(self.client.get('/themes/primitives/').status_code, 403)
