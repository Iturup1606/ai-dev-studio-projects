#!/usr/bin/env python3
"""Generate rich skill icon PNGs for all hero abilities in HEROES_CATALOG."""
import json
import math
import re
from pathlib import Path

try:
    from PIL import Image, ImageDraw, ImageFilter
except ImportError:
    raise SystemExit('pip install pillow')

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / 'frontend' / 'src' / 'App.jsx'
OUT = ROOT / 'frontend' / 'public' / 'images' / 'skills'
SIZE = 192

TRANSLIT = {
    'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'e',
    'ж': 'zh', 'з': 'z', 'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm',
    'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u',
    'ф': 'f', 'х': 'h', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'sch',
    'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya',
}

SLOT_BORDER = {
    1: ((90, 110, 130), (140, 160, 180)),
    2: ((120, 90, 50), (212, 168, 75)),
    3: ((80, 50, 140), (160, 120, 255)),
    4: ((160, 50, 40), (255, 200, 80)),
}


def slugify(name: str) -> str:
    out = []
    for ch in name.lower():
        if ch in TRANSLIT:
            out.append(TRANSLIT[ch])
        elif ch.isascii() and ch.isalnum():
            out.append(ch)
        elif ch in ' -_':
            out.append('-')
    return re.sub(r'-+', '-', ''.join(out)).strip('-') or 'skill'


def skill_hash(name: str) -> int:
    h = 0
    for c in name:
        h = (h * 31 + ord(c)) & 0xFFFFFFFF
    return h


def extract_skills() -> list[dict]:
    text = APP.read_text(encoding='utf-8')
    start = text.index('const HEROES_CATALOG = [')
    end = text.index('];\n\n// ── Быстрый поиск', start)
    block = text[start:end]
    skills, seen = [], set()
    for m in re.finditer(r"slot: (\d+), icon: '([^']*)', name: '([^']+)'", block):
        slot, icon, name = m.groups()
        if name in seen:
            continue
        seen.add(name)
        skills.append({'slot': int(slot), 'icon': icon, 'name': name})
    return sorted(skills, key=lambda s: s['name'])


def theme_for(name: str) -> str:
    n = name.lower()
    rules = [
        (r'лед|мороз|замороз|снеж|холод|вьюг', 'ice'),
        (r'огн|плам|изверж|раскал|пыла|жар', 'fire'),
        (r'молн|гром|шторм|гроз|элект|торнадо', 'lightning'),
        (r'яд|отрав|зелье', 'poison'),
        (r'исцел|живая вода|лечит|волна исцел|восстан|благослов', 'heal'),
        (r'щит|блок|стена|барьер|оплот|кожа', 'shield'),
        (r'свет|луч|ореол|небес|священ|божеств', 'holy'),
        (r'тьм|проклят|бездн|тенев|поглощ|хаос', 'dark'),
        (r'ветер|ураган|вихр|порыв|буря', 'wind'),
        (r'камен|земл|скал|гора|обвал', 'earth'),
        (r'стрел|лук|выстрел|очеред', 'bow'),
        (r'конниц|кавалер|всадник|таран|конь', 'cavalry'),
        (r'ультим|апокалипс|гнев|конец|божественн', 'ultimate'),
        (r'клич|ярость|прилив|усил|аура|маршал', 'buff'),
        (r'магич|аркан|звёзд|звезд|чар', 'arcane'),
    ]
    for pat, theme in rules:
        if re.search(pat, n):
            return theme
    return 'physical'


