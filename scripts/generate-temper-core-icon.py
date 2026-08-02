#!/usr/bin/env python3
"""
Иконка закалочного ядра (temper_core) — валюты ковки, 1.9.39.

Почему отдельный скрипт, а не generate-misc-game-assets.py: тот делает
рамочные иконки 128×128 для старых материалов, а вся витрина материалов уже
переехала на рендеры 256×256 без рамки и с прозрачным фоном (blood_crystal,
world_boss_shard). Ядро рисуется в той же подаче: тёмный базальт, раскалённые
трещины, свечение наружу.

Рисуется в 4× и уменьшается — так края получаются гладкими без сглаживания
вручную. Запуск:  python3 scripts/generate-temper-core-icon.py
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
OUT = ROOT / 'frontend' / 'public' / 'images' / 'materials' / 'temper_core.webp'

SIZE = 256
SS = 4                     # супер-сэмплинг
S = SIZE * SS
C = S / 2
R = S * 0.335              # радиус самого ядра

# Палитра: от белого жара в центре трещины к тёмному базальту снаружи.
HOT_WHITE = (255, 246, 214)
HOT_YELLOW = (255, 196, 74)
HOT_ORANGE = (255, 118, 26)
EMBER_RED = (206, 44, 18)
ROCK_LIGHT = (86, 72, 74)
ROCK_DARK = (24, 17, 20)


def lerp(a, b, t):
    return tuple(int(round(a[i] + (b[i] - a[i]) * t)) for i in range(3))


def radial(size, center, radius, stops, steps=180):
    """Радиальная заливка: stops — [(t, (r,g,b), alpha), ...] от центра к краю."""
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx, cy = center
    for i in range(steps, 0, -1):
        t = i / steps
        rr = radius * t
        col, alpha = None, 0
        for j in range(len(stops) - 1):
            t0, c0, a0 = stops[j]
            t1, c1, a1 = stops[j + 1]
            if t0 <= t <= t1:
                k = 0 if t1 == t0 else (t - t0) / (t1 - t0)
                col = lerp(c0, c1, k)
                alpha = int(round(a0 + (a1 - a0) * k))
                break
        if col is None:
            continue
        d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=(*col, alpha))
    return img


def clip(layer, mask):
    """Обрезать слой по маске камня: alpha умножается, а НЕ подменяется.

    Первая версия обрезала через Image.composite — тот выбирает пиксели
    целиком, и слой свечения затирал базальт вместо того, чтобы лечь поверх.
    Иконка выходила белым шаром.
    """
    out = layer.copy()
    a = out.getchannel('A').point(lambda v: v)
    out.putalpha(Image.eval(Image.merge('L', (a,)), lambda v: v))
    r, g, b, al = out.split()
    al = Image.frombytes('L', al.size, bytes(
        (x * m) // 255 for x, m in zip(al.tobytes(), mask.tobytes())))
    return Image.merge('RGBA', (r, g, b, al))


def rock_silhouette(rnd, points=64):
    """Неровный контур камня.

    Идеальный круг читался «шариком», а не осколком породы: радиус гуляет
    низкочастотным шумом, поэтому силуэт остаётся узнаваемо округлым, но с
    гранями и сколами.
    """
    waves = [(rnd.uniform(0, 2 * math.pi), rnd.uniform(0.020, 0.055), k)
             for k in (3, 5, 7, 11)]
    pts = []
    for i in range(points):
        a = i * 2 * math.pi / points
        rr = R
        for phase, amp, k in waves:
            rr += R * amp * math.sin(a * k + phase)
        pts.append((C + math.cos(a) * rr, C + math.sin(a) * rr))
    return pts


def tapered_line(draw, pts, color, w_start, w_end):
    """Линия, сужающаяся к концу: трещина у сердцевины шире, чем у корки."""
    n = max(1, len(pts) - 1)
    for i in range(n):
        t = i / n
        w = max(1, int(round(w_start + (w_end - w_start) * t)))
        draw.line([pts[i], pts[i + 1]], fill=color, width=w)
        draw.ellipse([pts[i + 1][0] - w / 2, pts[i + 1][1] - w / 2,
                      pts[i + 1][0] + w / 2, pts[i + 1][1] + w / 2], fill=color)


def crack_path(rnd, angle, length, jitter):
    """Ломаная трещина от центра наружу — с ветвлением характера, не прямая."""
    pts = [(C, C)]
    a = angle
    r = R * 0.06
    while r < length:
        a += rnd.uniform(-jitter, jitter)
        r += length * rnd.uniform(0.10, 0.20)
        pts.append((C + math.cos(a) * r, C + math.sin(a) * r))
    return pts, a


def main() -> None:
    rnd = random.Random(20250802)
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))

    # 1. Наружное свечение — тепло вокруг камня.
    glow = radial(S, (C, C), R * 1.62, [
        (0.00, EMBER_RED, 0),
        (0.58, EMBER_RED, 0),
        (0.74, HOT_ORANGE, 120),
        (0.88, EMBER_RED, 58),
        (1.00, (120, 18, 8), 0),
    ])
    img.alpha_composite(glow.filter(ImageFilter.GaussianBlur(S * 0.022)))

    # 2. Тело камня: свет сверху-слева, тень справа-снизу.
    body = radial(S, (C - R * 0.22, C - R * 0.26), R * 1.62, [
        (0.00, ROCK_LIGHT, 255),
        (0.34, (52, 42, 45), 255),
        (0.70, ROCK_DARK, 255),
        (1.00, (10, 7, 9), 255),
    ])
    mask = Image.new('L', (S, S), 0)
    ImageDraw.Draw(mask).polygon(rock_silhouette(rnd), fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(S * 0.002))
    img.paste(body, (0, 0), mask)

    # 3. Раскалённые трещины. Каждая рисуется дважды: широкий размытый слой
    #    даёт свет, тонкий поверх — саму щель.
    cracks_glow = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    cracks_core = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    dg = ImageDraw.Draw(cracks_glow)
    dc = ImageDraw.Draw(cracks_core)
    for i in range(9):
        base = i * (2 * math.pi / 9) + rnd.uniform(-0.18, 0.18)
        pts, end_a = crack_path(rnd, base, R * rnd.uniform(0.72, 0.97), 0.55)
        tapered_line(dg, pts, (*HOT_ORANGE, 210), int(S * 0.038), int(S * 0.014))
        tapered_line(dc, pts, (*HOT_YELLOW, 255), int(S * 0.016), int(S * 0.004))
        # Ответвление у края — трещина не должна выглядеть нарисованной циркулем.
        if i % 2 == 0 and len(pts) > 3:
            start = pts[len(pts) // 2]
            a = end_a + rnd.choice((-1, 1)) * rnd.uniform(0.5, 0.9)
            br = [start]
            r = 0.0
            while r < R * 0.30:
                r += R * 0.09
                a += rnd.uniform(-0.3, 0.3)
                br.append((start[0] + math.cos(a) * r, start[1] + math.sin(a) * r))
            tapered_line(dg, br, (*HOT_ORANGE, 160), int(S * 0.022), int(S * 0.008))
            tapered_line(dc, br, (*HOT_YELLOW, 235), int(S * 0.009), int(S * 0.003))

    cracks_glow = cracks_glow.filter(ImageFilter.GaussianBlur(S * 0.014))
    img.alpha_composite(clip(cracks_glow, mask))
    img.alpha_composite(clip(cracks_core, mask))

    # 4. Сердцевина — белый жар, пробивающийся изнутри.
    core = radial(S, (C, C), R * 0.62, [
        (0.00, HOT_WHITE, 255),
        (0.28, HOT_YELLOW, 240),
        (0.58, HOT_ORANGE, 170),
        (1.00, EMBER_RED, 0),
    ])
    img.alpha_composite(clip(core.filter(ImageFilter.GaussianBlur(S * 0.010)), mask))

    # 5. Тёплая кромка снизу-справа: камень отражает собственный жар.
    rim = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    sil = rock_silhouette(random.Random(20250802))
    lower = [p for p in sil if p[1] > C - R * 0.20 and p[0] > C - R * 0.75]
    if len(lower) > 2:
        tapered_line(ImageDraw.Draw(rim), lower, (*HOT_ORANGE, 175), int(S * 0.014), int(S * 0.006))
    img.alpha_composite(clip(rim.filter(ImageFilter.GaussianBlur(S * 0.006)), mask))

    # 6. Холодный блик сверху-слева — иначе шар читается плоским.
    spec = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(spec).ellipse(
        [C - R * 0.62, C - R * 0.70, C - R * 0.16, C - R * 0.40], fill=(198, 190, 200, 44))
    img.alpha_composite(clip(spec.filter(ImageFilter.GaussianBlur(S * 0.020)), mask))

    # 7. Искры вокруг — иконка должна читаться как «горячее», а не «камень».
    sparks = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ds = ImageDraw.Draw(sparks)
    for _ in range(26):
        a = rnd.uniform(0, 2 * math.pi)
        rr = R * rnd.uniform(1.06, 1.58)
        x, y = C + math.cos(a) * rr, C + math.sin(a) * rr - R * 0.10
        sz = S * rnd.uniform(0.004, 0.011)
        col = HOT_YELLOW if rnd.random() < 0.6 else HOT_ORANGE
        ds.ellipse([x - sz, y - sz, x + sz, y + sz], fill=(*col, rnd.randint(120, 235)))
    img.alpha_composite(sparks.filter(ImageFilter.GaussianBlur(S * 0.004)))

    out = img.resize((SIZE, SIZE), Image.LANCZOS)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    out.save(OUT, 'WEBP', quality=92, method=6)
    print(f'{OUT.relative_to(ROOT)} — {OUT.stat().st_size} байт')


if __name__ == '__main__':
    main()
