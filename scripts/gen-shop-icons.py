#!/usr/bin/env python3
"""
Генерация иконок пакетов золотого магазина (2026-07).

Стиль — как у иконок материалов (frontend/public/images/materials/*.webp):
предмет тёмного фэнтези на прозрачном фоне, 256x256 WebP.

Генерирует N кандидатов через pollinations (flux) на чёрном фоне,
чистит фон (rembg), нормализует кадр и складывает в
outputs/regen-shop-icons/<id>_cand<n>.webp для ручного выбора.

Usage:
  python3 scripts/gen-shop-icons.py --only wood_pack --candidates 2
  python3 scripts/gen-shop-icons.py --candidates 2 --delay 3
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
OUT_DIR = ROOT / 'outputs' / 'regen-shop-icons'

ICON_SIZE = 256
FIGURE_FRAC = 0.9  # предмет занимает ~90% кадра

BASE_STYLE = (
    'Single fantasy RPG game item icon, dark medieval Slavic epic fantasy '
    'Age of Blood aesthetic, photorealistic hyper-detailed textures, '
    'cinematic rim light, ONE single centered object only, '
    'solid pure black background only, no scenery no floor, '
    'no text no letters no words no watermark no UI chrome, '
    'NOT cartoon NOT anime NOT flat vector'
)

JOBS = {
    'wood_pack': (
        'a sturdy burlap sack overflowing with chopped dark oak logs and timber '
        'planks, tied with rope, rough wood grain texture'
    ),
    'stone_pack': (
        'a sturdy burlap sack overflowing with rough grey granite stones and '
        'rubble blocks, dust and small rock chips'
    ),
    'iron_pack': (
        'a sturdy burlap sack overflowing with raw iron ore chunks, dark metal '
        'nuggets with rusty orange veins, dull metallic sheen'
    ),
    'resource_box': (
        'an ornate dark wooden strongbox chest with wrought iron bands and a '
        'brass lock, slightly open lid glowing with gold coins and supplies '
        'inside, aged medieval craftsmanship'
    ),
    'material_starter': (
        'an alchemist crafting kit: small leather pouch with glass vials of '
        'glowing green and violet essences, iron ore chunk and wooden planks '
        'tied together, arcane crafting materials set'
    ),
    'hero_shards': (
        'an ornate summoning card of dark leather and gold filigree with a '
        'glowing crimson blood gem in the center, gothic frame, faint red '
        'magical runes shimmering'
    ),
    'xp_boost': (
        'an ancient parchment scroll of knowledge unrolled with glowing golden '
        'runes and a radiant star of experience hovering above it, warm gold '
        'magical glow'
    ),
}


def generate_pollinations(prompt: str, seed: int) -> Image.Image:
    encoded = urllib.parse.quote(prompt[:3000], safe='')
    url = (
        f'https://image.pollinations.ai/prompt/{encoded}'
        f'?width=1024&height=1024&nologo=true&enhance=true&model=flux&seed={seed}'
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
    return Image.fromarray(arr, 'RGBA')


def normalize_frame(im: Image.Image) -> Image.Image:
    """Обрезка по альфе, предмет ~90% кадра, квадрат 256x256."""
    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    w, h = im.size
    if w <= 0 or h <= 0:
        return im
    target = int(ICON_SIZE * FIGURE_FRAC)
    scale = target / max(w, h)
    new_w, new_h = max(1, round(w * scale)), max(1, round(h * scale))
    im = im.resize((new_w, new_h), Image.Resampling.LANCZOS)
    canvas = Image.new('RGBA', (ICON_SIZE, ICON_SIZE), (0, 0, 0, 0))
    canvas.paste(im, ((ICON_SIZE - new_w) // 2, (ICON_SIZE - new_h) // 2), im)
    return canvas


def postprocess(raw: Image.Image) -> Image.Image:
    im = remove_background(raw.convert('RGBA'))
    im = clean_alpha(im)
    im = normalize_frame(im)
    im = im.filter(ImageFilter.UnsharpMask(radius=1.0, percent=60, threshold=3))
    return im


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--only', nargs='*', default=None)
    parser.add_argument('--candidates', type=int, default=2)
    parser.add_argument('--seed-base', type=int, default=7300)
    parser.add_argument('--delay', type=float, default=3.0)
    parser.add_argument('--retries', type=int, default=3)
    args = parser.parse_args()

    ids = args.only or list(JOBS.keys())
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    fails = 0
    for jid in ids:
        prompt = f'{BASE_STYLE}. Subject: {JOBS[jid]}.'
        for c in range(1, args.candidates + 1):
            seed = args.seed_base + c * 17
            out_path = OUT_DIR / f'{jid}_cand{c}.webp'
            if out_path.exists():
                print(f'[{jid}] кандидат {c} уже есть, пропуск', flush=True)
                continue
            print(f'[{jid}] кандидат {c}/{args.candidates} (seed={seed})…', flush=True)
            for attempt in range(1, args.retries + 1):
                try:
                    raw = generate_pollinations(prompt, seed)
                    img = postprocess(raw)
                    img.save(out_path, 'WEBP', quality=92, method=6)
                    a = np.array(img.getchannel('A'))
                    visible = (a > 0).sum()
                    print(f'  → {out_path.name} {img.size[0]}x{img.size[1]}, '
                          f'visible={visible / a.size:.2f}', flush=True)
                    break
                except Exception as exc:
                    wait = 15 * attempt
                    print(f'  попытка {attempt} FAILED: {exc}; пауза {wait}с',
                          file=sys.stderr, flush=True)
                    if attempt == args.retries:
                        fails += 1
                    else:
                        time.sleep(wait)
            time.sleep(args.delay)
    print(f'\nГотово, ошибок: {fails}')
    return 1 if fails else 0


if __name__ == '__main__':
    raise SystemExit(main())
