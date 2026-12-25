# Модели Django

Справочник сгруппирован по задачам сайта. В заголовке каждой карточки указан идентификатор Django вида `приложение.Модель`. Он различает, например, вопросы тренажёра и вопросы «Своей игры». Учётные записи относятся к стандартной модели `auth.User`. Приложение `themes` хранит выбор темы в профиле пользователя.

[Диаграммы связей](er-diagram.md) показывают, какие записи зависят друг от друга и что произойдёт при удалении. За распределением логики между приложениями обращайтесь к [карте приложений](../architecture/apps.md).

**Как читать поля.** Тип указан один раз для всей строки. Число в скобках после типа задаёт максимальную длину. Метка `PK` обозначает первичный ключ, `UNIQUE` – уникальность, `NULL` – допустимость пустого значения в базе. Уникальность пары распространяется на сочетание полей. Обязательность ввода в форме может отличаться от ограничения базы.

## Классы, профили и уведомления

### accounts.StudentGroup

Класс объединяет учеников и задаёт общие условия обучения. Год выпуска переводит класс в архив. Срок действия кода вступления хранится отдельно от самого кода.

<!-- fields -->

- BigAuto – `id` (PK)
- Char(50) – `name`
- PositiveSmallInteger – `graduation_year` (NULL)
- File(100) – `graduation_photo`
- Text – `graduation_note`
- Boolean – `no_textbook_deadlines`, `in_stats`, `is_ege_class`
- Char(8) – `join_code`
- DateTime – `join_code_until` (NULL)

<!-- /fields -->

### accounts.Profile

Профиль дополняет учётную запись Django. Класс может отсутствовать. У тестового ученика `test_student_for` указывает на владельца этой учётной записи. Здесь же хранится выбор оформления.

<!-- fields -->

- BigAuto – `id` (PK)
- OneToOne → auth.User – `user` (UNIQUE), `test_student_for` (UNIQUE, NULL)
- ForeignKey → accounts.StudentGroup – `group` (NULL)
- Boolean – `is_ege`
- Char(32) – `theme_pack`
- File(100) – `avatar`
- Char(200) – `alumni_place`
- Text – `alumni_about`
- Char(5) – `solution_name_visibility`
- JSON – `easter_eggs`
- PositiveInteger – `za_warudo_uses`
- DateTime – `za_warudo_used_at` (NULL)

<!-- /fields -->

### accounts.Notification

Уведомление о решении учителя по разбору задачи или предложенной правке. Пока `read_at` пусто, уведомление входит в счётчик непрочитанных.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → auth.User – `user`
- Char(20) – `kind`, `status`
- Char(300) – `text`, `url`
- DateTime – `created_at`, `read_at` (NULL)

<!-- /fields -->

## Зимняя комната

### accounts.WinterRoomStats

Накопленная статистика одного браузера для конкретного пользователя. По устройствам хранятся счётчики и решённые задания без текста программ и ответов.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → auth.User – `user`
- UUID(32) – `device`
- JSON – `counters`, `solved`
- DateTime – `updated_at`
- `winter_stats_user_device` – `UNIQUE (user, device)`

<!-- /fields -->

### accounts.WinterFinisher

Фиксирует финиш участника квеста. Первичным ключом служит ссылка на пользователя, поэтому повторный финиш не создаёт второго места на площади.

<!-- fields -->

- OneToOne → auth.User – `user` (PK)
- DateTime – `finished_at`

<!-- /fields -->

### accounts.WinterCollection

Коллекция наград участника. Выданные награды, ожидающие открытия подарки и состояние предпросмотра хранятся раздельно.

<!-- fields -->

- BigAuto – `id` (PK)
- OneToOne → auth.User – `user` (UNIQUE)
- JSON – `earned`, `preview`, `choices`, `pending`
- Boolean – `plain`
- PositiveSmallInteger – `room_preview`

<!-- /fields -->

## Страница автора

### pages.AuthorProfile

Основной текст страницы «Обо мне», портрет и контакты. Для показа используется активная запись.

<!-- fields -->

- BigAuto – `id` (PK)
- Char(200) – `full_name`, `telegram_url`, `vk_url`
- Char(300) – `role`
- Text – `bio`, `research_interests`
- File(100) – `portrait` (NULL)
- Char(254) – `email`
- Boolean – `is_active`

<!-- /fields -->

### pages.AuthorPhoto

