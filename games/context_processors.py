from django.conf import settings


def games_archive(request):
    return {'games_archived': getattr(settings, 'GAMES_ARCHIVED', False)}
