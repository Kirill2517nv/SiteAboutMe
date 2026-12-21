# Новогодняя комната 0.8.0

Код темы поставляется через Git. Для комнаты нужен отдельный архив
`winter-0.8.0-private.zip`. Он содержит ответы, поэтому храните его вне
публичных каталогов. Не публикуйте архив в репозитории или в GitHub Releases.

До перезапуска Django и Celery распакуйте архив в корень проекта на обоих
серверах. Он добавляет банк `docs/new-year/school/tasks-data.js`, листок
`docs/new-year/intro-tasks.js`, 30 вложений, 65 файлов киноквизов,
12 рекламных роликов и 34 картинки в `media/new-year-memes-selected/`.
Каталог `docs/` нельзя раздавать как статику. Доступ к заданиям и фильмам
проверяет Django. Без банка и листка вход в комнату скрыт.

Локальная проверка после распаковки в среде с Chromium и Playwright

```sh
python manage.py test themes accounts.test_winter accounts.test_winter_stats accounts.test_winter_bank accounts.browser_winter_stats
python docs/new-year/cinema.test.py
```

Прогресс комнаты и черновики привязаны к браузеру. Сервер проверяет ответы
и фиксирует финиш. Игровые счётчики приходят из браузера и не участвуют
в расчёте учебных оценок.

После правки CSS или JS комнаты пересоберите бандлы:

```sh
venv/bin/python scripts/build_room_bundles.py
```

`room.bundle.css` и `room.bundle.js` — основной бандл. `room.editor.bundle.js`
(CodeMirror с режимами и редактором задачи) грузится только при первом нажатии
«Python / C++». Свежесть бандлов проверяет
`accounts.test_winter.WinterTests.test_room_bundles_match_their_sources`,
а сценарий редактора — `python docs/new-year/editor.test.py`.
