# Как устроен интерфейс

Django формирует страницу и передаёт начальные данные в шаблон. Alpine.js управляет состоянием интерактивных элементов. Отдельные скрипты отвечают за редактор, виджеты, таймеры и получение результатов. Общая точка входа для большинства страниц – `templates/base.html`.

## Как найти код страницы

| Что меняется | Где начать |
|---|---|
| Шапка, навигация, уведомления | `templates/base.html`, `templates/_notifications_bell.html` |
| Главная и профиль | `templates/home.html`, `templates/registration/profile.html` |
| Статья учебника | `templates/textbook/article_detail.html`, `static/js/textbook-progress.js`, `static/js/article-feedback.js` |
| Практикум, вариант или тренировка ЕГЭ | `templates/quizzes/quiz_detail.html`, `ege_detail.html`, `ege_practice.html` в том же каталоге |
| Самостоятельная работа | Шаблоны `classwork_work.html`, `classwork_panel.html`, `classwork_result.html` в `templates/quizzes/` |
| Показ на проекторе, листание урока, маркер | `static/js/present-mode.js`, `static/js/article-present.js`, `static/js/marker.js` |
| «Своя игра» | `static/js/svoya-igra-board.js` для доски и `static/js/svoya-igra-room.js` для классной партии |
| Оформление A+ и комната | `themes/packs/aplus/manifest.json`, `themes/static/themes/aplus/`, `accounts/winter.py` |

## Порядок загрузки

```mermaid
flowchart TD
    A["Представление Django и контекстные процессоры"] --> B["Базовый шаблон"]
    B --> C["Выбор светлого или тёмного режима"]
    C --> D["Общие стили, extra_css и стили пакета"]
    D --> E["Разметка страницы в content"]
    E --> F["Зависимости и функции в pre_alpine_js"]
    F --> G["Запуск Alpine.js"]
    G --> H["Остальные библиотеки и extra_js"]
```

Если компонент указан в `x-data`, его функция должна существовать к моменту запуска Alpine. Размещайте функцию и нужные ей зависимости в `pre_alpine_js`. В `extra_js` можно подключать код, от которого начальная инициализация Alpine не зависит. Например, статья запускает виджеты при готовности DOM.

Зимняя комната формируется отдельно в `accounts.winter._room_page`. При диагностике её ресурсов используйте [схему подключения комнаты](themes.md#room), поскольку порядок блоков базового шаблона там не действует.

## Откуда берутся библиотеки

Общие библиотеки хранятся в `static/vendor/` и подключаются через тег Django `static`. Имя файла Alpine `cdn.min.js` сохранилось в локальной копии. Внешний CDN для его загрузки не нужен.

| Зависимость | Где проверить подключение |
|---|---|
| Alpine.js, htmx, Swiper, PhotoSwipe, AOS, Inter | `templates/base.html` |
| CodeMirror и режимы Python и C++ | Блоки скриптов страниц с редактором и загрузчик редактора комнаты |
| Highlight.js | Шаблоны со статическими примерами кода |
| MathJax | `templates/quizzes/_mathjax.html` и шаблон статьи |

Пакеты npm нужны для сборки стилей. Изменение `package.json` само по себе не обновляет копии библиотек в `static/vendor/`.

## С чего начать диагностику

- Страница открылась, но кнопка не работает – проверьте [инициализацию Alpine и обработчики событий](alpine.md).
- Ответ принят, а проверка всё ещё крутится – определите [канал доставки результата](websocket.md).
- Новый класс не меняет внешний вид – проверьте [сборку CSS](styling.md) и [стили активной темы](themes.md).
- На месте виджета пусто или пропадает код при смене задания – проверьте [монтирование и видимость редактора](widgets.md).
