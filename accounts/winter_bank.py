"""Банк зимних задач для комнаты и воркера запуска кода."""
import json
from functools import cache

from django.conf import settings

ROOM = settings.BASE_DIR / 'docs' / 'new-year'
BANK = ROOM / 'school' / 'tasks-data.js'
INSTALLED = BANK.is_file() and (ROOM / 'intro-tasks.js').is_file()


@cache
def tasks():
    # Тот же сгенерированный банк, что в автономной школьной версии.
    source = BANK.read_text(encoding='utf-8')
    tasks = json.loads(source.strip().removeprefix('window.SCHOOL_TASKS=').removesuffix(';'))
    return {task['id']: task for task in tasks}


def attachment(task):
    if not task['files']:
        return None
    path = (ROOM / 'school' / task['files'][0]['href']).resolve()
    if not path.is_relative_to(ROOM.resolve()) or path.suffix not in {'.ods', '.odt', '.txt'} or not path.is_file():
        raise FileNotFoundError(task['id'])
    return path

# Содержимое закрытых наград остаётся на сервере. Телевизор и звезда
# объявлены заранее, компьютер уже получен при входе в карту.
PRIZE_CONTENTS = {
    5: 'Змейка за мандаринами',
    6: 'Мандарины',
    7: 'Санки',
    8: 'Стеклянный шар',
    9: 'Оливье',
    12: 'Сосулька',
    15: 'Зимние пятнашки',
    16: 'Банка ананасов',
    18: 'Колокольчик',
    20: 'Лыжи и биатлон',
    23: 'Бутерброды со шпротами',
    28: 'Ракета',
    30: 'Гирлянда',
    31: 'Селёдка под шубой',
    35: 'Домик',
    39: 'Шоколадные конфеты',
    40: 'Коньки',
    43: 'Шишка',
    47: 'Холодец',
    50: 'Мишура на ёлку',
    55: 'Огурец',
    60: 'Красная икра',
    65: 'Фонарик',
    70: 'Нарезка колбасы',
    75: 'Сердце',
    80: 'Торт «Наполеон»',
    85: 'Банка компота',
    90: 'Шар «2007»',
}
