from django.core.exceptions import PermissionDenied
from django.db import transaction
from django.http import HttpResponseBadRequest
from django.shortcuts import redirect, render
from django.views.decorators.http import require_GET
from django.views.decorators.http import require_POST

from accounts import winter
from accounts.models import Profile, WinterCollection

from .access import PLAIN, active_pack_id, can_preview
from .registry import get_pack


@require_POST
@transaction.atomic
def select(request):
    if not request.user.is_authenticated:
        raise PermissionDenied

    action = request.POST.get('action')
    profile, _ = Profile.objects.get_or_create(user=request.user)
    if action == 'off':
        profile.theme_pack = PLAIN
        # Do not bring back decorations from the earlier local preview.
        if winter.participant(request):
            WinterCollection.objects.update_or_create(user=request.user, defaults={'plain': True})
    elif action:
        pack = get_pack(action)
        if pack is None:
            return HttpResponseBadRequest()
        profile.theme_pack = pack.id
    else:
        return HttpResponseBadRequest()

    profile.save(update_fields=['theme_pack'])
    return redirect('accounts:profile')


@require_GET
def primitives(request):
    """A design board showing three variants of every A+ primitive."""
    if not can_preview(request.user):
        raise PermissionDenied
    active = active_pack_id(request.user) == 'aplus'
    return render(request, 'themes/primitives.html', {'primitives_ready': active})
