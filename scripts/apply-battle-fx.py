#!/usr/bin/env python3
"""
Установка выбранных кандидатов battle-fx в frontend/public/images/battle-fx/.

- proj-ice-bolt   → 96x96
- impact-ultimate → 192x192
- impact-slam     → 224x224
- ground-crack    → 256x96 (широкая полоса из квадратного кандидата)
- status-slow     → 96x96: иконка-кандидат (песочные часы) композитится в плашку
  в стиле status-stun/status-freeze (полупрозрачная заливка, цветная рамка).

Если рядом есть .png-двойник (proj-ice-bolt.png, status-slow.png) — обновляется и он.

Usage:
  python3 scripts/apply-battle-fx.py --ice 2 --ultimate 1 --slam 3 --crack 2 --slow 1
"""
from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
CAND_DIR = ROOT / 'outputs' / 'regen-battle-fx'
FX_DIR = ROOT / 'frontend' / 'public' / 'images' / 'battle-fx'

# цвет статуса slow из frontend/src/utils/battleEffects.js (STATUS_META.slow.color)
SLOW_COLOR = (126, 200, 232)


def load_cand(job: str, n: int) -> Image.Image:
    return Image.open(CAND_DIR / f'{job}_cand{n}.webp').convert('RGBA')


def save_fx(name: str, im: Image.Image, png_twin: bool = False) -> None:
    im.save(FX_DIR / f'{name}.webp', 'WEBP', quality=92, method=6)
    print(f'  {name}.webp {im.size[0]}x{im.size[1]}')
    png = FX_DIR / f'{name}.png'
    if png_twin and png.exists():
        im.save(png, 'PNG')
        print(f'  {name}.png (двойник)')


def fit_square(im: Image.Image, size: int, fill: float = 0.92) -> Image.Image:
    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    target = round(size * fill)
    scale = target / max(im.size)
    im = im.resize((max(1, round(im.size[0] * scale)), max(1, round(im.size[1] * scale))),
                   Image.Resampling.LANCZOS)
    canvas = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    canvas.paste(im, ((size - im.size[0]) // 2, (size - im.size[1]) // 2), im)
    return canvas


def fit_wide(im: Image.Image, w: int, h: int) -> Image.Image:
    """Квадратный кандидат → широкая полоса w×h. Полоса центрируется по самой
    тёмной видимой строке (трещина), а не по геометрическому центру."""
    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    scale = w / im.size[0]
    im = im.resize((w, max(1, round(im.size[1] * scale))), Image.Resampling.LANCZOS)
    canvas = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    if im.size[1] <= h:
        canvas.paste(im, (0, (h - im.size[1]) // 2), im)
    else:
        arr = np.array(im).astype(np.float32)
        alpha = arr[..., 3] / 255.0
        lum = arr[..., :3].mean(axis=2)
        # средняя темнота строки по видимым пикселям
        row_vis = alpha.sum(axis=1)
        row_dark = ((255.0 - lum) * alpha).sum(axis=1) / np.maximum(row_vis, 1)
        row_dark[row_vis < 8] = 0
        # сглаживание, чтобы не цепляться к одиночной линии
        kernel = np.ones(h // 2 + 1) / (h // 2 + 1)
        smooth = np.convolve(row_dark, kernel, mode='same')
        cy = int(np.argmax(smooth))
        top = int(np.clip(cy - h // 2, 0, im.size[1] - h))
        im = im.crop((0, top, w, top + h))
        canvas.paste(im, (0, 0), im)
    return canvas


def build_status_slow(icon: Image.Image) -> Image.Image:
    """Плашка 96×96 в стиле status-*: полупрозрачная заливка + рамка, иконка в центре."""
    size = 96
    plaque = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(plaque)
    inset, radius = 4, 18
    d.rounded_rectangle([inset, inset, size - inset - 1, size - inset - 1],
                        radius=radius,
                        fill=(*SLOW_COLOR, 70),
                        outline=(*SLOW_COLOR, 255),
                        width=5)
    # иконка ~58% плашки
    bbox = icon.getbbox()
    if bbox:
        icon = icon.crop(bbox)
    target = round(size * 0.58)
    scale = target / max(icon.size)
    icon = icon.resize((max(1, round(icon.size[0] * scale)), max(1, round(icon.size[1] * scale))),
                       Image.Resampling.LANCZOS)
    plaque.paste(icon, ((size - icon.size[0]) // 2, (size - icon.size[1]) // 2), icon)
    return plaque


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument('--ice', type=int)
    p.add_argument('--ultimate', type=int)
    p.add_argument('--slam', type=int)
    p.add_argument('--crack', type=int)
    p.add_argument('--crack-rotate', type=int, default=0,
                   help='поворот кандидата ground-crack (90 = трещина горизонтально)')
    p.add_argument('--slow', type=int)
    args = p.parse_args()

    if args.ice:
        save_fx('proj-ice-bolt', fit_square(load_cand('proj-ice-bolt', args.ice), 96), png_twin=True)
    if args.ultimate:
        save_fx('impact-ultimate', fit_square(load_cand('impact-ultimate', args.ultimate), 192))
    if args.slam:
        save_fx('impact-slam', fit_square(load_cand('impact-slam', args.slam), 224))
    if args.crack:
        crack = load_cand('ground-crack', args.crack)
        if args.crack_rotate == 90:
            crack = crack.transpose(Image.Transpose.ROTATE_90)
        elif args.crack_rotate == -90:
            crack = crack.transpose(Image.Transpose.ROTATE_270)
        save_fx('ground-crack', fit_wide(crack, 256, 96))
    if args.slow:
        save_fx('status-slow', build_status_slow(load_cand('status-slow-icon', args.slow)), png_twin=True)


if __name__ == '__main__':
    main()
