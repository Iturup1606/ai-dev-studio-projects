#!/usr/bin/env python3
"""
Генерация dedicated-иконок для 12 навыков трёх героев
(frostmark_deadeye, rimehoof_vanguard, stormwrath_dreadknight).

Копия подхода scripts/regen-skill-icons.py (pollinations flux, без rembg):
кандидаты 1024x1024 → 256x256 → outputs/regen-skill-icons-heroes/<slug>_cand<n>.webp.

Usage:
  python3 scripts/regen-skill-icons-heroes.py --only rime-arrow --candidates 1
  python3 scripts/regen-skill-icons-heroes.py --candidates 3 --delay 3
"""
from __future__ import annotations

import argparse
import sys
import time
import urllib.parse
import urllib.request
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / 'outputs' / 'regen-skill-icons-heroes'

ICON_SIZE = 256

BASE_STYLE = (
    'Photorealistic square fantasy game skill ability icon, cinematic lighting, '
    'dramatic rim light and volumetric glow, shallow depth of field, '
    'dark medieval Slavic epic fantasy Age of Blood aesthetic, '
    'centered single symbolic subject, hyper-detailed textures, '
    'NOT cartoon NOT flat vector NOT anime NOT procedural, '
    'strong silhouette readable at 48px, crisp at 256px, '
    'dark vignette background, subtle ornate frame hints, '
    'no text no letters no words no watermark no UI chrome. '
    'Icon depicts the ability visually, not a character portrait.'
)

# subject + accent для каждой новой иконки
JOBS = {
    # frostmark_deadeye (epic, Ice/лучник)
    'rime-arrow': (
        'a single masterwork longbow arrow completely covered in white frost and jagged '
        'ice crystals, rime-encrusted steel arrowhead, cold mist trailing from the shaft, '
        'diagonal composition, glacial blue and pale frost-white accent glow'
    ),
    'piercing-volley': (
        'a volley of several armor-piercing bodkin arrows in flight punching through a '
        'splintering wooden shield, sharp steel arrowheads, dynamic diagonal flight '
        'trails, cold steel-blue and silver accent light'
    ),
    'hunters-mark': (
        'a glowing predatory hunter mark: crossed reticle sight ring over a crimson '
        'diamond sigil burned into dark wood, faint blood-red targeting rune glow, '
        'crimson and ember orange accent'
    ),
    'glacial-snipe': (
        'a long crystalline ice arrow nocked on a drawn bowstring at full draw, '
        'frozen sharpshooter killing shot, glacial blue light flaring along the arrow, '
        'deep glacial blue and white accent glow'
    ),
    # rimehoof_vanguard (epic, Ice/всадник на баране)
    'frost-charge': (
        'an armored rider on a massive horned war ram charging forward through deep '
        'snow, lowered lance, frozen breath and shattered ice shards flying, '
        'glacial blue and pale white accent glow'
    ),
    'icebreaker-rush': (
        'a powerful horned ram smashing headfirst through a thick wall of solid ice '
        'like an icebreaker prow, exploding ice shards and rolling frost wave, '
        'glacial blue and white accent'
    ),
    'winter-reins': (
        'ornate leather war reins and bridle of a mount, frost-covered metal rings and '
        'ice charms hanging from the straps, snowflakes on frozen leather, '
        'icy blue and silver accent glow'
    ),
    'avalanche-gallop': (
        'a galloping horned war ram with rider racing ahead of a roaring avalanche, '
        'huge cascading wall of snow crashing down behind the charge, '
        'white and glacial blue accent'
    ),
    # stormwrath_dreadknight (legendary, Storm/рыцарь на теневом коне)
    'thunderlance': (
        'a long knightly lance crackling with violent purple-gold lightning, storm '
        'energy wreathing the sharpened tip and running along the shaft, diagonal '
        'composition, electric violet and gold accent'
    ),
    'storm-trample': (
        'a massive armored warhorse hoof stomping down, lightning exploding outward '
        'from the impact crater, trampling storm shockwave, dark ground cracking, '
        'electric violet and white accent'
    ),
    'dread-oath': (
        'a dark knight gauntlet pressed upon a burning black oath sigil carved in '
        'obsidian, grim vow seal with shadow flames and drifting ash, '
        'dark violet and blood crimson accent glow'
    ),
    'wrath-of-the-tempest': (
        'a furious tempest vortex crowned with striking lightning bolts, raging '
        'hurricane of wrath over a dark battlefield, violent rotating storm clouds, '
        'electric violet and radiant white accent'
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


def postprocess(raw: Image.Image) -> Image.Image:
    im = raw.convert('RGB')
    w, h = im.size
    if w != h:
        side = min(w, h)
        im = im.crop(((w - side) // 2, (h - side) // 2, (w + side) // 2, (h + side) // 2))
    im = im.resize((ICON_SIZE, ICON_SIZE), Image.Resampling.LANCZOS)
    im = im.filter(ImageFilter.UnsharpMask(radius=1.0, percent=60, threshold=3))
    return im


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--only', nargs='*', default=None)
    parser.add_argument('--candidates', type=int, default=3)
    parser.add_argument('--seed-base', type=int, default=9100)
    parser.add_argument('--delay', type=float, default=3.0)
    parser.add_argument('--retries', type=int, default=3)
    args = parser.parse_args()

    ids = args.only or list(JOBS.keys())
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    fails = 0
    for jid in ids:
        prompt = f'{BASE_STYLE} Subject: {JOBS[jid]}.'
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
                    print(f'  → {out_path.name} {img.size[0]}x{img.size[1]}', flush=True)
                    break
                except Exception as exc:
                    wait = 15 * attempt
                    print(f'  попытка {attempt} FAILED: {exc}; пауза {wait}с', file=sys.stderr, flush=True)
                    if attempt == args.retries:
                        fails += 1
                    else:
                        time.sleep(wait)
            time.sleep(args.delay)
    print(f'\nГотово, ошибок: {fails}')
    return 1 if fails else 0


if __name__ == '__main__':
    raise SystemExit(main())
