#!/usr/bin/env python3
"""Устанавливает AI-иконки для всего каталога снаряжения (60 предметов)."""
from pathlib import Path

try:
    from PIL import Image
except ImportError:
    raise SystemExit('pip install pillow')

ROOT = Path(__file__).resolve().parents[1]
ASSETS = Path('/Users/azamat/.cursor/projects/Users-azamat-Desktop-age-of-blood-full/assets')
DATA = ROOT / 'backend' / 'equipment-data.js'
OUT = ROOT / 'frontend' / 'public' / 'images' / 'equipment'
OUT.mkdir(parents=True, exist_ok=True)


def parse_ids():
    text = DATA.read_text(encoding='utf-8')
    ids = []
    for chunk in text.split('{'):
        if 'id:' not in chunk:
            continue
        i = chunk.find("id:")
        q = chunk.find("'", i)
        q2 = chunk.find("'", q + 1)
        if q >= 0 and q2 > q:
            ids.append(chunk[q + 1:q2])
    return ids


def install_ai(item_id: str) -> bool:
    src = ASSETS / f'eq-{item_id}.png'
    if not src.exists():
        print(f'  MISSING: {item_id}')
        return False
    dst = OUT / f'{item_id}.png'
    img = Image.open(src).convert('RGBA')
    w, h = img.size
    # Лёгкая центральная обрезка — убирает случайные рамки по краям AI-арта
    margin = int(min(w, h) * 0.06)
    if margin > 0 and w > margin * 2 and h > margin * 2:
        img = img.crop((margin, margin, w - margin, h - margin))
    img = img.resize((256, 256), Image.Resampling.LANCZOS)
    img.save(dst, 'PNG', optimize=True)
    print(f'  ✓ {item_id}.png')
    return True


def main():
    ids = parse_ids()
    print(f'Installing {len(ids)} equipment icons…')
    ok = 0
    missing = []
    for item_id in ids:
        if install_ai(item_id):
            ok += 1
        else:
            missing.append(item_id)

    if missing:
        print(f'\nFallback: procedural icons for {len(missing)} missing…')
        import subprocess
        import sys
        subprocess.run([sys.executable, str(ROOT / 'scripts' / 'generate-equipment-icons.py'), *missing], cwd=str(ROOT))

    count = len(list(OUT.glob('*.png')))
    print(f'\nDone: {ok}/{len(ids)} AI, {count} total in {OUT}')
    if missing:
        print('Missing AI assets:', ', '.join(missing))


if __name__ == '__main__':
    main()
