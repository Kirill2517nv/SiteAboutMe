#!/usr/bin/env python3
"""Собирает бандлы комнаты: CSS, основной JS и отложенный редактор CodeMirror.

Запуск:  venv/bin/python scripts/build_room_bundles.py
Проверка: venv/bin/python scripts/build_room_bundles.py --check
"""
from __future__ import annotations

import argparse
import hashlib
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ROOM = ROOT / 'docs' / 'new-year'

# Порядок совпадает с порядком подключения в docs/new-year/index.html.
CSS_SOURCES = [
    'room.css',
    'cinema.css',
    'tree.css',
    'ski.css',
    'ice.css',
    'sled.css',
    'supper.css',
    'candy.css',
    'journal.css',
    '../../static/vendor/codemirror-5.65.18/codemirror.css',
    '../../static/vendor/codemirror-5.65.18/theme/material-darker.css',
    'computer.css',
    'room-stats.css',
    'intro.css',
    'answer-fields.css',
]

JS_SOURCES = [
    'room-stats.js',
    'memes.js',
    'sled.js',
    'ice.js',
    'ski.js',
    'tree.js',
    'candy.js',
    'olivier.js',
    'compote.js',
    'timed-dish.js',
    'pineapple.js',
    'cake.js',
    'sausage.js',
    'herring.js',
    'aspic.js',
    'caviar.js',
    'mandarin.js',
    'supper.js',
    'tv-films.js',
    'tv-extra.js',
    'tv-ads.js',
    'cinema.js',
    'pc-art.js',
    'pc-games.js',
    'pc-map.js',
    'answer-fields.js',
    'rewards.js',
    'room-editor-loader.js',
    'pc-tasks.js',
    'computer.js',
    '../../static/js/marker.js',
    'paper.js',
    'intro-tasks.js',
    'unbox.js',
    'intro.js',
    'square.js',
    'room.js',
]

# CodeMirror и всё для задачи с программой: грузится только при первом
# открытии редактора (room-editor-loader.js).
EDITOR_SOURCES = [
    '../../static/vendor/codemirror-5.65.18/codemirror.js',
    '../../static/vendor/codemirror-5.65.18/mode/python/python.js',
    '../../static/vendor/codemirror-5.65.18/addon/edit/closebrackets.js',
    '../../static/vendor/codemirror-5.65.18/addon/edit/matchbrackets.js',
    '../../static/js/code-run.js',
    '../../static/vendor/codemirror-5.65.18/mode/clike/clike.js',
    'pc-python.js',
]

BUNDLES = {
    'room.bundle.css': CSS_SOURCES,
    'room.bundle.js': JS_SOURCES,
    'room.editor.bundle.js': EDITOR_SOURCES,
}


def _read(source: str) -> str:
    path = ROOM / source
    if not path.is_file():
        raise SystemExit(f'Нет исходника: {path}')
    return path.read_text(encoding='utf-8').strip()


def render(name: str) -> str:
    sources = BUNDLES[name]
    if name.endswith('.css'):
        parts = [f'/* {source} */\n' + _read(source) for source in sources]
        body = '\n'.join(parts) + '\n'
        prefix = '/*'
        suffix = '*/'
    else:
        parts = [f'// {source}\n' + _read(source) for source in sources]
        body = '\n;\n'.join(parts) + '\n'
        prefix = '//'
        suffix = ''
    digest = hashlib.sha256(body.encode('utf-8')).hexdigest()
    banner = (prefix + ' Собрано scripts/build_room_bundles.py из ' + str(len(sources))
              + ' файлов, не правьте вручную. sha256:' + digest + ' ' + suffix).rstrip()
    return banner + '\n' + body


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true', help='только проверить актуальность бандлов')
    args = parser.parse_args()
    stale = []
    for name in BUNDLES:
        path = ROOM / name
        expected = render(name)
        if args.check:
            actual = path.read_text(encoding='utf-8') if path.is_file() else ''
            if actual != expected:
                stale.append(name)
            continue
        path.write_text(expected, encoding='utf-8', newline='\n')
        print(f'{name}: {path.stat().st_size} байт')
    if args.check:
        if stale:
            print('Бандлы устарели: ' + ', '.join(stale) + '. Запустите scripts/build_room_bundles.py')
            return 1
        print('Бандлы актуальны')
    return 0


if __name__ == '__main__':
    sys.exit(main())