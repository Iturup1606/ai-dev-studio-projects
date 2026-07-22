#!/usr/bin/env python3
"""
PIL-фиксы дефектов battle-fx (аудит 2026-07), без перегенерации:

1. slash-arc      — убирает серую кляксу под дугой (оставляет только крупнейшую
                    связную компоненту альфы).
2. proj-axe,
   proj-hammer    — снаряд занимал 10-30% холста и был смещён: обрезка по альфе,
                    масштаб до ~70% холста, центрирование (пропорции сохранены).
3. patch-дубликаты — hue-shift, чтобы пары читались различно (форма сохраняется):
   shield-patch    → светло-золотистый (отличие от голубого ice-patch)
   wind-patch      → бирюзово-зелёный
   dark-patch      → почти чёрно-фиолетовый (отличие от фиолетового arcane-patch)
   holy-patch      → бело-золотой (отличие от жёлтого buff-patch)
   ultimate-patch  → красно-золотой, ярче (отличие от оранжевого fire-patch)

Usage: python3 scripts/fix-battle-fx-pil.py
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[1]
FX_DIR = ROOT / 'frontend' / 'public' / 'images' / 'battle-fx'


def load(name: str) -> Image.Image:
    return Image.open(FX_DIR / f'{name}.webp').convert('RGBA')


def save(name: str, im: Image.Image) -> None:
    im.save(FX_DIR / f'{name}.webp', 'WEBP', quality=92, method=6)
    print(f'  saved {name}.webp {im.size[0]}x{im.size[1]}')


def fix_slash_arc() -> None:
    """Оставляем только крупнейшую связную компоненту (дугу), клякса удаляется."""
    im = load('slash-arc')
    arr = np.array(im)
    alpha = arr[..., 3]
    mask = alpha > 8
    labels, n = ndimage.label(mask)
    if n > 1:
        sizes = ndimage.sum(mask, labels, range(1, n + 1))
        main_label = int(np.argmax(sizes)) + 1
        removed = int(mask.sum() - sizes[main_label - 1])
        alpha[(labels != main_label) & mask] = 0
        print(f'  slash-arc: компонент {n}, удалено пикселей {removed}')
    arr[..., 3] = alpha
    save('slash-arc', Image.fromarray(arr, 'RGBA'))


def fix_projectile(name: str, frac: float = 0.7) -> None:
    """Обрезка по альфе, масштаб до frac холста, центрирование."""
    im = load(name)
    bbox = im.getbbox()
    if not bbox:
        print(f'  {name}: пустая альфа, пропуск')
        return
    crop = im.crop(bbox)
    w, h = im.size
    target = round(min(w, h) * frac)
    scale = target / max(crop.size)
    new_size = (max(1, round(crop.size[0] * scale)), max(1, round(crop.size[1] * scale)))
    crop = crop.resize(new_size, Image.Resampling.LANCZOS)
    canvas = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    canvas.paste(crop, ((w - new_size[0]) // 2, (h - new_size[1]) // 2), crop)
    save(name, canvas)


def _mean_hue_deg(im: Image.Image) -> float:
    """Круговое среднее оттенка, взвешенное по насыщенности и альфе."""
    hsv = np.array(im.convert('HSV')).astype(np.float32)
    h = hsv[..., 0] * (360.0 / 255.0)
    w = (hsv[..., 1] / 255.0) * (np.array(im.getchannel('A')).astype(np.float32) / 255.0)
    rad = np.deg2rad(h)
    return float(np.rad2deg(np.arctan2((w * np.sin(rad)).sum(), (w * np.cos(rad)).sum())) % 360)


def hue_to(name: str, target_deg: float, s_mul: float = 1.0, v_mul: float = 1.0) -> None:
    """Перевод среднего оттенка в target_deg (абсолютная цель, идемпотентно по hue)."""
    im = load(name)
    cur = _mean_hue_deg(im)
    dh = (target_deg - cur + 180) % 360 - 180
    hsv = np.array(im.convert('HSV')).astype(np.float32)
    hsv[..., 0] = (hsv[..., 0] + dh * (255.0 / 360.0)) % 256.0
    hsv[..., 1] = np.clip(hsv[..., 1] * s_mul, 0, 255)
    hsv[..., 2] = np.clip(hsv[..., 2] * v_mul, 0, 255)
    out = Image.fromarray(hsv.astype(np.uint8), 'HSV').convert('RGBA')
    out.putalpha(im.getchannel('A'))
    print(f'  {name}: hue {cur:.0f}° → {target_deg}°')
    save(name, out)


def main() -> None:
    print('== slash-arc ==')
    fix_slash_arc()

    print('== proj-axe / proj-hammer ==')
    fix_projectile('proj-axe')
    fix_projectile('proj-hammer')

    print('== patch hue-shift ==')
    # ice ~ голубой (201°), arcane ~ фиолет (263°), buff ~ жёлтый (46°), fire ~ оранж (33°)
    hue_to('shield-patch', 45, s_mul=0.95)              # → светло-золотистый
    hue_to('wind-patch', 160, s_mul=0.9)                # → бирюзово-зелёный
    hue_to('dark-patch', 270, s_mul=1.1, v_mul=0.45)    # → почти чёрно-фиолетовый
    hue_to('holy-patch', 40, s_mul=0.45, v_mul=1.1)     # → бело-золотой
    hue_to('ultimate-patch', 6, s_mul=1.2, v_mul=1.12)  # → красно-золотой ярче


if __name__ == '__main__':
    main()
