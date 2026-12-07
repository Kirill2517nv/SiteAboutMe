from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('games', '0003_classroom_game')]

    operations = [
        migrations.AddField(
            model_name='question', name='host_note',
            field=models.CharField(blank=True, max_length=200, verbose_name='Заметка ведущему'),
        ),
    ]
