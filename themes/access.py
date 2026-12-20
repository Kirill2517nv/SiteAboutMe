from accounts import winter_bank


DEFAULT_PACK = 'aplus'
PLAIN = 'off'


def active_pack_id(user):
    """An empty preference follows the site default, including for guests."""
    profile = getattr(user, 'profile', None)
    choice = getattr(profile, 'theme_pack', '')
    return '' if choice == PLAIN else choice or DEFAULT_PACK


def room_available(user):
    return winter_bank.INSTALLED and user.is_authenticated and user.is_active and active_pack_id(user) == 'aplus'


def can_preview(user):
    """The design board and preview tools have a separate pilot audience."""
    if not getattr(user, 'is_authenticated', False):
        return False
    if user.is_superuser:
        return True
    profile = getattr(user, 'profile', None)
    teacher = getattr(profile, 'test_student_for', None) if profile else None
    return bool(teacher and teacher.is_superuser)
