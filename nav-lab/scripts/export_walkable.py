"""Derives where a person can walk from the floor plans in app/src/main/assets/plans/.

Usage: python scripts/export_walkable.py [--png preview.png]

Writes app/src/main/assets/nav/<building>.json, read by the navigation engine:
  {"grids": [{"floor": 1, "x0": 0.0, "y0": 0.0, "cell": 0.1, "width": 1057, "rows": ["120.3c18r...", ...]}]}
Row 0 is y0; each row is run-length coded as <count><class>: "." blocked, "c" corridor, "r" room,
"s" stairs, "l" lift.
"""
import argparse
import json
import re
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ASSETS = Path(__file__).resolve().parent.parent / "app/src/main/assets"
CELL = 0.1
PAD = 0.5
DOOR_SWING = 1.2
LIFT_RADIUS = 1.0
ORDER = ["1i", "T", "1", "2", "3", "4", "5"]
CODES = {".": 0, "c": 1, "r": 2, "s": 3, "l": 4}
CLASS_OF_USE = {"corridor": "c", "atrium": "c", "stairs": "s", "lift": "l"}
COLOURS = np.array([[30, 30, 34], [90, 170, 250], [225, 225, 215], [245, 180, 70], [200, 90, 200]], np.uint8)


def floor_number(floor):
    """The engine counts the ground floor (T) as 0 and the basement (1i) as -1."""
    return {"T": 0, "1i": -1}.get(floor) if floor in ("T", "1i") else int(floor)


def grow(seed, free):
    """Flood fill of `seed` inside `free`, four-connected."""
    cur = seed & free
    while True:
        nxt = cur.copy()
        nxt[1:] |= cur[:-1]
        nxt[:-1] |= cur[1:]
        nxt[:, 1:] |= cur[:, :-1]
        nxt[:, :-1] |= cur[:, 1:]
        nxt &= free
        if (nxt == cur).all():
            return cur
        cur = nxt


def grow_once(m):
    out = m.copy()
    out[1:] |= m[:-1]
    out[:-1] |= m[1:]
    out[:, 1:] |= m[:, :-1]
    out[:, :-1] |= m[:, 1:]
    return out


def rasterise(plan):
    x0, y0, x1, y1 = plan["bounds"]
    x0, y0 = round(x0 - PAD, 1), round(y0 - PAD, 1)
    w, h = int((x1 + PAD - x0) / CELL) + 1, int((y1 + PAD - y0) / CELL) + 1

    def lines(name):
        im = Image.new("1", (w, h))
        dr = ImageDraw.Draw(im)
        for p in plan["layers"][name]:
            q = [((p[i] - x0) / CELL, (p[i + 1] - y0) / CELL) for i in range(0, len(p), 2)]
            dr.line(q, fill=1, width=1)
        return np.array(im)

    walls, openings = lines("walls"), lines("openings")
    border = np.zeros((h, w), bool)
    border[0], border[-1], border[:, 0], border[:, -1] = True, True, True, True
    # The plan's outline closes corridors that end in an outside door.
    im = Image.new("1", (w, h))
    ImageDraw.Draw(im).rectangle([((plan["bounds"][0] - x0) / CELL, (plan["bounds"][1] - y0) / CELL),
                                  ((x1 - x0) / CELL, (y1 - y0) / CELL)], outline=1)
    outside = grow(border, ~(walls | openings | np.array(im)))
    closed = ~(walls | openings | outside)

    grid = np.zeros((h, w), np.uint8)
    rooms = [(r, CODES[CLASS_OF_USE.get(r[3], "r")]) for r in plan["rooms"]]
    leaks = []
    for r, code in sorted(rooms, key=lambda t: (t[1] == 1, t[1] == 3)):
        i, j = int((r[1] - y0) / CELL), int((r[0] - x0) / CELL)
        seed = np.zeros_like(closed)
        seed[max(i - 4, 0):i + 5, max(j - 4, 0):j + 5] = True
        region = grow(seed, closed)
        if code != 1 and region.sum() * CELL * CELL > 150:
            leaks.append((r[2], round(region.sum() * CELL * CELL)))
        grid[region] = code
    # Open staircases share the corridor's region: the drawn steps tell them apart.
    steps = lines("stairs")
    for _ in range(2):
        steps = grow_once(steps)
    grid[steps & (grid > 0)] = CODES["s"]
    yy, xx = np.mgrid[0:h, 0:w]
    for r, code in rooms:
        if code == CODES["l"]:
            near = (yy * CELL + y0 - r[1]) ** 2 + (xx * CELL + x0 - r[0]) ** 2 < LIFT_RADIUS ** 2
            grid[near & (grid > 0)] = code
    # Door swings and thresholds take the class of the region they touch.
    free = ~(walls | outside)
    for _ in range(int(DOOR_SWING / CELL)):
        new = grid.copy()
        for src, dst in (((slice(None, -1),), (slice(1, None),)), ((slice(1, None),), (slice(None, -1),)),
                         ((slice(None), slice(None, -1)), (slice(None), slice(1, None))),
                         ((slice(None), slice(1, None)), (slice(None), slice(None, -1)))):
            d = new[dst]
            m = (d == 0) & free[dst]
            d[m] = grid[src][m]
        grid = new
    return x0, y0, grid, leaks


def encode(row):
    letters = "".join(".crsl"[v] for v in row)
    return "".join(f"{len(m.group())}{m.group()[0]}" for m in re.finditer(r"(.)\1*", letters))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--png")
    png = ap.parse_args().png
    by_building, previews = {}, []
    plans = sorted((ASSETS / "plans").glob("*.json"), key=lambda p: ORDER.index(p.stem.split("_")[1]))
    for f in plans:
        building, floor = f.stem.split("_")
        x0, y0, grid, leaks = rasterise(json.loads(f.read_text(encoding="utf-8")))
        share = {c: round(float((grid == v).sum()) * CELL * CELL) for c, v in CODES.items() if v}
        print(f.stem, "m2:", share, "rooms over 150 m2:", leaks)
        by_building.setdefault(building, []).append(
            {"floor": floor_number(floor), "x0": x0, "y0": y0, "cell": CELL, "width": grid.shape[1],
             "rows": [encode(r) for r in grid]})
        previews.append(COLOURS[grid[::-1]])
    out = ASSETS / "nav"
    out.mkdir(exist_ok=True)
    for building, grids in by_building.items():
        (out / f"{building}.json").write_text(json.dumps({"grids": grids}, separators=(",", ":")), encoding="utf-8")
    if png:
        w = max(p.shape[1] for p in previews)
        Image.fromarray(np.vstack([np.pad(p, ((0, 12), (0, w - p.shape[1]), (0, 0))) for p in previews])).save(png)


if __name__ == "__main__":
    main()
