import contextlib
import io
import json
import tempfile
import unittest
import wave
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.db import close_old_connections, connection
from django.test import Client, TestCase, TransactionTestCase, override_settings
from django.urls import reverse

from accounts.models import Profile

from .models import Category, GamePack, GamePackCategory, GameSession, Question, QuestionMedia
from .new_year_questions import ROUNDS


TEST_STORAGES = {**settings.STORAGES, 'staticfiles': {'BACKEND': 'django.contrib.staticfiles.storage.StaticFilesStorage'}}


def make_room(test):
    users = get_user_model().objects
    test.teacher = users.create_user('teacher', is_staff=True)
    test.captains = [users.create_user(f'captain-{n}') for n in range(3)]
    test.host = Client()
    test.host.force_login(test.teacher)
    pack = GamePack.objects.create(title='Новогодняя игра', classroom=True)
    first = Category.objects.create(title='Первый раунд', status='approved')
    second = Category.objects.create(title='Второй раунд')
    GamePackCategory.objects.create(game_pack=pack, category=first)
    GamePackCategory.objects.create(game_pack=pack, category=second, round_number=2)
    test.questions = [Question.objects.create(
        text='Секретное условие', answer='Секретный ответ', category=first, kind=kind,
        code='for i in range(2):\n    print(i)', order=n,
    ) for n, kind in enumerate(Question.Kind.values, start=1)]
    music = test.questions[0]
    music.host_note = 'Пауза на 0:56'
    music.save(update_fields=['host_note'])
    QuestionMedia.objects.create(question=music, media_type='audio', file='music.mp3')
    QuestionMedia.objects.create(question=music, media_type='audio', file='answer.mp3', is_answer=True)
    Question.objects.create(text='Зима', answer='Холод', category=second, points=200)
    response = test.host.post(reverse('games:si_open_room', args=[pack.pk]))
    test.room = GameSession.objects.get().room
    test.assertRedirects(response, reverse('games:si_room_host', args=[test.room]))
    test.host_state = reverse('games:si_room_host_state', args=[test.room])
    test.screen_state = reverse('games:si_room_screen_state', args=[test.room])
    test.captain_state = reverse('games:si_room_captain_state', args=[test.room])
    test.clients = []
    for n, captain in enumerate(test.captains, start=1):
        client = Client()
        client.force_login(captain)
        test.clients.append(client)
        post(test.host, test.host_state, 'add_team', name=f'Команда {n}')
        post(client, test.captain_state, 'join', team=n)
        post(test.host, test.host_state, 'approve', user=captain.pk)
    post(test.host, test.host_state, 'start', team=1)
    test.assertEqual(test.host.get(test.screen_state).json()['stage'], 'round_intro')
    test.assertEqual(post(test.host, test.host_state, 'open', question=test.questions[0].pk).status_code, 409)
    test.assertEqual(post(test.clients[0], test.captain_state, 'show_board', round=1).status_code, 409)
    test.assertEqual(post(test.host, test.host_state, 'show_board', round=1).status_code, 200)


def post(client, url, action, **data):
    return client.post(url, json.dumps(dict(action=action, **data)), content_type='application/json')


@override_settings(STORAGES=TEST_STORAGES, GAMES_ARCHIVED=True)
class GamesArchiveTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        User = get_user_model()
        cls.player = User.objects.create_user('archive-player')
        cls.teacher = User.objects.create_user('archive-teacher', is_staff=True)
        cls.admin = User.objects.create_superuser('archive-admin')
        for user in (cls.player, cls.teacher, cls.admin):
            Profile.objects.create(user=user)

    def test_games_are_hidden_from_regular_users(self):
        self.assertEqual(self.client.get(reverse('games:landing')).status_code, 404)
        self.assertEqual(self.client.get(reverse('games:si_list')).status_code, 404)
        for user in (self.player, self.teacher):
            self.client.force_login(user)
            self.assertEqual(self.client.get(reverse('games:landing')).status_code, 404)

    def test_superuser_can_open_archived_games_directly(self):
        self.client.force_login(self.admin)
        self.assertEqual(self.client.get(reverse('games:landing')).status_code, 200)

    def test_games_link_is_absent_from_navigation(self):
        home = self.client.get('/')
        self.assertNotContains(home, 'href="/games/"')
        self.client.force_login(self.admin)
        home = self.client.get('/')
        self.assertNotContains(home, 'href="/games/"')

    @override_settings(GAMES_ARCHIVED=False)
    def test_disabling_archive_restores_section_and_link(self):
        home = self.client.get('/')
        self.assertContains(home, 'href="/games/"')
        self.client.force_login(self.player)
        self.assertEqual(self.client.get(reverse('games:landing')).status_code, 200)


