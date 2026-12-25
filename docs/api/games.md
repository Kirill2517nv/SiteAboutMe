# «Своя игра»

[Обозначения и доступ](overview.md). **Раздел в архиве.** [Как проверить доступ и вернуть игры в меню](../content/games/games-archive.md). При `GAMES_ARCHIVED=True` промежуточный обработчик `GamesArchiveMiddleware` возвращает 404 для `/games/` и вложенных адресов всем, кроме суперпользователя. Это касается и экрана игры, и кнопок капитанов. В таблицах указаны дополнительные условия самих обработчиков. Они определяют обычный доступ после снятия архива.

## Пакеты и индивидуальная игра

| Метод | Путь | Доступ | Параметры и результат |
|---|---|---|---|
| GET | `/games/` | Гость | HTML главной раздела. |
| GET | `/games/svoya-igra/` | Гость | Список пакетов. Сотрудник видит также закрытые пакеты. |
| GET | `/games/svoya-igra/pack/<int:pack_id>/` | Гость или сотрудник | Описание пакета. Для обычного посетителя нужен публичный пакет вне классного режима. |
| GET | `/games/svoya-igra/pack/<int:pack_id>/play/` | Вход | Открывает или продолжает партию публичного пакета вне классного режима. В ответе HTML игрового поля. |
| POST | `/games/svoya-igra/session/<int:session_id>/update/` | Владелец партии | JSON с `board_state`, `players`, `is_active`. Сохраняет состояние и возвращает `ok`. Для комнаты с капитанами используется другой обработчик. |

## Классная игра

Параметр `room` – UUID партии. Ведущий и экран используют учётную запись сотрудника, который открыл комнату. Снимок состояния зависит от роли. Ведущий и капитан отправляют действия, а сервер проверяет, допустимы ли они на текущем этапе.

| Метод | Путь | Доступ | Параметры и результат |
|---|---|---|---|
| POST | `/games/svoya-igra/pack/<int:pack_id>/room/` | `is_staff` | Для пакета `classroom=True` создаёт комнату либо находит активную комнату этого ведущего. Переход на пульт. |
| GET | `/games/svoya-igra/room/<uuid:room>/host/` | Ведущий | Пульт с адресом экрана и QR-кодом подключения. |
| GET | `/games/svoya-igra/room/<uuid:room>/screen/` | Ведущий | Страница для проектора. |
| GET | `/games/svoya-igra/room/<uuid:room>/join/` | Вход | Страница подключения капитана. |
| GET, POST | `/games/svoya-igra/room/<uuid:room>/host/state/` | Ведущий | GET возвращает состояние пульта. POST принимает JSON с `action` и параметрами, например `add_team` с `name` или `open` с `question`. Ответ – новое состояние. |
| GET | `/games/svoya-igra/room/<uuid:room>/screen/state/` | Ведущий | JSON состояния экрана. POST возвращает 403. |
| GET, POST | `/games/svoya-igra/room/<uuid:room>/join/state/` | Вход | GET возвращает состояние капитана. POST принимает `join` с `team` или `buzz` с `question` и `window`. Возвращает обновлённое состояние. |

Пример заявки на роль капитана команды с идентификатором 2:

```json
{"action":"join","team":2}
```

Неверная структура запроса даёт 400. Если этап уже сменился или другая команда успела нажать кнопку, сервер возвращает 409 с `error`. Правила ходов определены в `games/classroom.py`.

## Заявки и модерация

| Метод | Путь | Доступ | Параметры и результат |
|---|---|---|---|
| GET, POST | `/games/svoya-igra/create/` | Вход | Форма темы `title`, `description`, набор вопросов и медиа. После успешной отправки – перенаправление. |
| GET | `/games/svoya-igra/my/` | Вход | Свои темы и заявки. |
| GET, POST | `/games/svoya-igra/my/<int:category_id>/edit/` | Автор | Карточка своей отклонённой темы. POST с `resubmit`, `title` и `description` возвращает её на проверку. |
| POST | `/games/svoya-igra/question/<int:question_id>/edit/` | Автор при разрешённой правке или `is_staff` | Поля `text`, `answer`, `points` и вложения. Возврат после редактирования. |
| POST | `/games/svoya-igra/media/<int:media_id>/delete/` | Автор при разрешённой правке или `is_staff` | Удаляет вложение `media_id` и перенаправляет обратно. |
| GET | `/games/svoya-igra/moderate/` | `is_staff` | Очередь заявок с фильтром `?status=`. |
| GET, POST | `/games/svoya-igra/moderate/<int:category_id>/` | `is_staff` | GET показывает тему и вопросы. POST сохраняет `status` и `moderator_comment`, затем возвращает к очереди. |
| POST | `/games/svoya-igra/category/<int:category_id>/edit/` | `is_staff` | Изменяет `title` и `description` темы, затем открывает карточку модерации. |
| GET, POST | `/games/svoya-igra/packs/create/` | `is_staff` | Форма `title`, `description`, `is_public` и список `category_ids`. После создания пакета – перенаправление. |
| GET | `/games/svoya-igra/packs/manage/` | `is_staff` | Страница управления пакетами. |
| POST | `/games/svoya-igra/pack/<int:pack_id>/toggle-public/` | `is_staff` | Переключает публикацию пакета и возвращает к управлению. |
