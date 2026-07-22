#!/usr/bin/env python3
"""Генерирует иконки снаряжения (256×256). Common/rare/epic — стилизованные иконки ниже легендарок по качеству."""
import hashlib
import math
import random
import sys
from pathlib import Path

try:
    from PIL import Image, ImageDraw, ImageFilter, ImageFont
except ImportError:
    raise SystemExit('pip install pillow')

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / 'backend' / 'equipment-data.js'
OUT = ROOT / 'frontend' / 'public' / 'images' / 'equipment'
OUT.mkdir(parents=True, exist_ok=True)

SIZE = 256
LEGENDARY_SKIP = {
    'doom_blade', 'godslayer', 'blood_reaver', 'void_armor', 'titan_plate', 'phoenix_mail',
    'divine_crown', 'crown_eternity', 'mind_guard', 'storm_boots', 'boots_of_god', 'void_treads',
    'ring_of_power', 'ring_infinity', 'aegis_ring',
}

COMMON_SKIP = {
    'iron_sword', 'rusty_axe', 'hunter_bow', 'leather_armor', 'iron_cuirass', 'padded_vest',
    'iron_helm', 'bone_helm', 'scout_hood', 'leather_boots', 'runner_boots', 'traveler_boots',
    'copper_ring', 'silver_ring', 'signet_ring',
}

EPIC_SKIP = {
    'chaos_axe', 'dragon_fang', 'soul_reaper', 'plate_armor', 'demon_plate', 'dragon_scale',
    'crown_shadows', 'skull_crown', 'arcane_visage', 'shadow_boots', 'phantom_boots',
    'thunder_steps', 'arcane_ring', 'ring_of_souls', 'star_ring',
}

RARE_SKIP = {
    'steel_blade', 'silver_saber', 'frost_halberd', 'chain_mail', 'scale_armor', 'knight_plate',
    'battle_helm', 'horned_helm', 'mage_circlet', 'swift_boots', 'hunter_boots', 'wind_treads',
    'mystic_ring', 'sage_ring', 'ember_ring',
}

AI_SKIP = LEGENDARY_SKIP | COMMON_SKIP | EPIC_SKIP | RARE_SKIP

RARITY_STYLE = {
    'common': {
        'bg': ((22, 20, 26), (14, 12, 18)),
        'frame': (90, 95, 105),
        'frame_w': 3,
        'glow_alpha': 0,
        'glow_blur': 0,
        'shine': 0.15,
        'ornament': False,
        'saturation': 0.72,
    },
    'rare': {
        'bg': ((18, 28, 42), (10, 16, 28)),
        'frame': (55, 120, 195),
        'frame_w': 4,
        'glow_alpha': 28,
        'glow_blur': 6,
        'shine': 0.28,
        'ornament': False,
        'saturation': 0.88,
    },
    'epic': {
        'bg': ((32, 26, 12), (18, 14, 8)),
        'frame': (230, 185, 60),
        'frame_w': 5,
        'glow_alpha': 42,
        'glow_blur': 10,
        'shine': 0.38,
        'ornament': True,
        'saturation': 0.95,
    },
    'legendary': {
        'bg': ((32, 12, 10), (16, 6, 6)),
        'frame': (190, 55, 40),
        'frame_w': 5,
        'glow_alpha': 55,
        'glow_blur': 14,
        'shine': 0.45,
        'ornament': True,
        'saturation': 1.0,
    },
}

PALETTE = {
    'iron': ((145, 150, 158), (95, 100, 108)),
    'steel': ((175, 182, 195), (115, 122, 135)),
    'silver': ((200, 205, 215), (140, 145, 155)),
    'gold': ((210, 175, 75), (150, 120, 45)),
    'leather': ((120, 82, 52), (85, 58, 36)),
    'bone': ((210, 200, 175), (165, 155, 130)),
    'frost': ((160, 210, 235), (95, 150, 190)),
    'fire': ((235, 120, 55), (170, 70, 30)),
    'shadow': ((75, 65, 95), (45, 38, 62)),
    'chaos': ((180, 55, 75), (110, 30, 45)),
    'arcane': ((130, 95, 210), (80, 55, 150)),
    'nature': ((95, 155, 85), (55, 105, 48)),
}


def parse_recipes():
    text = DATA.read_text(encoding='utf-8')
    start = text.index('const CRAFT_RECIPES = [')
    end = text.index('];', start)
    block = text[start:end + 2]
    items = []
    for chunk in block.split('{'):
        if 'id:' not in chunk:
            continue

        def grab(key):
            i = chunk.find(f"{key}:")
            if i < 0:
                return None
            q = chunk.find("'", i)
            if q < 0:
                return None
            q2 = chunk.find("'", q + 1)
            return chunk[q + 1:q2]

        rid = grab('id')
        if not rid:
            continue
        items.append({
            'id': rid,
            'name': grab('name') or rid,
            'rarity': grab('rarity') or 'common',
            'slot': grab('slot') or 'weapon',
        })
    return items