Фотография галереи с подписью и альтернативным текстом. Порядок и видимость можно менять независимо от профиля автора.

<!-- fields -->

- BigAuto – `id` (PK)
- File(100) – `image`
- Char(200) – `caption`, `alt_text`
- PositiveSmallInteger – `order`
- Boolean – `is_visible`

<!-- /fields -->

### pages.AuthorVideo

Видеозапись для страницы автора. Хранит файл ролика и постер.

<!-- fields -->

- BigAuto – `id` (PK)
- Char(200) – `title`
- Text – `description`
- File(100) – `video_file`, `poster` (NULL)
- PositiveSmallInteger – `order`
- Boolean – `is_visible`

<!-- /fields -->

### pages.AuthorEvent

Событие в хронологии автора. Для продолжающегося события предусмотрен флаг `is_current`.

<!-- fields -->

- BigAuto – `id` (PK)
- Char(20) – `event_type`
- PositiveSmallInteger – `year`, `month` (NULL), `order`
- Boolean – `is_current`, `is_visible`
- Char(300) – `title`, `subtitle`
- Text – `description`
- Char(200) – `doi_or_url`

<!-- /fields -->

## Работы и назначения

### quizzes.Quiz

Настройки работы и общий набор вопросов. Ссылка `section` связывает самостоятельную с блоком. Условия записи на пробник задают `signup_text` и `signup_group`.

<!-- fields -->

- BigAuto – `id` (PK)
- Char(200) – `title`
- Text – `description`, `signup_text`
- PositiveInteger – `max_attempts`
- Char(10) – `quiz_type`, `exam_mode`
- Boolean – `is_public`, `is_self_check`, `classwork_brainrot`, `za_warudo_allowed`
- Slug(100) – `slug` (UNIQUE, NULL)
- DateTime – `start_date` (NULL), `end_date` (NULL)
- PositiveSmallInteger – `check_minutes` (NULL), `classwork_size` (NULL), `classwork_manual_points`
- ForeignKey → textbook.Section – `section` (NULL)
- JSON – `classwork_final`
- ForeignKey → accounts.StudentGroup – `signup_group` (NULL)

<!-- /fields -->

### quizzes.QuizAssignment

Назначение работы классу или ученику. Окно доступа и лимит попыток могут отличаться от общих настроек. Схема допускает NULL у обоих адресатов, поэтому по одному внешнему ключу нельзя определить все назначения ученика.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → quizzes.Quiz – `quiz`
- ForeignKey → accounts.StudentGroup – `group` (NULL)
- ForeignKey → auth.User – `user` (NULL)
- DateTime – `start_date` (NULL), `end_date` (NULL)
- PositiveInteger – `max_attempts` (NULL)

<!-- /fields -->

### quizzes.MockExamSignup

Ответ ученика на приглашение пройти пробник. При изменении решения обновляется существующая запись для этого варианта.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → quizzes.Quiz – `quiz`
- ForeignKey → auth.User – `user`
- Char(3) – `answer`
- DateTime – `updated_at`
- UNIQUE `(quiz, user)`

<!-- /fields -->

## Задачи и материалы

### quizzes.Question

Задача принадлежит одному тесту. Номер ЕГЭ, тема и признаки резервов участвуют в отборе. Для банка важен внешний идентификатор, для оценивания – стоимость задачи и допустимые ответы.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → quizzes.Quiz – `quiz`
- Char(200) – `title`, `correct_text_answer` (NULL), `topic`, `source_url`
- Text – `text`, `hint`
- Char(10) – `question_type`
- PositiveInteger – `ege_number` (NULL), `points`
- PositiveSmallInteger – `difficulty`, `group_order`
- Float – `solve_rate` (NULL)
- Char(64) – `external_id`, `group_id`
- Boolean – `classroom_only`, `exam_only`
- JSON – `alternative_answers` (NULL)

<!-- /fields -->

### quizzes.QuestionImage

Иллюстрация в условии. Порядок определяет, как сопоставить изображения с местами их вставки.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → quizzes.Question – `question`
- File(100) – `image`
- Char(200) – `alt_text`
- PositiveInteger – `order`

<!-- /fields -->

### quizzes.QuestionFile

Вложение задачи с описанием. В поле файла хранится путь в файловом хранилище. При переносе базы сами файлы нужно копировать отдельно.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → quizzes.Question – `question`
- File(100) – `file`
- Char(200) – `description`
- PositiveInteger – `order`

