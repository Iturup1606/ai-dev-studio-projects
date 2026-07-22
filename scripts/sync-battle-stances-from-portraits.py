#!/usr/bin/env python3
"""Generate missing battle-stance WebP from hero portraits (no rembg)."""
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    raise SystemExit('pip install pillow')

ROOT = Path(__file__).resolve().parents[1]
HERO_SRC = ROOT / 'frontend' / 'public' / 'images' / 'heroes'
INCOMING = ROOT / 'frontend' / 'incoming-stances'
OUT = HERO_SRC / 'battle-stance'
TARGET_H = 480


def build_from_src(src: Path, out: Path) -> None:
    im = Image.open(src).convert('RGBA')
    if im.height <= 0:
        return
    ratio = TARGET_H / im.height
    im = im.resize((max(1, int(im.width * ratio)), TARGET_H), Image.Resampling.LANCZOS)
    OUT.mkdir(parents=True, exist_ok=True)
    im.save(out, 'WEBP', quality=85, method=6)
    print(f'  ✓ {out.name} ({im.width}x{im.height})')


def main():
    print(f'Battle stances → {OUT}')
    created = 0
    for png in sorted(HERO_SRC.glob('*.png')):
        tid = png.stem
        if tid in ('placeholder', 'README'):
            continue
        webp = OUT / f'{tid}.webp'
        if webp.exists():
            continue
        incoming = INCOMING / f'{tid}.png'
        src = incoming if incoming.exists() else png
        build_from_src(src, webp)
        created += 1
    print(f'Done. Created {created} new battle stances.')


if __name__ == '__main__':
    main()
