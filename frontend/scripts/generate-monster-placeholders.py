#!/usr/bin/env python3
"""Minimal PvE monster stance placeholders (replace with real art later)."""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public/images/monsters/battle-stance'
BOSS_SRC = ROOT / 'src/assets/monsters/battle-stance'
BOSS_OUT = ROOT / 'public/images/monsters/battle-stance'

MONSTERS = {
    'goblin': {'body': '#3d6b32', 'accent': '#8bc34a', 'hump': 0.42},
    'wolf': {'body': '#4a4a52', 'accent': '#9aa3ad', 'hump': 0.48},
    'skeleton': {'body': '#d8d0c0', 'accent': '#f0ebe0', 'hump': 0.5},
    'slime': {'body': '#38a878', 'accent': '#6fcf97', 'hump': 0.35},
    'spider': {'body': '#2a1a28', 'accent': '#8b1a1a', 'hump': 0.38},
}


def draw_monster(spec: dict) -> Image.Image:
    w, h = 320, 420
    im = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    body = spec['body']
    accent = spec['accent']
    cy = int(h * spec['hump'])
    d.ellipse((48, cy - 40, w - 48, h - 28), fill=body)
    d.ellipse((88, cy - 120, w - 88, cy + 20), fill=body)
    d.ellipse((108, cy - 150, w - 108, cy - 40), fill=accent)
    d.ellipse((w // 2 - 18, cy - 138, w // 2 + 18, cy - 102), fill='#101010')
    d.ellipse((w // 2 - 52, cy - 128, w // 2 - 20, cy - 96), fill='#101010')
    d.ellipse((w // 2 + 20, cy - 128, w // 2 + 52, cy - 96), fill='#101010')
    d.rectangle((w // 2 - 8, cy - 70, w // 2 + 8, cy - 48), fill='#201810')
    return im


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for name, spec in MONSTERS.items():
        path = OUT / f'{name}.png'
        draw_monster(spec).save(path, 'PNG', optimize=True)
        print(f'  placeholder {path.name}')

    BOSS_OUT.mkdir(parents=True, exist_ok=True)
    if BOSS_SRC.exists():
        for src in BOSS_SRC.glob('*.png'):
            dst = BOSS_OUT / src.name
            if not dst.exists() or dst.stat().st_mtime < src.stat().st_mtime:
                dst.write_bytes(src.read_bytes())
                print(f'  boss stance {dst.name}')


if __name__ == '__main__':
    main()
