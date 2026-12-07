from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.core.management.base import BaseCommand
from django.db import transaction

from games.models import Category, GamePack, GamePackCategory, Question, QuestionMedia
from games.new_year_audio import make_clip
from games.new_year_questions import ROUNDS


PACK_TITLE = 'Новогодняя «Своя игра»'


class Command(BaseCommand):
    help = 'Добавляет закрытый новогодний пакет для ведущего и создаёт пять аудиофрагментов.'

    @transaction.atomic
    def handle(self, *args, **options):
        old_audio = QuestionMedia.objects.filter(
            question__category__title='Проверка', question__category__status='approved',
            question__text='Про что песня', question__answer='Двоичный код',
            media_type='audio', is_answer=False, file__iendswith='.wav',
        ).first()
        if old_audio and not old_audio.file.storage.exists(old_audio.file.name):
            old_audio = None
        pack, _ = GamePack.objects.get_or_create(
            title=PACK_TITLE, classroom=True,
            defaults={'description': 'Два раунда для 10-го класса. Информатика, новогодние загадки и музыка.'},
        )
        for round_number, themes in enumerate(ROUNDS, start=1):
            for order, (title, questions) in enumerate(themes, start=1):
                link = pack.pack_categories.filter(round_number=round_number, order=order).first()
                if link is None:
                    category = Category.objects.create(title=title, status='approved')
                    link = GamePackCategory.objects.create(
                        game_pack=pack, category=category, round_number=round_number, order=order,
                    )
                for slot, entry in enumerate(questions, start=1):
                    reused = old_audio if entry['audio'] == 'tempo' else None
                    defaults = {key: entry[key] for key in ('text', 'answer', 'code', 'kind')}
                    if reused:
                        defaults.update(text='О чём поётся в этом фрагменте?', answer='О двоичном коде.')
                    question, _ = link.category.questions.get_or_create(
                        order=slot, defaults={
                            'points': 100 * round_number * slot,
                            **defaults,
                        },
                    )
                    if entry['audio']:
                        media = question.media_files.filter(media_type='audio', is_answer=False).first()
                        if media and media.file and media.file.storage.exists(media.file.name):
                            continue
                        filename = f'games/svoya-igra/new-year/{round_number}-{order}-{slot}.wav'
                        if not default_storage.exists(filename):
                            if reused and question.text == defaults['text']:
                                with reused.file.open('rb') as source:
                                    filename = default_storage.save(filename, source)
                            else:
                                filename = default_storage.save(filename, ContentFile(make_clip(entry['audio'])))
                        if media:
                            media.file = filename
                            media.save(update_fields=['file'])
                        else:
                            QuestionMedia.objects.create(question=question, media_type='audio', file=filename)
        self.stdout.write(self.style.SUCCESS(f'{pack.title} · /games/svoya-igra/pack/{pack.pk}/'))
