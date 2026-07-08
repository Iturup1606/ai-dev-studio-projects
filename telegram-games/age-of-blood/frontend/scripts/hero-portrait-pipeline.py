#!/usr/bin/env python3
"""Remove background and normalize hero battle portraits to transparent PNG."""
from __future__ import annotations

import sys
from io import BytesIO
from pathlib import Path

from PIL import Image
from rembg import remove

ROOT = Path(__file__).resolve().parents[1]
BATTLE = ROOT / 'public/images/heroes/battle'
HEROES = ROOT / 'public/images/heroes'
TARGET_H = 1024


def trim_alpha(im: Image.Image) -> Image.Image:
    if im.mode != 'RGBA':
        im = im.convert('RGBA')
    bbox = im.getbbox()
    if not bbox:
        return im
    return im.crop(bbox)


def normalize(src: Path, battle_dst: Path, portrait_dst: Path) -> None:
    raw = remove(src.read_bytes())
    im = Image.open(BytesIO(raw)).convert('RGBA')
    im = trim_alpha(im)
    w, h = im.size
    if h != TARGET_H:
        scale = TARGET_H / h
        im = im.resize((max(1, int(w * scale)), TARGET_H), Image.Resampling.LANCZOS)
    battle_dst.parent.mkdir(parents=True, exist_ok=True)
    portrait_dst.parent.mkdir(parents=True, exist_ok=True)
    im.save(battle_dst, format='PNG', optimize=True)
    # Codex/UI portraits: keep source art when available (do not overwrite with battle cutout).
    if not portrait_dst.exists():
        src.convert('RGBA').save(portrait_dst, format='PNG', optimize=True)
    print(f'OK {battle_dst.name} -> battle {im.size[0]}x{im.size[1]} RGBA')


def main(argv: list[str]) -> int:
    if len(argv) < 2:
        print('Usage: hero-portrait-pipeline.py <src.png> [templateId]')
        print('   or: hero-portrait-pipeline.py --batch <incoming_dir>')
        return 1

    if argv[1] == '--batch':
        incoming = Path(argv[2]) if len(argv) > 2 else Path('incoming')
        for src in sorted(incoming.glob('*.png')):
            tid = src.stem
            normalize(src, BATTLE / f'{tid}.png', HEROES / f'{tid}.png')
        return 0

    src = Path(argv[1])
    tid = argv[2] if len(argv) > 2 else src.stem
    normalize(src, BATTLE / f'{tid}.png', HEROES / f'{tid}.png')
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv))
