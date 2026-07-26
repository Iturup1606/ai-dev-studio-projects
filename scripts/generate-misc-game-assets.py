#!/usr/bin/env python3
"""Procedural icons: buildings, materials, crafted items, amulets, boss chests, extra resources."""
from __future__ import annotations

import hashlib
import math
import random
from pathlib import Path

try:
    from PIL import Image, ImageDraw, ImageFilter
except ImportError:
    raise SystemExit(
        'Pillow is required for asset generation.\n'
        '  Local:  python3 -m pip install Pillow\n'
        '  Then:   npm run assets:generate   (from telegram-games/age-of-blood)\n'
        'Vercel builds use committed WebP assets only — do not run this script in prebuild.'
    )

ROOT = Path(__file__).resolve().parents[1]
PUB = ROOT / 'frontend' / 'public' / 'images'

ICON = 128
BUILDING = 256

RARITY_STYLE = {
    'common': {'bg': ((22, 20, 26), (14, 12, 18)), 'frame': (90, 95, 105), 'glow': 0},
    'rare': {'bg': ((18, 28, 42), (10, 16, 28)), 'frame': (55, 120, 195), 'glow': 28},
    'epic': {'bg': ((32, 26, 12), (18, 14, 8)), 'frame': (230, 185, 60), 'glow': 42},
}


def rng_for(seed: str) -> random.Random:
    h = hashlib.md5(seed.encode()).hexdigest()
    return random.Random(int(h[:8], 16))


