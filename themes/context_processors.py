from accounts import winter_bank
from django.templatetags.static import static

from .access import active_pack_id, room_available
from .registry import get_pack, load_packs


def theme_pack(request):
    active_id = active_pack_id(request.user)
    pack = get_pack(active_id)
    context = {
        'winter_room_installed': winter_bank.INSTALLED,
        'theme_pack_available': request.user.is_authenticated,
        'theme_pack_options': [
            {
                'id': item.id,
                'name': item.name,
                'description': item.description,
                'active': item.id == active_id,
            }
            for item in load_packs().values()
        ],
    }
    if pack is None:
        return context

    context.update({
        'theme_pack': pack,
        'theme_room_available': room_available(request.user),
        'theme_pack_id': pack.id,
        'theme_pack_name': pack.name,
        'theme_pack_slots': pack.slots,
        'theme_pack_css': [f'{static(path)}?v={pack.version}' for path in pack.styles],
        'theme_pack_body_class': pack.body_class,
        # The two previews are independent visual systems. While A+ is active,
        # the old winter fitting must not add its CSS, canvases or scene hooks.
        'winter': False,
        'winter_classes': '',
        'winter_snow': False,
        'winter_scene': False,
        'winter_ski': False,
        'winter_owner': None,
        'winter_cards': [],
        'winter_plain': False,
        'winter_gift': None,
        'winter_student': None,
        'winter_target': None,
    })
    return context
