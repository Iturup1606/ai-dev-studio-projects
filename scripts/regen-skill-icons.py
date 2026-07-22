#!/usr/bin/env python3
"""
Разовая перегенерация дефектных иконок навыков (аудит 2026-07).

Использует тот же подход, что scripts/regen-battle-stances.py
(pollinations flux), но без rembg: иконки навыков — непрозрачные
квадратные 256x256 с тёмной виньеткой и намёком на рамку.

Генерирует N кандидатов 1024x1024, уменьшает до 256x256 и складывает в
outputs/regen-skill-icons/<slug>_cand<n>.webp для ручного выбора.

Usage:
  python3 scripts/regen-skill-icons.py --only sglaz --candidates 1
  python3 scripts/regen-skill-icons.py --candidates 3 --delay 3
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
OUT_DIR = ROOT / 'outputs' / 'regen-skill-icons'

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

# subject + accent для каждой перегенерируемой иконки
JOBS = {
    'otkrovenie-mudrosti': (
        'an ancient open grimoire levitating above a stone pedestal, pages glowing with '
        'radiant light of knowledge, luminous runes and streams of sacred light rising '
        'from the open book, revelation of wisdom, '
        'arcane violet and mystic teal accent glow'
    ),
    'sglaz': (
        'one ominous dark evil eye, cursed eyeball with a slit reptilian pupil, '
        'swirling curse mist and dark occult energy around it, malevolent jinx, '
        'toxic green and venom purple accent glow'
    ),
    'kazn': (
        'heavy executioner double-bladed axe raised above a worn wooden chopping block, '
        'grim symbol of execution and finishing blow, cold brutal steel, dark ominous mood, '
        'subtle forest green rim light accent'
    ),
    'granitnaya-kozha': (
        'a powerful bare arm and clenched fist covered in cracked grey granite stone skin, '
        'rough grey rock texture over living muscle, small stone fragments and dust, '
        'petrified granite epidermis, NOT a shield, '
        'faint electric violet rim light accent, NO lightning bolts'
    ),
    'duh-pustoshi': (
        'ghostly translucent wraith figure emerging from a swirling desert sandstorm, '
        'tattered spectral robes, hollow glowing eyes, spirit of the wasteland, '
        'desert tan and sun-bleached ochre palette'
    ),
    'plamennyy-kope': (
        'a long spear pike with a blazing flaming spearhead, roaring fire wreathing the '
        'metal tip and trailing along the wooden shaft, diagonal dynamic composition, '
        'clearly a SPEAR not a sword, crimson and orange fire glow'
    ),
    'sokolinyy-vzor': (
        'piercing close-up eye of a hunting falcon, sharp predatory raptor gaze with '
        'detailed feathers around the eye, keen marksman focus, '
        'pale sky blue and wind white accent light'
    ),
    'svet-istseleniya': (
        'cascading rays of warm golden healing light descending from above onto a glowing '
        'sacred healing rune symbol, gentle restorative radiance, soft sparkles of life '
        'rising, NO shield NO weapon, radiant gold and holy white with soft green glow'
    ),
    'bozhestvennyy-gnev': (
        'divine wrath from the heavens: a massive pillar of heavenly fire and lightning '
        'striking DOWN from dark storm clouds onto the ground, descending blast of sacred '
        'punishment, impact shockwave, NO sword as central subject, '
        'crimson and orange fire glow with radiant white light'
    ),
    'klinok-solntsa': (
        'a radiant longsword held upright in front of a huge blazing sun disk, the blade '
        'silhouetted against a giant solar disc with glowing corona and sun rays, '
        'radiant gold and holy white'
    ),
    'raskalennyy-oplot': (
        'a massive fortress bulwark wall of red-hot glowing stone, castle ramparts with '
        'molten cracks between heated blocks, blazing stronghold wall, heat distortion '
        'and ember sparks, clearly a WALL not a shield, crimson and orange fire glow'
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
    # квадрат: центр-кроп если вдруг не квадрат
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
    parser.add_argument('--seed-base', type=int, default=4200)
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