<!-- /fields -->

### quizzes.TestCase

Входные данные и ожидаемый вывод для проверки программы. Одну программу могут проверять на нескольких наборах данных.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → quizzes.Question – `question`
- Text – `input_data`, `output_data`

<!-- /fields -->

### quizzes.Choice

Один вариант ответа на вопрос с выбором. Признак правильности относится к конкретному варианту.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → quizzes.Question – `question`
- Char(200) – `text`
- Boolean – `is_correct`

<!-- /fields -->

## Попытки и оценивание

### quizzes.ClassworkAttempt

Текущее состояние самостоятельной работы. Хранит личный набор задач, срок сдачи, черновики, события и баллы за самопроверки. После сдачи `result` связывает попытку с итогом. См. [правила итогового зачёта](../adr/0001-final-assessment-credit.md).

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → auth.User – `user`
- ForeignKey → quizzes.Quiz – `quiz`
- DateTime – `started_at`, `deadline`, `finished_at` (NULL), `frozen_at` (NULL)
- JSON – `questions`, `answers`, `languages`, `events`
- PositiveSmallInteger – `self_check_points`, `grade` (NULL)
- OneToOne → quizzes.UserResult – `result` (UNIQUE, NULL)
- UNIQUE `(user, quiz)`

<!-- /fields -->

### quizzes.UserResult

Итог одной попытки пройти работу. Хранит суммарный балл и длительность. Ответы по отдельным задачам находятся в `UserAnswer`.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → auth.User – `user`
- ForeignKey → quizzes.Quiz – `quiz`
- Integer – `score`
- DateTime – `date_completed`
- Duration – `duration` (NULL)

<!-- /fields -->

### quizzes.UserAnswer

Ответ на конкретный вопрос в составе результата. Автоматический балл отделён от `teacher_points`. Для работы с листком NULL означает, что учитель ещё не проверил решение, а ноль означает проверку без дополнительных баллов.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → quizzes.UserResult – `user_result`
- ForeignKey → quizzes.Question – `question`
- ForeignKey → quizzes.Choice – `selected_choice` (NULL)
- Char(500) – `text_answer` (NULL)
- Text – `code_answer` (NULL), `error_log` (NULL)
- Boolean – `is_correct`
- PositiveSmallInteger – `score` (NULL), `teacher_points` (NULL)
- ForeignKey → quizzes.CodeSubmission – `submission` (NULL)

<!-- /fields -->

### quizzes.CodeSubmission

Отправка программы на проверку. Содержит код, язык, состояние задачи Celery, результат и измеренные затраты ресурсов. Пробный запуск с собственным вводом проходит через `run_code_task` без такой записи.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → auth.User – `user`
- ForeignKey → quizzes.Question – `question`
- ForeignKey → quizzes.Quiz – `quiz`
- Text – `code`, `answer` (NULL), `error_log` (NULL)
- Char(10) – `language`
- Char(20) – `status`
- Boolean – `is_correct` (NULL)
- PositiveSmallInteger – `score` (NULL)
- Char(255) – `celery_task_id` (NULL)
- DateTime – `created_at`, `completed_at` (NULL)
- Float – `cpu_time_ms` (NULL)
- Integer – `memory_kb` (NULL)

<!-- /fields -->

## Тренажёр ЕГЭ

### quizzes.ExamTaskProgress

Накопленные результаты ученика по вопросу в конкретном тесте. Отдельно учитываются время решения, попытки и лучшие показатели исполнения программы.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → auth.User – `user`
- ForeignKey → quizzes.Quiz – `quiz`
- ForeignKey → quizzes.Question – `question`
- PositiveInteger – `time_spent_seconds`, `attempts_to_solve`
- Boolean – `is_solved`
- PositiveSmallInteger – `score` (NULL)
- DateTime – `first_solved_at` (NULL)
- Float – `best_cpu_time_ms` (NULL)
- Text – `best_cpu_code`, `best_memory_code`
- Integer – `best_memory_kb` (NULL)
- UNIQUE `(user, quiz, question)`

<!-- /fields -->

### quizzes.PracticeSession

