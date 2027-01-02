"""Convert Android Mensa VectorDrawable XML assets to standalone SVG files."""

from __future__ import annotations

import subprocess
import re
import xml.etree.ElementTree as ET
from pathlib import Path


ROOT = Path(__file__).resolve().parents[3]
WEB_ROOT = Path(__file__).resolve().parents[1]
REF = "feat/mensa-ui"
DRAWABLES = "android/core/resources/src/main/res/drawable/"
ANDROID = "{http://schemas.android.com/apk/res/android}"
OUTPUTS = {
    "ic_allergen_": WEB_ROOT / "static/assets/mensa/allergens",
    "mensa_art_": WEB_ROOT / "static/assets/mensa/art",
    "mensa_dish_": WEB_ROOT / "static/assets/mensa/dishes",
    "mensa_menu_card_": WEB_ROOT / "static/assets/mensa/menus",
    "library_art_": WEB_ROOT / "static/assets/library/art",
}
DRAWINGS_SOURCE = "android/feature/mensa/src/main/java/it/attendance100/mybicocca/ui/screen/registry/subscreen/mensa/artwork/MensaDishDrawings.kt"
DRAWINGS_TARGET = WEB_ROOT / "src/lib/features/mensa/androidDishDrawings.ts"


def git(*args: str) -> str:
    return subprocess.run(
        ["git", *args], cwd=ROOT, capture_output=True, text=True, check=True
    ).stdout


def value(element: ET.Element, name: str, fallback: str = "") -> str:
    return element.get(ANDROID + name, fallback)


def color(raw: str) -> tuple[str, float]:
    """Return an SVG color and opacity from Android's #AARRGGBB notation."""
    if raw in ("@android:color/transparent", "transparent"):
        return "none", 0.0
    if raw.startswith("#"):
        value = raw[1:]
        if len(value) == 8:
            return "#" + value[2:], int(value[:2], 16) / 255
        if len(value) == 4:
            return "#" + "".join(char * 2 for char in value[1:]), int(value[0], 16) / 15
        if len(value) == 3:
            return "#" + "".join(char * 2 for char in value), 1.0
        if len(value) == 6:
            return raw, 1.0
    raise ValueError(f"Unsupported Android vector color: {raw}")


def path_element(element: ET.Element) -> str:
    attrs = [f'd="{value(element, "pathData")}"']
    fill = value(element, "fillColor")
    if fill:
        fill_color, fill_opacity = color(fill)
        fill_opacity *= float(value(element, "fillAlpha", "1"))
        attrs.append(f'fill="{fill_color}"')
        if fill_opacity < 1:
            attrs.append(f'fill-opacity="{fill_opacity:.5g}"')
    stroke = value(element, "strokeColor")
    if stroke:
        stroke_color, stroke_opacity = color(stroke)
        stroke_opacity *= float(value(element, "strokeAlpha", "1"))
        attrs.extend((f'stroke="{stroke_color}"', f'stroke-width="{value(element, "strokeWidth", "1")}"'))
        if stroke_opacity < 1:
            attrs.append(f'stroke-opacity="{stroke_opacity:.5g}"')
        cap = value(element, "strokeLineCap")
        join = value(element, "strokeLineJoin")
        if cap:
            attrs.append(f'stroke-linecap="{cap}"')
        if join:
            attrs.append(f'stroke-linejoin="{join}"')
    if value(element, "fillType") == "evenOdd":
        attrs.append('fill-rule="evenodd"')
    return "<path " + " ".join(attrs) + "/>"


