#!/usr/bin/env python3
"""Cut out generated sprites: remove the plain white background (flood fill
from the borders, so interior whites like eyes stay), trim, and resize to
game size with NEAREST to keep the pixel-art look crisp.
Usage: python3 cutout-sprites.py  (processes assets-src/media-generation-*.png)
Writes game/assets/<name>.png next to the game.
"""
import pathlib
from collections import deque
from PIL import Image, ImageDraw

ENTRY = pathlib.Path.home() / "workspace/makefun/best-survival-game-01-entry"
SRC = ENTRY / "assets-src"  # raw generated sprites live at the entry root, not under game/
OUT = ENTRY / "game/assets"
OUT.mkdir(parents=True, exist_ok=True)

# target stored height in px (drawn at ~half this: stored at 2x for crispness)
TARGET_H = {"player": 128, "wolf": 84, "oak": 220, "pine": 220,
            "rock": 96, "bush": 112, "fiber": 112, "campfire": 200}

def cutout(path):
    im = Image.open(path).convert("RGB")
    w, h = im.size
    px = im.load()
    # background = near-white connected to the border
    bg = bytearray(w * h)
    dq = deque()
    def is_bg(x, y):
        r, g, b = px[x, y]
        return r > 232 and g > 232 and b > 232
    for x in range(w):
        for y in (0, h - 1):
            if is_bg(x, y) and not bg[y * w + x]:
                bg[y * w + x] = 1
                dq.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if is_bg(x, y) and not bg[y * w + x]:
                bg[y * w + x] = 1
                dq.append((x, y))
    while dq:
        x, y = dq.popleft()
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not bg[ny * w + nx] and is_bg(nx, ny):
                bg[ny * w + nx] = 1
                dq.append((nx, ny))
    # Interior gaps: near-white pockets fully enclosed by the sprite (e.g.
    # the see-through gap under a wolf's belly, gaps between roots) should
    # also be transparent. Only large pockets count, so tiny interior whites
    # like the glint in an eye survive.
    for sy in range(h):
        for sx in range(w):
            if is_bg(sx, sy) and not bg[sy * w + sx]:
                comp = []
                dq.append((sx, sy))
                bg[sy * w + sx] = 2
                while dq:
                    x, y = dq.popleft()
                    comp.append((x, y))
                    for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                        if 0 <= nx < w and 0 <= ny < h and not bg[ny * w + nx] and is_bg(nx, ny):
                            bg[ny * w + nx] = 2
                            dq.append((nx, ny))
                if len(comp) <= 30:
                    for (x, y) in comp:
                        bg[y * w + x] = 0
    # build alpha: background -> 0, else 255; soften 1px fringe where a
    # near-white pixel touches the sprite (anti-halo)
    alpha = Image.new("L", (w, h), 255)
    ap = alpha.load()
    for y in range(h):
        for x in range(w):
            if bg[y * w + x]:
                ap[x, y] = 0
    rgba = im.convert("RGBA")
    rgba.putalpha(alpha)
    bbox = rgba.getbbox()
    assert bbox, f"empty sprite: {path}"
    rgba = rgba.crop(bbox)
    return rgba

for src in sorted(SRC.glob("media-generation-*-*.png")):
    name = src.name.split("-")[2]  # media-generation-<name>-0-<uuid>.png
    target_h = TARGET_H.get(name, 160)
    rgba = cutout(src)
    w, h = rgba.size
    nw = max(2, round(w * target_h / h))
    rgba = rgba.resize((nw, target_h), Image.NEAREST)
    out = OUT / f"{name}.png"
    rgba.save(out, optimize=True)
    print(f"{name}: {src.stat().st_size//1024}KB raw -> {out.stat().st_size//1024}KB {nw}x{target_h} {out}")
