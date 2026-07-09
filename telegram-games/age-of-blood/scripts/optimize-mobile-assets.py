#!/usr/bin/env python3
"""
Mobile asset pipeline — WebP derivatives for heroes, monsters, UI, battle-bg.

Usage (from repo root):
  python3 scripts/optimize-mobile-assets.py
  python3 scripts/optimize-mobile-assets.py --heroes-only
  python3 scripts/optimize-mobile-assets.py --dry-run

Requires: pip install pillow
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
IMG = ROOT / 'frontend' / 'public' / 'images'
MANIFEST = IMG / 'asset-manifest.json'

THUMB_W = 320
BATTLE_MAX_H = 768
PORTRAIT_MAX_H = 960
Q_HERO = 88
Q_MONSTER = 88
Q_BG = 82
Q_UI = 85
UI_MIN_BYTES = 60_000


def save_webp(im, dst: Path, *, quality: int) -> int:
    dst.parent.mkdir(parents=True, exist_ok=True)
    if im.mode not in ('RGB', 'RGBA'):
        im = im.convert('RGBA' if 'A' in im.mode else 'RGB')
    if im.mode == 'RGBA':
        im.save(dst, 'WEBP', quality=quality, method=6, lossless=False)
    else:
        im.save(dst, 'WEBP', quality=quality, method=6)
    return dst.stat().st_size


def resize_max_h(im, max_h: int):
    from PIL import Image
    w, h = im.size
    if h <= max_h:
        return im
    scale = max_h / h
    return im.resize((max(1, int(w * scale)), max_h), Image.Resampling.LANCZOS)


def resize_max_w(im, max_w: int):
    from PIL import Image
    w, h = im.size
    if w <= max_w:
        return im
    scale = max_w / w
    return im.resize((max_w, max(1, int(h * scale))), Image.Resampling.LANCZOS)


def convert_file(
    src: Path,
    dst: Path,
    *,
    quality: int,
    max_h: int | None = None,
    max_w: int | None = None,
    dry_run: bool,
) -> tuple[int, int]:
    if not src.exists():
        return 0, 0
    before = src.stat().st_size
    if dry_run:
        print(f'  would: {src.relative_to(ROOT)} -> {dst.relative_to(ROOT)}')
        return before, before // 3
    from PIL import Image
    im = Image.open(src)
    if max_h:
        im = resize_max_h(im, max_h)
    if max_w:
        im = resize_max_w(im, max_w)
    after = save_webp(im, dst, quality=quality)
    return before, after


def process_heroes(dry_run: bool) -> dict:
    stats = {'files': 0, 'before': 0, 'after': 0}
    heroes = IMG / 'heroes'
    for folder, max_h in [('battle-stance', BATTLE_MAX_H)]:
        src_dir = heroes / folder
        if not src_dir.exists():
            continue
        for src in sorted(src_dir.glob('*.png')):
            dst = src.with_suffix('.webp')
            b, a = convert_file(src, dst, quality=Q_HERO, max_h=max_h, dry_run=dry_run)
            stats['before'] += b
            stats['after'] += a
            stats['files'] += 1
    for src in sorted(heroes.glob('*.png')):
        if src.name == 'placeholder.png':
            continue
        tid = src.stem
        b1, a1 = convert_file(src, src.with_suffix('.webp'), quality=Q_HERO, max_h=PORTRAIT_MAX_H, dry_run=dry_run)
        thumb_dst = heroes / 'thumbs' / f'{tid}.webp'
        b2, a2 = convert_file(src, thumb_dst, quality=Q_HERO, max_w=THUMB_W, dry_run=dry_run)
        stats['before'] += b1 + b2
        stats['after'] += a1 + a2
        stats['files'] += 2
    return stats


def process_monsters(dry_run: bool) -> dict:
    stats = {'files': 0, 'before': 0, 'after': 0}
    for sub in ('stance', 'battle-stance'):
        d = IMG / 'monsters' / sub
        if not d.exists():
            continue
        for src in sorted(d.glob('*.png')):
            dst = src.with_suffix('.webp')
            b, a = convert_file(src, dst, quality=Q_MONSTER, max_h=BATTLE_MAX_H, dry_run=dry_run)
            stats['before'] += b
            stats['after'] += a
            stats['files'] += 1
    return stats


def process_tree_glob(base: Path, pattern: str, dry_run: bool, *, quality: int, min_bytes: int = UI_MIN_BYTES) -> dict:
    stats = {'files': 0, 'before': 0, 'after': 0}
    for src in sorted(base.glob(pattern)):
        if src.suffix.lower() == '.webp':
            continue
        if src.stat().st_size < min_bytes:
            continue
        dst = src.with_suffix('.webp')
        b, a = convert_file(src, dst, quality=quality, dry_run=dry_run)
        stats['before'] += b
        stats['after'] += a
        stats['files'] += 1
    return stats


def process_ui(dry_run: bool) -> dict:
    stats = {'files': 0, 'before': 0, 'after': 0}
    for sub in ('ui', 'equipment', 'rewards-bg'):
        d = IMG / sub
        if not d.exists():
            continue
        for ext in ('**/*.png', '**/*.jpg', '**/*.jpeg'):
            s = process_tree_glob(d, ext, dry_run, quality=Q_UI)
            for k in stats:
                stats[k] += s[k]
    return stats


def process_loading_bg(dry_run: bool) -> None:
    src = IMG / 'ui' / 'loading-background.jpg'
    dst = IMG / 'ui' / 'loading-background.webp'
    if src.exists():
        convert_file(src, dst, quality=Q_BG, max_w=1280, dry_run=dry_run)


def remove_battle_jpg(dry_run: bool) -> None:
    bg = IMG / 'battle-bg'
    for jpg in bg.glob('*.jpg'):
        webp = jpg.with_suffix('.webp')
        if webp.exists():
            if dry_run:
                print(f'  would remove: {jpg.relative_to(ROOT)}')
            else:
                jpg.unlink()
                print(f'  removed: {jpg.name}')


def process_skills(dry_run: bool) -> dict:
    stats = {'files': 0, 'before': 0, 'after': 0}
    d = IMG / 'skills'
    if not d.exists():
        return stats
    for src in sorted(d.glob('*.png')):
        dst = src.with_suffix('.webp')
        b, a = convert_file(src, dst, quality=82, max_w=256, dry_run=dry_run)
        stats['before'] += b
        stats['after'] += a
        stats['files'] += 1
    return stats


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--dry-run', action='store_true')
    parser.add_argument('--heroes-only', action='store_true')
    args = parser.parse_args()

    try:
        from PIL import Image  # noqa: F401
    except ImportError:
        raise SystemExit('pip install pillow')

    print('=== Heroes ===')
    h = process_heroes(args.dry_run)
    print(f'  {h["files"]} derivatives, {h["before"]//1024}KB -> {h["after"]//1024}KB')

    if not args.heroes_only:
        print('=== Monsters ===')
        m = process_monsters(args.dry_run)
        print(f'  {m["files"]} files, {m["before"]//1024}KB -> {m["after"]//1024}KB')

        print('=== UI / equipment ===')
        u = process_ui(args.dry_run)
        print(f'  {u["files"]} files, {u["before"]//1024}KB -> {u["after"]//1024}KB')

        print('=== Skills ===')
        sk = process_skills(args.dry_run)
        print(f'  {sk["files"]} files, {sk["before"]//1024}KB -> {sk["after"]//1024}KB')

        print('=== Loading screen ===')
        process_loading_bg(args.dry_run)

        print('=== Scene backgrounds (webp) ===')
        import subprocess
        script = ROOT / 'frontend' / 'scripts' / 'optimize-scene-backgrounds.py'
        if script.exists() and not args.dry_run:
            subprocess.run(['python3', str(script)], check=False)

        print('=== Remove battle-bg JPG duplicates ===')
        remove_battle_jpg(args.dry_run)

    if not args.dry_run:
        manifest = {
            'version': 4,
            'thumbWidth': THUMB_W,
            'battleMaxH': BATTLE_MAX_H,
            'heroes': h,
        }
        MANIFEST.write_text(json.dumps(manifest, indent=2), encoding='utf-8')
        print(f'\nWrote {MANIFEST.relative_to(ROOT)}')

    return 0


if __name__ == '__main__':
    raise SystemExit(main())
