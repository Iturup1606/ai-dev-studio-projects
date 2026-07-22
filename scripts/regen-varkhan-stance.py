#!/usr/bin/env python3
"""
Разовая генерация боевой стойки босса гильдии Вархана (alliance boss).

Пайплайн как у scripts/regen-battle-stances.py: pollinations (flux) →
rembg → чистка альфы → нормализация кадра (~512px, фигура 92% высоты,
низ у нижнего края). Кандидаты складываются в outputs/regen-varkhan/.

Usage:
  python3 scripts/regen-varkhan-stance.py --candidates 4
"""
from __future__ import annotations

import argparse
import sys
import time
import urllib.parse
import urllib.request
from io import BytesIO
from pathlib import Path

os_env = __import__('os')
os_env.environ.setdefault('NUMBA_DISABLE_JIT', '1')
os_env.environ.setdefault('ORT_DISABLE_COREML', '1')

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / 'outputs' / 'regen-varkhan'

CANVAS_MAX = 512
FIGURE_FRAC = 0.92

STYLE_BOSS = (
    '3D rendered epic dark fantasy RPG boss, Unreal Engine 5 CGI, photorealistic PBR, '
    'cinematic rim light, ONE single character only, full body visible head to feet, '
    'centered, solid pure black background only, no scenery no floor no text no watermark'
)

# Вархан — по карточке frontend/public/images/alliance/boss/varkhan-battle.webp:
# демонический владыка в чёрно-багровой шипастой броне, рогатый шлем-корона,
# огромный зазубренный тесак, рваный багровый плащ, цепи с черепами.
SUBJECT = (
    'Varkhan, demonic overlord boss in ornate black and crimson spiked plate armor, '
    'crown-like horned helmet with curved horns and glowing red-orange eyes, '
    'massive jagged cleaver greatsword planted at his side, tattered crimson cape, '
    'heavy chains with skull trophies on his belt, lava cracks glowing red in armor, '
    'menacing battle stance, facing LEFT toward the enemy'
)


def generate_pollinations(prompt: str, seed: int) -> Image.Image:
    encoded = urllib.parse.quote(prompt[:3000], safe='')
    url = (
        f'https://image.pollinations.ai/prompt/{encoded}'
        f'?width=768&height=1024&nologo=true&enhance=true&model=flux&seed={seed}'
    )
    req = urllib.request.Request(url, headers={'User-Agent': 'AgeOfBlood/1.0'})
    with urllib.request.urlopen(req, timeout=240) as resp:
        return Image.open(BytesIO(resp.read()))


_rembg_session = None


def remove_background(im: Image.Image) -> Image.Image:
    global _rembg_session
    try:
        from rembg import new_session, remove
        if _rembg_session is None:
            _rembg_session = new_session('u2net')
        out = remove(im, session=_rembg_session, post_process_mask=False)
        if isinstance(out, bytes):
            out = Image.open(BytesIO(out))
        return out.convert('RGBA')
    except Exception as exc:
        print(f'    rembg failed ({exc}), black-key fallback', file=sys.stderr)
        arr = np.array(im.convert('RGBA'))
        dark = (arr[..., 0] <= 42) & (arr[..., 1] <= 42) & (arr[..., 2] <= 42)
        arr[..., 3] = np.where(dark, 0, arr[..., 3])
        return Image.fromarray(arr, 'RGBA')


def clean_alpha(im: Image.Image) -> Image.Image:
    """Убирает шум альфы: мелкие оторванные куски и полупрозрачный мусор."""
    arr = np.array(im)
    alpha = arr[..., 3]
    alpha[alpha < 32] = 0
    mask = alpha > 0
    if not mask.any():
        return im
    labels, n = ndimage.label(mask)
    if n > 1:
        sizes = ndimage.sum(mask, labels, range(1, n + 1))
        main = sizes.max()
        keep = {i + 1 for i, s in enumerate(sizes) if s >= main * 0.015}
        drop = ~np.isin(labels, list(keep))
        alpha[drop & mask] = 0
    arr[..., 3] = alpha
    im = Image.fromarray(arr, 'RGBA')
    a = np.array(im.getchannel('A')).astype(np.float32)
    visible = a > 0
    if visible.any():
        semi = ((a > 8) & (a < 240)).sum() / visible.sum()
        if semi > 0.05:
            a = np.clip((a - 110.0) * (255.0 / 70.0), 0, 255)
            a[a < 40] = 0
            im.putalpha(Image.fromarray(a.astype(np.uint8), 'L'))
    return im


def normalize_frame(im: Image.Image) -> Image.Image:
    """Обрезка по альфе, масштаб: фигура 92% высоты, низ у нижнего края."""
    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    w, h = im.size
    if h <= 0:
        return im
    target_h = int(CANVAS_MAX * FIGURE_FRAC)
    scale = target_h / h
    new_w, new_h = max(1, round(w * scale)), target_h
    if new_w > CANVAS_MAX:
        scale = CANVAS_MAX / new_w
        new_w = CANVAS_MAX
        new_h = max(1, round(new_h * scale))
    im = im.resize((new_w, new_h), Image.Resampling.LANCZOS)
    canvas_h = round(new_h / FIGURE_FRAC)
    canvas = Image.new('RGBA', (new_w, canvas_h), (0, 0, 0, 0))
    canvas.paste(im, (0, canvas_h - new_h), im)
    return canvas


def postprocess(raw: Image.Image) -> Image.Image:
    im = remove_background(raw.convert('RGBA'))
    im = clean_alpha(im)
    im = normalize_frame(im)
    im = im.filter(ImageFilter.UnsharpMask(radius=1.0, percent=60, threshold=3))
    return im


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--candidates', type=int, default=4)
    parser.add_argument('--seed-base', type=int, default=7000)
    parser.add_argument('--delay', type=float, default=3.0)
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    prompt = f'{STYLE_BOSS}. {SUBJECT}. Photorealistic NOT cartoon NOT anime NOT flat vector.'

    fails = 0
    for c in range(1, args.candidates + 1):
        seed = args.seed_base + c * 17
        out_path = OUT_DIR / f'varkhan_cand{c}.webp'
        print(f'[varkhan] кандидат {c}/{args.candidates} (seed={seed})…', flush=True)
        try:
            raw = generate_pollinations(prompt, seed)
            raw.convert('RGB').save(OUT_DIR / f'varkhan_cand{c}_raw.jpg', quality=88)
            img = postprocess(raw)
            img.save(out_path, 'WEBP', quality=92, method=6)
            a = np.array(img.getchannel('A'))
            visible = (a > 0).sum()
            semi = ((a > 8) & (a < 240)).sum() / max(visible, 1)
            print(f'  → {out_path.name} {img.size[0]}x{img.size[1]}, semi={semi:.3f}', flush=True)
        except Exception as exc:
            print(f'  FAILED: {exc}', file=sys.stderr)
            fails += 1
        time.sleep(args.delay)
    print(f'\nГотово, ошибок: {fails}')
    return 1 if fails else 0


if __name__ == '__main__':
    raise SystemExit(main())
