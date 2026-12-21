from django.contrib.auth.models import User
from django.test import Client, RequestFactory, TestCase, override_settings
from django.urls import resolve

from quizzes.classwork import streak_context
from . import winter
from .models import Profile, WinterCollection


@override_settings(DEBUG=True, ALLOWED_HOSTS=['127.0.0.1', 'testserver'])
class WinterTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.teacher = User.objects.create_superuser('teacher')
        cls.pupil = User.objects.create_user('pupil')
        Profile.objects.create(user=cls.pupil, test_student_for=cls.teacher)
        cls.other = User.objects.create_user('other')

    def setUp(self):
        self.enterContext(override_settings(WINTER_TEACHER=self.teacher.pk))
        self.client = Client(HTTP_HOST='127.0.0.1')
        self.client.force_login(self.teacher)

    def post(self, action, owner=None, **kwargs):
        return self.client.post('/accounts/winter/', {
            'action': action, 'owner': (owner or self.teacher).pk, **kwargs,
        }).status_code

    def request(self, path='/', user=None):
        request = RequestFactory().get(path, HTTP_HOST='127.0.0.1')
        request.resolver_match = resolve(request.path)
        request.session = self.client.session
        request.user = user or self.teacher
        return request

    def test_scope(self):
        for path in ['/games/', '/accounts/join/', '/classwork/', '/ege/?student=3',
                     f'/accounts/profile/{self.pupil.pk}/', '/admin/']:
            self.assertEqual(winter.context(self.request(path)), {})
        self.assertTrue(winter.context(self.request())['winter'])
        with self.settings(DEBUG=False):
            self.assertFalse(winter.participant(self.request()))
        for user in (self.other, User.objects.create_superuser('another')):
            self.client.force_login(user)
            self.assertEqual(self.post('all', user), 403)
            # The legacy fitting remains private. Signed-in users have the A+ room.
            self.assertEqual(self.client.get('/accounts/winter/room/?student=1').status_code, 200)
        self.client.logout()
        self.assertEqual(self.client.get('/accounts/winter/room/room.js').status_code, 404)
        self.assertEqual(self.post('all'), 403)

    def test_grant_is_idempotent_and_does_not_apply(self):
        self.assertEqual(self.post('choose', place='lights', value='winter'), 403)
        for _ in range(2):
            self.assertEqual(self.post('give', target='student', place='lights'), 302)
        self.client.force_login(self.pupil)
        self.assertEqual(self.post('choose', place='lights', value='winter'), 403)
        self.assertEqual(self.post('all', self.pupil), 403)
        self.assertEqual(self.post('choose', self.pupil, target='self', place='lights', value='winter'), 403)
        state = WinterCollection.objects.get(user=self.pupil)
        self.assertEqual(state.pending, ['lights'])
        self.assertEqual(state.earned, [])
        self.assertEqual(state.choices, {})
        self.assertEqual(self.post('dismiss', self.pupil, place='lights'), 302)
        self.assertEqual(self.post('choose', self.pupil, place='lights', value='winter'), 302)
        state.refresh_from_db()
        self.assertEqual(state.pending, [])
        self.assertEqual(state.choices, {'lights': 'winter'})
        self.assertEqual(state.preview, ['lights'])

    def test_all_places_plain_and_reset(self):
        self.post('all')
        state = WinterCollection.objects.get(user=self.teacher)
        self.assertEqual(set(state.preview), set(winter.PLACES))
        self.assertEqual(state.room_preview, 100)
        for name in winter.PLACES:
            self.assertEqual(self.post('choose', place=name, value='off'), 302)
            state.refresh_from_db()
            self.assertEqual(winter.choice(state, name), 'off')
            self.assertEqual(sum(v == 'winter' for v in state.choices.values()), 8)
            self.assertEqual(self.post('choose', place=name, value='winter'), 302)
        self.post('plain', plain='1')
        self.assertFalse(winter.context(self.request())['winter_classes'])
        self.assertFalse(streak_context(self.teacher, request=self.request())['streak_on'])
        self.post('plain', plain='0')
        self.assertEqual(winter.context(self.request())['winter_classes'], 'ny-lights ny-yard')
        state.earned = ['house']
        state.save(update_fields=['earned'])
        self.post('reset')
        state.refresh_from_db()
        self.assertEqual((state.preview, state.choices, state.earned), ([], {}, ['house']))

    def test_snow_follows_shared_choice_across_pages_and_room(self):
        def check(enabled):
            for path in ['/', '/accounts/profile/', '/textbook/', '/ege/', '/accounts/notifications/']:
                self.assertEqual(winter.context(self.request(path))['winter_snow'], enabled)
            room = self.client.get('/accounts/winter/room/')
            self.assertEqual(b'winter-snow.js' in room.content, enabled)
            self.assertEqual(b'data-window-snow' in room.content, enabled)

        check(False)
        self.post('give', place='frame')
        check(False)
        self.post('choose', place='frame', value='winter')
        check(True)
        self.assertFalse(winter.context(self.request('/'))['winter_scene'])
        self.assertNotIn('winter_snow', winter.context(self.request('/games/')))
        self.assertNotIn('winter_snow', winter.context(self.request('/', self.other)))
        self.post('plain', plain='1')
        check(False)
        self.post('plain', plain='0')
        check(True)
        self.post('choose', place='frame', value='off')
        check(False)

    def test_room(self):
        for user in [self.teacher, self.pupil]:
            self.client.force_login(user)
            page = self.client.get('/accounts/winter/room/')
            self.assertContains(page, f'data-player="{user.pk}"')
            self.assertNotContains(page, 'id="slider"')
            self.assertNotContains(page, 'id="demoTV"')
            self.assertEqual(self.client.get('/accounts/winter/room/quest.md').status_code, 404)

    def test_room_assets_load_deferred_and_as_webp(self):
        page = self.client.get('/accounts/winter/room/')
        self.assertContains(page, '<script defer src="room.bundle.js"></script>', count=1)
        self.assertNotContains(page, '<script src="room.js"></script>')
        self.assertContains(page, 'room.bundle.css')
        self.assertContains(page, 'room-concept.webp')
        self.assertNotContains(page, 'room-concept.png')
        response = self.client.get('/accounts/winter/room/room-concept.webp')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Content-Type'], 'image/webp')
        for name in ('room.bundle.css', 'room.bundle.js', 'room.editor.bundle.js'):
            self.assertEqual(self.client.get(f'/accounts/winter/room/{name}').status_code, 200)

    def test_room_bundles_match_their_sources(self):
        import runpy
        from pathlib import Path
        from django.conf import settings
        builder = runpy.run_path(str(Path(settings.BASE_DIR) / 'scripts' / 'build_room_bundles.py'))
        room = Path(settings.BASE_DIR) / 'docs' / 'new-year'
        for name in builder['BUNDLES']:
            with self.subTest(bundle=name):
                self.assertEqual((room / name).read_text(encoding='utf-8'), builder['render'](name))

    def test_streak_defaults_controls_and_old_data(self):
        for eggs, expected in [({}, 'fire'), ({'streak': True}, 'fire'), ({'streak': False}, 'off')]:
            self.pupil.profile.easter_eggs = eggs
            self.pupil.profile.save()
            result = streak_context(self.pupil, request=self.request(user=self.pupil))
            self.assertEqual(result['streak_effect'], expected)
            self.assertFalse(result['streak_hunt'])
        self.post('all', target='student')
        self.client.force_login(self.pupil)
        self.assertEqual(self.client.post('/accounts/easter-eggs/streak/found/').status_code, 403)
        self.assertEqual(self.client.post('/accounts/profile/', {'easter_egg': 'streak'}).status_code, 403)
        for allowed, effect in [(True, 'winter'), (False, 'off')]:
            result = streak_context(self.pupil, allowed, self.request(user=self.pupil))
            self.assertEqual(result['streak_effect'], effect)
        self.assertEqual(self.post('choose', self.pupil, place='streak', value='fire'), 302)
        self.pupil.profile.refresh_from_db()
        self.assertEqual(self.pupil.profile.easter_eggs, {'streak': False})
        self.assertTrue(streak_context(self.other, request=self.request(user=self.other))['streak_hunt'])