def rng_for(item_id: str) -> random.Random:
    h = hashlib.md5(item_id.encode()).hexdigest()
    return random.Random(int(h[:8], 16))


def pick_palette(item) -> tuple:
    blob = f"{item['id']} {item['name']}".lower()
    if any(k in blob for k in ('frost', 'лед', 'мороз')):
        return PALETTE['frost']
    if any(k in blob for k in ('dragon', 'дракон', 'phoenix', 'феникс')):
        return PALETTE['fire']
    if any(k in blob for k in ('shadow', 'тен', 'void', 'бездн')):
        return PALETTE['shadow']
    if any(k in blob for k in ('chaos', 'хаос', 'blood', 'кров')):
        return PALETTE['chaos']
    if any(k in blob for k in ('arcane', 'аркана', 'mystic', 'sage', 'маг')):
        return PALETTE['arcane']
    if any(k in blob for k in ('silver', 'серебр')):
        return PALETTE['silver']
    if any(k in blob for k in ('gold', 'золот', 'copper', 'медн')):
        return PALETTE['gold'] if 'gold' in blob or 'золот' in blob else PALETTE['leather']
    if any(k in blob for k in ('leather', 'кожан', 'runner', 'traveler')):
        return PALETTE['leather']
    if any(k in blob for k in ('bone', 'кост')):
        return PALETTE['bone']
    if any(k in blob for k in ('steel', 'сталь', 'iron', 'желез')):
        return PALETTE['steel'] if 'steel' in blob or 'сталь' in blob else PALETTE['iron']
    if item['slot'] == 'ring':
        return PALETTE['gold']
    if item['slot'] == 'boots':
        return PALETTE['leather']
    return PALETTE['iron']


