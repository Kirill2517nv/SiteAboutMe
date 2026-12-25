"""Проверка справочника моделей и ER-диаграмм по реестру Django."""
import argparse
import difflib
import os
import re
from pathlib import Path

from django.apps import apps
from django.conf import settings
from django.db import models


def project_models():
    root = Path(settings.BASE_DIR)
    return {
        model._meta.label: model
        for app in apps.get_app_configs()
        if Path(app.path).parent == root
        for model in app.get_models()
    }


def fields_summary(model):
    opts = model._meta
    groups = {}
    for field in opts.local_fields:
        kind = field.get_internal_type().removesuffix("Field")
        if field.is_relation:
            kind += f" → {field.related_model._meta.label}"
        elif field.max_length is not None:
            kind += f"({field.max_length})"
        flags = []
        if field.primary_key:
            flags.append("PK")
        elif field.unique:
            flags.append("UNIQUE")
        if field.null:
            flags.append("NULL")
        suffix = f" ({', '.join(flags)})" if flags else ""
        groups.setdefault(kind, []).append(f"`{field.name}`{suffix}")
    lines = [f"- {kind} – {', '.join(names)}" for kind, names in groups.items()]
    for field in opts.local_many_to_many:
        through = field.remote_field.through._meta.label
        lines.append(f"- ManyToMany → {field.related_model._meta.label} – `{field.name}` через `{through}`")
    for fields in opts.unique_together:
        lines.append(f"- UNIQUE `({', '.join(fields)})`")
    for constraint in opts.constraints:
        if isinstance(constraint, models.UniqueConstraint) and constraint.fields and not constraint.condition:
            rule = f"UNIQUE ({', '.join(constraint.fields)})"
        elif isinstance(constraint, models.CheckConstraint):
            rule = f"CHECK {constraint.condition}"
        else:
            rule = repr(constraint)
        lines.append(f"- `{constraint.name}` – `{rule}`")
    return "\n".join(lines)


def diagram(group):
    lines = ["```mermaid", "erDiagram"]
    for model in group:
        child = model._meta.label.replace(".", "_")
        relations = [f for f in model._meta.local_fields if f.is_relation]
        if not relations:
            lines.append(f"    {child}")
        for field in relations:
            parent = field.related_model._meta.label.replace(".", "_")
            left = "|o" if field.null else "||"
            right = "o|" if field.unique else "o{"
            edge = "--" if field.primary_key else ".."
            action = field.remote_field.on_delete.__name__
            lines.append(f'    {parent} {left}{edge}{right} {child} : "{field.name} ({action})"')
    return "\n".join([*lines, "```"])


def render(source, er_source):
    # Заголовки и пояснения редактируются вручную. Меняем только отмеченные участки.
    registry = project_models()
    charts = []
    seen = set()
    parts = re.split(r"(?=^## )", source, flags=re.M)
    for i, section in enumerate(parts[1:], 1):
        title = section.splitlines()[0]
        group = []

        blocks = re.split(r"(?=^### )", section, flags=re.M)
        for j, block in enumerate(blocks[1:], 1):
            heading, _, body = block.partition("\n")
            label = heading.removeprefix("### ").strip()
            if label in seen or label not in registry:
                raise ValueError(f"Повтор или неизвестная модель: {label}")
            start, end = "<!-- fields -->", "<!-- /fields -->"
            description, _, generated = body.partition(start)
            if body.count(start) != 1 or body.count(end) != 1 or end not in generated:
                raise ValueError(f"Проверьте маркеры fields: {label}")
            if not description.strip():
                raise ValueError(f"Нет описания {label}")
            seen.add(label)
            group.append(registry[label])
            tail = generated.partition(end)[2]
            fields = fields_summary(registry[label])
            blocks[j] = f"{heading}\n{description}{start}\n\n{fields}\n\n{end}{tail}"
        parts[i] = "".join(blocks)
        if group:
            charts.append(f"{title}\n\n{diagram(group)}")
    missing = sorted(registry.keys() - seen)
    if missing:
        raise ValueError("Добавьте карточки моделей в models.md: " + ", ".join(missing))
    diagrams = "\n\n".join(charts)
    start, end = "<!-- diagrams -->", "<!-- /diagrams -->"
    if er_source.count(start) != 1 or er_source.count(end) != 1:
        raise ValueError("Проверьте маркеры diagrams в er-diagram.md")
    before, rest = er_source.split(start)
    _, after = rest.split(end)
    return "".join(parts), f"{before}{start}\n\n{diagrams}\n\n{end}{after}"


def check(write=False):
    root = Path(settings.BASE_DIR) / "docs" / "database"
    paths = [root / "models.md", root / "er-diagram.md"]
    current = [path.read_text(encoding="utf-8") for path in paths]
    changes = []
    for path, old, new in zip(paths, current, render(*current)):
        if old == new:
            continue
        if write:
            path.write_text(new, encoding="utf-8", newline="\n")
        else:
            changes.extend(difflib.unified_diff(old.splitlines(True), new.splitlines(True),
                                                fromfile=path.name, tofile="Django"))
    return "".join(changes)


if __name__ == "__main__":
    import django

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="Обновить поля и диаграммы")
    args = parser.parse_args()
    os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")
    django.setup()
    try:
        diff = check(args.write)
    except ValueError as error:
        raise SystemExit(str(error))
    if diff:
        raise SystemExit(diff)
    print("Справочник и диаграммы соответствуют моделям Django.")
