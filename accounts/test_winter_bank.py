"""Check every room download without touching student data."""
import json
from contextlib import closing
from types import SimpleNamespace
from unittest.mock import patch

from django.test import RequestFactory, SimpleTestCase
from django.urls import reverse

from . import winter, winter_bank


class WinterBankTests(SimpleTestCase):
    @patch.object(winter, 'aplus_active', return_value=True)
    def test_downloads(self, _active):
        request = RequestFactory().get('/')
        request.user = SimpleNamespace(is_superuser=False)
        bank = winter_bank.tasks()
        rows = json.loads(winter.room_tasks(request).content)['tasks']
        self.assertEqual(len(rows), 100)
        for row in rows:
            task_id = row['id']
            with self.subTest(task=task_id):
                self.assertNotIn('answer', row)
                self.assertNotIn('solution', row)
                path = winter_bank.attachment(bank[task_id])
                if not path:
                    self.assertNotIn('filename', row)
                    continue
                self.assertEqual(row['filename'], path.name)
                url = reverse('accounts:room_task_file', args=[task_id])
                self.assertIn(url, row['condition'])
                with closing(winter.room_task_file(request, task_id)) as response:
                    self.assertIn(path.name, response['Content-Disposition'])
                    self.assertEqual(b''.join(response.streaming_content), path.read_bytes())

    @patch.object(winter, 'aplus_active', return_value=True)
    @patch('quizzes.views._acquire_run_lock', return_value=True)
    @patch('quizzes.tasks.run_code_task.apply_async')
    def test_run_language(self, enqueue, _lock, _active):
        for language, expected in [('cpp', 'cpp'), ('python', 'python'), ('other', 'python')]:
            with self.subTest(language=language):
                request = RequestFactory().post('/', {
                    'language': language, 'code': 'example', 'stdin': '42',
                }, content_type='application/json')
                request.user = SimpleNamespace(id=1)
                self.assertEqual(winter.room_run(request, 'C09').status_code, 200)
                payload = enqueue.call_args.kwargs
                self.assertEqual(payload['args'][:3], ['example', expected, '42'])
                self.assertEqual(payload['kwargs'], {'winter_task': 'C09'})
