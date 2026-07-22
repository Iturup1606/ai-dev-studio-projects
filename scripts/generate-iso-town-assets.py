#!/usr/bin/env python3
"""Generate isometric town assets for the home hub (Age of Blood 1.4).

Mode A (chosen): painted terrain background + separate building sprites.
- Terrain: one isometric dark-gothic terrain (paths, forest, river, walls,
  empty fenced plots, NO buildings) → frontend/public/images/town/town-bg.webp
- Buildings: 10 sprites in the user's reference style on plain white bg,
  rembg → trim → WebP → frontend/public/images/town/bld-<id>.webp

Usage:
  python3 scripts/generate-iso-town-assets.py terrain [--tries 2]
  python3 scripts/generate-iso-town-assets.py buildings [--tries 1] [--only castle,forge]
  python3 scripts/generate-iso-town-assets.py compress
"""
from __future__ import annotations

import argparse
import urllib.parse
import urllib.request
from io import BytesIO
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
RAW_OUT = ROOT / 'outputs' / 'iso-town'
FINAL_OUT = ROOT / 'frontend' / 'public' / 'images' / 'town'

STYLE = (
    "isometric view, dark fantasy medieval gothic style, highly detailed "
    "hand-painted game art, moody dusk atmosphere, warm glowing windows and "
    "lanterns, dark blue slate roofs, stone and timber, deep greens and cold "
    "blues, 45-degree isometric perspective, strategy city-builder game asset"
)

TERRAIN_PROMPT = (
    STYLE + ". Empty gothic castle-town terrain seen from above, NO buildings: "
    "old cobblestone plazas and winding dirt paths, grassy terraces, "
    "a small river with a stone bridge in one corner, dark pine forest around "
    "the edges, ruined stone wall fragments, three empty fenced grassy plots "
    "with bare prepared ground for future construction, scattered torches "
    "with warm light, atmospheric fog"
)

# id → (prompt-описание, RU-имя для логов)
BUILDINGS = {
    'castle':    "large dark gothic castle with tall spires and banners, fortified walls",
    'institute': "small gothic library academy institute, tall arched windows with magical blue glow, scrolls",
    'altar':     "gothic chapel altar with a large purple glowing rose window, summoning candles",
    'forge':     "medieval blacksmith forge, glowing furnace, anvil, chimney with smoke, weapon racks",
    'shop':      "medieval merchant shop building with a red awning and crates of goods",
    'market':    "medieval market square with wooden stalls, colorful awnings, lanterns, crates",
    'sawmill':   "wooden sawmill with a water wheel, log piles and cut timber, mossy roof",
    'iron_mine': "iron mine entrance in dark jagged rocks, wooden support beams, rails with a minecart, lanterns",
    'quarry':    "stone quarry pit with wooden scaffolding, crane and cut stone blocks",
    'gold_mine': "gold mine with a wooden headframe, winch, gold ore veins sparkling in rocks",
}


def generate_pollinations(prompt: str, *, width: int, height: int, seed: int) -> Image.Image:
    encoded = urllib.parse.quote(prompt[:3000], safe='')
    url = (
        f'https://image.pollinations.ai/prompt/{encoded}'
        f'?width={width}&height={height}&nologo=true&enhance=true&model=flux&seed={seed}'
    )
    req = urllib.request.Request(url, headers={'User-Agent': 'AgeOfBlood/1.0'})
    with urllib.request.urlopen(req, timeout=300) as resp:
        return Image.open(BytesIO(resp.read()))


def gen_terrain(tries: int, seed: int) -> None:
    RAW_OUT.mkdir(parents=True, exist_ok=True)
    for i in range(tries):
        s = seed + i
        print(f'[terrain] try {i + 1}/{tries} seed={s}', flush=True)
        img = generate_pollinations(TERRAIN_PROMPT, width=1536, height=1024, seed=s)
        out = RAW_OUT / f'terrain-seed{s}.png'
        img.save(out)
        print(f'[terrain] saved {out}', flush=True)


def remove_bg(img: Image.Image) -> Image.Image:
    from rembg import new_session, remove
    session = new_session('u2net')
    return remove(img.convert('RGBA'), session=session)


def trim_alpha(img: Image.Image, pad: int = 6) -> Image.Image:
    bbox = img.getchannel('A').getbbox()
    if not bbox:
        return img
    l, t, r, b = bbox
    l = max(0, l - pad)
    t = max(0, t - pad)
    r = min(img.width, r + pad)
    b = min(img.height, b + pad)
    return img.crop((l, t, r, b))


def gen_buildings(tries: int, seed: int, only: list[str] | None) -> None:
    RAW_OUT.mkdir(parents=True, exist_ok=True)
    ids = only or list(BUILDINGS.keys())
    for bid in ids:
        desc = BUILDINGS[bid]
        for i in range(tries):
            s = seed + i
            print(f'[bld {bid}] try {i + 1}/{tries} seed={s}', flush=True)
            prompt = f'{STYLE}. Single building asset: {desc}. Isolated on a plain pure white background, no ground plane, no text'
            img = generate_pollinations(prompt, width=768, height=768, seed=s)
            raw = RAW_OUT / f'bld-{bid}-seed{s}-raw.png'
            img.save(raw)
            cut = trim_alpha(remove_bg(img))
            out = RAW_OUT / f'bld-{bid}-seed{s}.png'
            cut.save(out)
            print(f'[bld {bid}] saved {out} ({cut.size[0]}x{cut.size[1]})', flush=True)


def compress(final_width_bg: int = 1600, final_width_bld: int = 512, quality: int = 82) -> None:
    """Сжимает выбранные PNG в WebP рядом с игрой (вручную отобранные файлы)."""
    FINAL_OUT.mkdir(parents=True, exist_ok=True)
    for png in sorted(RAW_OUT.glob('*.webp-pick.png')):
        img = Image.open(png)
        is_bg = png.name.startswith('terrain')
        w = final_width_bg if is_bg else final_width_bld
        if img.width > w:
            img = img.resize((w, round(img.height * w / img.width)), Image.LANCZOS)
        name = 'town-bg.webp' if is_bg else png.name.replace('.webp-pick.png', '.webp')
        out = FINAL_OUT / name
        img.save(out, 'WEBP', quality=quality, method=6)
        print(f'[compress] {out.name}: {img.size[0]}x{img.size[1]}, {out.stat().st_size // 1024} KB', flush=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('mode', choices=('terrain', 'buildings', 'compress'))
    ap.add_argument('--tries', type=int, default=1)
    ap.add_argument('--seed', type=int, default=1404)
    ap.add_argument('--only', type=str, default='')
    args = ap.parse_args()

    if args.mode == 'terrain':
        gen_terrain(args.tries, args.seed)
    elif args.mode == 'buildings':
        only = [x for x in args.only.split(',') if x] or None
        gen_buildings(args.tries, args.seed, only)
    else:
        compress()


if __name__ == '__main__':
    main()
