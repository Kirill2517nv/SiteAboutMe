import secrets
from datetime import timedelta

from django.db import models
from django.contrib.auth.models import User
from django.utils import timezone

class StudentGroup(models.Model):
    name = models.CharField(max_length=50, verbose_name="Название группы (класса)")
    # ponytail: год выпуска – он же флаг архива. Отдельный is_archived не нужен:
    # выпускаются классами целиком, а заполненный год сразу даёт и заголовок,
    # и группировку на странице выпускников.
    graduation_year = models.PositiveSmallIntegerField(
        null=True, blank=True, verbose_name="Год выпуска",
        help_text="Заполнено – класс появляется в архиве выпускников. "
                  "Из статистики его убирает только галочка «В статистике»",
    )
    graduation_photo = models.ImageField(
        upload_to='alumni/', blank=True, verbose_name="Общее фото класса",
    )
    graduation_note = models.TextField(
        blank=True, verbose_name="Слово учителя о классе",
    )
    no_textbook_deadlines = models.BooleanField(
        default=False, verbose_name="Без дедлайнов учебника",
        help_text="Блоки учебника у учеников этого класса не закрываются по сроку – "
                  "например, у группы подготовки к ЕГЭ, где учебник – справочник.",
    )
    in_stats = models.BooleanField(
        default=True, verbose_name="В статистике",
        help_text="Снято – вкладки класса нет на страницах статистики учителя "
                  "(учебник, ЕГЭ). Для классов, с которыми сейчас не работаете.",
    )
    is_ege_class = models.BooleanField(
        default=False, verbose_name="Класс подготовки к ЕГЭ",
        help_text="Ученики, вошедшие по коду этого класса, сразу получают «Сдаёт ЕГЭ». "
                  "Читается только в момент входа – уже вошедших не трогает.",
    )
    # Код класса: по нему ученик регистрируется на /accounts/join/ и сразу входит
    # на сайт. Код либо выпускает генератор (действие в админке), либо учитель
    # вписывает свой в карточке класса. Утёкший код безопаснее заменить.
    join_code = models.CharField(
        max_length=8, blank=True, default='', db_index=True, verbose_name="Код класса",
        help_text="Можно вписать свой. Пусто – кода нет.",
    )
    join_code_until = models.DateTimeField(
        null=True, blank=True, verbose_name="Код действует до",
        help_text="Пусто при вписанном коде – срок ставится на 7 дней вперёд.",
    )

    # Без похожих символов (0/O, 1/I/L): код диктуют голосом и пишут на доске
    JOIN_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
    JOIN_CODE_DAYS = 7

    class Meta:
        verbose_name = "Учебный класс"
        verbose_name_plural = "Учебные классы"

    @classmethod
    def in_stats_groups(cls):
        """Классы, которые учитель видит в статистике. Выпуск на это не влияет."""
        return cls.objects.filter(in_stats=True)

    @staticmethod
    def normalize_code(code):
        """Код, как его набрал ученик: регистр, пробелы и дефисы не важны."""
        return ''.join(ch for ch in (code or '').upper() if ch.isalnum())

    @classmethod
    def by_join_code(cls, code):
        """Класс по живому коду или None – просроченный и неверный неразличимы."""
        code = cls.normalize_code(code)
        if not code:
            return None
        return cls.objects.filter(join_code=code, join_code_until__gt=timezone.now()).first()

    def issue_join_code(self):
        """Новый код на JOIN_CODE_DAYS дней. Старый перестаёт работать сразу."""
        self.join_code = ''.join(secrets.choice(self.JOIN_CODE_ALPHABET) for _ in range(8))
        self.join_code_until = timezone.now() + timedelta(days=self.JOIN_CODE_DAYS)
        self.save(update_fields=['join_code', 'join_code_until'])

    def close_join_code(self):
        self.join_code = ''
        self.join_code_until = None
        self.save(update_fields=['join_code', 'join_code_until'])

    @property
    def is_archived(self):
        return self.graduation_year is not None

    def __str__(self):
        return f"{self.name} (выпуск {self.graduation_year})" if self.graduation_year else self.name

class WinterRoomStats(models.Model):
    """One cumulative snapshot per browser. No submitted answers or program text."""
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    device = models.UUIDField()
    counters = models.JSONField(default=dict)
    solved = models.JSONField(default=list)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['user', 'device'], name='winter_stats_user_device')
        ]


class WinterFinisher(models.Model):
    """One place on the 2007 square per student, independent of theme settings."""
    user = models.OneToOneField(User, primary_key=True, on_delete=models.CASCADE)
    finished_at = models.DateTimeField(auto_now_add=True)


class WinterCollection(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE)
    earned = models.JSONField(default=list)
    preview = models.JSONField(default=list)
    choices = models.JSONField(default=dict)
    plain = models.BooleanField(default=False)
    pending = models.JSONField(default=list)
    room_preview = models.PositiveSmallIntegerField(default=0)


