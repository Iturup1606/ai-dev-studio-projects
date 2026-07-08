#!/usr/bin/env python3
"""
Генерирует боевые спрайты для арены: профиль, в полный рост, вертикально, с оружием.
Без наклонов. Raw PNG → assets/battle-stance-raw/, итог → public/images/heroes/battle-stance/.
"""
import json
import os
from pathlib import Path

os.environ.setdefault('NUMBA_DISABLE_JIT', '1')

try:
    from PIL import Image, ImageFilter
except ImportError:
    raise SystemExit('pip install pillow')

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = Path(__file__).resolve().parent / 'heroes-battle-manifest.json'
HERO_SRC = ROOT / 'frontend' / 'public' / 'images' / 'heroes'
BATTLE_CUT = HERO_SRC / 'battle'
RAW_IN = ROOT / 'assets' / 'battle-stance-raw'
OUT = HERO_SRC / 'battle-stance'
TARGET_H = 480
TARGET_H_MOUNTED = 520


def load_manifest():
    return json.loads(MANIFEST.read_text(encoding='utf-8'))


def remove_bg(im: Image.Image) -> Image.Image:
    from io import BytesIO
    from rembg import new_session, remove

    if not hasattr(remove_bg, '_session'):
        remove_bg._session = new_session('u2net')
    out = remove(
        im.convert('RGBA'),
        session=remove_bg._session,
        post_process_mask=False,
    )
    if isinstance(out, bytes):
        out = Image.open(BytesIO(out))
    return out.convert('RGBA')


def crop_pad(im: Image.Image, pad: int = 10) -> Image.Image:
    bbox = im.getbbox()
    if not bbox:
        return im
    x0, y0, x1, y1 = bbox
    x0 = max(0, x0 - pad)
    y0 = max(0, y0 - pad)
    x1 = min(im.width, x1 + pad)
    y1 = min(im.height, y1 + pad)
    return im.crop((x0, y0, x1, y1))


def resize_h(im: Image.Image, h: int = TARGET_H) -> Image.Image:
    if im.height <= 0:
        return im
    ratio = h / im.height
    return im.resize((max(1, int(im.width * ratio)), h), Image.Resampling.LANCZOS)


def build_stance_from_portrait(src: Path) -> Image.Image:
    """Fallback: вырезка портрета, вертикально, без наклона."""
    cut = BATTLE_CUT / src.name if (BATTLE_CUT / src.name).exists() else src
    im = Image.open(cut).convert('RGBA')
    if im.getbbox() is None and src.exists():
        im = remove_bg(Image.open(src))
    im = crop_pad(im, 10)
    im = resize_h(im, TARGET_H)
    canvas_w = max(im.width + 24, int(TARGET_H * 0.55))
    canvas = Image.new('RGBA', (canvas_w, TARGET_H), (0, 0, 0, 0))
    x = (canvas_w - im.width) // 2
    y = TARGET_H - im.height
    canvas.paste(im, (x, y), im)
    return canvas


def process_raw(raw_path: Path) -> Image.Image:
    im = Image.open(raw_path).convert('RGBA')
    px = im.load()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if r > 235 and g > 235 and b > 235:
                px[x, y] = (r, g, b, 0)
    im = remove_bg(im)
    im = crop_pad(im, 12)
    im = resize_h(im, TARGET_H)
    canvas_w = max(im.width + 24, int(TARGET_H * 0.55))
    canvas = Image.new('RGBA', (canvas_w, TARGET_H), (0, 0, 0, 0))
    x = (canvas_w - im.width) // 2
    canvas.paste(im, (x, TARGET_H - im.height), im)
    return canvas


def save_stance(template_id: str, im: Image.Image):
    OUT.mkdir(parents=True, exist_ok=True)
    out = OUT / f'{template_id}.png'
    im.save(out, 'PNG', optimize=True)
    print(f'  ✓ {out.name} ({im.width}x{im.height})')


def target_height_for(hero: dict) -> int:
    return TARGET_H_MOUNTED if hero.get('mounted') or hero.get('class') == 'конница' else TARGET_H


def main():
    heroes = load_manifest()
    print(f'Battle stances → {OUT}')
    for h in heroes:
        tid = h['templateId']
        th = target_height_for(h)
        raw = RAW_IN / f'{tid}.png'
        src = HERO_SRC / f'{tid}.png'
        if raw.exists():
            im = process_raw(raw)
            im = resize_h(im, th)
        elif src.exists():
            im = build_stance_from_portrait(src)
            im = resize_h(im, th)
        else:
            print(f'  skip {tid} — no source')
            continue
        save_stance(tid, im)
    print('Done.')


if __name__ == '__main__':
    main()
