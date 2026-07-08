#!/usr/bin/env python3
"""Process side-view battle stances into battle-stance/ (transparent PNG)."""
from __future__ import annotations

import os
import sys
from io import BytesIO
from pathlib import Path

from PIL import Image

os.environ.setdefault('ORT_DISABLE_COREML', '1')

ROOT = Path(__file__).resolve().parents[1]
STANCE = ROOT / 'src/assets/heroes/battle-stance'
PUBLIC_STANCE = ROOT / 'public/images/heroes/battle-stance'
TARGET_H = 1024
BOTTOM_MARGIN = 28
TOP_MARGIN = 36


def trim_alpha(im: Image.Image) -> Image.Image:
    if im.mode != 'RGBA':
        im = im.convert('RGBA')
    bbox = im.getbbox()
    return im.crop(bbox) if bbox else im


def lowest_opaque_row(im: Image.Image) -> int:
    alpha = im.getchannel('A')
    w, h = im.size
    for y in range(h - 1, -1, -1):
        for x in range(w):
            if alpha.getpixel((x, y)) > 8:
                return y
    return h - 1


def normalize_baseline(im: Image.Image) -> Image.Image:
    """Align feet to a fixed bottom margin on a 1024px canvas."""
    im = trim_alpha(im)
    w, h = im.size
    if h <= 0:
        return im

    max_body_h = TARGET_H - BOTTOM_MARGIN - TOP_MARGIN
    if h > max_body_h:
        scale = max_body_h / h
        im = im.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.LANCZOS)
        w, h = im.size

    foot_row = lowest_opaque_row(im)
    feet_to_bottom = (h - 1) - foot_row
    y = TARGET_H - BOTTOM_MARGIN - feet_to_bottom - foot_row
    y = max(TOP_MARGIN, min(y, TARGET_H - h))

    canvas = Image.new('RGBA', (max(w, 64), TARGET_H), (0, 0, 0, 0))
    canvas.paste(im, ((canvas.width - w) // 2, y))
    return canvas


def has_alpha(im: Image.Image) -> bool:
    if im.mode != 'RGBA':
        return False
    alpha = im.getchannel('A')
    lo, _hi = alpha.getextrema()
    return lo < 255


def normalize(src: Path, dst: Path, use_rembg: bool, session=None) -> None:
    im = Image.open(src)
    if use_rembg and not has_alpha(im):
        from rembg import remove
        raw = remove(src.read_bytes(), session=session)
        im = Image.open(BytesIO(raw)).convert('RGBA')
    else:
        im = im.convert('RGBA')
    im = normalize_baseline(im)
    dst.parent.mkdir(parents=True, exist_ok=True)
    im.save(dst, format='PNG', optimize=True)
    public_dst = PUBLIC_STANCE / dst.name
    public_dst.parent.mkdir(parents=True, exist_ok=True)
    im.save(public_dst, format='PNG', optimize=True)
    print(f'OK {dst.name} -> {im.size[0]}x{im.size[1]} RGBA')


def main(argv: list[str]) -> int:
    rembg_session = None

    def process(sources: list[Path], use_rembg: bool) -> None:
        nonlocal rembg_session
        if use_rembg and rembg_session is None:
            from rembg import new_session
            rembg_session = new_session('u2net', providers=['CPUExecutionProvider'])
        for src in sources:
            normalize(src, STANCE / src.name, use_rembg=use_rembg, session=rembg_session)

    if len(argv) > 1 and argv[1] == '--reprocess-all':
        incoming = ROOT / 'incoming-stances'
        sources = sorted(incoming.glob('*.png')) if incoming.exists() else sorted(STANCE.glob('*.png'))
        process(sources, use_rembg=True)
        return 0

    if len(argv) > 1 and argv[1] == '--normalize-baselines':
        rembg_session = None
        for src in sorted(STANCE.glob('*.png')):
            im = Image.open(src).convert('RGBA')
            im = normalize_baseline(im)
            for dst in (STANCE / src.name, PUBLIC_STANCE / src.name):
                dst.parent.mkdir(parents=True, exist_ok=True)
                im.save(dst, format='PNG', optimize=True)
            print(f'baseline {src.name} -> {im.size[0]}x{im.size[1]}')
        return 0

    incoming = Path(argv[1]) if len(argv) > 1 else Path('incoming-stances')
    process(sorted(incoming.glob('*.png')), use_rembg=True)
    return 0


if __name__ == '__main__':
    raise SystemExit(main(sys.argv))
