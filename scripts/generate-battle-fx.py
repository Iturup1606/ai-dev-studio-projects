#!/usr/bin/env python3
"""Battle FX overlay PNGs — ground patches, status icons, projectiles, impacts."""
from pathlib import Path
import math

try:
    from PIL import Image, ImageDraw, ImageFilter
except ImportError:
    raise SystemExit('pip install pillow')

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'frontend' / 'public' / 'images' / 'battle-fx'
OUT.mkdir(parents=True, exist_ok=True)

PATCH_SIZE = 128
ICON_SIZE = 80
PROJ_SIZE = 56
IMPACT_SIZE = 96


def save(img, name):
    path = OUT / name
    img.save(path, optimize=True)
    print('wrote', path)


def radial_blob(color_inner, color_outer, name, cx_off=0, cy_off=8, stretch_y=0.5):
    img = Image.new('RGBA', (PATCH_SIZE, PATCH_SIZE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, cy = PATCH_SIZE // 2 + cx_off, PATCH_SIZE // 2 + cy_off
    for r, alpha in [(58, 0), (48, 40), (38, 90), (28, 160), (18, 200), (8, 120)]:
        c = (*color_inner[:3], min(255, alpha))
        draw.ellipse((cx - r, cy - int(r * stretch_y), cx + r, cy + int(r * stretch_y)), fill=c)
    img = img.filter(ImageFilter.GaussianBlur(3))
    save(img, f'{name}.png')


def ring_blob(color, name, inner=0.35):
    img = Image.new('RGBA', (PATCH_SIZE, PATCH_SIZE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, cy = PATCH_SIZE // 2, PATCH_SIZE // 2 + 4
    for r, alpha in [(52, 30), (42, 80), (32, 140), (22, 180)]:
        c = (*color[:3], min(255, alpha))
        draw.ellipse((cx - r, cy - r // 2, cx + r, cy + r // 2), outline=c, width=3)
    draw.ellipse((cx - int(52 * inner), cy - int(26 * inner), cx + int(52 * inner), cy + int(26 * inner)),
                 fill=(*color[:3], 60))
    img = img.filter(ImageFilter.GaussianBlur(2))
    save(img, f'{name}.png')


def slash_blob(name):
    img = Image.new('RGBA', (PATCH_SIZE, PATCH_SIZE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, cy = PATCH_SIZE // 2, PATCH_SIZE // 2
    for w, alpha in [(14, 200), (8, 120)]:
        draw.arc((cx - 40, cy - 30, cx + 40, cy + 30), 200, 340,
                 fill=(220, 200, 160, alpha), width=w)
    draw.ellipse((cx - 28, cy + 8, cx + 28, cy + 22), fill=(180, 150, 100, 90))
    img = img.filter(ImageFilter.GaussianBlur(2))
    save(img, f'{name}.png')


def ultimate_blob(name):
    img = Image.new('RGBA', (PATCH_SIZE, PATCH_SIZE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, cy = PATCH_SIZE // 2, PATCH_SIZE // 2 + 4
    for r, alpha, col in [
        (60, 50, (255, 60, 80)), (48, 100, (255, 120, 60)),
        (36, 160, (255, 200, 80)), (20, 200, (255, 255, 200)),
    ]:
        draw.ellipse((cx - r, cy - r // 2, cx + r, cy + r // 2), fill=(*col, alpha))
    for angle in range(0, 360, 45):
        rad = math.radians(angle)
        x2 = cx + int(math.cos(rad) * 50)
        y2 = cy + int(math.sin(rad) * 25)
        draw.line((cx, cy, x2, y2), fill=(255, 220, 120, 140), width=2)
    img = img.filter(ImageFilter.GaussianBlur(2))
    save(img, f'{name}.png')


def status_icon_draw(draw_fn, accent_color, name, is_buff=False):
    """Квадратные значки баффов/дебаффов в стиле мобильных RPG."""
    img = Image.new('RGBA', (ICON_SIZE, ICON_SIZE), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    pad = 3
    radius = 12
    bg = (14, 18, 24, 245)
    border = (72, 210, 118, 255) if is_buff else (228, 72, 72, 255)
    if accent_color:
        border = (*accent_color[:3], 255)
    draw.rounded_rectangle(
        (pad, pad, ICON_SIZE - pad, ICON_SIZE - pad),
        radius=radius, fill=bg, outline=border, width=4,
    )
    inner = (*accent_color[:3], 55) if accent_color else (40, 40, 50, 80)
    draw.rounded_rectangle(
        (pad + 5, pad + 5, ICON_SIZE - pad - 5, ICON_SIZE - pad - 5),
        radius=8, fill=inner,
    )
    draw_fn(draw, ICON_SIZE // 2, ICON_SIZE // 2 + 1)
    glow = img.copy().filter(ImageFilter.GaussianBlur(4))
    out = Image.new('RGBA', (ICON_SIZE, ICON_SIZE), (0, 0, 0, 0))
    out = Image.alpha_composite(out, glow)
    out = Image.alpha_composite(out, img)
    save(out, f'status-{name}.png')


def action_icon_draw(draw_fn, accent_color, name):
    """Маленький индикатор действия при атаке."""
    size = 48
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    draw.ellipse((2, 2, size - 2, size - 2), fill=(20, 24, 30, 240), outline=(*accent_color[:3], 255), width=3)
    draw_fn(draw, size // 2, size // 2)
    save(img, f'action-{name}.png')


def draw_snowflake(d, cx, cy):
    for a in range(0, 360, 60):
        rad = math.radians(a)
        x2 = cx + int(math.cos(rad) * 22)
        y2 = cy + int(math.sin(rad) * 22)
        d.line((cx, cy, x2, y2), fill=(168, 220, 255, 255), width=3)
    d.ellipse((cx - 4, cy - 4, cx + 4, cy + 4), fill=(220, 245, 255, 255))


def draw_flame(d, cx, cy):
    d.polygon([(cx, cy - 20), (cx + 12, cy + 10), (cx, cy + 18), (cx - 12, cy + 10)],
              fill=(255, 100, 30, 255))
    d.polygon([(cx, cy - 14), (cx + 7, cy + 4), (cx, cy + 10), (cx - 7, cy + 4)],
              fill=(255, 200, 60, 255))


def draw_skull(d, cx, cy):
    d.ellipse((cx - 12, cy - 14, cx + 12, cy + 4), fill=(90, 190, 100, 255))
    d.ellipse((cx - 7, cy - 5, cx - 2, cy + 1), fill=(20, 30, 20, 255))
    d.ellipse((cx + 2, cy - 5, cx + 7, cy + 1), fill=(20, 30, 20, 255))
    d.arc((cx - 7, cy + 2, cx + 7, cy + 14), 0, 180, fill=(20, 30, 20, 255), width=3)


def draw_stars(d, cx, cy):
    for ox, oy in [(-10, -8), (10, -8), (0, 10)]:
        d.polygon([(cx + ox, cy + oy - 10), (cx + ox + 4, cy + oy),
                   (cx + ox, cy + oy + 10), (cx + ox - 4, cy + oy)],
                  fill=(255, 217, 61, 255))


def draw_shield(d, cx, cy):
    d.polygon([(cx, cy - 18), (cx + 14, cy - 8), (cx + 12, cy + 12),
               (cx, cy + 18), (cx - 12, cy + 12), (cx - 14, cy - 8)],
              fill=(90, 160, 255, 255), outline=(200, 230, 255, 255), width=2)


def draw_heart(d, cx, cy):
    d.ellipse((cx - 12, cy - 10, cx, cy + 2), fill=(80, 200, 120, 255))
    d.ellipse((cx, cy - 10, cx + 12, cy + 2), fill=(80, 200, 120, 255))
    d.polygon([(cx - 12, cy - 2), (cx + 12, cy - 2), (cx, cy + 16)], fill=(80, 200, 120, 255))


def draw_bolt(d, cx, cy):
    d.polygon([(cx + 3, cy - 18), (cx - 10, cy + 2), (cx + 3, cy + 2),
               (cx - 5, cy + 18), (cx + 12, cy - 5), (cx, cy - 5)],
              fill=(255, 210, 70, 255), outline=(255, 240, 150, 200))


def draw_blind(d, cx, cy):
    d.ellipse((cx - 14, cy - 10, cx + 14, cy + 10), fill=(50, 55, 65, 255))
    d.line((cx - 16, cy + 12, cx + 16, cy - 12), fill=(230, 230, 230, 255), width=4)


def draw_crystal(d, cx, cy):
    d.polygon([(cx, cy - 20), (cx + 12, cy), (cx, cy + 20), (cx - 12, cy)],
              fill=(140, 210, 255, 255), outline=(220, 245, 255, 255), width=2)
    d.line((cx, cy - 20, cx, cy + 20), fill=(220, 245, 255, 120), width=1)


def draw_curse(d, cx, cy):
    for i in range(3):
        r = 8 + i * 6
        d.arc((cx - r, cy - r, cx + r, cy + r), 30 + i * 40, 200 + i * 40,
              fill=(181, 100, 255, 220), width=3)
    d.ellipse((cx - 4, cy - 4, cx + 4, cy + 4), fill=(220, 180, 255, 255))


def draw_silence(d, cx, cy):
    d.ellipse((cx - 14, cy - 10, cx + 14, cy + 10), fill=(180, 60, 60, 255), outline=(255, 120, 120, 255), width=2)
    d.line((cx - 16, cy + 12, cx + 16, cy - 12), fill=(255, 255, 255, 255), width=4)


def draw_sword(d, cx, cy):
    d.polygon([(cx + 2, cy - 16), (cx + 6, cy - 16), (cx + 4, cy + 8), (cx, cy + 8)], fill=(220, 220, 230, 255))
    d.rectangle((cx - 8, cy + 6, cx + 8, cy + 10), fill=(180, 140, 60, 255))
    d.ellipse((cx - 3, cy + 10, cx + 3, cy + 14), fill=(120, 90, 40, 255))


def draw_magic(d, cx, cy):
    d.ellipse((cx - 10, cy - 10, cx + 10, cy + 10), fill=(120, 80, 220, 255))
    for a in range(0, 360, 72):
        rad = math.radians(a)
        x2 = cx + int(math.cos(rad) * 16)
        y2 = cy + int(math.sin(rad) * 16)
        d.ellipse((x2 - 3, y2 - 3, x2 + 3, y2 + 3), fill=(200, 160, 255, 255))


def draw_heal_action(d, cx, cy):
    d.rectangle((cx - 3, cy - 14, cx + 3, cy + 14), fill=(100, 220, 140, 255))
    d.rectangle((cx - 14, cy - 3, cx + 14, cy + 3), fill=(100, 220, 140, 255))


def projectile_ice():
    img = Image.new('RGBA', (PROJ_SIZE, PROJ_SIZE), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx, cy = PROJ_SIZE // 2, PROJ_SIZE // 2
    d.ellipse((cx - 6, cy - 6, cx + 6, cy + 6), fill=(200, 240, 255, 255))
    d.polygon([(cx + 6, cy), (cx + 20, cy - 4), (cx + 20, cy + 4)], fill=(168, 220, 255, 230))
    for a in range(0, 360, 90):
        rad = math.radians(a)
        d.line((cx, cy, cx + int(math.cos(rad) * 10), cy + int(math.sin(rad) * 10)),
               fill=(220, 245, 255, 200), width=1)
    save(img, 'proj-ice.png')


def projectile_fire():
    img = Image.new('RGBA', (PROJ_SIZE, PROJ_SIZE), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx, cy = PROJ_SIZE // 2, PROJ_SIZE // 2
    d.ellipse((cx - 8, cy - 8, cx + 8, cy + 8), fill=(255, 100, 30, 255))
    d.ellipse((cx - 5, cy - 5, cx + 5, cy + 5), fill=(255, 200, 60, 255))
    d.polygon([(cx + 8, cy), (cx + 18, cy - 6), (cx + 18, cy + 6)], fill=(255, 80, 20, 220))
    save(img, 'proj-fire.png')


def projectile_lightning():
    img = Image.new('RGBA', (PROJ_SIZE, PROJ_SIZE), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx, cy = PROJ_SIZE // 2, PROJ_SIZE // 2
    d.polygon([(cx + 4, cy - 14), (cx - 6, cy + 2), (cx + 2, cy + 2),
               (cx - 6, cy + 14), (cx + 8, cy - 2), (cx, cy - 2)],
              fill=(255, 255, 180, 255), outline=(120, 180, 255, 200))
    save(img, 'proj-lightning.png')


def impact_burst(color_inner, color_outer, name):
    img = Image.new('RGBA', (IMPACT_SIZE, IMPACT_SIZE), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx, cy = IMPACT_SIZE // 2, IMPACT_SIZE // 2
    for r, alpha in [(40, 200), (28, 160), (14, 100)]:
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=(*color_inner[:3], alpha))
    for angle in range(0, 360, 30):
        rad = math.radians(angle)
        x2 = cx + int(math.cos(rad) * 36)
        y2 = cy + int(math.sin(rad) * 36)
        d.line((cx, cy, x2, y2), fill=(*color_outer[:3], 180), width=2)
    img = img.filter(ImageFilter.GaussianBlur(1))
    save(img, f'impact-{name}.png')


def slash_arc():
    img = Image.new('RGBA', (IMPACT_SIZE, IMPACT_SIZE), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx, cy = IMPACT_SIZE // 2, IMPACT_SIZE // 2
    d.arc((cx - 36, cy - 28, cx + 36, cy + 28), 200, 340, fill=(240, 220, 180, 220), width=6)
    d.ellipse((cx - 20, cy + 10, cx + 20, cy + 22), fill=(160, 130, 90, 120))
    img = img.filter(ImageFilter.GaussianBlur(1))
    save(img, 'slash-arc.png')


if __name__ == '__main__':
    # Ground patches
    radial_blob((168, 220, 255), (80, 140, 200), 'ice-patch')
    radial_blob((255, 120, 40), (200, 40, 20), 'fire-patch')
    radial_blob((80, 200, 90), (40, 120, 50), 'poison-patch')
    radial_blob((255, 255, 180), (120, 180, 255), 'lightning-patch')
    radial_blob((111, 207, 151), (60, 160, 100), 'heal-patch')
    ring_blob((110, 181, 255), 'shield-patch')
    radial_blob((80, 40, 120), (30, 10, 50), 'dark-patch')
    radial_blob((140, 120, 255), (90, 70, 180), 'arcane-patch')
    slash_blob('physical-patch')
    radial_blob((246, 205, 95), (200, 150, 40), 'buff-patch')
    ultimate_blob('ultimate-patch')
    radial_blob((255, 240, 180), (255, 220, 120), 'holy-patch')
    radial_blob((180, 230, 255), (100, 180, 220), 'wind-patch')
    radial_blob((160, 130, 90), (100, 80, 50), 'earth-patch', stretch_y=0.4)

    # Status icons (80×80) — баффы и дебаффы над героями
    status_icon_draw(draw_snowflake, (126, 200, 232), 'slow')
    status_icon_draw(draw_flame, (255, 107, 53), 'burn')
    status_icon_draw(draw_skull, (111, 207, 151), 'poison')
    status_icon_draw(draw_stars, (255, 217, 61), 'stun')
    status_icon_draw(draw_shield, (110, 181, 255), 'shield', is_buff=True)
    status_icon_draw(draw_heart, (111, 207, 151), 'regen', is_buff=True)
    status_icon_draw(draw_bolt, (246, 205, 95), 'buff', is_buff=True)
    status_icon_draw(draw_blind, (154, 163, 173), 'blind')
    status_icon_draw(draw_crystal, (168, 216, 255), 'freeze')
    status_icon_draw(draw_curse, (181, 123, 255), 'curse')
    status_icon_draw(draw_silence, (232, 93, 93), 'silence')

    # Индикаторы действия при атаке
    action_icon_draw(draw_sword, (255, 200, 80), 'attack')
    action_icon_draw(draw_magic, (160, 120, 255), 'skill')
    action_icon_draw(draw_heal_action, (100, 220, 140), 'heal')

    # Projectiles
    projectile_ice()
    projectile_fire()
    projectile_lightning()

    # Impact bursts
    impact_burst((168, 220, 255), (100, 180, 230), 'ice')
    impact_burst((255, 120, 40), (255, 200, 60), 'fire')
    impact_burst((255, 255, 180), (120, 180, 255), 'lightning')
    impact_burst((200, 180, 140), (160, 130, 90), 'physical')
    impact_burst((140, 120, 255), (90, 70, 180), 'arcane')
    impact_burst((255, 80, 100), (255, 200, 80), 'ultimate')
    slash_arc()

    print('Done — battle-fx assets in', OUT)
