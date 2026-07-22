#!/usr/bin/env python3
"""
Convert scene PNG backgrounds to WebP for faster mobile load.

Usage (from frontend/):
  python3 scripts/optimize-scene-backgrounds.py
  python3 scripts/optimize-scene-backgrounds.py --dry-run

Requires: pip install pillow
"""
from __future__ import annotations

import argparse
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BG_DIR = ROOT / "public" / "images" / "backgrounds"
QUALITY = 82

SCENE_FILES = [
    "altar-summoning-bg.png",
    "arena-lobby-bg.png",
    "backpack-interior-v2.png",
    "chest-vault-bg.png",
    "display-throne-room-bg.png",
    "events-notice-board-bg.png",
    "forge-room-bg-v2.png",
    "guild-hall-bg.png",
    "home-hub-bg.png",
    "institute-library-bg.png",
    "profile-lord-chamber-bg.png",
    "rating-hall-of-fame-bg.png",
    "shop-bazaar-bg.png",
    "territory-map-bg.png",
    "upgrades-war-room-bg.png",
]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    try:
        from PIL import Image
    except ImportError:
        raise SystemExit("Install Pillow: pip install pillow")

    total_before = 0
    total_after = 0

    for name in SCENE_FILES:
        src = BG_DIR / name
        if not src.exists():
            print(f"skip (missing): {name}")
            continue
        dst = src.with_suffix(".webp")
        before = src.stat().st_size
        total_before += before
        if args.dry_run:
            print(f"would convert: {name} ({before // 1024} KB) -> {dst.name}")
            continue
        img = Image.open(src).convert("RGB")
        img.save(dst, "WEBP", quality=QUALITY, method=6)
        after = dst.stat().st_size
        total_after += after
        ratio = (1 - after / before) * 100 if before else 0
        print(f"ok: {name} {before // 1024} KB -> {dst.name} {after // 1024} KB ({ratio:.0f}% smaller)")

    if not args.dry_run and total_before:
        print(f"\nTotal: {total_before // 1024 // 1024} MB -> {total_after // 1024 // 1024} MB webp")


if __name__ == "__main__":
    main()
