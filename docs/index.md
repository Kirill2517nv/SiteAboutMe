# Kirill Lab · Документация разработчика

[Kirill Lab](https://kirill-lab.ru/) – школьный сайт по информатике. Ученик читает уроки, решает задачи практикума, готовится к ЕГЭ и изучает численное моделирование на C++. Учитель управляет классами, назначает работы и проверяет результаты.

| Что нужно сделать | С чего начать |
| --- | --- |
| Запустить локальную копию | [Быстрый старт](#quick-start) и [проверка программ](#code-worker) |
| Найти обработчик страницы | [Маршруты и права доступа](api/overview.md), [приложения](architecture/apps.md) |
| Разобраться в данных | [Связи между моделями](database/er-diagram.md), [поля и ограничения](database/models.md) |
| Подготовить занятие | [Структура курса](content/textbook/textbook-structure.md), [самостоятельные работы и зачёт](flows/classwork.md) |
| Выпустить изменение | [Подготовка и откат версии](infra/deployment.md), [диагностика](infra/monitoring.md) |

## Как устроен сайт

Django обслуживает страницы и хранит данные приложений в PostgreSQL. В штатном режиме внешний трафик принимает ноутбук. Он передаёт запросы на основной сервер `lbm-srv` и держит резервную копию базы в режиме физической репликации.

```mermaid
graph TD
    B["Браузер"] -->|HTTPS и WSS| G["Ноутбук · Nginx и TLS"]
    G -->|Tailscale| N["lbm-srv · Nginx"]
    N -->|HTTP| D["Gunicorn · Django"]
    N -->|WebSocket| W["Daphne · Channels"]
    N -->|Файлы| F["staticfiles/ и media/"]
    D -->|Чтение и запись| P["PostgreSQL"]
    D -->|Задание на проверку| R["Redis · очередь Celery"]
    R --> C["Воркер Celery"]
    C -->|Запуск программы| X["Docker · Python или C++"]
    C -->|Результат| P
    C -->|Статус| L["Redis · слой каналов"]
    L --> W
    P -->|Репликация| S["Ноутбук · резервная БД"]
```

Два узла Redis на схеме обозначают разные функции одной службы. Клиент получает статус по WebSocket, а при обрыве связи может [запросить результат по HTTP](frontend/websocket.md). Подробнее о [пути запроса](architecture/overview.md), [выполнении кода](flows/code-execution.md) и [сети двух серверов](infra/overview.md).

### Приложения и данные

В таблице учтены 47 моделей семи приложений Site из реестра Django. Встроенные модели Django, включая `User`, и автоматически созданные промежуточные таблицы в подсчёт не входят.

| Приложение | За что отвечает | Моделей |
| --- | --- | ---: |
| [accounts](api/accounts.md) | Профили, классы, приглашения, уведомления и зимняя комната | 6 |
| [pages](api/pages.md) | Главная, страница автора и журнал изменений | 4 |
| [textbook](api/textbook.md) | Уроки, теория ЕГЭ, статьи спецкурса, прогресс и правки учеников | 9 |
| [quizzes](api/quizzes.md) | Тесты, [тренажёр ЕГЭ](api/ege.md), [классные работы](api/classwork.md), отправки программ и результаты | 19 |
| [spetskurs](api/spetskurs.md) | Задачи с симуляциями WebAssembly и темы проектов | 3 |
| [games](api/games.md) | Пакеты, вопросы и партии «Своей игры». [Раздел в архиве](content/games/games-archive.md) | 6 |
| [themes](api/themes.md) | Выбор оформления и предпросмотр. Настройка пользователя хранится в `accounts.Profile` | 0 |

## Быстрый старт {#quick-start}

Понадобятся Python 3.12 или новее, PostgreSQL, Node.js и npm. Для локальной разработки подготовьте отдельную базу PostgreSQL и роль с правами создавать в ней таблицы. Команды выполняйте из каталога с `manage.py`. Если проект уже клонирован, используйте существующую копию.

```bash
git clone https://github.com/Kirill2517nv/SiteAboutMe.git
cd SiteAboutMe
python -m venv venv
```

Активируйте окружение командой `.\venv\Scripts\Activate.ps1` в PowerShell или `source venv/bin/activate` в Bash на Linux и macOS. Установите зависимости и соберите CSS.

```bash
python -m pip install -r requirements.txt
npm install
npm run tw:build
```

Если вместе с исходниками получен согласованный `package-lock.json`, для чистой установки можно использовать `npm ci` вместо `npm install`. После добавления классов Tailwind повторите сборку или запустите `npm run tw:watch`.

### Подключение базы

Создайте `.env` рядом с `manage.py`. Замените значения в угловых скобках локальными данными. Для существующей копии проверьте подключение до запуска миграций. Настройки читает `config/settings.py`. Для отладки значение `True` пишется с заглавной буквы.

```dotenv
SECRET_KEY=<случайный ключ локальной копии>
DEBUG=True
DB_NAME=<имя локальной базы>
DB_USER=<роль PostgreSQL>
DB_PASSWORD=<пароль роли>
DB_HOST=127.0.0.1
DB_PORT=5432
```

```bash
python manage.py check
python manage.py migrate
python manage.py createsuperuser
python manage.py runserver 127.0.0.1:8000
```

Откройте [локальную главную](http://127.0.0.1:8000/) и [админку](http://127.0.0.1:8000/admin/). Для обычного просмотра страниц достаточно сервера разработки. В проекте подключён Daphne, поэтому `runserver` поддерживает и WebSocket.

### Первые материалы

Миграции создают таблицы. Чтобы на новой локальной базе появился первый блок с уроками, самопроверками и практикумом, выполните эти команды в другом терминале с тем же окружением.

```bash
python manage.py seed_textbook_structure
python manage.py seed_textbook_block1
python manage.py check_articles --track material
```

Перед повторным наполнением существующей базы прочитайте [как обновляется структура](content/textbook/textbook-structure.md) и [что происходит с ручными правками](content/textbook/textbook-lesson-brief.md). Исходники проекта не содержат полного комплекта пользовательских файлов, банков ЕГЭ и собранных симуляций.

### Проверка программ {#code-worker}

Для запуска программ нужны Redis, воркер Celery и Docker с Linux-контейнерами. Если локальный Redis уже слушает порт 6379, используйте его. Иначе запустите отдельный контейнер в свободном терминале.

```bash
docker run --rm -p 127.0.0.1:6379:6379 redis
```

В другом терминале подготовьте образы и запустите воркер из корня проекта с активированным окружением.

```bash
docker pull python:3.11-slim
docker build -t site-sandbox-cpp docker/sandbox-cpp
celery -A config worker -l info --pool=solo -Q default,code_execution
```

В `config/celery.py` пробные запуски и проверка решений направлены в `code_execution`. Остальные задачи идут в `default`. Для периодической очистки зависших отправок и пересчёта сложности ЕГЭ отдельно запустите `celery -A config beat -l info`. Для единичной отправки планировщик не нужен.

Если Redis работает по другому адресу, проверьте `CELERY_BROKER_URL`, `CELERY_RESULT_BACKEND` и `CHANNELS_REDIS_URL`. Отправьте контрольную программу под тестовым учеником и дождитесь результата. Если статус не меняется, проверьте очередь, доступ воркера к Docker и [доставку результата](frontend/websocket.md).

## Навигация по документации

| Раздел | Страницы |
| --- | --- |
| Разработка | [Архитектурные решения](adr/index.md) · [Оформление и новые материалы](development/design-and-content-workflow.md) · [Локальный профиль гостя, запланировано](development/local-profile.md) |
| Инструкции агентам | [Словарь и решения](agents/domain.md) · [Задачи](agents/issue-tracker.md) · [Метки](agents/triage-labels.md) |
| Работа с классом | [Регистрация и профиль](flows/accounts.md) · [Чтение и оценка за блок](flows/textbook.md) · [Тесты и практикумы](flows/quiz-flow.md) · [Самостоятельные работы](flows/classwork.md) |
| Подготовка к ЕГЭ | [Тренажёр](flows/ege-trainer.md) · [План и повторение](flows/ege-plan.md) · [Формат банка](content/ege/ege-bank-format.md) · [Перенос банка](content/ege/ege-bank-deploy.md) · [Теория](content/ege/ege-theory-brief.md) |
| Учебник | [Структура курса](content/textbook/textbook-structure.md) · [Новый урок](content/textbook/textbook-lesson-brief.md) · [Ревизия блока](content/textbook/textbook-block-revision.md) |
| Спецкурс и игры | [Сборка симуляций и публикация разборов](content/spetskurs/spetskurs-deploy.md) · [Архив игр](content/games/games-archive.md) |
| Интерфейс | [Обзор](frontend/overview.md) · [Alpine.js](frontend/alpine.md) · [Стили](frontend/styling.md) · [Темы и A+](frontend/themes.md) · [Виджеты и редактор](frontend/widgets.md) |
| Эксплуатация | [Службы](infra/services.md) · [Выпуск версии](infra/deployment.md) · [Резервные копии](infra/backups.md) · [Аварийное переключение](infra/failover.md) · [Диагностика](infra/monitoring.md) |

### Проверка документации

Из корня проекта выполните `python manage.py test config.test_database_docs config.test_api_docs`. Для сборки установите `mkdocs-material` в отдельное окружение документации и выполните `python -m mkdocs build -d <временный-каталог>`, подставив путь к пустому каталогу вне `docs/`. Меню задано в `mkdocs.yml`.

## Где хранить материалы

В `docs/` храните инструкции, схемы и иллюстрации к ним. Код и тесты размещайте в соответствующем приложении, общие скрипты – в `scripts/`. Рабочие макеты храните отдельно от опубликованных страниц, временные отчёты и снимки проверок – в `.run_tmp/`. Приватные ответы и материалы с ограниченным доступом держите вне публичных каталогов.

Весь каталог `docs/new-year/` исключён из MkDocs через `exclude_docs` в `mkdocs.yml`. Там остаются исходники комнаты и приватные материалы, которые использует Django. Не раздавайте исходный каталог `docs/` через веб-сервер. Перед публикацией проверьте чистую сборку и поисковый индекс. Для ранее собранной документации проверьте также отсутствие старых файлов в каталоге назначения.
