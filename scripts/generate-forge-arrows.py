#!/usr/bin/env python3
"""
Стрелки перелистывания разделов кузницы, 1.9.39.

Жалоба владельца: «в кузнице перелистывание сливается с фоном, выдели стрелки
красным». Так и было: плита-шапка кузницы тёмная, а стрелка была тёмным
камнем с тёмно-серым шевроном — на ней же и терялась.

Здесь та же композиция (каменная плита с рамкой и угловыми ромбами), но
шеврон раскалён докрасна и рамка подсвечена изнутри — стрелка читается на
тёмной плите с любого расстояния.

Запуск:  python3 scripts/generate-forge-arrows.py
"""
from __future__ import annotations

import math
import random
from pathlib import Path

try:
    from PIL import Image, ImageDraw, ImageFilter
except ImportError:
    raise SystemExit('Нужен Pillow: python3 -m pip install Pillow')

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / 'frontend' / 'public' / 'images' / 'forge'

SIZE = 256
SS = 4
S = SIZE * SS

STONE_LIGHT = (74, 62, 60)
STONE_DARK = (26, 20, 21)
FRAME_DARK = (92, 74, 68)
RED_DEEP = (128, 16, 12)
RED = (214, 38, 24)
RED_HOT = (255, 96, 40)
RED_WHITE = (255, 198, 150)


def stone_plate(rnd) -> Image.Image:
    """Плита: вертикальный градиент + зернистость, чтобы не выглядела заливкой."""
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pad = S * 0.045
    radius = S * 0.055
    steps = 140
    for i in range(steps):
        t = i / steps
        col = tuple(int(round(STONE_LIGHT[k] + (STONE_DARK[k] - STONE_LIGHT[k]) * t)) for k in range(3))
        y0 = pad + (S - 2 * pad) * t
        y1 = pad + (S - 2 * pad) * (t + 1.0 / steps) + 1
        d.rectangle([pad, y0, S - pad, y1], fill=(*col, 255))

    grain = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    dg = ImageDraw.Draw(grain)
    for _ in range(2600):
        x, y = rnd.uniform(pad, S - pad), rnd.uniform(pad, S - pad)
        r = S * rnd.uniform(0.001, 0.004)
        v = rnd.randint(0, 40)
        dg.ellipse([x - r, y - r, x + r, y + r], fill=(v + 58, v + 46, v + 44, rnd.randint(35, 110)))
    img.alpha_composite(grain.filter(ImageFilter.GaussianBlur(S * 0.001)))

    mask = Image.new('L', (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([pad, pad, S - pad, S - pad], radius=radius, fill=255)
    out = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    out.paste(img, (0, 0), mask)
    return out


def frame(img: Image.Image) -> None:
    """Двойная рамка: холодный камень снаружи, раскалённая нить внутри."""
    pad = S * 0.045
    inner = S * 0.105
    glow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    dgl = ImageDraw.Draw(glow)
    dgl.rounded_rectangle([inner, inner, S - inner, S - inner],
                          radius=S * 0.03, outline=(*RED, 210), width=int(S * 0.009))
    img.alpha_composite(glow.filter(ImageFilter.GaussianBlur(S * 0.020)))
    img.alpha_composite(glow.filter(ImageFilter.GaussianBlur(S * 0.002)))

    d = ImageDraw.Draw(img)
    d.rounded_rectangle([pad, pad, S - pad, S - pad],
                        radius=S * 0.055, outline=(*FRAME_DARK, 255), width=int(S * 0.014))
    d.rounded_rectangle([pad + S * 0.014, pad + S * 0.014, S - pad - S * 0.014, S - pad - S * 0.014],
                        radius=S * 0.045, outline=(*RED_DEEP, 190), width=int(S * 0.006))


def corners(img: Image.Image) -> None:
    """Угловые ромбы — та же деталь, что была на старой плите, но красная."""
    layer = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    m = S * 0.105
    r = S * 0.030
    for cx, cy in ((m, m), (S - m, m), (m, S - m), (S - m, S - m)):
        d.polygon([(cx, cy - r), (cx + r, cy), (cx, cy + r), (cx - r, cy)], fill=(*RED_HOT, 255))
    img.alpha_composite(layer.filter(ImageFilter.GaussianBlur(S * 0.012)))
    img.alpha_composite(layer)


def chevron(img: Image.Image, direction: int) -> None:
    """Раскалённый шеврон. direction: -1 влево, +1 вправо."""
    cx, cy = S * 0.50, S * 0.50
    span = S * 0.155        # половина высоты «птички»
    depth = S * 0.115       # вынос острия

    # Остриё смотрит В СТОРОНУ direction, «плечи» отходят назад.
    tip = (cx + direction * depth * 0.80, cy)
    top = (cx - direction * depth * 0.70, cy - span)
    bot = (cx - direction * depth * 0.70, cy + span)

    def stroke(target, color, width):
        dd = ImageDraw.Draw(target)
        dd.line([top, tip, bot], fill=color, width=int(width), joint='curve')
        for p in (top, tip, bot):
            dd.ellipse([p[0] - width / 2, p[1] - width / 2, p[0] + width / 2, p[1] + width / 2], fill=color)

    bloom = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    stroke(bloom, (*RED, 220), S * 0.085)
    img.alpha_composite(bloom.filter(ImageFilter.GaussianBlur(S * 0.030)))

    body = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    stroke(body, (*RED_DEEP, 255), S * 0.062)
    stroke(body, (*RED, 255), S * 0.046)
    stroke(body, (*RED_HOT, 255), S * 0.026)
    stroke(body, (*RED_WHITE, 245), S * 0.009)
    img.alpha_composite(body)


def build(direction: int) -> Image.Image:
    rnd = random.Random(419 + direction)
    img = stone_plate(rnd)
    frame(img)
    corners(img)
    chevron(img, direction)
    return img.resize((SIZE, SIZE), Image.LANCZOS)


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for name, direction in (('arrow-left', -1), ('arrow-right', 1)):
        path = OUT_DIR / f'{name}.webp'
        build(direction).save(path, 'WEBP', quality=92, method=6)
        print(f'{path.relative_to(ROOT)} — {path.stat().st_size} байт')


if __name__ == '__main__':
    main()