Сеанс тренажёра. Вид и режим определяют сценарий занятия. Ссылка `check_quiz` связывает сеанс с назначенным срезом.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → auth.User – `user`
- Char(10) – `kind`, `mode`
- PositiveSmallInteger – `ege_number` (NULL), `difficulty` (NULL)
- ForeignKey → quizzes.Quiz – `check_quiz` (NULL)
- DateTime – `created_at`, `finished_at` (NULL)
- PositiveInteger – `frozen_seconds`

<!-- /fields -->

### quizzes.PracticeItem

Одна задача внутри сеанса. Хранит ответ, попытки, потраченное время и признаки отказа или переноса. Один вопрос нельзя включить в сеанс дважды.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → quizzes.PracticeSession – `session`
- ForeignKey → quizzes.Question – `question`
- PositiveSmallInteger – `order`, `score` (NULL), `attempts`
- Char(500) – `text_answer`
- ForeignKey → quizzes.CodeSubmission – `submission` (NULL)
- Boolean – `is_correct` (NULL), `gave_up`, `carried`
- PositiveInteger – `seconds`
- DateTime – `answered_at` (NULL)
- UNIQUE `(session, question)`

<!-- /fields -->

### quizzes.EgePlan

Выбранные цели, срок подготовки и исходный график. Выполнение плана и отставание рассчитывает `quizzes/ege_plan.py` по решениям ученика.

<!-- fields -->

- BigAuto – `id` (PK)
- OneToOne → auth.User – `user` (UNIQUE)
- Date – `deadline`, `started`
- PositiveSmallInteger – `per_task`
- Char(10) – `preset`
- JSON – `order`, `baseline`
- DateTime – `created_at`, `updated_at`

<!-- /fields -->

## Разборы и подсказки

### quizzes.SharedSolution

Разбор задачи, опубликованный учеником. Поля с префиксом `draft_` позволяют проверять новую редакцию отдельно от уже опубликованного материала.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → auth.User – `user`
- ForeignKey → quizzes.Question – `question`
- Char(5) – `name_visibility`
- Text – `comment`, `draft_comment`, `review_note`
- File(100) – `file` (NULL), `image` (NULL), `draft_file` (NULL), `draft_image` (NULL)
- Boolean – `hidden`, `notes_hidden`
- Char(10) – `review_status`
- DateTime – `submitted_at` (NULL), `created_at`
- `unique_shared_solution` – `UNIQUE (user, question)`

<!-- /fields -->

### quizzes.SolutionLike

Отметка ученика у чужого решения. Повторная отметка той же пары пользователя и решения исключена.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → auth.User – `user`
- ForeignKey → quizzes.SharedSolution – `solution`
- DateTime – `created_at`
- `unique_solution_like_v2` – `UNIQUE (user, solution)`

<!-- /fields -->

### quizzes.HintChoice

Решение ученика воспользоваться подсказкой. Время предложения и время принятия решения фиксируются отдельно.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → auth.User – `user`
- ForeignKey → quizzes.Question – `question`
- Boolean – `accepted`
- DateTime – `offered_at`, `decided_at`
- `unique_hint_choice` – `UNIQUE (user, question)`

<!-- /fields -->

## Блоки и статьи

### textbook.Section

Блок учебника с общим сроком прохождения, шкалой оценок и ссылкой на практикум. Практикум блока и самостоятельные работы задаются разными связями с `quizzes.Quiz`.

<!-- fields -->

- BigAuto – `id` (PK)
- Char(200) – `title`
- Slug(100) – `slug` (UNIQUE)
- Text – `description`
- File(100) – `thumbnail` (NULL)
- PositiveInteger – `order`, `grade_5_from` (NULL), `grade_4_from` (NULL), `grade_3_from` (NULL)
- Boolean – `is_published`, `hints_open`
- ForeignKey → quizzes.Quiz – `practicum_quiz` (NULL)
- DateTime – `deadline` (NULL)

<!-- /fields -->

### textbook.SectionExtension

Личное продление срока по блоку. Для отображения действующего срока используйте `personal_deadlines` из `textbook/services.py`, где также учитываются настройки класса.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → auth.User – `user`
- ForeignKey → textbook.Section – `section`
- DateTime – `deadline`, `created_at`
- Char(200) – `reason`
- `unique_section_extension` – `UNIQUE (user, section)`

<!-- /fields -->

### textbook.EgeTask

Номер задания ЕГЭ в каталоге теории и тренажёра. Определяет доступность работы в классе и размер выборки для экзамена. У задач банка номер записан в `quizzes.Question.ege_number` без внешнего ключа.

