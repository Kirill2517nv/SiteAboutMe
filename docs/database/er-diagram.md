# Связи между моделями

На схемах имя начинается с приложения. Например, `games_Question` принадлежит «Своей игре», а `quizzes_Question` – банку учебных задач. Для каждой связи модель со ссылкой стоит справа. Подпись на линии указывает поле этой модели и действие Django при удалении записи слева.

| Обозначение | Как читать |
|---|---|
| Две черты у левого края | Ссылка обязательна. |
| Кружок и черта | Допустимо отсутствие связи или одна связанная запись. |
| Кружок и развилка у правого края | Слева может быть запись без зависимых строк или с любым их количеством. |
| Сплошная линия | Внешний ключ служит первичным ключом зависимой модели. У остальных связей линия пунктирная. |
| `CASCADE` | Django удалит зависимые записи вместе с объектом, на который они ссылаются. |
| `SET_NULL` | Django сохранит зависимые записи и очистит ссылку. |

**Пример.** Если удалить класс, профили учеников сохранятся без ссылки на класс. Назначения работ этому классу удалятся. Связь `QuizAssignment.group` допускает NULL, потому что есть ещё индивидуальные назначения.

Каждая связь показана в разделе модели, которой принадлежит поле. Для связи пакетов и тем игры показаны два внешних ключа промежуточной модели `GamePackCategory`. В разделе страницы автора модели стоят отдельно, поскольку между ними нет внешних ключей.