def radial_bg(style, size: int) -> Image.Image:
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    c1, c2 = style['bg']
    for r in range(size // 2, 0, -1):
        t = r / (size // 2)
        col = tuple(int(c1[i] * t + c2[i] * (1 - t)) for i in range(3))
        draw.ellipse((size // 2 - r, size // 2 - r, size // 2 + r, size // 2 + r), fill=(*col, 255))
    return img


def draw_icon_frame(img: Image.Image, rarity: str) -> Image.Image:
    style = RARITY_STYLE.get(rarity, RARITY_STYLE['common'])
    draw = ImageDraw.Draw(img)
    pad = 6
    s = img.width
    draw.rounded_rectangle((pad, pad, s - pad, s - pad), radius=14, fill=(12, 10, 16, 235))
    draw.rounded_rectangle((pad, pad, s - pad, s - pad), radius=14, outline=(*style['frame'], 255), width=3)
    if style['glow']:
        glow = img.copy()
        g = ImageDraw.Draw(glow)
        g.rounded_rectangle((pad - 2, pad - 2, s - pad + 2, s - pad + 2), radius=16, outline=(*style['frame'], style['glow']), width=4)
        glow = glow.filter(ImageFilter.GaussianBlur(4))
        img = Image.alpha_composite(glow, img)
        draw = ImageDraw.Draw(img)
        draw.rounded_rectangle((pad, pad, s - pad, s - pad), radius=14, outline=(*style['frame'], 255), width=3)
    return img


def save_webp(img: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, 'WEBP', quality=88, method=6)
    print('wrote', path.relative_to(ROOT))


def icon_canvas(rarity: str) -> Image.Image:
    base = radial_bg(RARITY_STYLE.get(rarity, RARITY_STYLE['common']), ICON)
    return draw_icon_frame(base, rarity)


# ── Resource icons (match ui/res style) ───────────────────────

def draw_resource_icon(kind: str) -> Image.Image:
    img = icon_canvas('common')
    d = ImageDraw.Draw(img)
    cx, cy = ICON // 2, ICON // 2 + 4
    if kind == 'hero_dust':
        d.ellipse((cx - 28, cy - 32, cx + 28, cy + 8), fill=(80, 50, 120, 220))
        d.rectangle((cx - 10, cy - 38, cx + 10, cy - 28), fill=(140, 110, 180))
        for i in range(6):
            ang = i * math.pi / 3
            x = cx + int(math.cos(ang) * 22)
            y = cy - 8 + int(math.sin(ang) * 14)
            d.ellipse((x - 4, y - 4, x + 4, y + 4), fill=(200, 170, 255, 200))
    elif kind == 'blood_ruby':
        d.polygon([(cx, cy - 34), (cx + 26, cy - 8), (cx + 18, cy + 28), (cx - 18, cy + 28), (cx - 26, cy - 8)], fill=(180, 25, 45))
        d.polygon([(cx, cy - 22), (cx + 12, cy - 6), (cx + 8, cy + 14), (cx - 8, cy + 14), (cx - 12, cy - 6)], fill=(255, 70, 90))
        d.ellipse((cx - 8, cy - 18, cx + 4, cy - 6), fill=(255, 180, 190, 120))
    return img


# ── Material / crafted / amulet item glyphs ───────────────────

def draw_material_glyph(d: ImageDraw.ImageDraw, mat_id: str, cx: int, cy: int) -> None:
    glyphs = {
        'iron_ore': lambda: (
            d.polygon([(cx - 24, cy + 18), (cx - 8, cy - 22), (cx + 20, cy - 8), (cx + 12, cy + 24)], fill=(110, 105, 115)),
            d.polygon([(cx - 6, cy - 10), (cx + 14, cy - 2), (cx + 6, cy + 14)], fill=(150, 145, 155)),
        ),
        'wood_mat': lambda: (
            d.rectangle((cx - 26, cy - 6, cx + 26, cy + 6), fill=(120, 82, 48)),
            d.rectangle((cx - 26, cy + 8, cx + 26, cy + 20), fill=(100, 68, 38)),
            d.line((cx - 20, cy - 2, cx + 20, cy - 2), fill=(160, 120, 70), width=2),
        ),
        'stone_dust': lambda: (
            d.rounded_rectangle((cx - 22, cy - 18, cx + 22, cy + 22), radius=6, fill=(90, 85, 80)),
            d.ellipse((cx - 14, cy - 4, cx - 4, cy + 6), fill=(140, 135, 125)),
            d.ellipse((cx + 2, cy + 2, cx + 16, cy + 14), fill=(130, 125, 115)),
        ),
        'beast_leather': lambda: (
            d.pieslice((cx - 28, cy - 20, cx + 28, cy + 28), 200, 340, fill=(130, 85, 55)),
            d.arc((cx - 28, cy - 20, cx + 28, cy + 28), 200, 340, fill=(90, 55, 35), width=3),
        ),
        'silver_shard': lambda: (
            d.polygon([(cx, cy - 26), (cx + 20, cy), (cx, cy + 26), (cx - 20, cy)], fill=(190, 195, 210)),
            d.polygon([(cx, cy - 14), (cx + 10, cy), (cx, cy + 14), (cx - 10, cy)], fill=(230, 235, 245)),
        ),
        'blood_crystal': lambda: (
            d.polygon([(cx, cy - 28), (cx + 16, cy - 4), (cx + 10, cy + 24), (cx - 10, cy + 24), (cx - 16, cy - 4)], fill=(160, 30, 45)),
            d.polygon([(cx, cy - 16), (cx + 8, cy), (cx, cy + 14), (cx - 8, cy)], fill=(220, 50, 70)),
        ),
        'rune_shard': lambda: (
            d.polygon([(cx - 18, cy + 20), (cx - 8, cy - 24), (cx + 18, cy - 16), (cx + 10, cy + 22)], fill=(70, 55, 120)),
            d.line((cx - 6, cy - 10, cx + 8, cy + 4), fill=(140, 200, 255), width=3),
            d.line((cx + 2, cy - 14, cx + 12, cy + 8), fill=(180, 140, 255), width=2),
        ),
        'magic_essence': lambda: (
            d.rounded_rectangle((cx - 14, cy - 28, cx + 14, cy + 20), radius=8, fill=(60, 40, 100, 200)),
            d.ellipse((cx - 10, cy - 8, cx + 10, cy + 12), fill=(160, 100, 255, 180)),
            d.rectangle((cx - 4, cy - 32, cx + 4, cy - 26), fill=(120, 90, 160)),
        ),
        'boss_heart': lambda: (
            d.pieslice((cx - 22, cy - 18, cx, cy + 20), 90, 270, fill=(140, 25, 35)),
            d.pieslice((cx, cy - 18, cx + 22, cy + 20), 270, 90, fill=(140, 25, 35)),
            d.ellipse((cx - 6, cy - 8, cx + 6, cy + 4), fill=(255, 80, 90, 100)),
        ),
        'ancient_seal': lambda: (
            d.ellipse((cx - 24, cy - 16, cx + 24, cy + 20), fill=(120, 90, 50)),
            d.ellipse((cx - 16, cy - 8, cx + 16, cy + 12), fill=(180, 140, 70)),
            d.polygon([(cx, cy - 4), (cx + 8, cy + 6), (cx - 8, cy + 6)], fill=(90, 60, 30)),
        ),
        'dragon_shard': lambda: (
            d.polygon([(cx - 20, cy + 16), (cx - 4, cy - 24), (cx + 22, cy + 8)], fill=(100, 45, 35)),
            d.line((cx - 8, cy - 8, cx + 12, cy + 4), fill=(180, 120, 60), width=2),
            d.line((cx - 2, cy - 16, cx + 8, cy + 10), fill=(200, 150, 80), width=2),
        ),
        'dark_relic': lambda: (
            d.polygon([(cx, cy - 26), (cx + 18, cy - 6), (cx + 10, cy + 24), (cx - 10, cy + 24), (cx - 18, cy - 6)], fill=(50, 35, 70)),
            d.ellipse((cx - 6, cy - 6, cx + 6, cy + 6), fill=(120, 60, 180)),
        ),
    }
    fn = glyphs.get(mat_id)
    if fn:
        fn()


def draw_item_icon(item_id: str, rarity: str) -> Image.Image:
    img = icon_canvas(rarity)
    d = ImageDraw.Draw(img)
    cx, cy = ICON // 2, ICON // 2 + 2
    crafted = {
        'leather_armor': lambda: d.rounded_rectangle((cx - 22, cy - 18, cx + 22, cy + 22), radius=8, fill=(110, 75, 48)),
        'sharpening_stone': lambda: d.polygon([(cx - 20, cy + 16), (cx - 8, cy - 20), (cx + 20, cy + 12)], fill=(100, 95, 105)),
        'blood_amulet': lambda: (d.ellipse((cx - 16, cy - 20, cx + 16, cy + 4), fill=(120, 30, 40)), d.pieslice((cx - 10, cy, cx, cy + 18), 90, 270, fill=(180, 40, 55)), d.pieslice((cx, cy, cx + 10, cy + 18), 270, 90, fill=(180, 40, 55))),
        'rune_elixir': lambda: (d.rounded_rectangle((cx - 12, cy - 26, cx + 12, cy + 18), radius=6, fill=(50, 40, 90)), d.ellipse((cx - 8, cy - 6, cx + 8, cy + 10), fill=(140, 100, 255))),
        'hero_seal': lambda: (
            d.polygon([(cx, cy - 22), (cx + 19, cy - 11), (cx + 19, cy + 11), (cx, cy + 22), (cx - 19, cy + 11), (cx - 19, cy - 11)], fill=(200, 170, 60)),
            d.ellipse((cx - 8, cy - 8, cx + 8, cy + 8), fill=(255, 220, 120)),
        ),
        'dragon_bulwark': lambda: (d.polygon([(cx, cy - 24), (cx + 24, cy), (cx, cy + 24), (cx - 24, cy)], fill=(90, 50, 40)), d.polygon([(cx, cy - 12), (cx + 12, cy), (cx, cy + 12), (cx - 12, cy)], fill=(160, 90, 50))),
    }
    amulets = {
        'seal_piercing': lambda: (d.polygon([(cx, cy - 22), (cx + 20, cy + 18), (cx - 20, cy + 18)], fill=(180, 50, 50)), d.polygon([(cx, cy - 10), (cx + 8, cy + 8), (cx - 8, cy + 8)], fill=(255, 120, 80))),
        'seal_thorns': lambda: (d.ellipse((cx - 20, cy - 16, cx + 20, cy + 20), fill=(60, 100, 55)), *[d.line((cx, cy, cx + int(math.cos(a) * 22), cy + int(math.sin(a) * 22)), fill=(100, 160, 70), width=2) for a in [i * math.pi / 4 for i in range(8)]]),
        'seal_vampire': lambda: (d.ellipse((cx - 18, cy - 18, cx + 18, cy + 18), fill=(80, 25, 35)), d.pieslice((cx - 10, cy - 4, cx, cy + 14), 90, 270, fill=(200, 40, 55)), d.pieslice((cx, cy - 4, cx + 10, cy + 14), 270, 90, fill=(200, 40, 55))),
        'seal_endurance': lambda: (d.polygon([(cx, cy - 22), (cx + 22, cy - 6), (cx + 14, cy + 20), (cx - 14, cy + 20), (cx - 22, cy - 6)], fill=(90, 120, 180)), d.polygon([(cx, cy - 12), (cx + 12, cy), (cx, cy + 12), (cx - 12, cy)], fill=(140, 180, 230))),
    }
    chests = {
        'boss_common_chest': lambda: (d.rounded_rectangle((cx - 24, cy - 12, cx + 24, cy + 20), radius=6, fill=(100, 70, 45)), d.rectangle((cx - 24, cy - 4, cx + 24, cy + 2), fill=(70, 48, 30))),
        'boss_rare_chest': lambda: (d.rounded_rectangle((cx - 24, cy - 12, cx + 24, cy + 20), radius=6, fill=(55, 100, 160)), d.ellipse((cx - 8, cy - 18, cx + 8, cy - 2), fill=(120, 200, 255))),
        'boss_epic_chest': lambda: (d.rounded_rectangle((cx - 26, cy - 14, cx + 26, cy + 22), radius=8, fill=(120, 90, 30)), d.polygon([(cx - 14, cy - 24), (cx, cy - 36), (cx + 14, cy - 24)], fill=(220, 180, 60))),
    }
    if item_id in crafted:
        crafted[item_id]()
    elif item_id in amulets:
        amulets[item_id]()
    elif item_id in chests:
        chests[item_id]()
    else:
        draw_material_glyph(d, item_id, cx, cy)
    return img


# ── Isometric buildings ───────────────────────────────────────

def draw_building(kind: str) -> Image.Image:
    img = Image.new('RGBA', (BUILDING, BUILDING), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx = BUILDING // 2

    def iso_block(x, y, w, h, depth, top, left, right):
        d.polygon([(x, y), (x + w, y), (x + w, y + h), (x, y + h)], fill=left)
        d.polygon([(x + w, y), (x + w + depth, y - depth // 2), (x + w + depth, y + h - depth // 2), (x + w, y + h)], fill=right)
        d.polygon([(x, y), (x + depth, y - depth // 2), (x + w + depth, y - depth // 2), (x + w, y)], fill=top)

    if kind == 'castle':
        iso_block(cx - 70, 120, 140, 90, 36, (140, 130, 120), (90, 80, 75), (110, 100, 95))
        iso_block(cx - 40, 70, 35, 50, 20, (150, 140, 130), (95, 85, 80), (115, 105, 100))
        iso_block(cx + 5, 70, 35, 50, 20, (150, 140, 130), (95, 85, 80), (115, 105, 100))
        d.polygon([(cx - 20, 70), (cx, 40), (cx + 20, 70)], fill=(190, 50, 45))
    elif kind == 'altar':
        iso_block(cx - 50, 130, 100, 40, 28, (100, 80, 140), (60, 45, 95), (75, 58, 115))
        cy = 100
        d.ellipse((cx - 30, cy, cx + 30, cy + 40), fill=(180, 140, 255, 180))
        d.polygon([(cx, 60), (cx + 20, 100), (cx - 20, 100)], fill=(220, 200, 255))
    elif kind == 'market':
        iso_block(cx - 65, 125, 130, 55, 30, (130, 100, 70), (85, 65, 45), (100, 78, 55))
        d.polygon([(cx - 65, 125), (cx, 95), (cx + 65, 125)], fill=(160, 120, 80))
        d.rectangle((cx - 8, 108, cx + 8, 140), fill=(90, 60, 35))
    elif kind == 'forge':
        iso_block(cx - 55, 130, 110, 50, 32, (90, 85, 80), (55, 50, 48), (68, 62, 58))
        d.ellipse((cx - 20, 108, cx + 20, 138), fill=(255, 140, 40, 200))
        d.rectangle((cx + 30, 100, cx + 50, 150), fill=(70, 65, 60))
    elif kind == 'academy':
        iso_block(cx - 60, 125, 120, 60, 30, (110, 120, 140), (70, 78, 95), (85, 92, 110))
        d.polygon([(cx - 30, 125), (cx, 85), (cx + 30, 125)], fill=(140, 155, 180))
        d.ellipse((cx - 12, 95, cx + 12, 115), fill=(200, 220, 255))
    elif kind == 'barracks':
        iso_block(cx - 70, 128, 140, 58, 34, (120, 105, 85), (78, 68, 55), (92, 80, 65))
        d.rectangle((cx - 15, 108, cx + 15, 140), fill=(50, 40, 32))
        d.polygon([(cx - 40, 128), (cx - 20, 100), (cx, 128)], fill=(140, 50, 45))
    elif kind == 'beacon':
        iso_block(cx - 25, 140, 50, 70, 18, (110, 105, 100), (72, 68, 64), (88, 82, 78))
        d.polygon([(cx - 8, 80), (cx + 8, 80), (cx + 12, 140), (cx - 12, 140)], fill=(90, 85, 80))
        d.ellipse((cx - 18, 50, cx + 18, 86), fill=(255, 200, 80, 220))
    return img


def _star(d: 'ImageDraw.ImageDraw', cx: int, cy: int, outer: int, inner: int, fill) -> None:
    pts = []
    for i in range(10):
        r = outer if i % 2 == 0 else inner
        a = math.radians(-90 + i * 36)
        pts.append((cx + math.cos(a) * r, cy + math.sin(a) * r))
    d.polygon(pts, fill=fill)


def _chest(d: 'ImageDraw.ImageDraw', cx: int, cy: int, wood, band, lock=(232, 195, 82)) -> None:
    d.rounded_rectangle((cx - 24, cy - 2, cx + 24, cy + 24), radius=4, fill=wood)
    d.pieslice((cx - 24, cy - 20, cx + 24, cy + 8), 180, 360, fill=tuple(min(255, c + 20) for c in wood))
    d.rectangle((cx - 24, cy - 2, cx + 24, cy + 3), fill=band)
    d.rectangle((cx - 3, cy - 16, cx + 3, cy + 24), fill=band)
    d.rounded_rectangle((cx - 5, cy + 2, cx + 5, cy + 13), radius=2, fill=lock)
    d.ellipse((cx - 2, cy + 5, cx + 2, cy + 9), fill=(90, 60, 30))


def draw_ui_misc_icon(kind: str) -> Image.Image:
    """Shop packs, power/crown badges, territory UI — matches ui/res dark-framed style."""
    img = icon_canvas('common')
    d = ImageDraw.Draw(img)
    cx, cy = ICON // 2, ICON // 2 + 2

    if kind == 'resource_box':
        d.rounded_rectangle((cx - 28, cy - 16, cx + 28, cy + 24), radius=5, fill=(108, 72, 42))
        d.rectangle((cx - 28, cy - 2, cx + 28, cy + 4), fill=(78, 52, 30))
        d.rectangle((cx - 3, cy - 16, cx + 3, cy + 24), fill=(62, 42, 24))
        d.ellipse((cx - 10, cy - 22, cx + 10, cy - 10), fill=(140, 95, 55))
    elif kind == 'material_pack':
        d.rounded_rectangle((cx - 14, cy - 28, cx + 14, cy + 16), radius=7, fill=(55, 42, 95, 230))
        d.ellipse((cx - 10, cy - 4, cx + 10, cy + 12), fill=(150, 95, 255, 210))
        d.rectangle((cx - 5, cy - 34, cx + 5, cy - 26), fill=(120, 90, 160))
        for ox in (-14, 0, 12):
            d.ellipse((cx + ox - 3, cy + 18, cx + ox + 3, cy + 24), fill=(100, 220, 180, 200))
    elif kind == 'xp_scroll':
        d.rounded_rectangle((cx - 22, cy - 20, cx + 22, cy + 22), radius=4, fill=(210, 190, 140))
        d.line((cx - 16, cy - 8, cx + 16, cy - 8), fill=(160, 130, 80), width=2)
        d.line((cx - 12, cy + 2, cx + 10, cy + 2), fill=(160, 130, 80), width=2)
        d.polygon([(cx + 4, cy - 24), (cx + 18, cy - 6), (cx + 6, cy + 8), (cx - 2, cy - 4)], fill=(255, 210, 60))
        d.polygon([(cx + 10, cy - 20), (cx + 16, cy - 8), (cx + 8, cy - 2)], fill=(255, 240, 160))
    elif kind == 'crown':
        d.rectangle((cx - 22, cy + 8, cx + 22, cy + 22), fill=(190, 150, 45))
        d.polygon([(cx - 22, cy + 8), (cx - 14, cy - 18), (cx - 4, cy + 2), (cx + 4, cy - 22), (cx + 14, cy + 2), (cx + 22, cy - 16), (cx + 22, cy + 8)], fill=(240, 200, 70))
        d.ellipse((cx - 4, cy - 8, cx + 4, cy), fill=(255, 90, 110))
    elif kind == 'vip':
        d.rectangle((cx - 24, cy + 10, cx + 24, cy + 24), fill=(160, 50, 120))
        d.polygon([(cx - 24, cy + 10), (cx - 16, cy - 20), (cx - 4, cy + 4), (cx, cy - 24), (cx + 4, cy + 4), (cx + 16, cy - 18), (cx + 24, cy + 10)], fill=(255, 210, 80))
        d.polygon([(cx - 6, cy - 6), (cx, cy - 16), (cx + 6, cy - 6), (cx, cy + 2)], fill=(180, 100, 255))
    elif kind == 'power':
        d.polygon([(cx, cy - 28), (cx + 10, cy - 2), (cx + 2, cy - 2), (cx + 14, cy + 24), (cx - 4, cy + 2), (cx + 4, cy + 2)], fill=(255, 210, 70))
        d.polygon([(cx, cy - 20), (cx + 6, cy - 2), (cx + 1, cy - 2), (cx + 10, cy + 16), (cx - 2, cy + 2), (cx + 4, cy + 2)], fill=(255, 240, 180))
    elif kind == 'gears':
        for gx, gy, r in ((cx - 14, cy + 4, 14), (cx + 14, cy - 6, 12)):
            d.ellipse((gx - r, gy - r, gx + r, gy + r), fill=(110, 115, 125))
            d.ellipse((gx - 5, gy - 5, gx + 5, gy + 5), fill=(60, 62, 70))
            for a in range(0, 360, 45):
                rad = math.radians(a)
                x1 = gx + int(math.cos(rad) * (r - 2))
                y1 = gy + int(math.sin(rad) * (r - 2))
                x2 = gx + int(math.cos(rad) * (r + 4))
                y2 = gy + int(math.sin(rad) * (r + 4))
                d.line((x1, y1, x2, y2), fill=(130, 135, 145), width=3)
    elif kind == 'pickaxe':
        d.rectangle((cx - 3, cy - 20, cx + 3, cy + 22), fill=(120, 85, 50))
        d.polygon([(cx - 22, cy - 16), (cx - 6, cy - 8), (cx - 2, cy - 18)], fill=(170, 175, 185))
        d.polygon([(cx + 22, cy - 16), (cx + 6, cy - 8), (cx + 2, cy - 18)], fill=(170, 175, 185))
    elif kind == 'locked':
        d.rounded_rectangle((cx - 16, cy - 2, cx + 16, cy + 24), radius=5, fill=(150, 130, 70))
        d.arc((cx - 14, cy - 28, cx + 14, cy + 4), 180, 0, fill=(190, 170, 90), width=6)
        d.ellipse((cx - 3, cy + 10, cx + 3, cy + 16), fill=(50, 40, 25))
    elif kind == 'sword':
        d.polygon([(cx - 4, cy - 24), (cx + 4, cy - 24), (cx + 3, cy + 10), (cx - 3, cy + 10)], fill=(200, 205, 215))
        d.rectangle((cx - 12, cy + 8, cx + 12, cy + 14), fill=(180, 140, 60))
        d.rectangle((cx - 2, cy + 14, cx + 2, cy + 24), fill=(120, 85, 50))
    elif kind == 'potion':  # Consumables & buffs (замена 🧪)
        d.rectangle((cx - 6, cy - 34, cx + 6, cy - 26), fill=(120, 80, 50))            # cork
        d.rectangle((cx - 5, cy - 28, cx + 5, cy - 12), fill=(150, 160, 175, 230))     # neck
        d.ellipse((cx - 20, cy - 14, cx + 20, cy + 26), fill=(150, 160, 175, 205))     # glass body
        d.ellipse((cx - 16, cy - 2, cx + 16, cy + 22), fill=(150, 95, 255, 235))       # liquid
        d.ellipse((cx - 16, cy - 4, cx + 16, cy + 6), fill=(190, 140, 255, 235))       # surface
        d.ellipse((cx - 12, cy - 8, cx - 4, cy + 2), fill=(255, 255, 255, 90))         # highlight
        d.ellipse((cx + 3, cy + 6, cx + 8, cy + 11), fill=(210, 175, 255, 190))        # bubble
    elif kind == 'castle':  # Castle bonuses (замена 🏰)
        d.rectangle((cx - 22, cy - 4, cx + 22, cy + 24), fill=(122, 112, 122))         # wall
        for bx in (-22, -10, 2, 14):
            d.rectangle((cx + bx, cy - 12, cx + bx + 8, cy - 4), fill=(122, 112, 122))  # battlements
        d.rectangle((cx - 27, cy - 14, cx - 14, cy + 24), fill=(142, 130, 140))        # left tower
        d.rectangle((cx + 14, cy - 14, cx + 27, cy + 24), fill=(142, 130, 140))        # right tower
        d.polygon([(cx - 27, cy - 14), (cx - 14, cy - 14), (cx - 20, cy - 30)], fill=(190, 70, 70))
        d.polygon([(cx + 14, cy - 14), (cx + 27, cy - 14), (cx + 20, cy - 30)], fill=(190, 70, 70))
        d.line((cx, cy - 12, cx, cy - 34), fill=(150, 150, 160), width=2)              # flag pole
        d.polygon([(cx, cy - 34), (cx + 13, cy - 30), (cx, cy - 26)], fill=(235, 190, 70))
        d.rounded_rectangle((cx - 6, cy + 8, cx + 6, cy + 24), radius=5, fill=(58, 44, 34))  # door
    elif kind == 'token':  # BLOOD Token (замена ⛓️) — золотая монета с каплей крови
        d.ellipse((cx - 24, cy - 24, cx + 24, cy + 24), fill=(232, 190, 72))
        d.ellipse((cx - 24, cy - 24, cx + 24, cy + 24), outline=(178, 138, 45), width=3)
        d.ellipse((cx - 18, cy - 18, cx + 18, cy + 18), outline=(255, 226, 132), width=2)
        d.polygon([(cx, cy - 13), (cx + 8, cy + 4), (cx - 8, cy + 4)], fill=(198, 40, 50))
        d.ellipse((cx - 9, cy - 2, cx + 9, cy + 15), fill=(198, 40, 50))               # blood drop
        d.ellipse((cx - 5, cy + 2, cx, cy + 8), fill=(255, 150, 150, 170))             # drop highlight
    elif kind == 'medal':  # Achievements (замена 🏅)
        d.polygon([(cx - 13, cy - 30), (cx - 2, cy - 30), (cx - 6, cy - 4), (cx - 17, cy - 4)], fill=(70, 110, 200))
        d.polygon([(cx + 2, cy - 30), (cx + 13, cy - 30), (cx + 17, cy - 4), (cx + 6, cy - 4)], fill=(200, 70, 80))
        d.ellipse((cx - 18, cy - 6, cx + 18, cy + 30), fill=(240, 200, 72))
        d.ellipse((cx - 18, cy - 6, cx + 18, cy + 30), outline=(178, 138, 45), width=3)
        d.ellipse((cx - 11, cy + 1, cx + 11, cy + 23), fill=(255, 226, 132))
        _star(d, cx, cy + 12, 9, 4, (198, 150, 40))
    elif kind == 'chest':  # Power chests (замена 🎁)
        _chest(d, cx, cy, (120, 80, 45), (224, 182, 72))
    elif kind == 'chest_bronze':
        _chest(d, cx, cy, (120, 74, 44), (196, 122, 66), lock=(210, 140, 80))
    elif kind == 'chest_silver':
        _chest(d, cx, cy, (96, 104, 116), (198, 206, 216), lock=(224, 230, 238))
    elif kind == 'chest_gold':
        _chest(d, cx, cy, (128, 92, 40), (236, 196, 82), lock=(255, 224, 130))
    elif kind == 'chest_hero':  # эпик — фиолетовый
        _chest(d, cx, cy, (70, 52, 96), (170, 120, 240), lock=(210, 180, 255))
        _star(d, cx, cy + 7, 5, 2, (255, 240, 200))
    elif kind == 'chest_legend':  # легенда — золото + корона
        _chest(d, cx, cy, (128, 92, 40), (240, 200, 72), lock=(255, 226, 132))
        d.polygon([(cx - 12, cy - 12), (cx - 8, cy - 22), (cx - 2, cy - 14),
                   (cx + 2, cy - 24), (cx + 8, cy - 14), (cx + 12, cy - 22), (cx + 12, cy - 12)],
                  fill=(255, 216, 96))
    elif kind == 'hero':  # Heroes collected (замена 🦸) — бюст в шлеме
        d.pieslice((cx - 22, cy + 2, cx + 22, cy + 42), 180, 360, fill=(92, 112, 152))
        d.ellipse((cx - 14, cy - 20, cx + 14, cy + 6), fill=(206, 178, 150))          # face
        d.chord((cx - 15, cy - 24, cx + 15, cy - 2), 180, 360, fill=(120, 130, 146))  # helmet dome
        d.rectangle((cx - 15, cy - 6, cx + 15, cy - 1), fill=(120, 130, 146))         # brim
        d.rectangle((cx - 2, cy - 6, cx + 2, cy + 4), fill=(120, 130, 146))           # nose guard
        d.polygon([(cx - 3, cy - 24), (cx + 3, cy - 24), (cx, cy - 36)], fill=(200, 70, 70))  # plume
    elif kind == 'map':  # Floors cleared (замена 🗺️) — карта с меткой
        d.polygon([(cx - 24, cy - 16), (cx - 8, cy - 20), (cx + 8, cy - 14), (cx + 24, cy - 18),
                   (cx + 22, cy + 20), (cx + 8, cy + 24), (cx - 8, cy + 18), (cx - 22, cy + 22)],
                  fill=(212, 192, 142))
        d.line((cx - 8, cy - 18, cx - 8, cy + 20), fill=(168, 140, 92), width=2)
        d.line((cx + 8, cy - 15, cx + 8, cy + 23), fill=(168, 140, 92), width=2)
        for yy in range(cy - 10, cy + 16, 7):                                          # пунктирный маршрут
            d.line((cx - 16, yy, cx - 10, yy + 3), fill=(150, 90, 60), width=2)
        d.polygon([(cx + 10, cy - 6), (cx + 18, cy - 6), (cx + 14, cy + 6)], fill=(200, 60, 60))  # pin
        d.ellipse((cx + 11, cy - 10, cx + 17, cy - 4), fill=(200, 60, 60))
        d.ellipse((cx + 13, cy - 8, cx + 15, cy - 6), fill=(255, 220, 220))
    elif kind == 'tower':  # Tower floor (замена 🏯) — башня
        d.rectangle((cx - 12, cy - 16, cx + 12, cy + 22), fill=(140, 128, 138))
        for bx in (-12, -4, 4):
            d.rectangle((cx + bx, cy - 24, cx + bx + 6, cy - 16), fill=(140, 128, 138))
        d.polygon([(cx - 16, cy - 16), (cx + 16, cy - 16), (cx, cy - 34)], fill=(190, 70, 70))  # roof
        d.rectangle((cx - 3, cy - 8, cx + 3, cy + 2), fill=(58, 46, 38))               # window
        d.rounded_rectangle((cx - 5, cy + 8, cx + 5, cy + 22), radius=3, fill=(58, 46, 38))  # door
        d.rectangle((cx - 18, cy + 20, cx + 18, cy + 26), fill=(112, 102, 112))        # base
    elif kind == 'friends':  # Friends (замена 👥) — две фигуры
        d.pieslice((cx - 26, cy + 2, cx + 4, cy + 40), 180, 360, fill=(86, 176, 168))  # back body
        d.ellipse((cx - 20, cy - 18, cx - 2, cy), fill=(86, 176, 168))                 # back head
        d.pieslice((cx - 4, cy + 4, cx + 30, cy + 44), 180, 360, fill=(232, 190, 90))  # front body
        d.ellipse((cx + 2, cy - 16, cx + 22, cy + 4), fill=(232, 190, 90))             # front head
    elif kind == 'shield':  # броня / защита (🛡️)
        d.polygon([(cx - 20, cy - 22), (cx + 20, cy - 22), (cx + 20, cy + 2), (cx, cy + 26), (cx - 20, cy + 2)], fill=(88, 138, 200))
        d.polygon([(cx - 13, cy - 15), (cx + 13, cy - 15), (cx + 13, cy), (cx, cy + 16), (cx - 13, cy)], fill=(124, 172, 232))
        d.rectangle((cx - 2, cy - 12, cx + 2, cy + 10), fill=(240, 230, 200))
        d.rectangle((cx - 9, cy - 4, cx + 9, cy), fill=(240, 230, 200))
    elif kind == 'helm':  # шлем (⛑️)
        d.chord((cx - 18, cy - 24, cx + 18, cy + 12), 180, 360, fill=(150, 158, 170))
        d.rectangle((cx - 18, cy - 4, cx + 18, cy + 4), fill=(150, 158, 170))
        d.rectangle((cx - 10, cy + 4, cx + 10, cy + 18), fill=(120, 128, 140))
        d.rectangle((cx - 2, cy + 4, cx + 2, cy + 18), fill=(58, 62, 70))
        d.rectangle((cx - 10, cy + 9, cx + 10, cy + 11), fill=(58, 62, 70))
        d.polygon([(cx - 3, cy - 24), (cx + 3, cy - 24), (cx, cy - 36)], fill=(200, 70, 70))
    elif kind == 'boots':  # сапоги (👢)
        d.polygon([(cx - 10, cy - 22), (cx + 2, cy - 22), (cx + 2, cy + 8), (cx + 18, cy + 8), (cx + 18, cy + 22), (cx - 10, cy + 22)], fill=(120, 85, 55))
        d.rectangle((cx - 10, cy + 16, cx + 18, cy + 22), fill=(78, 56, 36))
        d.rectangle((cx - 10, cy - 12, cx + 2, cy - 8), fill=(150, 108, 70))
    elif kind == 'ring':  # кольцо (💍)
        d.ellipse((cx - 15, cy - 6, cx + 15, cy + 22), outline=(230, 190, 72), width=6)
        d.polygon([(cx, cy - 24), (cx + 11, cy - 12), (cx, cy - 2), (cx - 11, cy - 12)], fill=(120, 200, 255))
        d.polygon([(cx, cy - 20), (cx + 5, cy - 12), (cx, cy - 6), (cx - 5, cy - 12)], fill=(205, 240, 255))
    elif kind == 'amulet':  # амулет (📿)
        d.arc((cx - 20, cy - 30, cx + 20, cy + 8), 200, 340, fill=(200, 200, 210), width=3)
        d.ellipse((cx - 12, cy - 2, cx + 12, cy + 22), fill=(150, 60, 160))
        d.ellipse((cx - 12, cy - 2, cx + 12, cy + 22), outline=(230, 190, 72), width=3)
        d.ellipse((cx - 5, cy + 5, cx + 5, cy + 15), fill=(230, 140, 255))
    elif kind == 'heart':  # выносливость / витальность (❤️)
        d.ellipse((cx - 16, cy - 14, cx, cy + 2), fill=(220, 60, 70))
        d.ellipse((cx, cy - 14, cx + 16, cy + 2), fill=(220, 60, 70))
        d.polygon([(cx - 16, cy - 6), (cx + 16, cy - 6), (cx, cy + 22)], fill=(220, 60, 70))
        d.ellipse((cx - 11, cy - 10, cx - 5, cy - 4), fill=(255, 150, 150))
    elif kind == 'brain':  # интеллект (🧠)
        d.ellipse((cx - 17, cy - 15, cx + 17, cy + 15), fill=(228, 150, 170))
        d.arc((cx - 12, cy - 10, cx + 2, cy + 4), 0, 360, fill=(196, 110, 140), width=2)
        d.arc((cx - 2, cy - 8, cx + 12, cy + 6), 0, 360, fill=(196, 110, 140), width=2)
        d.line((cx, cy - 14, cx, cy + 14), fill=(196, 110, 140), width=2)
    elif kind == 'muscle':  # сила (💪) — гантель
        d.rectangle((cx - 16, cy - 4, cx + 16, cy + 4), fill=(120, 125, 135))
        for bx in (-20, -12, 12, 20):
            d.rounded_rectangle((cx + bx - 3, cy - 13, cx + bx + 3, cy + 13), radius=3, fill=(88, 93, 103))
    elif kind == 'target':  # точность / крит-шанс (🎯)
        d.ellipse((cx - 18, cy - 18, cx + 18, cy + 18), outline=(90, 200, 220), width=4)
        d.line((cx, cy - 24, cx, cy - 6), fill=(90, 200, 220), width=3)
        d.line((cx, cy + 6, cx, cy + 24), fill=(90, 200, 220), width=3)
        d.line((cx - 24, cy, cx - 6, cy), fill=(90, 200, 220), width=3)
        d.line((cx + 6, cy, cx + 24, cy), fill=(90, 200, 220), width=3)
        d.ellipse((cx - 4, cy - 4, cx + 4, cy + 4), fill=(220, 70, 70))
    elif kind == 'clover':  # удача (🍀)
        for ox, oy in ((-7, -7), (7, -7), (-7, 7), (7, 7)):
            d.ellipse((cx + ox - 10, cy + oy - 10, cx + ox + 10, cy + oy + 10), fill=(70, 180, 90))
        d.ellipse((cx - 4, cy - 4, cx + 4, cy + 4), fill=(60, 150, 78))
    elif kind == 'monster':  # PvE-бой (👹) — рогатая морда
        d.ellipse((cx - 18, cy - 16, cx + 18, cy + 14), fill=(150, 120, 170))
        d.polygon([(cx - 16, cy - 12), (cx - 23, cy - 26), (cx - 9, cy - 16)], fill=(120, 95, 140))
        d.polygon([(cx + 16, cy - 12), (cx + 23, cy - 26), (cx + 9, cy - 16)], fill=(120, 95, 140))
        d.ellipse((cx - 11, cy - 8, cx - 3, cy), fill=(232, 82, 60))
        d.ellipse((cx + 3, cy - 8, cx + 11, cy), fill=(232, 82, 60))
        d.polygon([(cx - 10, cy + 4), (cx + 10, cy + 4), (cx + 6, cy + 14), (cx + 3, cy + 6), (cx, cy + 14), (cx - 3, cy + 6), (cx - 6, cy + 14)], fill=(40, 30, 45))
    elif kind == 'anvil':  # крафт (⚒️/⚒)
        d.polygon([(cx - 20, cy - 8), (cx + 14, cy - 8), (cx + 14, cy - 3), (cx + 22, cy - 3), (cx + 12, cy + 6), (cx - 8, cy + 6), (cx - 8, cy + 2), (cx - 20, cy - 2)], fill=(92, 97, 107))
        d.rectangle((cx - 6, cy + 6, cx + 6, cy + 16), fill=(80, 84, 94))
        d.rectangle((cx - 14, cy + 16, cx + 14, cy + 22), fill=(92, 97, 107))
    elif kind == 'star':  # призыв / награда (✨) — звезда
        _star(d, cx, cy, 22, 9, (240, 210, 90))
        _star(d, cx, cy, 12, 5, (255, 242, 182))
    elif kind == 'levelup':  # прокачка (📈/⬆) — стрелка вверх
        d.polygon([(cx, cy - 22), (cx + 18, cy - 2), (cx + 7, cy - 2), (cx + 7, cy + 20), (cx - 7, cy + 20), (cx - 7, cy - 2), (cx - 18, cy - 2)], fill=(90, 200, 120))
    elif kind == 'mage':  # класс Маг (🔮) — магический шар
        d.polygon([(cx - 18, cy + 14), (cx + 18, cy + 14), (cx + 12, cy + 24), (cx - 12, cy + 24)], fill=(88, 68, 118))  # подставка
        d.ellipse((cx - 16, cy - 18, cx + 16, cy + 14), fill=(120, 90, 205))
        d.ellipse((cx - 16, cy - 18, cx + 16, cy + 14), outline=(182, 152, 255), width=2)
        d.ellipse((cx - 10, cy - 13, cx - 2, cy - 5), fill=(215, 195, 255, 190))
        _star(d, cx + 12, cy - 14, 5, 2, (255, 242, 182))
    elif kind == 'archer':  # класс Лучник (🏹) — лук со стрелой
        d.arc((cx - 8, cy - 24, cx + 20, cy + 24), 120, 240, fill=(152, 112, 62), width=4)
        d.line((cx - 4, cy - 22, cx - 4, cy + 22), fill=(220, 220, 210), width=2)
        d.line((cx - 20, cy, cx + 16, cy), fill=(182, 142, 92), width=2)
        d.polygon([(cx + 15, cy - 5), (cx + 24, cy), (cx + 15, cy + 5)], fill=(202, 207, 217))
        d.polygon([(cx - 20, cy - 4), (cx - 13, cy), (cx - 20, cy + 4)], fill=(200, 70, 70))
    elif kind == 'assassin':  # класс Ассасин (🗡) — кинжал
        d.polygon([(cx - 3, cy - 22), (cx + 3, cy - 22), (cx + 2, cy + 8), (cx - 2, cy + 8)], fill=(202, 207, 217))
        d.polygon([(cx - 3, cy - 22), (cx + 3, cy - 22), (cx, cy - 30)], fill=(232, 237, 247))
        d.rectangle((cx - 10, cy + 6, cx + 10, cy + 11), fill=(120, 90, 60))
        d.rectangle((cx - 2, cy + 11, cx + 2, cy + 24), fill=(80, 60, 45))
        d.ellipse((cx - 3, cy + 22, cx + 3, cy + 28), fill=(200, 70, 70))
    elif kind == 'cavalry':  # класс Конница (🐎) — подкова
        d.arc((cx - 15, cy - 16, cx + 15, cy + 16), 150, 30, fill=(162, 132, 76), width=8)
        for a in (160, 200, 340, 20):
            rad = math.radians(a)
            hx = cx + int(math.cos(rad) * 11); hy = cy + int(math.sin(rad) * 11)
            d.ellipse((hx - 2, hy - 2, hx + 2, hy + 2), fill=(70, 55, 32))
    else:
        d.ellipse((cx - 20, cy - 20, cx + 20, cy + 20), fill=(100, 100, 110))
    return img


def main() -> None:
    # Resources
    save_webp(draw_resource_icon('hero_dust'), PUB / 'ui/res/res-hero-dust.webp')
    save_webp(draw_resource_icon('blood_ruby'), PUB / 'ui/res/res-blood-ruby.webp')

    materials = [
        'iron_ore', 'wood_mat', 'stone_dust', 'beast_leather',
        'silver_shard', 'blood_crystal', 'rune_shard', 'magic_essence',
        'boss_heart', 'ancient_seal', 'dragon_shard', 'dark_relic',
    ]
    mat_rarity = {
        'iron_ore': 'common', 'wood_mat': 'common', 'stone_dust': 'common', 'beast_leather': 'common',
        'silver_shard': 'rare', 'blood_crystal': 'rare', 'rune_shard': 'rare', 'magic_essence': 'rare',
        'boss_heart': 'epic', 'ancient_seal': 'epic', 'dragon_shard': 'epic', 'dark_relic': 'epic',
    }
    for mid in materials:
        img = icon_canvas(mat_rarity[mid])
        draw_material_glyph(ImageDraw.Draw(img), mid, ICON // 2, ICON // 2 + 2)
        save_webp(img, PUB / 'materials' / f'{mid}.webp')

    crafted = {
        'leather_armor': 'common', 'sharpening_stone': 'common',
        'blood_amulet': 'rare', 'rune_elixir': 'rare',
        'hero_seal': 'epic', 'dragon_bulwark': 'epic',
    }
    for cid, rar in crafted.items():
        save_webp(draw_item_icon(cid, rar), PUB / 'crafted' / f'{cid}.webp')

    for aid in ('seal_piercing', 'seal_thorns', 'seal_vampire', 'seal_endurance'):
        save_webp(draw_item_icon(aid, 'rare'), PUB / 'amulets' / f'{aid}.webp')

    for cid in ('boss_common_chest', 'boss_rare_chest', 'boss_epic_chest'):
        save_webp(draw_item_icon(cid, 'common' if 'common' in cid else 'rare' if 'rare' in cid else 'epic'), PUB / 'ui/chest' / f'{cid}.webp')

    for b in ('castle', 'altar', 'market', 'forge', 'academy', 'barracks', 'beacon'):
        save_webp(draw_building(b), PUB / 'buildings' / f'{b}.webp')

    ui_misc = [
        'resource_box', 'material_pack', 'xp_scroll', 'crown', 'power',
        'vip', 'gears', 'pickaxe', 'locked', 'sword',
        'potion', 'castle', 'token', 'medal', 'chest', 'friends',
        'hero', 'map', 'tower',
        'chest_bronze', 'chest_silver', 'chest_gold', 'chest_hero', 'chest_legend',
        'shield', 'helm', 'boots', 'ring', 'amulet', 'heart', 'brain', 'muscle',
        'target', 'clover', 'monster', 'anvil', 'star', 'levelup',
        'mage', 'archer', 'assassin', 'cavalry',
    ]
    for kind in ui_misc:
        save_webp(draw_ui_misc_icon(kind), PUB / 'ui' / 'misc' / f'icon-{kind.replace("_", "-")}.webp')

    print('Done — misc game assets generated.')


if __name__ == '__main__':
    main()