def radial_bg(style) -> Image.Image:
    img = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    c1, c2 = style['bg']
    for r in range(SIZE // 2, 0, -1):
        t = r / (SIZE // 2)
        col = tuple(int(c1[i] * t + c2[i] * (1 - t)) for i in range(3))
        draw.ellipse((SIZE // 2 - r, SIZE // 2 - r, SIZE // 2 + r, SIZE // 2 + r), fill=(*col, 255))
    return img


def add_noise(img: Image.Image, item_id: str, amount: int = 18) -> Image.Image:
    rnd = rng_for(item_id)
    px = img.load()
    for y in range(18, SIZE - 18):
        for x in range(18, SIZE - 18):
            if rnd.random() > 0.92:
                r, g, b, a = px[x, y]
                n = rnd.randint(-amount, amount)
                px[x, y] = (max(0, min(255, r + n)), max(0, min(255, g + n)), max(0, min(255, b + n)), a)
    return img


def draw_frame(draw, style, rarity: str):
    pad = 10
    draw.rounded_rectangle(
        (pad, pad, SIZE - pad, SIZE - pad),
        radius=18,
        fill=(12, 10, 16, 235),
        outline=style['frame'],
        width=style['frame_w'],
    )
    if style['ornament']:
        corners = [(pad + 6, pad + 6), (SIZE - pad - 6, pad + 6), (pad + 6, SIZE - pad - 6), (SIZE - pad - 6, SIZE - pad - 6)]
        for cx, cy in corners:
            draw.ellipse((cx - 5, cy - 5, cx + 5, cy + 5), fill=(*style['frame'], 180))


def draw_weapon(draw, hi, lo, style, variant: str):
    cx = SIZE // 2
    if variant == 'axe':
        draw.polygon([(cx + 8, 58), (cx + 58, 118), (cx + 18, 128), (cx - 8, 88)], fill=hi)
        draw.polygon([(cx - 8, 58), (cx - 58, 118), (cx - 18, 128), (cx + 8, 88)], fill=lo)
        draw.rectangle((cx - 10, 118, cx + 10, 188), fill=(110, 78, 42, 255))
    elif variant == 'bow':
        draw.arc((cx - 58, 70, cx + 20, 200), 270, 90, fill=hi, width=7)
        draw.line((cx - 18, 78, cx - 18, 192), fill=(220, 210, 190, 220), width=2)
        draw.polygon([(cx - 18, 130), (cx + 42, 118), (cx + 42, 142)], fill=lo)
    elif variant == 'halberd':
        draw.rectangle((cx - 5, 62, cx + 5, 196), fill=(95, 70, 40, 255))
        draw.polygon([(cx, 58), (cx + 48, 92), (cx + 8, 108)], fill=hi)
        draw.polygon([(cx, 70), (cx - 36, 100), (cx - 6, 108)], fill=lo)
    elif variant == 'reaper':
        draw.rectangle((cx - 4, 64, cx + 4, 198), fill=(70, 70, 78, 255))
        draw.polygon([(cx - 52, 88), (cx + 52, 88), (cx + 38, 150), (cx - 38, 150)], fill=hi)
    else:  # sword
        draw.polygon([(cx, 56), (cx + 14, 168), (cx, 156), (cx - 14, 168)], fill=hi)
        draw.line((cx - 6, 156, cx + 6, 156), fill=(210, 180, 80, 255), width=3)
        draw.rectangle((cx - 34, 156, cx + 34, 172), fill=lo)
        draw.rectangle((cx - 8, 172, cx + 8, 196), fill=(100, 72, 38, 255))
    if style['shine'] > 0.2:
        draw.line((cx - 2, 70, cx - 2, 150), fill=(255, 255, 255, int(90 * style['shine'])), width=2)


def draw_armor(draw, hi, lo, style, variant: str):
    cx, cy = SIZE // 2, 132
    if variant == 'plate':
        draw.polygon([(cx, 78), (cx + 72, 108), (cx + 62, 188), (cx - 62, 188), (cx - 72, 108)], fill=hi)
        for y in range(108, 180, 16):
            draw.line((cx - 52, y, cx + 52, y), fill=lo, width=2)
    elif variant == 'scale':
        for row in range(5):
            for col in range(5):
                sx = cx - 40 + col * 18
                sy = 92 + row * 16
                draw.ellipse((sx, sy, sx + 14, sy + 10), fill=hi if (row + col) % 2 else lo)
    elif variant == 'vest':
        draw.rounded_rectangle((cx - 58, 88, cx + 58, 188), radius=16, fill=hi)
        draw.line((cx, 88, cx, 188), fill=lo, width=3)
    else:
        draw.polygon([(cx, 82), (cx + 66, 112), (cx + 56, 186), (cx - 56, 186), (cx - 66, 112)], fill=hi)
        draw.ellipse((cx - 22, 108, cx + 22, 152), fill=lo)


def draw_helm(draw, hi, lo, style, variant: str):
    cx = SIZE // 2
    if variant == 'hood':
        draw.polygon([(cx, 78), (cx + 70, 118), (cx + 62, 186), (cx - 62, 186), (cx - 70, 118)], fill=hi)
    elif variant == 'crown':
        pts = [(cx - 56, 150), (cx - 40, 98), (cx - 18, 132), (cx, 88), (cx + 18, 132), (cx + 40, 98), (cx + 56, 150)]
        draw.polygon(pts, fill=hi)
        draw.rectangle((cx - 58, 148, cx + 58, 168), fill=lo)
    elif variant == 'horned':
        draw.ellipse((cx - 58, 98, cx + 58, 188), fill=hi)
        draw.polygon([(cx - 48, 108), (cx - 72, 62), (cx - 36, 100)], fill=lo)
        draw.polygon([(cx + 48, 108), (cx + 72, 62), (cx + 36, 100)], fill=lo)
    elif variant == 'mask':
        draw.ellipse((cx - 60, 96, cx + 60, 182), fill=hi)
        draw.ellipse((cx - 34, 122, cx - 10, 142), fill=(18, 14, 22, 220))
        draw.ellipse((cx + 10, 122, cx + 34, 142), fill=(18, 14, 22, 220))
    else:
        draw.ellipse((cx - 58, 96, cx + 58, 176), fill=hi)
        draw.rectangle((cx - 62, 152, cx + 62, 184), fill=lo)


def draw_boots(draw, hi, lo, style, variant: str):
    cx = SIZE // 2
    if variant == 'pair':
        draw.rounded_rectangle((cx - 62, 108, cx - 8, 188), radius=12, fill=hi)
        draw.rounded_rectangle((cx + 8, 108, cx + 62, 188), radius=12, fill=lo)
    elif variant == 'wing':
        draw.rounded_rectangle((cx - 34, 104, cx + 34, 188), radius=14, fill=hi)
        draw.polygon([(cx + 34, 120), (cx + 72, 108), (cx + 72, 148)], fill=lo)
        draw.polygon([(cx - 34, 120), (cx - 72, 108), (cx - 72, 148)], fill=lo)
    else:
        draw.rounded_rectangle((cx - 38, 104, cx + 38, 188), radius=14, fill=hi)
        draw.rounded_rectangle((cx - 52, 164, cx + 52, 192), radius=8, fill=lo)


def draw_ring(draw, hi, lo, style, variant: str):
    cx, cy = SIZE // 2, 132
    width = 16 if variant == 'signet' else 12
    draw.ellipse((cx - 58, cy - 58, cx + 58, cy + 58), outline=hi, width=width)
    if variant == 'gem':
        draw.ellipse((cx - 18, cy - 22, cx + 18, cy + 14), fill=lo)
        draw.polygon([(cx, cy - 30), (cx + 16, cy - 4), (cx, cy + 16), (cx - 16, cy - 4)], fill=hi)
    elif variant == 'band':
        draw.arc((cx - 58, cy - 58, cx + 58, cy + 58), 200, 340, fill=lo, width=8)
    else:
        draw.ellipse((cx - 22, cy - 22, cx + 22, cy + 22), fill=(*lo[:3], 180))


def weapon_variant(item_id: str) -> str:
    if any(k in item_id for k in ('axe', 'reaver', 'chaos')):
        return 'axe'
    if 'bow' in item_id or 'hunter_bow' in item_id:
        return 'bow'
    if 'halberd' in item_id:
        return 'halberd'
    if 'reaper' in item_id or 'fang' in item_id:
        return 'reaper'
    return 'sword'


def armor_variant(item_id: str) -> str:
    if any(k in item_id for k in ('plate', 'cuirass', 'knight')):
        return 'plate'
    if 'scale' in item_id or 'dragon' in item_id:
        return 'scale'
    if 'vest' in item_id or 'padded' in item_id:
        return 'vest'
    return 'leather'


def helm_variant(item_id: str) -> str:
    if 'hood' in item_id or 'scout' in item_id:
        return 'hood'
    if 'crown' in item_id or 'circlet' in item_id or 'visage' in item_id:
        return 'crown'
    if 'horned' in item_id or 'skull' in item_id:
        return 'horned'
    if 'arcane' in item_id or 'mind' in item_id:
        return 'mask'
    return 'helm'


def boots_variant(item_id: str) -> str:
    if any(k in item_id for k in ('runner', 'traveler', 'hunter', 'swift', 'wind', 'thunder', 'storm')):
        return 'pair'
    if any(k in item_id for k in ('phantom', 'shadow', 'void')):
        return 'wing'
    return 'boot'


def ring_variant(item_id: str) -> str:
    if 'signet' in item_id:
        return 'signet'
    if any(k in item_id for k in ('mystic', 'arcane', 'star', 'ember', 'souls')):
        return 'gem'
    if any(k in item_id for k in ('sage', 'silver', 'copper')):
        return 'band'
    return 'plain'


def desaturate(rgb, factor: float):
    g = int(rgb[0] * 0.299 + rgb[1] * 0.587 + rgb[2] * 0.114)
    return tuple(int(c * factor + g * (1 - factor)) for c in rgb)


def draw_item(item):
    rarity = item['rarity']
    style = RARITY_STYLE.get(rarity, RARITY_STYLE['common'])
    hi, lo = pick_palette(item)
    sat = style['saturation']
    hi = desaturate(hi, sat) + (255,)
    lo = desaturate(lo, sat) + (255,)

    img = radial_bg(style)
    if style['glow_alpha'] > 0:
        glow = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
        gd = ImageDraw.Draw(glow)
        gd.ellipse((36, 36, SIZE - 36, SIZE - 36), fill=(*style['frame'], style['glow_alpha']))
        glow = glow.filter(ImageFilter.GaussianBlur(style['glow_blur']))
        img = Image.alpha_composite(img, glow)

    draw = ImageDraw.Draw(img)
    draw_frame(draw, style, rarity)

    slot = item['slot']
    iid = item['id']
    if slot == 'weapon':
        draw_weapon(draw, hi, lo, style, weapon_variant(iid))
    elif slot == 'armor':
        draw_armor(draw, hi, lo, style, armor_variant(iid))
    elif slot == 'helm':
        draw_helm(draw, hi, lo, style, helm_variant(iid))
    elif slot == 'boots':
        draw_boots(draw, hi, lo, style, boots_variant(iid))
    else:
        draw_ring(draw, hi, lo, style, ring_variant(iid))

    # rarity pip — слабее у common, ярче у epic; у легендарок процедурный вариант не используется
    pip_colors = {'common': (130, 135, 145), 'rare': (70, 150, 230), 'epic': (230, 185, 60), 'legendary': (220, 80, 50)}
    pip = pip_colors.get(rarity, (130, 135, 145))
    draw.ellipse((SIZE - 34, 18, SIZE - 18, 34), fill=(*pip, 220))

    img = add_noise(img, item['id'], amount=10 if rarity == 'common' else 14)

    return img


def main():
    items = parse_recipes()
    only_ids = set(sys.argv[1:]) if len(sys.argv) > 1 else None
    if only_ids:
        targets = [i for i in items if i['id'] in only_ids]
    else:
        targets = [i for i in items if i['id'] not in AI_SKIP]
    print(f'Generating {len(targets)} equipment icons → {OUT}')
    for item in targets:
        path = OUT / f"{item['id']}.png"
        draw_item(item).save(path, 'PNG', optimize=True)
        print(f"  {item['rarity']:10} {item['id']}")
    print('Done.')


if __name__ == '__main__':
    main()