def group_transform(element: ET.Element) -> str:
    pivot_x = float(value(element, "pivotX", "0"))
    pivot_y = float(value(element, "pivotY", "0"))
    sx = float(value(element, "scaleX", "1"))
    sy = float(value(element, "scaleY", "1"))
    tx = float(value(element, "translateX", "0"))
    ty = float(value(element, "translateY", "0"))
    rotation = float(value(element, "rotation", "0"))
    transforms = []
    if tx or ty:
        transforms.append(f"translate({tx:g} {ty:g})")
    if rotation or sx != 1 or sy != 1:
        transforms.extend(
            (
                f"translate({pivot_x:g} {pivot_y:g})",
                f"rotate({rotation:g})",
                f"scale({sx:g} {sy:g})",
                f"translate({-pivot_x:g} {-pivot_y:g})",
            )
        )
    return " ".join(transforms)


def children_svg(parent: ET.Element, defs: list[str], counter: list[int]) -> str:
    chunks: list[str] = []
    clip_open = False
    for child in parent:
        tag = child.tag.rsplit("}", 1)[-1]
        if tag == "clip-path":
            if clip_open:
                chunks.append("</g>")
            counter[0] += 1
            clip_id = f"android-clip-{counter[0]}"
            defs.append(
                f'<clipPath id="{clip_id}"><path d="{value(child, "pathData")}"/></clipPath>'
            )
            chunks.append(f'<g clip-path="url(#{clip_id})">')
            clip_open = True
        elif tag == "path":
            chunks.append(path_element(child))
        elif tag == "group":
            transform = group_transform(child)
            opacity = value(child, "alpha")
            attrs = []
            if transform:
                attrs.append(f'transform="{transform}"')
            if opacity and float(opacity) < 1:
                attrs.append(f'opacity="{opacity}"')
            nested = children_svg(child, defs, counter)
            chunks.append(f'<g {" ".join(attrs)}>{nested}</g>')
        else:
            raise ValueError(f"Unexpected VectorDrawable child: {tag}")
    if clip_open:
        chunks.append("</g>")
    return "".join(chunks)


def vector_to_svg(data: str) -> str:
    root = ET.fromstring(data)
    if root.tag.rsplit("}", 1)[-1] != "vector":
        raise ValueError("Expected a static <vector> root")
    width = value(root, "viewportWidth")
    height = value(root, "viewportHeight")
    defs: list[str] = []
    body = children_svg(root, defs, [0])
    alpha = value(root, "alpha", "1")
    defs_markup = f"<defs>{''.join(defs)}</defs>" if defs else ""
    opacity = f' opacity="{alpha}"' if float(alpha) < 1 else ""
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}"'
        f' width="{width}" height="{height}"{opacity}>{defs_markup}{body}</svg>\n'
    )


def main() -> None:
    files = git("ls-tree", "-r", "--name-only", REF, DRAWABLES).splitlines()
    written = 0
    skipped = 0
    for path in files:
        name = Path(path).name
        target_dir = next((folder for prefix, folder in OUTPUTS.items() if name.startswith(prefix)), None)
        if target_dir is None or not name.endswith(".xml"):
            continue
        source = git("show", f"{REF}:{path}")
        try:
            svg = vector_to_svg(source)
        except ValueError as error:
            if "Expected a static" in str(error):
                skipped += 1
                continue
            raise
        target_dir.mkdir(parents=True, exist_ok=True)
        (target_dir / f"{Path(name).stem}.svg").write_text(svg, encoding="utf-8")
        written += 1
    print(f"Wrote {written} SVGs; skipped {skipped} animated drawables.")
    drawings = git("show", f"{REF}:{DRAWINGS_SOURCE}")
    pairs = re.findall(r"(\d+)\s+to\s+R\.drawable\.mensa_dish_(\d+)", drawings)
    mapping = ",\n".join(f"\t{dish}: '{art}'" for dish, art in pairs)
    DRAWINGS_TARGET.write_text(
        "/** Dish ids mapped to the same illustration selected by the Android Mensa UI. */\n"
        f"export const androidDishDrawings: Record<number, string> = {{\n{mapping}\n}};\n",
        encoding="utf-8",
    )
    print(f"Wrote {len(pairs)} Android dish mappings.")


if __name__ == "__main__":
    main()
