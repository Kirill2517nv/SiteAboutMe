# AGENTS.md

Инструкции для AI-агентов по работе с репозиторием Site (Kirill Lab).

Django 6.0.1 образовательная платформа на русском языке: учебник, тренажёр ЕГЭ, тесты и самостоятельные работы, спецкурс численного моделирования на C++, «Своя игра» (в архиве) и классы учеников. Стек: PostgreSQL, Tailwind CSS, Alpine.js, Celery + Redis, Django Channels (Daphne), Docker-песочницы Python/C++, Gunicorn + Nginx на двух серверах (`lbm-srv` – основной, ноутбук – шлюз и реплика).

## Команды

Выполняй из корня репозитория (с активированным `venv`):

```bash
# Разработка и сборка CSS
python manage.py runserver 127.0.0.1:8000     # Dev-сервер (с Daphne и WebSocket)
npm run tw:build                              # Пересобрать static/css/tailwind.css
npm run tw:watch                              # Пересборка Tailwind на лету

# База и проверки
python manage.py check
python manage.py makemigrations && python manage.py migrate
python manage.py test <app>                   # Тесты затронутого приложения
python manage.py test config.test_database_docs config.test_api_docs
python manage.py test textbook.tests.FontScaleTest textbook.tests.ProjectorFontScaleTest

# Линтинг контента и документации
python manage.py check_articles --track material   # Также: ege, spetskurs
python manage.py fix_dashes --dry-run              # Проверка em-dash в БД
rg -c $'—' templates textbook                      # Проверка em-dash в исходниках
python -m mkdocs build -d <временный-каталог>      # Сборка документации вне docs/

# Локальный запуск проверки кода (в отдельных терминалах)
docker run --rm -p 127.0.0.1:6379:6379 redis
celery -A config worker -l info --pool=solo -Q default,code_execution
```

Частые команды наполнения: `load_quiz <file.json>`, `load_ege <file.json>`, `seed_textbook_structure`, `seed_textbook_block<1..12>`, `seed_ege_tasks`, `seed_ege_theory_<N>`, `seed_spetskurs_<task>`, `publish_spetskurs <task> [slugs]`. Полный список – `python manage.py help`.

## Обязательные правила и ловушки

