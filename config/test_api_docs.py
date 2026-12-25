"""Сверка маршрутов проекта с таблицами docs/api без обращения к БД."""
import re
from pathlib import Path

from django.conf import settings
from django.test import SimpleTestCase
from django.urls import URLResolver, get_resolver
from django.views.static import serve

from quizzes.routing import websocket_urlpatterns


def http_paths(patterns, prefix="/"):
    for entry in patterns:
        path = prefix + str(entry.pattern)
        if isinstance(entry, URLResolver):
            if entry.namespace == "admin":
                yield path  # Внутренние страницы админки создаёт Django.
            else:
                yield from http_paths(entry.url_patterns, path)
        elif entry.callback is not serve:  # Раздача media в DEBUG.
            yield path


def documented_paths(directory):
    for page in directory.glob("*.md"):
        for line in page.read_text(encoding="utf-8").splitlines():
            row = re.fullmatch(r"\| ([A-Z, ]+) \| `(/[^`]*)` \| [^|]+ \| .+ \|", line)
            if row:
                method, path = row.groups()
                yield ("WS" if method == "WS" else "HTTP", path)


class ApiDocsTests(SimpleTestCase):
    def test_registered_paths_are_documented_once(self):
        # LoginForm перекрывает встроенный login по тому же адресу.
        expected = {("HTTP", path) for path in http_paths(get_resolver().url_patterns)}
        for entry in websocket_urlpatterns:
            pattern = str(entry.pattern).removeprefix("^").removesuffix("$")
            path = re.sub(r"\(\?P<(\w+)>\\d\+\)", r"<\1>", pattern)
            expected.add(("WS", "/" + path))
        docs = Path(settings.BASE_DIR) / "docs" / "api"
        self.assertCountEqual(expected, list(documented_paths(docs)))