@override_settings(STORAGES=TEST_STORAGES, GAMES_ARCHIVED=False)
class ClassroomGameTests(TestCase):
    def setUp(self):
        make_room(self)

    def act(self, action, **data):
        response = post(self.host, self.host_state, action, **data)
        self.assertEqual(response.status_code, 200, response.content)
        return response.json()

    def test_buzzer_and_answer_privacy(self):
        question = self.questions[0].pk
        self.assertEqual(self.clients[0].get(self.host_state).status_code, 404)
        self.assertEqual(self.clients[0].get(self.screen_state).status_code, 404)
        self.assertNotContains(self.host.get(self.screen_state), 'Секретный ответ')
        state = self.act('open', question=question)
        self.assertEqual(state['current']['answer'], 'Секретный ответ')
        self.assertNotIn('answer', self.host.get(self.screen_state).json()['current'])
        screen_url = reverse('games:si_room_screen', args=[self.room])
        self.assertNotContains(self.host.get(screen_url), 'Секретный ответ')
        self.assertNotIn('text', self.clients[0].get(self.captain_state).json()['current'])
        self.assertEqual(post(self.clients[0], self.captain_state, 'buzz', question=question, window=0).status_code, 409)
        window = self.act('arm', question=question)['current']['buzz_id']
        self.assertEqual(post(self.clients[1], self.captain_state, 'buzz', question=question, window=window).status_code, 200)
        self.assertEqual(post(self.clients[0], self.captain_state, 'buzz', question=question, window=window).status_code, 409)
        screen_question = self.host.get(self.screen_state).json()['current']
        self.assertEqual(screen_question['responding'], 2)
        self.assertTrue(screen_question['buzzed'])
        state = self.act('judge', question=question, team=2, correct=False)
        self.assertEqual(state['teams'][1]['score'], -100)
        fresh_window = state['current']['buzz_id']
        self.assertNotEqual(window, fresh_window)
        self.assertEqual(post(self.clients[1], self.captain_state, 'buzz', question=question, window=fresh_window).status_code, 409)
        self.assertEqual(post(self.clients[0], self.captain_state, 'buzz', question=question, window=window).status_code, 409)
        self.act('pick', question=question, team=3)
        self.assertFalse(self.host.get(self.screen_state).json()['current']['buzzed'])
        state = self.act('judge', question=question, team=3, correct=True)
        self.assertEqual(state['chooser'], 3)
        self.assertEqual(state['teams'][2]['score'], 100)
        self.assertNotIn('answer', self.host.get(self.screen_state).json()['current'])
        self.act('reveal', question=question)
        self.assertEqual(self.host.get(self.screen_state).json()['current']['answer'], 'Секретный ответ')

    def test_special_questions_and_rounds(self):
        _, auction, cat = self.questions
        self.assertNotIn('kind', self.host.get(self.screen_state).json()['categories'][0]['cells'][1])
        state = self.act('open', question=auction.pk)
        self.assertGreater(state['current']['special_ms'], 0)
        self.assertNotIn('text', self.host.get(self.screen_state).json()['current'])
        self.assertEqual(post(self.host, self.host_state, 'assign', question=auction.pk, team=1, stake=100).status_code, 409)
        self.assertEqual(post(self.host, self.screen_state, 'skip_special', question=auction.pk).status_code, 403)
        self.assertEqual(self.act('skip_special', question=auction.pk)['current']['special_ms'], 0)
        self.assertEqual(post(self.host, self.host_state, 'assign', question=auction.pk, team=1, stake=101).status_code, 409)
        self.act('assign', question=auction.pk, team=1, stake=100)
        state = self.act('judge', question=auction.pk, team=1, correct=False)
        self.assertEqual(state['stage'], 'resolved')
        self.assertEqual(state['teams'][0]['score'], -100)
        self.act('close', question=auction.pk)
        with patch('games.classroom.time', return_value=100):
            self.act('open', question=cat.pk)
        with patch('games.classroom.time', return_value=102):
            current = self.host.get(self.screen_state).json()['current']
            self.assertEqual(current['special_ms'], 0)
            self.assertNotIn('text', current)
            self.assertEqual(post(self.host, self.host_state, 'assign', question=cat.pk, team=1).status_code, 409)
            self.act('assign', question=cat.pk, team=2)
        self.act('judge', question=cat.pk, team=2, correct=True)
        self.act('close', question=cat.pk)
        state = self.act('advance', round=1)
        self.assertEqual(state['round'], 2)
        self.assertEqual(state['stage'], 'round_intro')
        self.assertEqual(state['teams'][1]['score'], 100)
        self.assertEqual(state['categories'][0]['title'], 'Второй раунд')
        self.assertEqual(post(self.host, self.host_state, 'show_board', round=1).status_code, 409)
        self.act('show_board', round=2)
        self.act('advance', round=2)
        self.assertFalse(GameSession.objects.get(room=self.room).is_active)

    def test_host_can_reveal_without_a_team_answer(self):
        normal, auction, _ = self.questions

        self.act('open', question=normal.pk)
        window = self.act('arm', question=normal.pk)['current']['buzz_id']
        before = self.host.get(self.screen_state).json()
        self.assertNotIn('answer_media', before['current'])
        self.assertEqual(post(self.clients[0], self.captain_state, 'reveal', question=normal.pk).status_code, 409)
        self.act('reveal', question=normal.pk)
        after = self.host.get(self.screen_state).json()
        self.assertEqual(after['stage'], 'resolved')
        self.assertEqual(after['teams'], before['teams'])
        self.assertEqual(after['chooser'], before['chooser'])
        self.assertEqual(after['current']['answer'], normal.answer)
        self.assertEqual(after['current']['answer_media'], [{'type': 'audio', 'url': f'{settings.MEDIA_URL}answer.mp3'}])
        self.assertEqual(post(self.clients[0], self.captain_state, 'buzz', question=normal.pk, window=window).status_code, 409)
        self.assertIn(normal.pk, self.act('close', question=normal.pk)['used'])

        self.act('open', question=auction.pk)
        self.act('reveal', question=auction.pk)
        special = self.host.get(self.screen_state).json()
        self.assertEqual(special['stage'], 'resolved')
        self.assertTrue(special['current']['revealed'])
        self.assertEqual(special['current']['text'], auction.text)
        self.assertEqual(special['current']['answer'], auction.answer)

    def test_classroom_categories_are_excluded_from_regular_pack_builder(self):
        url = reverse('games:si_pack_create')
        category = self.questions[0].category
        self.assertNotIn(category, self.host.get(url).context['approved_categories'])
        self.host.post(url, {'title': 'Обычный пакет', 'is_public': 'on', 'category_ids': [category.pk]})
        self.assertFalse(GamePack.objects.get(title='Обычный пакет').categories.exists())

    def test_manage_visibility_with_authorless_pack(self):
        pack = GamePack.objects.create(title='Старый пакет', is_public=True)
        listing = reverse('games:si_list')
        manage = reverse('games:si_pack_manage')
        toggle = reverse('games:si_pack_toggle_public', args=[pack.pk])
        student = self.clients[0]

        self.assertContains(self.host.get(listing), 'Управление пакетами')
        manage_page = self.host.get(manage)
        self.assertContains(manage_page, 'Новогодняя игра')
        self.assertContains(manage_page, toggle)
        self.assertContains(student.get(listing), pack.title)
        self.assertEqual(student.post(toggle).status_code, 302)
        self.assertContains(student.get(listing), pack.title)
        self.assertRedirects(self.host.post(toggle), manage)
        self.assertNotContains(student.get(listing), pack.title)
        self.assertEqual(student.get(reverse('games:si_pack_detail', args=[pack.pk])).status_code, 404)
        self.assertRedirects(self.host.post(toggle), manage)
        self.assertContains(student.get(listing), pack.title)

    def test_audio_cue_is_private_and_host_can_pause(self):
        question = self.questions[0].pk
        state = self.act('open', question=question)
        self.assertEqual(state['current']['host_note'], 'Пауза на 0:56')
        self.assertNotIn('host_note', self.host.get(self.screen_state).json()['current'])
        self.assertNotIn('host_note', self.clients[0].get(self.captain_state).json()['current'])
        self.act('audio', question=question)
        self.assertFalse(self.host.get(self.screen_state).json()['current']['audio_paused'])
        self.act('pause_audio', question=question)
        state = self.host.get(self.screen_state).json()['current']
        self.assertEqual(state['audio'], 2)
        self.assertTrue(state['audio_paused'])

    def test_replacement_and_legacy_separation(self):
        session = GameSession.objects.get(room=self.room)
        self.assertEqual(self.clients[0].post(reverse('games:si_open_room', args=[session.game_pack_id])).status_code, 403)
        self.assertEqual(self.host.post(reverse('games:si_session_update', args=[session.pk])).status_code, 404)
        self.assertEqual(self.host.get(reverse('games:si_play', args=[session.game_pack_id])).status_code, 404)
        replacement = get_user_model().objects.create_user('replacement')
        client = Client()
        client.force_login(replacement)
        self.assertEqual(post(client, self.captain_state, 'join', team=1).status_code, 200)
        self.act('approve', user=replacement.pk)
        self.assertIsNone(self.clients[0].get(self.captain_state).json()['team'])
        self.assertEqual(client.get(self.captain_state).json()['team'], 1)

    def test_host_can_correct_score_without_changing_play(self):
        question = self.questions[0].pk
        self.act('open', question=question)
        self.act('arm', question=question)
        before = self.host.get(self.screen_state).json()
        change = dict(team=1, previous_score=0, score=-150)
        self.assertEqual(post(self.clients[0], self.captain_state, 'change_score', **change).status_code, 409)
        self.assertEqual(post(self.host, self.screen_state, 'change_score', **change).status_code, 403)
        self.act('change_score', **change)
        after = self.host.get(self.screen_state).json()
        self.assertEqual(after['teams'][0]['score'], -150)
        for key in ('stage', 'current', 'chooser', 'used'):
            self.assertEqual(after[key], before[key])
        self.assertEqual(post(self.host, self.host_state, 'change_score', **change).status_code, 409)
        self.assertEqual(post(self.host, self.host_state, 'change_score', team=1, previous_score=-150, score=1.5).status_code, 409)
        self.act('skip', question=question)
        self.act('close', question=question)
        self.act('advance', round=1)
        self.act('show_board', round=2)
        self.act('advance', round=2)
        self.act('change_score', team=1, previous_score=-150, score=200)
        final = self.host.get(self.screen_state).json()
        self.assertEqual(final['stage'], 'finished')
        self.assertEqual(final['teams'][0]['score'], 200)
        self.assertFalse(GameSession.objects.get(room=self.room).is_active)

    def test_balanced_package_idempotent_seed_and_audio(self):
        with tempfile.TemporaryDirectory() as media, self.settings(MEDIA_ROOT=media):
            for _ in range(2):
                call_command('seed_new_year_game', stdout=io.StringIO())
            pack = GamePack.objects.exclude(title='Новогодняя игра').get()
            self.assertFalse(pack.is_public)
            self.assertEqual(pack.pack_categories.count(), 10)
            for round_number, themes in enumerate(ROUNDS, start=1):
                questions = Question.objects.filter(category__in=pack.pack_categories.filter(
                    round_number=round_number,
                ).values('category'))
                self.assertEqual(questions.count(), 25)
                for kind in (Question.Kind.AUCTION, Question.Kind.CAT):
                    self.assertEqual(questions.filter(kind=kind).count(), 2)
                self.assertEqual(set(questions.values_list('points', flat=True)), {round_number * 100 * n for n in range(1, 6)})
                self.assertEqual(len(themes), 5)
            clips = Question.objects.filter(category__in=pack.categories.all(), media_files__media_type='audio').distinct()
            self.assertEqual(clips.count(), 5)
            attachment = clips.first().media_files.get()
            attachment.file.delete(save=False)
            call_command('seed_new_year_game', stdout=io.StringIO())
            for question in clips:
                with question.media_files.get().file.open('rb') as audio, wave.open(audio) as wav:
                    self.assertGreater(wav.getnframes(), wav.getframerate())
        outputs = ['3', '5\n3\n1', '4', 'Ночь', '12', '10', '6', 'МИР', 'ЛЕС-1-1', '5', 'СНЕГ', '2']
        examples = [item['code'] for themes in ROUNDS for _, questions in themes for item in questions if item['code']]
        for code, expected in zip(examples, outputs, strict=True):
            stdout = io.StringIO()
            with contextlib.redirect_stdout(stdout):
                exec(code, {'open': lambda *args, **kwargs: io.StringIO('СНЕГ\n')})
            self.assertEqual(stdout.getvalue().strip(), expected, code)


@unittest.skipUnless(connection.vendor == 'postgresql', 'Проверка блокировки строки PostgreSQL')
@override_settings(STORAGES=TEST_STORAGES, GAMES_ARCHIVED=False)
class ClassroomBuzzerRaceTests(TransactionTestCase):
    def test_two_simultaneous_requests_have_one_winner(self):
        make_room(self)
        question = self.questions[0].pk
        post(self.host, self.host_state, 'open', question=question)
        window = post(self.host, self.host_state, 'arm', question=question).json()['current']['buzz_id']
        barrier = Barrier(2)

        def buzz(client):
            close_old_connections()
            try:
                barrier.wait(timeout=5)
                return post(client, self.captain_state, 'buzz', question=question, window=window).status_code
            finally:
                connection.close()

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(buzz, self.clients[:2]))
        self.assertEqual(sorted(results), [200, 409])
