# Тесты, проверка кода и решения

[Обозначения и доступ](overview.md). Все маршруты этой страницы требуют входа. Для [самостоятельных работ](classwork.md) и [вариантов ЕГЭ](ege.md) используются собственные страницы сдачи. Ссылки на решения общие для разных видов работы.

## Прохождение теста

| Метод | Путь | Доступ | Параметры и результат |
|---|---|---|---|
| GET, POST | `/quizzes/<int:quiz_id>/` | Доступ к тесту | GET показывает задания. При отправке формы поля `question_<id>` и `language_<id>` относятся к конкретным вопросам. Итог зависит от назначения и оставшихся попыток. |
| GET | `/quizzes/question-file/<int:file_id>/download/` | Доступ к файлу | По `file_id` возвращает вложение для скачивания. Проверяется доступ к работе, а не только наличие файла. |
| GET, POST | `/quizzes/question/<int:question_id>/hint/` | Доступ к задаче | GET узнаёт состояние подсказки. POST с JSON `{"action":"take"}` принимает её. При отказе отправляют `{"action":"decline"}`. Ответ содержит `state` и, если подсказка взята, `hint`. |
| POST | `/quizzes/question/<int:question_id>/check/` | Доступ к задаче | JSON с непустым `answer`. Для поддерживаемого текстового ответа возвращает `is_correct` без сдачи теста. |
| POST | `/quizzes/<int:quiz_id>/finish/` | Доступ к тесту | JSON с `answers`, `languages` и необязательным `force`. Возвращает `result_id`, `score`, `total`, `failed_questions`, `pending_checks` и `redirect_url`. |

Если при сдаче остались незавершённые проверки, обычный запрос вернёт 409 и `pending_questions`. При `force: true` работа сдаётся с текущим результатом, а итог проверки кода может изменить балл позже. Разбор условий доступа приведён в [сценарии теста](../flows/quiz-flow.md).

## Отправка программы на оценку

| Метод | Путь | Доступ | Параметры и результат |
|---|---|---|---|
| POST | `/quizzes/<int:quiz_id>/question/<int:question_id>/submit/` | Доступ к проверке | Код `code` и язык `language` в JSON или форме. Успех возвращает `submission_id` и `status: pending`. Повторная отправка до окончания проверки даёт 409 и идентификатор текущей отправки. |
| GET | `/quizzes/submission/<int:submission_id>/status/` | Владелец | JSON со статусом, `question_id`, `is_correct`, `score`, `points`, `error_log`, `cpu_time_ms` и `memory_kb`. |
| POST | `/quizzes/submission/<int:submission_id>/stop/` | Владелец | Запрос остановки проверки. В ответе JSON с `ok`. |

Для самостоятельной работы эта отправка запрещена. Код из черновика проверяется после сдачи работы. Для уведомлений о ходе проверки предусмотрен [WebSocket](../frontend/websocket.md).

## Пробный запуск

| Метод | Путь | Доступ | Параметры и результат |
|---|---|---|---|
| POST | `/quizzes/question/<int:question_id>/run/` | Доступ к задаче | JSON с `code`, `language`, `stdin`. Возвращает `token`. Пока предыдущий запуск выполняется, возможен 409. При недоступности очереди – 503. |
| GET | `/quizzes/run/<str:token>/` | Владелец токена | При выполнении возвращает `status: running`, после окончания – `status: done`, вывод и ошибку. |
| POST | `/quizzes/run/<str:token>/stop/` | Владелец токена | Останавливает пробный запуск и возвращает `ok`. |

Пример тела запроса к `/quizzes/question/42/run/` для доступной задачи:

```json
{"code":"print(int(input()) * 2)","language":"python","stdin":"21"}
```

Подставьте полученный токен в URL опроса целиком. Токен связан с пользователем и действует до часа. Пробный запуск не выставляет балл. Подробности в разделе [«Выполнение кода»](../flows/code-execution.md).

## Галерея решений

| Метод | Путь | Доступ | Параметры и результат |
|---|---|---|---|
| GET | `/quizzes/question/<int:question_id>/solutions/` | Вход | HTML галереи. Параметры `?sort=` и `?lang=` управляют сортировкой и языком. Содержимое зависит от допуска к чужим решениям. |
| POST | `/quizzes/question/<int:question_id>/solutions/mine/` | Автор решения | Форма `name_visibility`, `comment`, `file`, `image`, `remove_file`, `remove_image`. Сохраняет настройки или отправляет разбор на проверку, затем возвращает в галерею. |
| POST | `/quizzes/solution/<int:solution_id>/like/` | Допуск к решению | Переключает отметку. JSON с `liked` и `like_count`. Свой ответ отметить нельзя. |
| POST | `/quizzes/solution/<int:solution_id>/moderate/` | Учитель | Форма `field=hidden` или `field=notes_hidden` переключает показ решения или пояснения. Возврат к карточке. |
| GET | `/quizzes/solutions/review/` | Учитель | Очередь разборов для проверки. |
| POST | `/quizzes/solution/<int:solution_id>/review/` | Учитель | Форма `action`, `note`, `comment`, `drop_image`, `drop_file`. Действие `reject` отклоняет разбор. Возврат в очередь. |

Галерея проверяет право видеть решения через `quizzes/solutions.py`. Наличие ссылки на галерею не означает, что ученику доступны чужие ответы. Для среза и самостоятельной работы учитывается открытие разбора.

## Отчёты

| Метод | Путь | Доступ | Параметры и результат |
|---|---|---|---|
| GET | `/quizzes/<int:quiz_id>/stats/` | Учитель | HTML статистики теста с фильтром `?students=`. |
| GET | `/quizzes/<int:quiz_id>/similar/` | Учитель | Пары похожих решений программных задач теста. |
| GET | `/quizzes/<int:quiz_id>/stats/<int:user_id>/` | Учитель | Попытки выбранного ученика в тесте. |
| GET | `/quizzes/attempt/<int:result_id>/` | Учитель | Разбор результата `result_id`. Баллы за листок сохраняются через [пульт самостоятельной](classwork.md). |