- **Tailwind CSS предсобран.** После добавления новых utility-классов запускай `npm run tw:build` – без этого класса нет в `static/css/tailwind.css`.
- **Шкала кегля.** В проекте 9 ступеней (`text-xs` 12 px … `text-5xl` 48 px); произвольный `text-[Npx]` или `font-size` роняет `FontScaleTest`. Подробнее: [docs/frontend/styling.md](docs/frontend/styling.md) и [DESIGN.md](DESIGN.md).
- **Сторонние библиотеки без CDN.** Все библиотеки (Alpine, htmx, CodeMirror, MathJax, Inter и др.) лежат в `static/vendor/<имя>-<версия>/`. При добавлении вырезай `//# sourceMappingURL=` из JS, иначе WhiteNoise роняет `collectstatic`.
- **Alpine.js.** Скрипты компонентов подключай в блок `pre_alpine_js`, а не `extra_js` – Alpine стартует раньше `extra_js`.
- **JSON в шаблонах.** Передавай данные в `<script>` только через `quizzes.utils.js_json`, не `json.dumps` (защита от `</script>` XSS).
- **Склонение чисел.** Используй фильтр `plural` (`textbook/templatetags/textbook_tags.py`: `{{ n }} балл{{ n|plural:",а,ов" }}`), а не встроенный Django `pluralize`.
- **Типографика.** Используй только короткое тире `–` (U+2013), не длинное `—` (U+2014).
- **Яндекс.Метрика и приватность.** Счётчик не грузится у суперпользователя. На любой странице, где ученик видит чужие ФИО (пример: `templates/quizzes/solutions.html`), перекрывай `{% block metrika %}{% endblock %}`.
- **Редакторская проверка.** Перед выпуском любого нового или изменённого пользовательского текста (статьи, задачи, игры, интерфейсные строки) пройди [редакторскую проверку перед публикацией](docs/content/textbook/textbook-block-revision.md#редакторская-проверка-перед-публикацией).
- **Удалённое и терминология.** Приложение `lessons` и `pages.ContentBlock` удалены – контент статей хранится в `textbook.ArticleBlock`. Режим ЕГЭ `study` в интерфейсе называется «Тренировка» (не «Учёба»).
- **Границы безопасности и прода.** Без прямого подтверждения пользователя не выполняй `git push`, миграции с потерей данных, удаление данных, перезапуск сервисов и деплой (`bash scripts/deploy.sh`). Не коммить `.env` и приватные материалы (банк и ответы в `docs/new-year/`, `games/materials/svoya-igra-10.md`).

## Карта документации

Перед правкой подсистемы читай профильный документ, а не угадывай соглашения:

| Если работаешь с… | Сначала прочитай |
|---|---|
| Терминами и архитектурными решениями | [GLOSSARY.md](GLOSSARY.md), [реестр ADR](docs/adr/index.md), [docs/agents/domain.md](docs/agents/domain.md) |
| Структурой приложений, маршрутами, БД | [docs/index.md](docs/index.md), [docs/architecture/apps.md](docs/architecture/apps.md), [docs/api/overview.md](docs/api/overview.md), [docs/database/models.md](docs/database/models.md) |
| Учётками, входом по коду, уведомлениями, пасхалками | [docs/flows/accounts.md](docs/flows/accounts.md) |
| Учебником, уроками, ревизией блоков | [docs/flows/textbook.md](docs/flows/textbook.md), [структура курса](docs/content/textbook/textbook-structure.md), [бриф урока](docs/content/textbook/textbook-lesson-brief.md) |
| Тестами, практикумами и самостоятельными | [docs/flows/quiz-flow.md](docs/flows/quiz-flow.md), [docs/flows/classwork.md](docs/flows/classwork.md) |
| Тренажёром ЕГЭ, планом, банком и теорией | [docs/flows/ege-trainer.md](docs/flows/ege-trainer.md), [docs/flows/ege-plan.md](docs/flows/ege-plan.md), [формат банка](docs/content/ege/ege-bank-format.md), [теория ЕГЭ](docs/content/ege/ege-theory-brief.md) |
| Асинхронной проверкой кода и песочницами | [docs/flows/code-execution.md](docs/flows/code-execution.md), [docs/frontend/websocket.md](docs/frontend/websocket.md) |
| Фронтендом, темами A+ и виджетами | [docs/frontend/overview.md](docs/frontend/overview.md), [docs/frontend/alpine.md](docs/frontend/alpine.md), [docs/frontend/themes.md](docs/frontend/themes.md), [docs/frontend/widgets.md](docs/frontend/widgets.md) |
| Спецкурсом C++ (WASM) и архивом игр | [docs/content/spetskurs/spetskurs-deploy.md](docs/content/spetskurs/spetskurs-deploy.md), [docs/content/games/games-archive.md](docs/content/games/games-archive.md) |
| Серверами, деплоем, бэкапами и failover | [docs/infra/overview.md](docs/infra/overview.md), [docs/infra/services.md](docs/infra/services.md), [docs/infra/deployment.md](docs/infra/deployment.md), [docs/infra/failover.md](docs/infra/failover.md), [docs/infra/monitoring.md](docs/infra/monitoring.md) |

Парсинг внешних сайтов (`kompege.ru`, `reshuege.ru`) вынесен в отдельное внешнее приложение; сюда приходит только JSON банка для `load_ege`.

## Как работать

- **Новая задача – сначала интервью.** Если описан замысел, а не готовое решение (новая фича, страница, виджет, отчёт), задай 3–6 вопросов по одному в чате (с 2–3 вариантами и своим по умолчанию), собери бриф по формату `Codex-brief` и начинай после «да». Для продолжений, багов с понятным воспроизведением и точечных правок работай сразу.
- **Долгие задачи.** После утверждения брифа действуй автономно. Останавливайся только при нехватке решения или перед необратимым действием. Проверяй результат профильными тестами, `npm run tw:build` при новых классах и `check_articles` для статей.
- **Трекер задач (`TASKS.md`).** Веди задачи в корневом `TASKS.md` по регламенту [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md) и [docs/agents/triage-labels.md](docs/agents/triage-labels.md): у открытой задачи ровно одна ведущая метка статуса (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `in-progress`) и `Начало`; для `ready-for-*` и `in-progress` обязательны `Что сделать` и `Критерий готовности`; при закрытии ставь `[x]`, снимай метку и дописывай `Конец` и `Итог`; старые `[x]` (legacy) не переписывай.
- **Итог прогона.** Оформляй ответ тремя заголовками: **Ждёт меня**, **Изменено**, **Найдено** (отмечай всё, что не удалось подтвердить, и где искал).

## Воркер на DeepSeek и локальные скиллы

- **DeepSeek-воркер:** запускается из Git Bash командой `bash scripts/deepseek-worker.sh "задание"` (или `-f файл`); подробности – в [DEEPSEEK_WORKER.md](DEEPSEEK_WORKER.md). Отдавай воркеру однотипную работу по готовому плану или образцу (статьи по скелету, фикстуры, шаблонные тесты, массовые правки). Архитектуру, БД, коммиты, push, SSH и деплой оставляй оркестратору. До запуска снимай `git status --short`, чужие правки не откатывай. Если ты уже работаешь как воркер – выполни только полученное задание и не запускай других воркеров.
- **Локальные скиллы** лежат в `.agents/skills/` (папка в `.gitignore`): `dev-up` (локальный стенд), `diagnose` (диагностика прода, read-only), `check-logs` (логи сервиса, read-only), `check-services` (статус сервисов, read-only). `Codex-brief` установлен в личных скиллах.
