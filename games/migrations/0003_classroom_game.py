from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('games', '0002_questionmedia_is_answer')]

    operations = [
        migrations.AddField(
            model_name='question', name='code',
            field=models.TextField(blank=True, verbose_name='Код'),
        ),
        migrations.AddField(
            model_name='question', name='kind',
            field=models.CharField(
                choices=[('normal', 'Обычный'), ('auction', 'Аукцион'), ('cat', 'Кот в мешке')],
                default='normal', max_length=7, verbose_name='Вид вопроса',
            ),
        ),
        migrations.AddField(
            model_name='gamepack', name='classroom',
            field=models.BooleanField(default=False, verbose_name='Партия с капитанами'),
        ),
        migrations.AddField(
            model_name='gamepackcategory', name='round_number',
            field=models.PositiveSmallIntegerField(default=1, verbose_name='Раунд'),
        ),
        migrations.AddField(
            model_name='gamesession', name='room',
            field=models.UUIDField(editable=False, null=True, unique=True),
        ),
    ]
