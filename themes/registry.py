import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

PACKS_DIR = Path(__file__).resolve().parent / 'packs'


@dataclass(frozen=True)
class ThemePack:
    id: str
    name: str
    description: str
    version: str
    slots: tuple[str, ...]
    styles: tuple[str, ...]
    body_class: str


@lru_cache(maxsize=1)
def load_packs():
    packs = {}
    for path in sorted(PACKS_DIR.glob('*/manifest.json')):
        data = json.loads(path.read_text(encoding='utf-8'))
        pack = ThemePack(
            id=data['id'],
            name=data['name'],
            description=data.get('description', ''),
            version=data.get('version', ''),
            slots=tuple(data.get('slots', ())),
            styles=tuple(data.get('styles', ())),
            body_class=data.get('body_class', f'theme-{data["id"]}'),
        )
        packs[pack.id] = pack
    return packs


def get_pack(pack_id):
    if not pack_id:
        return None
    return load_packs().get(pack_id)
