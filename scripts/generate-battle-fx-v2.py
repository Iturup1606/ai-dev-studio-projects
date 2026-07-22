#!/usr/bin/env python3
"""
High-quality 2D battle FX sprites for Age of Blood.
Outputs WebP to frontend/public/images/battle-fx/
"""
import math
import random
from pathlib import Path

try:
    from PIL import Image, ImageDraw, ImageFilter, ImageChops
except ImportError:
    raise SystemExit('pip install pillow')

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'frontend' / 'public' / 'images' / 'battle-fx'
OUT.mkdir(parents=True, exist_ok=True)
random.seed(42)


def save_webp(img: Image.Image, name: str, quality: int = 88) -> None:
    path = OUT / f'{name}.webp'
    img.save(path, 'WEBP', quality=quality, method=6)
    print(f'  ✓ {name}.webp ({img.width}x{img.height})')


def layer(w: int, h: int) -> Image.Image:
    return Image.new('RGBA', (w, h), (0, 0, 0, 0))


def glow_blob(cx, cy, r, color, alpha=180, blur=4):
    img = layer(r * 2 + blur * 4, r * 2 + blur * 4)
    d = ImageDraw.Draw(img)
    d.ellipse((blur * 2, blur * 2, blur * 2 + r * 2, blur * 2 + r * 2), fill=(*color[:3], alpha))
    img = img.filter(ImageFilter.GaussianBlur(blur))
    return img, cx - r - blur * 2, cy - r - blur * 2


def paste_center(base: Image.Image, overlay: Image.Image, ox: int, oy: int):
    base.alpha_composite(overlay, (ox, oy))


def radial_patch(size, inner, outer, rings=5, stretch_y=0.55, scratches=False):
    img = layer(size, size)
    cx, cy = size // 2, size // 2 + 8
    for i in range(rings):
        t = i / max(1, rings - 1)
        r = int(size * 0.42 * (1 - t * 0.55))
        a = int(220 * (1 - t) ** 1.4)
        col = tuple(int(inner[j] * (1 - t) + outer[j] * t) for j in range(3))
        glow, gx, gy = glow_blob(r, r, r, col, alpha=min(255, a), blur=3 + i)
        paste_center(img, glow, cx - r + gx, cy - int(r * stretch_y) + gy)

    d = ImageDraw.Draw(img)
    for angle in range(0, 360, 22):
        rad = math.radians(angle)
        x1 = cx + int(math.cos(rad) * size * 0.08)
        y1 = cy + int(math.sin(rad) * size * 0.04)
        x2 = cx + int(math.cos(rad) * size * 0.38)
        y2 = cy + int(math.sin(rad) * size * 0.18)
        d.line((x1, y1, x2, y2), fill=(*outer[:3], 35), width=1)

    if scratches:
        for _ in range(14):
            a = random.uniform(0, math.pi * 2)
            d0 = random.randint(8, 28)
            x1 = cx + int(math.cos(a) * d0)
            y1 = cy + int(math.sin(a) * d0 * stretch_y)
            x2 = cx + int(math.cos(a) * (d0 + random.randint(12, 36)))
            y2 = cy + int(math.sin(a) * (d0 + random.randint(12, 36)) * stretch_y)
            d.line((x1, y1, x2, y2), fill=(40, 30, 20, 90), width=random.randint(1, 2))

    return img.filter(ImageFilter.GaussianBlur(0.6))