THEMES = {
    'ice':       ((25, 70, 120), (70, 160, 220), (180, 230, 255)),
    'fire':      ((100, 30, 10), (220, 80, 30), (255, 210, 90)),
    'lightning': ((60, 50, 100), (200, 170, 50), (255, 255, 200)),
    'poison':    ((20, 70, 30), (60, 170, 80), (170, 255, 150)),
    'heal':      ((15, 80, 50), (50, 190, 110), (180, 255, 210)),
    'shield':    ((25, 50, 100), (70, 130, 220), (190, 220, 255)),
    'holy':      ((100, 80, 20), (230, 200, 70), (255, 250, 210)),
    'dark':      ((30, 15, 50), (90, 40, 120), (180, 120, 220)),
    'wind':      ((30, 80, 110), (90, 180, 230), (210, 245, 255)),
    'earth':     ((55, 38, 22), (140, 100, 55), (220, 190, 130)),
    'bow':       ((40, 65, 30), (120, 160, 70), (210, 235, 150)),
    'cavalry':   ((70, 45, 20), (190, 140, 55), (255, 220, 140)),
    'ultimate':  ((110, 25, 35), (240, 70, 50), (255, 210, 90)),
    'buff':      ((90, 65, 15), (230, 180, 45), (255, 240, 160)),
    'arcane':    ((45, 25, 100), (130, 80, 220), (220, 190, 255)),
    'physical':  ((45, 35, 28), (150, 120, 85), (235, 215, 175)),
}


def shift_rgb(rgb, hue_shift):
    r, g, b = rgb
    # simple hue nudge via rotation in color space
    t = hue_shift / 360.0 * math.pi * 2
    return (
        int(min(255, max(0, r + math.sin(t) * 18))),
        int(min(255, max(0, g + math.sin(t + 2) * 18))),
        int(min(255, max(0, b + math.sin(t + 4) * 18))),
    )


def draw_symbol(draw, theme: str, cx: int, cy: int, scale: float = 1.0):
    s = scale
    if theme == 'ice':
        for a in range(0, 360, 60):
            rad = math.radians(a)
            draw.line((cx, cy, cx + int(math.cos(rad) * 34 * s), cy + int(math.sin(rad) * 34 * s)),
                      fill=(220, 245, 255, 255), width=int(4 * s))
    elif theme == 'fire':
        draw.polygon([(cx, cy - 34 * s), (cx + 18 * s, cy + 14 * s), (cx, cy + 26 * s), (cx - 18 * s, cy + 14 * s)],
                     fill=(255, 100, 30, 255))
        draw.ellipse((cx - 10 * s, cy - 8 * s, cx + 10 * s, cy + 10 * s), fill=(255, 230, 100, 255))
    elif theme == 'lightning':
        draw.polygon([(cx + 5 * s, cy - 32 * s), (cx - 14 * s, cy + 4 * s), (cx + 4 * s, cy + 4 * s),
                      (cx - 8 * s, cy + 32 * s), (cx + 16 * s, cy - 6 * s), (cx, cy - 6 * s)],
                     fill=(255, 255, 160, 255))
    elif theme == 'heal':
        draw.rounded_rectangle((cx - 6 * s, cy - 28 * s, cx + 6 * s, cy + 28 * s), radius=int(3 * s), fill=(90, 230, 140, 255))
        draw.rounded_rectangle((cx - 28 * s, cy - 6 * s, cx + 28 * s, cy + 6 * s), radius=int(3 * s), fill=(90, 230, 140, 255))
    elif theme == 'shield':
        draw.polygon([(cx, cy - 30 * s), (cx + 22 * s, cy - 12 * s), (cx + 18 * s, cy + 18 * s),
                      (cx, cy + 30 * s), (cx - 18 * s, cy + 18 * s), (cx - 22 * s, cy - 12 * s)],
                     fill=(90, 160, 255, 255), outline=(200, 230, 255, 255))
    elif theme == 'bow':
        draw.arc((cx - 28 * s, cy - 28 * s, cx + 28 * s, cy + 28 * s), 300, 60, fill=(230, 210, 150, 255), width=int(4 * s))
        draw.line((cx - 22 * s, cy, cx + 22 * s, cy), fill=(200, 180, 120, 255), width=int(2 * s))
    elif theme == 'ultimate':
        for a in range(0, 360, 45):
            rad = math.radians(a)
            draw.line((cx, cy, cx + int(math.cos(rad) * 36 * s), cy + int(math.sin(rad) * 36 * s)),
                      fill=(255, 210, 80, 230), width=int(3 * s))
        draw.ellipse((cx - 12 * s, cy - 12 * s, cx + 12 * s, cy + 12 * s), fill=(255, 255, 220, 255))
    else:
        draw.polygon([(cx + 3 * s, cy - 30 * s), (cx + 10 * s, cy - 30 * s), (cx + 7 * s, cy + 16 * s), (cx, cy + 16 * s)],
                     fill=(230, 220, 200, 255))
        draw.rectangle((cx - 16 * s, cy + 14 * s, cx + 16 * s, cy + 22 * s), fill=(180, 140, 60, 255))