<!-- fields -->

- BigAuto – `id` (PK)
- PositiveSmallInteger – `number` (UNIQUE), `exam_size` (NULL)
- Char(200) – `title`
- Char(300) – `short_description`
- PositiveInteger – `order`
- Boolean – `classroom_enabled`, `covered`, `next_lesson`

<!-- /fields -->

### textbook.Article

Статья учебника, теории ЕГЭ или спецкурса. Направление хранится в `track`, а привязку задаёт одна из ссылок на блок, номер ЕГЭ или задачу спецкурса.

<!-- fields -->

- BigAuto – `id` (PK)
- Char(10) – `track`
- ForeignKey → textbook.Section – `section` (NULL)
- ForeignKey → textbook.EgeTask – `ege_task` (NULL)
- ForeignKey → spetskurs.CourseTask – `course_task` (NULL)
- Slug(120) – `slug` (UNIQUE)
- Char(200) – `title`
- Text – `description`
- File(100) – `thumbnail` (NULL)
- PositiveInteger – `order`
- Boolean – `is_published`
- DateTime – `created_at`, `updated_at`

<!-- /fields -->

### textbook.ArticleBlock

Фрагмент статьи с заданным порядком и правилами показа. Тип определяет, какие данные использует шаблон, например текст, изображение или параметры интерактивного виджета.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → textbook.Article – `article`
- Char(20) – `block_type`, `code_language`
- Char(200) – `title`, `video_url`
- Text – `content`
- File(100) – `image` (NULL)
- Char(50) – `widget_key`
- JSON – `widget_config` (NULL)
- PositiveInteger – `order`
- Char(10) – `visibility`

<!-- /fields -->

### textbook.ArticleQuiz

Связь статьи с тестом самопроверки. Позволяет задать подпись и место теста в списке на странице.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → textbook.Article – `article`
- ForeignKey → quizzes.Quiz – `quiz`
- Char(100) – `label`
- PositiveInteger – `order`
- `unique_article_quiz` – `UNIQUE (article, quiz)`

<!-- /fields -->

## Чтение и обратная связь

### textbook.ArticleProgress

Состояние чтения статьи для ученика. Отдельно фиксируются первое открытие, прочтение, освоение и суммарное время.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → auth.User – `user`
- ForeignKey → textbook.Article – `article`
- Char(20) – `status`
- PositiveInteger – `time_spent_seconds`
- DateTime – `first_opened_at`, `read_at` (NULL), `mastered_at` (NULL), `updated_at`
- `unique_user_article_progress` – `UNIQUE (user, article)`

<!-- /fields -->

### textbook.ArticleRating

Оценка статьи от 1 до 5 с комментарием. Для каждой пары ученика и статьи хранится одна оценка, которую можно обновить.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → auth.User – `user`
- ForeignKey → textbook.Article – `article`
- PositiveSmallInteger – `stars`
- Text(2000) – `comment`
- DateTime – `updated_at`
- `unique_user_article_rating` – `UNIQUE (user, article)`
- `article_rating_stars_1_5` – `CHECK (AND: ('stars__gte', 1), ('stars__lte', 5))`

<!-- /fields -->

### textbook.Suggestion

Предложение исправить блок статьи. Снимок `original` сохраняет исходный текст даже после изменения блока. Принятую правку учитель переносит в команду наполнения статьи.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → auth.User – `user`
- ForeignKey → textbook.Article – `article`
- ForeignKey → textbook.ArticleBlock – `block` (NULL)
- Text(20000) – `original`, `proposed`
- Text(2000) – `comment`, `reply`
- File(100) – `image` (NULL)
- Char(10) – `status`
- DateTime – `created_at`

<!-- /fields -->

## Спецкурс

### spetskurs.CourseTask

Задача курса численного моделирования. Путь `html_path` задаётся относительно статики, размеры кадра управляют показом симуляции. Разбор связан с задачей через `textbook.Article`.

<!-- fields -->

- BigAuto – `id` (PK)
- Slug(100) – `slug` (UNIQUE)
- Char(200) – `title`, `code_url`
- PositiveSmallInteger – `number` (NULL), `frame_width`, `frame_height`, `semester`
- Text – `description`
- File(100) – `thumbnail` (NULL)
- Char(300) – `html_path`
- PositiveInteger – `order`
- Boolean – `is_published`