def impact_burst(size, hot, mid, cool, sparks=16, shockwaves=3):
    img = layer(size, size)
    cx, cy = size // 2, size // 2
    d = ImageDraw.Draw(img)

    for sw in range(shockwaves):
        r = int(size * 0.18 * (sw + 1))
        a = 200 - sw * 55
        d.ellipse((cx - r, cy - r, cx + r, cy + r), outline=(*mid[:3], a), width=3 - sw)

    for r, a, col in [
        (int(size * 0.38), 240, hot),
        (int(size * 0.26), 200, mid),
        (int(size * 0.14), 160, cool),
        (int(size * 0.06), 255, (255, 255, 255)),
    ]:
        glow, gx, gy = glow_blob(r, r, r, col, alpha=a, blur=2)
        paste_center(img, glow, cx - r + gx, cy - r + gy)

    for i in range(sparks):
        ang = math.radians(i * (360 / sparks) + random.uniform(-8, 8))
        dist = random.randint(int(size * 0.12), int(size * 0.44))
        x2 = cx + int(math.cos(ang) * dist)
        y2 = cy + int(math.sin(ang) * dist)
        d.line((cx, cy, x2, y2), fill=(*hot[:3], random.randint(120, 220)), width=random.randint(1, 3))

    for _ in range(24):
        ang = random.uniform(0, math.pi * 2)
        dist = random.randint(4, int(size * 0.35))
        px = cx + int(math.cos(ang) * dist)
        py = cy + int(math.sin(ang) * dist)
        pr = random.randint(1, 3)
        d.ellipse((px - pr, py - pr, px + pr, py + pr), fill=(*hot[:3], random.randint(80, 200)))

    return img.filter(ImageFilter.GaussianBlur(0.4))


