from uuid import uuid4

from django.contrib.auth.models import User
from django.test import TestCase
from django.urls import reverse

from .models import Profile, WinterFinisher, WinterRoomStats


class RoomStatsTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.host = User.objects.create_user('private-login', first_name='Антон', last_name='Соколов')
        Profile.objects.create(user=cls.host, theme_pack='aplus')
        cls.reader = User.objects.create_user('reader')
        cls.url = reverse('accounts:room_players')
        cls.board = reverse('accounts:room_statistics')

    def setUp(self):
        self.client.force_login(self.host)
        self.device = str(uuid4())

    def submit(self, counts, answers=None, device=None):
        return self.client.post(self.url, {
            'device': device or self.device, 'player': str(self.host.pk),
            'counters': counts, 'answers': answers or {},
        }, content_type='application/json')

    def test_room_shows_full_name_even_with_anonymous_solutions(self):
        self.assertEqual(self.submit({'sausage': 2, 'catSausage': 3},
                                     {'P01': '12 6', 'D02': 'wrong'}).status_code, 200)
        self.client.force_login(self.reader)
        self.assertContains(self.client.get(self.board), 'Участники')
        self.assertEqual(self.client.get('/accounts/winter/room/room-stats.js').status_code, 200)
        self.assertEqual(self.client.get('/accounts/winter/room/tasks/').status_code, 200)
        result = self.client.get(self.url)
        self.assertNotContains(result, 'private-login')
        self.assertNotContains(result, '12 6')
        self.assertNotContains(result, self.device)
        row, = result.json()['players']
        self.assertEqual(row['variants'], [1, 0, 0, 0])
        self.assertEqual(row['stats']['catSausage'], 3)
        self.assertFalse(row['me'])
        self.assertNotIn('alias', row)
        self.assertEqual(row['name'], 'Антон Соколов')
        self.assertEqual(self.submit({}).status_code, 403)
        self.client.logout()
        for url in (self.board, self.url):
            self.assertEqual(self.client.get(url).status_code, 302)

    def test_retired_sled_stats_are_ignored(self):
        WinterRoomStats.objects.create(user=self.host, device=self.device,
                                       counters={'sled':1, 'sledBest':230, 'glasses':2})
        self.assertEqual(self.client.get(self.url).json()['players'][0]['stats'], {'glasses':2})
        self.assertEqual(self.submit({'sledTime':34.2, 'sledWins':1, 'glasses':3}).status_code, 200)
        self.assertEqual(WinterRoomStats.objects.get().counters, {'glasses':3})

    def test_retry_and_two_devices(self):
        for count in [3, 3, 1]:
            self.assertEqual(self.submit({'races2':count, 'time2':80}, {'D02':'31'}).status_code, 200)
        self.submit({'races2':2, 'time2':71.25}, {'D02':'31', 'P02':'ywzx'}, str(uuid4()))
        row, = self.client.get(self.url).json()['players']
        self.assertTrue(row['me'])
        self.assertEqual(row['stats'], {'races2':5, 'time2':71.25})
        self.assertEqual(row['variants'], [1, 0, 1, 0])

    def test_older_tv_attempt_is_not_promoted_by_a_tree_change(self):
        old = {'homeTries': 1, 'homeLast': 5, 'homeBest': 5}
        self.submit(old)
        self.submit({'homeTries': 1, 'homeLast': 8, 'homeBest': 8}, device=str(uuid4()))
        self.submit({**old, 'treeChanges': 1})
        row, = self.client.get(self.url).json()['players']
        self.assertEqual(row['stats']['homeLast'], 8)
        self.assertEqual(row['stats']['homeTries'], 2)
        self.assertNotIn('homeLastAt', row['stats'])

    def test_rejects_private_or_invalid_fields(self):
        for data in [{'username':'abc'}, {'code':'print(7)'}, {'hits2':11, 'finishes2':1},
                     {'jars':-1}, {'jars':True}, {'time2':0}, {'sausage':{'x':1}}]:
            self.assertEqual(self.submit(data).status_code, 400)
        self.assertFalse(WinterRoomStats.objects.exists())

    def test_rankings_exclude_staff_admin_and_test_accounts(self):
        admin = User.objects.create_superuser('admin')
        staff = User.objects.create_user('staff', is_staff=True)
        pilot = User.objects.create_user('pilot')
        Profile.objects.create(user=pilot, test_student_for=admin)
        for user in (admin, staff, pilot, self.reader):
            WinterFinisher.objects.create(user=user)
            WinterRoomStats.objects.create(user=user, device=uuid4(), counters={'gifts': 31})
        for viewer in (admin, staff, self.reader):
            self.client.force_login(viewer)
            row, = self.client.get(self.url).json()['players']
            self.assertEqual(row['me'], viewer == self.reader)
            square = self.client.get('/accounts/winter/room/square/').json()
            self.assertEqual(square['count'], 1)
            self.assertEqual(square['position'], 1 if viewer == self.reader else None)

    def test_previous_finisher(self):
        WinterFinisher.objects.create(user=self.reader)
        row, = self.client.get(self.url).json()['players']
        self.assertEqual(row['variants'], [25]*4)
        User.objects.filter(pk=self.reader.pk).update(is_active=False)
        self.assertEqual(self.client.get(self.url).json()['players'], [])
