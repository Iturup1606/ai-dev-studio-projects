#!/usr/bin/env python3
"""Generate the isometric town map for the home hub (Age of Blood 1.4).

Uses the free pollinations.ai flux endpoint (same as generate-heroes-2d-ai.py).
Output: outputs/iso-town/town-map-vN.png — reviewed by hand, then compressed
to frontend/public/images/town/ as WebP.

Usage:
  python3 scripts/generate-iso-town.py [--tries 3] [--out outputs/iso-town]
"""
from __future__ import annotations

import argparse
import urllib.parse
import urllib.request
from io import BytesIO
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]

# Единый стиль — по референсам пользователя: тёмная готика, изометрия,
# тёплые огни окон, ночь, детализированная pixel-art-like живопись.
STYLE = (
    "isometric view, dark fantasy medieval gothic town at dusk, highly detailed "
    "hand-painted game art, moody atmosphere, warm glowing windows and torches, "
    "dark blue slate roofs, stone walls, deep greens and cold blues, "
    "top-down 45-degree isometric perspective, strategy game city builder map, "
    "no text, no watermark, no UI"
)

TOWN_PROMPT = (
    STYLE + ". A walled gothic castle town seen from above, one coherent map: "
    "large dark gothic castle with spires on the upper left, "
    "small gothic library institute with glowing blue windows, "
    "summoning altar chapel with purple rose window, "
    "blacksmith forge with glowing furnace and anvil, "
    "merchant shop building with red awning, "
    "market square with stalls and warm lanterns, "
    "wooden sawmill with water wheel and log piles at the edge of a forest, "
    "iron mine entrance in dark rocks with rails and a minecart, "
    "stone quarry pit with scaffolding, "
    "gold mine with wooden headframe and gold ore, "
    "cobblestone paths connecting everything, "
    "two empty fenced grassy plots with bare ground for future buildings, "
    "dense dark pine forest surrounding the walls"
)


def generate_pollinations(prompt: str, *, width: int, height: int, seed: int) -> Image.Image:
    encoded = urllib.parse.quote(prompt[:3000], safe='')
    url = (
        f'https://image.pollinations.ai/prompt/{encoded}'
        f'?width={width}&height={height}&nologo=true&enhance=true&model=flux&seed={seed}'
    )
    req = urllib.request.Request(url, headers={'User-Agent': 'AgeOfBlood/1.0'})
    with urllib.request.urlopen(req, timeout=300) as resp:
        return Image.open(BytesIO(resp.read()))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('--tries', type=int, default=2)
    ap.add_argument('--width', type=int, default=1536)
    ap.add_argument('--height', type=int, default=1024)
    ap.add_argument('--seed', type=int, default=1404)
    ap.add_argument('--out', type=Path, default=ROOT / 'outputs' / 'iso-town')
    args = ap.parse_args()

    args.out.mkdir(parents=True, exist_ok=True)
    for i in range(args.tries):
        seed = args.seed + i
        print(f'[iso-town] try {i + 1}/{args.tries} seed={seed} ...', flush=True)
        img = generate_pollinations(TOWN_PROMPT, width=args.width, height=args.height, seed=seed)
        out = args.out / f'town-map-seed{seed}.png'
        img.save(out)
        print(f'[iso-town] saved {out} ({img.size[0]}x{img.size[1]})', flush=True)


if __name__ == '__main__':
    main()
