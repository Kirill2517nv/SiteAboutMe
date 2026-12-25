# Архитектура сайта

Сайт работает как один проект Django. [Приложения](apps.md) используют общую базу PostgreSQL. Обычные запросы обслуживает Django через Gunicorn, WebSocket-соединения держит Daphne, а программы учеников запускает отдельный воркер Celery.

## Как запрос попадает на сервер

```mermaid
graph TD
    Client["Браузер"] -->|HTTPS и WSS| Gateway["Ноутбук · Nginx и TLS"]
    Gateway -->|Tailscale| Proxy["lbm-srv · Nginx"]
    Proxy -->|HTTP| Web["Gunicorn · Django WSGI"]
    Proxy -->|/ws/| WS["Daphne · Django Channels"]
    Proxy -->|/static/| Static["staticfiles/"]
    Proxy -->|/media/| Media["media/"]
    Web --> DB[(PostgreSQL)]
    WS --> DB
    DB -->|Репликация| Replica["Ноутбук · резервная БД"]
```

В штатном режиме ноутбук принимает внешние соединения и передаёт запросы на основной сервер. На `lbm-srv` Nginx выбирает обработчик по пути. Правила находятся в `deploy/nginx-gateway.conf` и `deploy/nginx-lbm-srv.conf`.

- **Страницы и HTTP API.** Точка входа – `config/wsgi.py`. Django находит обработчик через `config/urls.py`. Обработчик проверяет доступ, читает или изменяет данные через ORM и возвращает HTML, JSON либо файл.
- **WebSocket.** В `config/asgi.py` Channels проверяет источник соединения и подключает авторизацию. Маршрут из `quizzes/routing.py` ведёт к `QuizConsumer`. При подключении он отправляет ученику сведения о незавершённых проверках.
- **Файлы.** Команда `collectstatic` собирает ресурсы из `static/` и приложений в `staticfiles/`. Загруженные файлы хранятся в `media/`. Для вложений с проверкой доступа предусмотрены отдельные обработчики Django, например `question_file_download_view` в `quizzes/views.py`.

На ноутбуке хранится реплика PostgreSQL. Файлы из `media/` копируются отдельно. Переключение сайта на резервную машину выполняют вручную. См. [схему серверов](../infra/overview.md) и [порядок переключения](../infra/failover.md).

## Как проверяется код ученика

```mermaid
sequenceDiagram
    participant B as Браузер
    participant D as Django
    participant P as PostgreSQL
    participant R as Redis
    participant C as Воркер Celery
    participant X as Docker
    participant W as Daphne и Channels
    B->>D: Отправить решение
    D->>P: Сохранить CodeSubmission
    D->>R: Поставить проверку в очередь code_execution
    R->>C: Передать задание
    C->>X: Выполнить программу на тестах
    X-->>C: Вывод и результат выполнения
    C->>P: Сохранить результат проверки
    C->>R: Отправить событие через слой каналов
    R->>W: Событие для пользователя и теста
    W-->>B: Обновить статус по WebSocket
```

Redis выполняет две разные задачи на этой схеме. Через брокер Celery воркер получает задание, а через слой каналов Django Channels браузер узнаёт об изменении статуса. Сохранённый результат можно запросить по HTTP через `submission_status_view`, даже если уведомление не дошло.

В самостоятельной работе `quizzes/classwork.py` ставит проверку в очередь через `transaction.on_commit`. Так воркер получает идентификатор отправки после того, как PostgreSQL зафиксировал её в базе.

Кнопка **«Запустить»** отправляет программу в ту же очередь, но вызывает `run_code_task` вместо `check_code_task`. Ученик задаёт входные данные и получает вывод по подписанному токену. Оценка за такой запуск не выставляется.

## Где менять поведение

| Задача | Где искать |
|---|---|
| Поменять очередь или расписание фоновых задач | `config/celery.py`. Celery Beat по расписанию ставит в очередь очистку зависших отправок и пересчёт сложности задач ЕГЭ. |
| Проверить настройки брокера, хранилища результатов Celery и каналов | `config/settings.py`, параметры `CELERY_*` и `CHANNEL_LAYERS` |
| Изменить проверку ответа или обновление результата | `quizzes/tasks.py` и [описание проверки кода](../flows/code-execution.md) |
| Изменить запуск программы в контейнере | `quizzes/utils.py`. Для Python используется образ `python:3.11-slim`, для C++ – `site-sandbox-cpp` из `docker/sandbox-cpp/Dockerfile`. |
| Разобраться с доставкой статуса в браузер | `quizzes/consumers.py` и [обработка WebSocket](../frontend/websocket.md) |