[Справочник моделей](models.md) содержит ограничения уникальности и [команды обновления схем](models.md#update).

<!-- diagrams -->

## Классы, профили и уведомления

```mermaid
erDiagram
    accounts_StudentGroup
    auth_User ||..o| accounts_Profile : "user (CASCADE)"
    auth_User |o..o| accounts_Profile : "test_student_for (SET_NULL)"
    accounts_StudentGroup |o..o{ accounts_Profile : "group (SET_NULL)"
    auth_User ||..o{ accounts_Notification : "user (CASCADE)"
```

## Зимняя комната

```mermaid
erDiagram
    auth_User ||..o{ accounts_WinterRoomStats : "user (CASCADE)"
    auth_User ||--o| accounts_WinterFinisher : "user (CASCADE)"
    auth_User ||..o| accounts_WinterCollection : "user (CASCADE)"
```

## Страница автора

```mermaid
erDiagram
    pages_AuthorProfile
    pages_AuthorPhoto
    pages_AuthorVideo
    pages_AuthorEvent
```

## Работы и назначения

```mermaid
erDiagram
    textbook_Section |o..o{ quizzes_Quiz : "section (SET_NULL)"
    accounts_StudentGroup |o..o{ quizzes_Quiz : "signup_group (SET_NULL)"
    quizzes_Quiz ||..o{ quizzes_QuizAssignment : "quiz (CASCADE)"
    accounts_StudentGroup |o..o{ quizzes_QuizAssignment : "group (CASCADE)"
    auth_User |o..o{ quizzes_QuizAssignment : "user (CASCADE)"
    quizzes_Quiz ||..o{ quizzes_MockExamSignup : "quiz (CASCADE)"
    auth_User ||..o{ quizzes_MockExamSignup : "user (CASCADE)"
```

## Задачи и материалы

```mermaid
erDiagram
    quizzes_Quiz ||..o{ quizzes_Question : "quiz (CASCADE)"
    quizzes_Question ||..o{ quizzes_QuestionImage : "question (CASCADE)"
    quizzes_Question ||..o{ quizzes_QuestionFile : "question (CASCADE)"
    quizzes_Question ||..o{ quizzes_TestCase : "question (CASCADE)"
    quizzes_Question ||..o{ quizzes_Choice : "question (CASCADE)"
```

## Попытки и оценивание

```mermaid
erDiagram
    auth_User ||..o{ quizzes_ClassworkAttempt : "user (CASCADE)"
    quizzes_Quiz ||..o{ quizzes_ClassworkAttempt : "quiz (CASCADE)"
    quizzes_UserResult |o..o| quizzes_ClassworkAttempt : "result (SET_NULL)"
    auth_User ||..o{ quizzes_UserResult : "user (CASCADE)"
    quizzes_Quiz ||..o{ quizzes_UserResult : "quiz (CASCADE)"
    quizzes_UserResult ||..o{ quizzes_UserAnswer : "user_result (CASCADE)"
    quizzes_Question ||..o{ quizzes_UserAnswer : "question (CASCADE)"
    quizzes_Choice |o..o{ quizzes_UserAnswer : "selected_choice (CASCADE)"
    quizzes_CodeSubmission |o..o{ quizzes_UserAnswer : "submission (SET_NULL)"
    auth_User ||..o{ quizzes_CodeSubmission : "user (CASCADE)"
    quizzes_Question ||..o{ quizzes_CodeSubmission : "question (CASCADE)"
    quizzes_Quiz ||..o{ quizzes_CodeSubmission : "quiz (CASCADE)"
```

## Тренажёр ЕГЭ

```mermaid
erDiagram
    auth_User ||..o{ quizzes_ExamTaskProgress : "user (CASCADE)"
    quizzes_Quiz ||..o{ quizzes_ExamTaskProgress : "quiz (CASCADE)"
    quizzes_Question ||..o{ quizzes_ExamTaskProgress : "question (CASCADE)"
    auth_User ||..o{ quizzes_PracticeSession : "user (CASCADE)"
    quizzes_Quiz |o..o{ quizzes_PracticeSession : "check_quiz (CASCADE)"
    quizzes_PracticeSession ||..o{ quizzes_PracticeItem : "session (CASCADE)"
    quizzes_Question ||..o{ quizzes_PracticeItem : "question (CASCADE)"
    quizzes_CodeSubmission |o..o{ quizzes_PracticeItem : "submission (SET_NULL)"
    auth_User ||..o| quizzes_EgePlan : "user (CASCADE)"
```

## Разборы и подсказки

```mermaid
erDiagram
    auth_User ||..o{ quizzes_SharedSolution : "user (CASCADE)"
    quizzes_Question ||..o{ quizzes_SharedSolution : "question (CASCADE)"
    auth_User ||..o{ quizzes_SolutionLike : "user (CASCADE)"
    quizzes_SharedSolution ||..o{ quizzes_SolutionLike : "solution (CASCADE)"
    auth_User ||..o{ quizzes_HintChoice : "user (CASCADE)"
    quizzes_Question ||..o{ quizzes_HintChoice : "question (CASCADE)"
```

## Блоки и статьи

```mermaid
erDiagram
    quizzes_Quiz |o..o{ textbook_Section : "practicum_quiz (SET_NULL)"
    auth_User ||..o{ textbook_SectionExtension : "user (CASCADE)"
    textbook_Section ||..o{ textbook_SectionExtension : "section (CASCADE)"
    textbook_EgeTask
    textbook_Section |o..o{ textbook_Article : "section (SET_NULL)"
    textbook_EgeTask |o..o{ textbook_Article : "ege_task (SET_NULL)"
    spetskurs_CourseTask |o..o{ textbook_Article : "course_task (SET_NULL)"
    textbook_Article ||..o{ textbook_ArticleBlock : "article (CASCADE)"
    textbook_Article ||..o{ textbook_ArticleQuiz : "article (CASCADE)"
    quizzes_Quiz ||..o{ textbook_ArticleQuiz : "quiz (CASCADE)"
```

## Чтение и обратная связь

```mermaid
erDiagram
    auth_User ||..o{ textbook_ArticleProgress : "user (CASCADE)"
    textbook_Article ||..o{ textbook_ArticleProgress : "article (CASCADE)"
    auth_User ||..o{ textbook_ArticleRating : "user (CASCADE)"
    textbook_Article ||..o{ textbook_ArticleRating : "article (CASCADE)"
    auth_User ||..o{ textbook_Suggestion : "user (CASCADE)"
    textbook_Article ||..o{ textbook_Suggestion : "article (CASCADE)"
    textbook_ArticleBlock |o..o{ textbook_Suggestion : "block (SET_NULL)"
```

## Спецкурс

```mermaid
erDiagram
    spetskurs_CourseTask
    spetskurs_ProjectTopic
    spetskurs_ProjectTopic ||..o{ spetskurs_ProjectImage : "topic (CASCADE)"
```

## «Своя игра»

```mermaid
erDiagram
    auth_User |o..o{ games_Category : "created_by (SET_NULL)"
    games_Category ||..o{ games_Question : "category (CASCADE)"
    games_Question ||..o{ games_QuestionMedia : "question (CASCADE)"
    auth_User |o..o{ games_GamePack : "created_by (SET_NULL)"
    games_GamePack ||..o{ games_GamePackCategory : "game_pack (CASCADE)"
    games_Category ||..o{ games_GamePackCategory : "category (CASCADE)"
    games_GamePack ||..o{ games_GameSession : "game_pack (CASCADE)"
    auth_User |o..o{ games_GameSession : "created_by (SET_NULL)"
```

<!-- /diagrams -->