def make_icon(name: str, slot: int) -> Image.Image:
    theme = theme_for(name)
    dark, mid, light = THEMES[theme]
    h = skill_hash(name)
    hue_shift = (h % 360)
    dark, mid, light = shift_rgb(dark, hue_shift), shift_rgb(mid, hue_shift), shift_rgb(light, hue_shift)
    border_dark, border_light = SLOT_BORDER.get(slot, SLOT_BORDER[2])

    img = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    pad = 8

    # outer glow
    glow = Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse((pad - 4, pad - 4, SIZE - pad + 4, SIZE - pad + 4), fill=(*mid, 90))
    glow = glow.filter(ImageFilter.GaussianBlur(8))

    # frame
    draw.rounded_rectangle((pad, pad, SIZE - pad, SIZE - pad), radius=22,
                           fill=(*dark, 255), outline=border_light, width=4)
    draw.rounded_rectangle((pad + 5, pad + 5, SIZE - pad - 5, SIZE - pad - 5), radius=16,
                           outline=(*border_dark, 180), width=2)

    # inner radial
    for r, alpha in [(70, 35), (58, 55), (46, 85), (34, 110)]:
        draw.ellipse((SIZE // 2 - r, SIZE // 2 - r, SIZE // 2 + r, SIZE // 2 + r),
                     fill=(*mid, alpha))

    # corner gems
    for ox, oy in [(pad + 12, pad + 12), (SIZE - pad - 12, pad + 12),
                   (pad + 12, SIZE - pad - 12), (SIZE - pad - 12, SIZE - pad - 12)]:
        draw.ellipse((ox - 4, oy - 4, ox + 4, oy + 4), fill=(*light, 200))

    draw_symbol(draw, theme, SIZE // 2, SIZE // 2 + 2, scale=1.0 + (h % 5) * 0.04)

    # sparkles
    for i in range(8):
        ang = math.radians((h % 360) + i * 47)
        dist = 58 + (i % 3) * 6
        px = SIZE // 2 + int(math.cos(ang) * dist)
        py = SIZE // 2 + int(math.sin(ang) * dist)
        draw.ellipse((px - 3, py - 3, px + 3, py + 3), fill=(*light, 160 + (i % 3) * 30))

    if slot == 4:
        draw.arc((pad + 2, pad + 2, SIZE - pad - 2, SIZE - pad - 2), 0, 360,
                 fill=(255, 220, 100, 200), width=3)

    out = Image.alpha_composite(Image.new('RGBA', (SIZE, SIZE), (0, 0, 0, 0)), glow)
    out = Image.alpha_composite(out, img)
    sharp = out.filter(ImageFilter.SHARPEN)
    return Image.blend(out, sharp, 0.35)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    skills = extract_skills()
    manifest = {}
    for s in skills:
        slug = slugify(s['name'])
        path = OUT / f'{slug}.png'
        make_icon(s['name'], s['slot']).save(path, optimize=True)
        manifest[s['name']] = {'slug': slug, 'theme': theme_for(s['name']), 'slot': s['slot'], 'icon': s['icon']}
    (OUT / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f'Done: {len(skills)} skill icons → {OUT}')


if __name__ == '__main__':
    main()
