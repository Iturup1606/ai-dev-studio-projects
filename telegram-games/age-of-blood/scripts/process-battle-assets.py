#!/usr/bin/env python3
"""Конвертирует фоны боя в WebP и вырезает тёмный фон у портретов для боя."""
import os
import shutil
from pathlib import Path

# rembg/pymatting ломается в sandbox без locator — отключаем JIT numba
os.environ.setdefault('NUMBA_DISABLE_JIT', '1')

try:
    from PIL import Image
except ImportError:
    raise SystemExit('pip install pillow')

ROOT = Path(__file__).resolve().parents[1]
ASSETS_CURSOR = Path('/Users/azamat/.cursor/projects/Users-azamat-Desktop-age-of-blood-full/assets')
BG_SRC = ROOT / 'frontend' / 'public' / 'images' / 'battle-bg'
BG_OUT = BG_SRC
HERO_SRC = ROOT / 'frontend' / 'src' / 'assets' / 'heroes'
BATTLE_HERO_OUT = HERO_SRC / 'battle'

NEW_BG_MAP = {
    'battle-dark-ruins.jpg': 'dark-ruins',
    'battle-ice-battlefield.jpg': 'ice-battlefield',
    'battle-castle-siege.jpg': 'castle-siege',
}

EXISTING_BG = ['forest-clash.jpg', 'desert-storm.jpg']


def install_new_backgrounds():
    BG_OUT.mkdir(parents=True, exist_ok=True)
    for src_name, slug in NEW_BG_MAP.items():
        src = ASSETS_CURSOR / src_name
        if not src.exists():
            print(f'  skip missing {src_name}')
            continue
        dst = BG_OUT / f'{slug}.jpg'
        shutil.copy2(src, dst)
        print(f'  installed {dst.name}')


def to_webp(jpg_path: Path, quality: int = 82) -> Path:
    webp_path = jpg_path.with_suffix('.webp')
    img = Image.open(jpg_path).convert('RGB')
    img.save(webp_path, 'WEBP', quality=quality, method=6)
    size_kb = webp_path.stat().st_size // 1024
    print(f'  webp {webp_path.name} ({size_kb} KB)')
    return webp_path


def convert_all_backgrounds():
    install_new_backgrounds()
    for name in EXISTING_BG + [f'{v}.jpg' for v in NEW_BG_MAP.values()]:
        p = BG_OUT / name
        if p.exists():
            to_webp(p)


def is_background_pixel(r, g, b, threshold: int = 58) -> bool:
    """Небо, лес, грязь и тёмные поля портретов — не броня персонажа."""
    max_c = max(r, g, b)
    min_c = min(r, g, b)
    sat = max_c - min_c
    lum = 0.299 * r + 0.587 * g + 0.114 * b

    # Чёрный / очень тёмный
    if max_c < threshold + 22 and sat < 55:
        return True
    # Серое небо / туман
    if sat < 38 and 28 < max_c < 155:
        return True
    # Тёмная грязь / земля
    if lum < 72 and sat < 70 and r >= g * 0.55:
        return True
    # Тёмно-зелёный лес на фоне
    if g >= r * 0.9 and g > b and max_c < 95 and sat < 80:
        return True
    return False


def edge_seeds(w: int, h: int, skip_bottom_pct: float = 0.12):
    """Точки старта flood-fill: верх и бока (низ пропускаем — там ноги героя)."""
    skip_y = int(h * (1 - skip_bottom_pct))
    for x in range(w):
        yield x, 0
        if skip_y < h:
            yield x, skip_y
    for y in range(1, skip_y):
        yield 0, y
        yield w - 1, y


def remove_background_rembg(im: Image.Image) -> Image.Image:
    """AI-вырезка персонажа (u2net) — корректно отделяет тёмную броню от фона."""
    from io import BytesIO
    from rembg import new_session, remove

    if not hasattr(remove_background_rembg, '_session'):
        remove_background_rembg._session = new_session('u2net')
    out = remove(
        im.convert('RGBA'),
        session=remove_background_rembg._session,
        post_process_mask=False,
    )
    if isinstance(out, bytes):
        out = Image.open(BytesIO(out))
    return out.convert('RGBA')


def remove_dark_background(im: Image.Image, threshold: int = 58) -> Image.Image:
    """Запасной вариант без rembg."""
    from collections import deque

    im = im.convert('RGBA')
    px = im.load()
    w, h = im.size
    visited = set()

    for sx, sy in edge_seeds(w, h):
        if (sx, sy) in visited:
            continue
        queue = deque([(sx, sy)])
        while queue:
            x, y = queue.popleft()
            if (x, y) in visited or x < 0 or y < 0 or x >= w or y >= h:
                continue
            r, g, b, a = px[x, y]
            if a == 0 or not is_background_pixel(r, g, b, threshold):
                continue
            visited.add((x, y))
            px[x, y] = (r, g, b, 0)
            queue.extend(((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)))
    return im


def cutout_portrait(src: Path) -> Image.Image:
    im = Image.open(src)
    try:
        return remove_background_rembg(im)
    except Exception as exc:
        print(f'    rembg failed for {src.name}: {exc}')
        return remove_dark_background(im)


def soften_alpha_edges(im: Image.Image, passes: int = 1) -> Image.Image:
    """Слегка размывает края альфа-канала — меньше «чёрной коробки»."""
    from PIL import ImageFilter

    for _ in range(passes):
        alpha = im.split()[3]
        alpha = alpha.filter(ImageFilter.GaussianBlur(radius=1.2))
        im.putalpha(alpha)
    return im


def crop_to_content(im: Image.Image, pad: int = 8) -> Image.Image:
    bbox = im.getbbox()
    if not bbox:
        return im
    x0, y0, x1, y1 = bbox
    x0 = max(0, x0 - pad)
    y0 = max(0, y0 - pad)
    x1 = min(im.width, x1 + pad)
    y1 = min(im.height, y1 + pad)
    return im.crop((x0, y0, x1, y1))


def process_battle_portraits():
    BATTLE_HERO_OUT.mkdir(parents=True, exist_ok=True)
    sources = sorted(HERO_SRC.glob('*.png'))
    if not sources:
        print('  no hero PNGs in', HERO_SRC)
        return
    for src in sources:
        out = BATTLE_HERO_OUT / src.name
        im = cutout_portrait(src)
        im = soften_alpha_edges(im)
        im = crop_to_content(im, pad=12)
        # нормализуем высоту для боя
        target_h = 512
        if im.height > 0:
            ratio = target_h / im.height
            new_w = max(1, int(im.width * ratio))
            im = im.resize((new_w, target_h), Image.Resampling.LANCZOS)
        im.save(out, 'PNG', optimize=True)
        print(f'  battle portrait {out.name}')


def main():
    print('Battle backgrounds → WebP…')
    convert_all_backgrounds()
    print('Battle hero cutouts…')
    process_battle_portraits()
    print('Done.')


if __name__ == '__main__':
    main()