class Profile(models.Model):
    # Кто видит имя ученика под его решениями в «Решениях других». Само решение
    # видно всем, кто решил задачу, – прячется только подпись. Переопределяется
    # у отдельного решения (quizzes.SharedSolution.name_visibility).
    NAME_VISIBILITY_CHOICES = [
        ('anon', 'Никому – подписывать «Ученик №…»'),
        ('class', 'Только моему классу'),
        ('all', 'Всем'),
    ]
    # Те же значения для плиток выбора – (значение, значок, заголовок, подпись).
    # Один список на профиль и галерею: подписи не расходятся.
    NAME_VISIBILITY_OPTIONS = [
        ('anon', '🕶️', 'Никто', 'Вместо имени – «Ученик №…»'),
        ('class', '👥', 'Мой класс', 'Одноклассники видят имя, остальные – «Ученик №…»'),
        ('all', '🌍', 'Все', 'Имя видят все ученики сайта'),
    ]

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='profile', verbose_name="Пользователь")
    test_student_for = models.OneToOneField(
        User, on_delete=models.SET_NULL, null=True, editable=False, related_name='test_student_profile',
    )
    group = models.ForeignKey(StudentGroup, on_delete=models.SET_NULL, null=True, blank=True, verbose_name="Класс", related_name='students')
    is_ege = models.BooleanField(default=False, verbose_name="Сдаёт ЕГЭ")
    # Выбранный визуальный пакет постоянных компонент. Пусто – тема сайта по умолчанию, off – обычное оформление.
    theme_pack = models.CharField(
        max_length=32, blank=True, default='', verbose_name="Тема оформления",
    )
    avatar = models.ImageField(upload_to='avatars/', blank=True, verbose_name="Аватар")
    # Карточку выпускника заполняет сам ученик – учитель её не редактирует.
    # Внимание: имя и аватар на /alumni/ показываются у всех учеников класса
    # с проставленным годом выпуска, независимо от этих полей. Согласие на
    # публикацию класса даёт учитель, проставляя год.
    alumni_place = models.CharField(
        max_length=200, blank=True, verbose_name="Вуз",
    )
    alumni_about = models.TextField(blank=True, verbose_name="О себе")
    solution_name_visibility = models.CharField(
        max_length=5, choices=NAME_VISIBILITY_CHOICES, default='anon',
        verbose_name="Имя под решениями",
    )
    # Найденные пасхалки: {ключ: включена}. Нет ключа – не найдена. Список
    # пасхалок – в accounts/easter_eggs.py, новая пасхалка миграции не требует.
    easter_eggs = models.JSONField(default=dict, blank=True, verbose_name="Пасхалки")
    # «Заваруду»: сколько раз останавливал время и когда в последний раз.
    # Секунды растут с каждым применением, кулдаун – сутки (easter_eggs.py).
    za_warudo_uses = models.PositiveIntegerField(
        default=0, verbose_name="Остановок времени",
    )
    za_warudo_used_at = models.DateTimeField(
        null=True, blank=True, verbose_name="Последняя остановка времени",
    )

    class Meta:
        verbose_name = "Профиль ученика"
        verbose_name_plural = "Профили учеников"

    @property
    def is_alumni(self):
        return bool(self.group and self.group.graduation_year)

    def __str__(self):
        return f"Профиль: {self.user.username}"


class Notification(models.Model):
    """
    Уведомление ученику: учитель ответил – на разбор в «Решениях других» или на
    правку к статье. Колокольчик в шапке считает непрочитанные, страница
    /accounts/notifications/ отмечает их прочитанными при открытии.

    Одна модель на все поводы: текст и ссылку собирает тот, кто уведомляет,
    – иначе каждый новый повод заводил бы свой счётчик в шапке.
    """
    # Раздел на странице уведомлений. Порядок здесь – порядок разделов там.
    KIND_CHOICES = [
        ('suggestion', 'Ваши правки к статьям'),
        ('solution', 'Ваши комментарии к задачам'),
    ]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='notifications', verbose_name="Кому")
    # Цвет плашки: зелёная – принято, красная – отклонено, жёлтая – ответ без решения.
    STATUS_CHOICES = [
        ('accepted', 'Принято'),
        ('rejected', 'Отклонено'),
        ('pending', 'На рассмотрении'),
    ]

    kind = models.CharField(max_length=20, choices=KIND_CHOICES, verbose_name="Раздел")
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='pending', verbose_name="Решение")
    text = models.CharField(max_length=300, verbose_name="Текст")
    url = models.CharField(max_length=300, blank=True, verbose_name="Ссылка")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="Создано")
    read_at = models.DateTimeField(null=True, blank=True, verbose_name="Прочитано")

    class Meta:
        verbose_name = "Уведомление"
        verbose_name_plural = "Уведомления"
        ordering = ['-created_at']
        indexes = [models.Index(fields=['user', 'read_at'])]

    def __str__(self):
        return f"{self.user.username}: {self.text}"


def notify(user, kind, text, url='', status='pending'):
    """Уведомить ученика. Учителю не пишем: ответы даёт он сам."""
    if user.is_superuser:
        return None
    return Notification.objects.create(user=user, kind=kind, status=status, text=text[:300], url=url)
