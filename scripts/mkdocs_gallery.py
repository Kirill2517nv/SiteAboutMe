"""Bundle the A+ gallery's local dependencies without duplicating them in docs/."""

from pathlib import Path

from mkdocs.structure.files import File


def on_files(files, *, config):
    gallery_dir = "theme-lab/aplus-art"
    gallery = files.get_file_from_path(f"{gallery_dir}/gallery.html")
    if gallery is None:
        return

    theme = Path(config.docs_dir).parent / "themes/static/themes/aplus"
    gallery.content_string = gallery.content_string.replace(
        "../../../themes/static/themes/aplus/", "assets/"
    )
    assets = [theme / "fonts.css", *sorted((theme / "fonts").glob("*.woff2")),
              *sorted((theme / "fonts").glob("OFL-*.txt"))]
    for kind, count in (("block", 20), ("ege", 27)):
        for number in range(1, count + 1):
            for style in ("paper", "glass"):
                assets.append(theme / "img/winter" / f"{style}-{kind}-{number}.webp")

    for path in assets:
        files.append(File.generated(
            config,
            f"{gallery_dir}/assets/{path.relative_to(theme).as_posix()}",
            abs_src_path=str(path),
        ))