<!-- /fields -->

### spetskurs.ProjectTopic

Тема проекта с описанием явления, этапами исследования и ожидаемым результатом. Заметки учителя хранятся отдельно от текста для ученика.

<!-- fields -->

- BigAuto – `id` (PK)
- Slug(100) – `slug` (UNIQUE)
- PositiveSmallInteger – `number`, `difficulty`
- Char(200) – `title`
- Char(20) – `group`
- Char(300) – `teaser`
- Text – `phenomenon`, `where`, `research`, `result`, `steps`, `teacher_notes`
- Boolean – `is_published`

<!-- /fields -->

### spetskurs.ProjectImage

Иллюстрация темы проекта. Вместе с файлом сохраняются подпись, автор, лицензия и ссылка на источник.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → spetskurs.ProjectTopic – `topic`
- File(100) – `image`
- Char(300) – `caption`
- Char(200) – `author`, `source_url`
- Char(60) – `license`
- PositiveSmallInteger – `order`

<!-- /fields -->

## «Своя игра»

### games.Category

Тема с вопросами. Хранит автора, решение модератора и комментарий к этому решению.

<!-- fields -->

- BigAuto – `id` (PK)
- Char(200) – `title`
- Text – `description`, `moderator_comment`
- ForeignKey → auth.User – `created_by` (NULL)
- Char(20) – `status`
- DateTime – `created_at`, `updated_at`

<!-- /fields -->

### games.Question

Игровой вопрос с ценой, ответом, типом клетки и заметкой ведущего. У него нет связи с одноимённой моделью в `quizzes`.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → games.Category – `category`
- Text – `text`, `answer`, `code`
- Char(200) – `host_note`
- Char(7) – `kind`
- Integer – `points`
- PositiveInteger – `order`

<!-- /fields -->

### games.QuestionMedia

Вложение игрового вопроса. Признак `is_answer` определяет, относится ли материал к ответу.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → games.Question – `question`
- Char(10) – `media_type`
- File(100) – `file`
- PositiveInteger – `order`
- Boolean – `is_answer`

<!-- /fields -->

### games.GamePack

Набор тем для игры. Порядок и распределение по раундам задаёт промежуточная модель `GamePackCategory`.

<!-- fields -->

- BigAuto – `id` (PK)
- Char(200) – `title`
- Text – `description`
- ForeignKey → auth.User – `created_by` (NULL)
- Boolean – `is_public`, `classroom`
- DateTime – `created_at`, `updated_at`
- ManyToMany → games.Category – `categories` через `games.GamePackCategory`

<!-- /fields -->

### games.GamePackCategory

Включение темы в пакет с указанием раунда и позиции. Одну тему нельзя повторить в том же пакете даже в другом раунде.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → games.GamePack – `game_pack`
- ForeignKey → games.Category – `category`
- PositiveInteger – `order`
- PositiveSmallInteger – `round_number`
- UNIQUE `(game_pack, category)`

<!-- /fields -->

### games.GameSession

Отдельная партия на основе пакета. Состояние игрового поля и участники хранятся в JSON. При архивировании раздела записи остаются в базе.

<!-- fields -->

- BigAuto – `id` (PK)
- ForeignKey → games.GamePack – `game_pack`
- ForeignKey → auth.User – `created_by` (NULL)
- JSON – `board_state`, `players`
- Boolean – `is_active`
- UUID(32) – `room` (UNIQUE, NULL)
- DateTime – `created_at`, `updated_at`

<!-- /fields -->

## Обновление справочника {#update}

После изменения моделей запустите из корня проекта:

```bash
python -m scripts.check_database_docs
```

Команда сверяет состав моделей, поля, типы, длины, первичные ключи, допустимость NULL, уникальность, ограничения Meta и связи с реестром Django. Для новой модели добавьте в подходящий раздел заголовок третьего уровня вида `### accounts.Profile`, пояснение и два маркера на отдельных строках: `<!-- fields -->` и `<!-- /fields -->`. При переименовании или удалении модели поправьте её карточку вручную.

```bash
python -m scripts.check_database_docs --write
python manage.py test config.test_database_docs
```

Проверьте изменения в Git. Команда заменяет содержимое между маркерами полей и диаграмм. Она не проверяет смысл пояснений, значения по умолчанию, код обработчиков или применение миграций к конкретной базе данных.