def slash_arc_img(w=192, h=128):
    img = layer(w, h)
    d = ImageDraw.Draw(img)
    cx, cy = w // 2, h // 2 + 10
    for width, alpha, col in [(18, 60, (80, 60, 40)), (12, 140, (240, 220, 180)), (6, 220, (255, 250, 230))]:
        d.arc((cx - 70, cy - 50, cx + 70, cy + 40), 200, 340, fill=(*col, alpha), width=width)
    for i in range(8):
        t = i / 7
        ang = math.radians(200 + t * 140)
        x1 = cx + int(math.cos(ang) * 30)
        y1 = cy + int(math.sin(ang) * 22)
        x2 = cx + int(math.cos(ang) * (55 + i * 3))
        y2 = cy + int(math.sin(ang) * (38 + i * 2))
        d.line((x1, y1, x2, y2), fill=(255, 240, 200, 180 - i * 15), width=3 - i // 3)
    dust = layer(w, h)
    dd = ImageDraw.Draw(dust)
    dd.ellipse((cx - 40, cy + 18, cx + 40, cy + 32), fill=(140, 110, 70, 120))
    dust = dust.filter(ImageFilter.GaussianBlur(4))
    img = Image.alpha_composite(dust, img)
    return img


def ground_crack(w=256, h=96):
    img = layer(w, h)
    d = ImageDraw.Draw(img)
    pts = [(12, h - 28), (48, h - 32), (78, h - 18), (110, h - 36), (148, h - 22), (188, h - 34), (228, h - 26)]
    for width, alpha in [(6, 50), (4, 120), (2, 200)]:
        d.line(pts, fill=(30, 22, 15, alpha), width=width, joint='curve')
    for x, y in pts[1:-1]:
        d.line((x, y, x + random.randint(-8, 8), y + random.randint(6, 16)), fill=(30, 22, 15, 140), width=2)
    dust = layer(w, h)
    dd = ImageDraw.Draw(dust)
    for x, y in pts:
        dd.ellipse((x - 6, y - 4, x + 6, y + 8), fill=(120, 95, 60, 90))
    dust = dust.filter(ImageFilter.GaussianBlur(3))
    return Image.alpha_composite(dust, img)


def projectile_orb(size, inner, outer, trail=True):
    img = layer(size, size)
    cx, cy = size // 2, size // 2
    for r, a, c in [(size // 3, 200, outer), (size // 5, 240, inner), (size // 10, 255, (255, 255, 255))]:
        glow, gx, gy = glow_blob(r, r, r, c, alpha=a, blur=2)
        paste_center(img, glow, cx - r + gx, cy - r + gy)
    if trail:
        d = ImageDraw.Draw(img)
        d.polygon([(cx + size // 5, cy), (cx + size // 2 + 8, cy - 6), (cx + size // 2 + 8, cy + 6)], fill=(*outer[:3], 180))
    return img


def weapon_sprite(size, kind):
    img = layer(size, size)
    d = ImageDraw.Draw(img)
    cx, cy = size // 2, size // 2
    if kind == 'axe':
        d.polygon([(cx + 8, cy - 22), (cx + 26, cy - 6), (cx + 10, cy + 8), (cx - 4, cy - 2)], fill=(200, 205, 215, 255))
        d.polygon([(cx - 6, cy - 4), (cx - 18, cy + 20), (cx - 2, cy + 6)], fill=(160, 165, 175, 255))
        d.rectangle((cx - 3, cy - 18, cx + 3, cy + 22), fill=(90, 60, 30, 255))
    elif kind == 'hammer':
        d.rectangle((cx - 16, cy - 20, cx + 16, cy - 6), fill=(170, 175, 185, 255))
        d.rectangle((cx - 5, cy - 6, cx + 5, cy + 24), fill=(100, 70, 40, 255))
        d.rectangle((cx - 16, cy - 20, cx + 16, cy - 6), outline=(120, 125, 135, 255), width=2)
    elif kind == 'ice-bolt':
        d.polygon([(cx + 14, cy), (cx + 28, cy - 5), (cx + 28, cy + 5)], fill=(180, 230, 255, 230))
        d.ellipse((cx - 8, cy - 8, cx + 8, cy + 8), fill=(220, 245, 255, 255))
        for a in range(0, 360, 45):
            rad = math.radians(a)
            d.line((cx, cy, cx + int(math.cos(rad) * 12), cy + int(math.sin(rad) * 12)), fill=(240, 250, 255, 200), width=1)
    return img.filter(ImageFilter.GaussianBlur(0.3))


def status_icon(name, accent, draw_fn, buff=False):
    size = 96
    img = layer(size, size)
    d = ImageDraw.Draw(img)
    pad = 4
    bg = (12, 16, 22, 250)
    border = (90, 220, 130, 255) if buff else (230, 80, 70, 255)
    if accent:
        border = (*accent[:3], 255)
    d.rounded_rectangle((pad, pad, size - pad, size - pad), radius=14, fill=bg, outline=border, width=3)
    inner = (*accent[:3], 45)
    d.rounded_rectangle((pad + 6, pad + 6, size - pad - 6, size - pad - 6), radius=10, fill=inner)
    draw_fn(d, size // 2, size // 2 + 2)
    glow = img.filter(ImageFilter.GaussianBlur(5))
    out = layer(size, size)
    out = Image.alpha_composite(out, glow)
    return Image.alpha_composite(out, img)


def draw_snowflake(d, cx, cy):
    for a in range(0, 360, 60):
        rad = math.radians(a)
        d.line((cx, cy, cx + int(math.cos(rad) * 26), cy + int(math.sin(rad) * 26)), fill=(180, 230, 255, 255), width=3)


def draw_flame(d, cx, cy):
    d.polygon([(cx, cy - 24), (cx + 14, cy + 12), (cx, cy + 20), (cx - 14, cy + 12)], fill=(255, 90, 25, 255))
    d.polygon([(cx, cy - 16), (cx + 8, cy + 4), (cx, cy + 12), (cx - 8, cy + 4)], fill=(255, 210, 60, 255))


def draw_skull(d, cx, cy):
    d.ellipse((cx - 14, cy - 16, cx + 14, cy + 4), fill=(90, 200, 110, 255))
    d.ellipse((cx - 8, cy - 6, cx - 3, cy), fill=(15, 25, 15, 255))
    d.ellipse((cx + 3, cy - 6, cx + 8, cy), fill=(15, 25, 15, 255))


def draw_stars(d, cx, cy):
    for ox, oy in [(-12, -10), (12, -10), (0, 12)]:
        d.polygon([(cx + ox, cy + oy - 12), (cx + ox + 5, cy + oy), (cx + ox, cy + oy + 12), (cx + ox - 5, cy + oy)], fill=(255, 220, 70, 255))


def draw_shield(d, cx, cy):
    d.polygon([(cx, cy - 22), (cx + 16, cy - 10), (cx + 14, cy + 14), (cx, cy + 22), (cx - 14, cy + 14), (cx - 16, cy - 10)], fill=(90, 160, 255, 255))


def draw_heart(d, cx, cy):
    d.ellipse((cx - 14, cy - 12, cx, cy), fill=(80, 210, 120, 255))
    d.ellipse((cx, cy - 12, cx + 14, cy), fill=(80, 210, 120, 255))
    d.polygon([(cx - 14, cy - 2), (cx + 14, cy - 2), (cx, cy + 18)], fill=(80, 210, 120, 255))


def draw_bolt(d, cx, cy):
    d.polygon([(cx + 4, cy - 22), (cx - 12, cy + 2), (cx + 4, cy + 2), (cx - 6, cy + 22), (cx + 14, cy - 6), (cx, cy - 6)], fill=(255, 220, 70, 255))


def draw_blind(d, cx, cy):
    d.ellipse((cx - 16, cy - 12, cx + 16, cy + 12), fill=(55, 60, 70, 255))
    d.line((cx - 18, cy + 14, cx + 18, cy - 14), fill=(240, 240, 240, 255), width=4)


def draw_crystal(d, cx, cy):
    d.polygon([(cx, cy - 24), (cx + 14, cy), (cx, cy + 24), (cx - 14, cy)], fill=(150, 220, 255, 255))


def draw_curse(d, cx, cy):
    for i in range(3):
        r = 10 + i * 7
        d.arc((cx - r, cy - r, cx + r, cy + r), 30 + i * 40, 200 + i * 40, fill=(190, 110, 255, 220), width=3)


def draw_silence(d, cx, cy):
    d.ellipse((cx - 16, cy - 12, cx + 16, cy + 12), fill=(190, 60, 60, 255))
    d.line((cx - 18, cy + 14, cx + 18, cy - 14), fill=(255, 255, 255, 255), width=4)


def draw_sword(d, cx, cy):
    d.polygon([(cx + 2, cy - 18), (cx + 6, cy - 18), (cx + 4, cy + 10), (cx, cy + 10)], fill=(230, 230, 240, 255))
    d.rectangle((cx - 10, cy + 8, cx + 10, cy + 12), fill=(190, 150, 60, 255))


def draw_magic(d, cx, cy):
    d.ellipse((cx - 12, cy - 12, cx + 12, cy + 12), fill=(130, 90, 230, 255))
    for a in range(0, 360, 72):
        rad = math.radians(a)
        x2 = cx + int(math.cos(rad) * 18)
        y2 = cy + int(math.sin(rad) * 18)
        d.ellipse((x2 - 4, y2 - 4, x2 + 4, y2 + 4), fill=(210, 170, 255, 255))


def draw_heal_cross(d, cx, cy):
    d.rectangle((cx - 4, cy - 18, cx + 4, cy + 18), fill=(100, 230, 150, 255))
    d.rectangle((cx - 18, cy - 4, cx + 18, cy + 4), fill=(100, 230, 150, 255))


def main():
    print('Generating battle FX v2 →', OUT)
    S = 256

    patches = {
        'ice-patch': ((200, 240, 255), (70, 150, 220)),
        'fire-patch': ((255, 200, 80), (220, 50, 15)),
        'poison-patch': ((120, 230, 130), (30, 120, 50)),
        'lightning-patch': ((255, 255, 200), (100, 180, 255)),
        'heal-patch': ((150, 255, 190), (40, 170, 100)),
        'shield-patch': ((180, 220, 255), (60, 120, 220)),
        'dark-patch': ((100, 50, 140), (20, 5, 40)),
        'arcane-patch': ((200, 160, 255), (80, 40, 180)),
        'physical-patch': ((220, 190, 140), (120, 90, 50)),
        'buff-patch': ((255, 230, 120), (210, 150, 30)),
        'holy-patch': ((255, 250, 200), (255, 210, 80)),
        'wind-patch': ((200, 240, 255), (80, 180, 230)),
        'earth-patch': ((180, 140, 90), (90, 60, 30)),
    }
    for name, (inner, outer) in patches.items():
        scratches = name in ('physical-patch', 'earth-patch', 'fire-patch')
        save_webp(radial_patch(S, inner, outer, scratches=scratches), name)

  # ultimate ring burst
    ult = radial_patch(S, (255, 220, 100), (255, 50, 70), rings=6)
    d = ImageDraw.Draw(ult)
    cx = S // 2
    for angle in range(0, 360, 30):
        rad = math.radians(angle)
        x2 = cx + int(math.cos(rad) * S * 0.44)
        y2 = cx + int(math.sin(rad) * S * 0.22)
        d.line((cx, cx, x2, y2), fill=(255, 240, 160, 160), width=2)
    save_webp(ult, 'ultimate-patch')

    impacts = {
        'impact-ice': ((240, 250, 255), (120, 200, 255), (60, 140, 220)),
        'impact-fire': ((255, 250, 200), (255, 120, 30), (255, 40, 10)),
        'impact-lightning': ((255, 255, 220), (255, 240, 80), (120, 180, 255)),
        'impact-physical': ((255, 240, 200), (200, 150, 80), (120, 80, 40)),
        'impact-arcane': ((240, 220, 255), (160, 100, 255), (80, 20, 180)),
        'impact-ultimate': ((255, 240, 180), (255, 80, 60), (255, 20, 40)),
    }
    for name, colors in impacts.items():
        save_webp(impact_burst(192, *colors), name)

    save_webp(impact_burst(224, (255, 255, 240), (220, 180, 100), (140, 90, 40), sparks=24, shockwaves=4), 'impact-slam')
    save_webp(slash_arc_img(), 'slash-arc')
    save_webp(ground_crack(), 'ground-crack')

    save_webp(projectile_orb(96, (255, 255, 220), (255, 100, 20)), 'proj-fire')
    save_webp(projectile_orb(96, (230, 250, 255), (80, 180, 240)), 'proj-ice')
    save_webp(weapon_sprite(96, 'ice-bolt'), 'proj-ice-bolt')
    bolt_base = projectile_orb(96, (255, 255, 200), (255, 230, 60), trail=False)
    bolt = layer(96, 96)
    bd = ImageDraw.Draw(bolt)
    cx, cy = 48, 48
    bd.polygon([(cx + 6, cy - 20), (cx - 8, cy + 2), (cx + 2, cy + 2), (cx - 6, cy + 22), (cx + 10, cy - 4), (cx, cy - 4)], fill=(255, 255, 200, 255))
    save_webp(Image.alpha_composite(bolt_base, bolt), 'proj-lightning')
    save_webp(weapon_sprite(96, 'axe'), 'proj-axe')
    save_webp(weapon_sprite(96, 'hammer'), 'proj-hammer')

    statuses = [
        ('slow', (140, 210, 240), draw_snowflake, False),
        ('burn', (255, 110, 50), draw_flame, False),
        ('poison', (100, 210, 120), draw_skull, False),
        ('stun', (255, 220, 70), draw_stars, False),
        ('shield', (100, 180, 255), draw_shield, True),
        ('regen', (100, 210, 120), draw_heart, True),
        ('buff', (255, 210, 70), draw_bolt, True),
        ('blind', (160, 170, 180), draw_blind, False),
        ('freeze', (170, 220, 255), draw_crystal, False),
        ('curse', (190, 110, 255), draw_curse, False),
        ('silence', (230, 90, 90), draw_silence, False),
    ]
    for name, accent, fn, buff in statuses:
        save_webp(status_icon(name, accent, fn, buff), f'status-{name}')

    save_webp(status_icon('attack', (255, 200, 80), draw_sword, True), 'action-attack')
    save_webp(status_icon('skill', (170, 120, 255), draw_magic, True), 'action-skill')
    save_webp(status_icon('heal', (100, 230, 150), draw_heal_cross, True), 'action-heal')

    print('Done.')


if __name__ == '__main__':
    main()
