from django.conf import settings
from django.http import Http404


class GamesArchiveMiddleware:
    """Hide the games section while it is archived.

    The games app stays installed, with its models, admin and tests intact.
    Superusers may still open it directly for inspection; the navigation link
    is hidden for everyone.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if (
            getattr(settings, 'GAMES_ARCHIVED', False)
            and not getattr(getattr(request, 'user', None), 'is_superuser', False)
            and (request.path_info == '/games' or request.path_info.startswith('/games/'))
        ):
            raise Http404
        return self.get_response(request)
