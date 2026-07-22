#!/usr/bin/env python3
"""Generate side-view PvE monster stance PNGs (RGBA, 1024px baseline-normalized)."""
from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public/images/monsters/battle-stance'
BOSS_OUT = ROOT / 'public/images/monsters/battle-stance'
TARGET_H = 1024
BASELINE_PAD = 28


def canvas() -> tuple[Image.Image, ImageDraw.ImageDraw]:
    return Image.new('RGBA', (640, 720), (0, 0, 0, 0)), ImageDraw.Draw(Image.new('RGBA', (640, 720), (0, 0, 0, 0)))


def new_draw() -> tuple[Image.Image, ImageDraw.ImageDraw]:
    im = Image.new('RGBA', (640, 720), (0, 0, 0, 0))
    return im, ImageDraw.Draw(im)


def normalize_baseline(im: Image.Image) -> Image.Image:
    if im.mode != 'RGBA':
        im = im.convert('RGBA')
    alpha = im.getchannel('A')
    bbox = alpha.getbbox()
    if not bbox:
        return im
    cropped = im.crop(bbox)
    cw, ch = cropped.size
    scale = TARGET_H / ch
    nw = max(1, int(cw * scale))
    nh = TARGET_H
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
    out = Image.new('RGBA', (nw, TARGET_H), (0, 0, 0, 0))
    out.paste(resized, (0, 0))
    # feet at BASELINE_PAD from bottom
    alpha2 = out.getchannel('A')
    bbox2 = alpha2.getbbox()
    if bbox2:
        _, _, _, bottom = bbox2
        shift = (TARGET_H - BASELINE_PAD) - bottom
        if shift != 0:
            shifted = Image.new('RGBA', out.size, (0, 0, 0, 0))
            shifted.paste(out, (0, shift))
            out = shifted
    return out


def draw_goblin(d: ImageDraw.ImageDraw) -> None:
    d.ellipse((220, 380, 420, 620), fill='#3d6b32')
    d.ellipse((250, 200, 390, 400), fill='#4a7a3c')
    d.polygon([(250, 220), (230, 160), (270, 200)], fill='#3d6b32')
    d.polygon([(390, 220), (410, 160), (370, 200)], fill='#3d6b32')
    d.ellipse((295, 260, 325, 295), fill='#101010')
    d.ellipse((355, 260, 385, 295), fill='#101010')
    d.rectangle((310, 320, 330, 360), fill='#2a1810')
    d.rectangle((180, 420, 240, 560), fill='#5a4030')
    d.rectangle((400, 420, 460, 560), fill='#5a4030')


def draw_wolf(d: ImageDraw.ImageDraw) -> None:
    d.ellipse((160, 460, 500, 620), fill='#4a4a52')
    d.ellipse((300, 320, 520, 500), fill='#5a5a64')
    d.polygon([(520, 400), (600, 360), (540, 440)], fill='#4a4a52')
    d.ellipse((360, 360, 395, 395), fill='#101010')
    d.ellipse((420, 350, 455, 385), fill='#101010')
    d.polygon([(300, 500), (260, 620), (310, 560)], fill='#3a3a42')
    d.polygon([(460, 500), (500, 620), (450, 560)], fill='#3a3a42')


def draw_skeleton(d: ImageDraw.ImageDraw) -> None:
    d.rectangle((300, 180, 340, 620), fill='#e8e0d0')
    d.ellipse((270, 120, 370, 220), fill='#f0ebe0')
    d.ellipse((295, 155, 320, 185), fill='#101010')
    d.ellipse((325, 155, 350, 185), fill='#101010')
    for y in range(260, 520, 40):
        d.line([(250, y), (390, y)], fill='#d8d0c0', width=6)
    d.line([(300, 620), (260, 700)], fill='#e8e0d0', width=8)
    d.line([(340, 620), (380, 700)], fill='#e8e0d0', width=8)


def draw_slime(d: ImageDraw.ImageDraw) -> None:
    d.ellipse((200, 380, 440, 640), fill='#38a878')
    d.ellipse((240, 300, 400, 500), fill='#4cc090')
    d.ellipse((290, 360, 320, 395), fill='#102818')
    d.ellipse((330, 360, 360, 395), fill='#102818')
    d.ellipse((220, 420, 260, 460), fill='#6fcf97')
    d.ellipse((380, 440, 420, 480), fill='#6fcf97')


def draw_spider(d: ImageDraw.ImageDraw) -> None:
    d.ellipse((260, 420, 380, 540), fill='#2a1a28')
    d.ellipse((280, 360, 360, 440), fill='#3a2438')
    for angle in range(0, 360, 45):
        rad = math.radians(angle)
        x0, y0 = 320, 480
        x1 = int(x0 + math.cos(rad) * 120)
        y1 = int(y0 + math.sin(rad) * 80)
        d.line([(x0, y0), (x1, y1)], fill='#1a1018', width=10)
    d.ellipse((300, 385, 320, 405), fill='#cc1010')
    d.ellipse((330, 385, 350, 405), fill='#cc1010')


def draw_orc(d: ImageDraw.ImageDraw) -> None:
    d.ellipse((200, 360, 440, 640), fill='#3d5c32')
    d.ellipse((230, 160, 410, 380), fill='#4a7040')
    d.polygon([(230, 200), (200, 120), (260, 180)], fill='#3d5c32')
    d.polygon([(410, 200), (440, 120), (380, 180)], fill='#3d5c32')
    d.ellipse((275, 240, 310, 280), fill='#101010')
    d.ellipse((355, 240, 390, 280), fill='#101010')
    d.polygon([(310, 300), (330, 340), (290, 340)], fill='#f0d0b0')
    d.rectangle((140, 400, 200, 580), fill='#4a3828')
    d.rectangle((440, 400, 500, 580), fill='#4a3828')
    d.polygon([(500, 400), (580, 360), (520, 480)], fill='#8a8a94')


def draw_bat(d: ImageDraw.ImageDraw) -> None:
    d.ellipse((290, 380, 350, 460), fill='#2a2030')
    d.polygon([(200, 400), (120, 280), (260, 360)], fill='#3a3048')
    d.polygon([(440, 400), (520, 280), (380, 360)], fill='#3a3048')
    d.ellipse((305, 400, 320, 420), fill='#cc2020')
    d.ellipse((330, 400, 345, 420), fill='#cc2020')


def draw_zombie(d: ImageDraw.ImageDraw) -> None:
    d.rectangle((290, 200, 350, 640), fill='#6a7a62')
    d.ellipse((270, 130, 370, 230), fill='#7a8a72')
    d.ellipse((295, 165, 320, 195), fill='#304020')
    d.ellipse((330, 165, 355, 195), fill='#304020')
    d.line([(290, 280), (220, 380)], fill='#6a7a62', width=14)
    d.line([(350, 280), (420, 380)], fill='#6a7a62', width=14)
    d.line([(310, 640), (280, 700)], fill='#5a6a52', width=12)
    d.line([(340, 640), (370, 700)], fill='#5a6a52', width=12)


def draw_wraith(d: ImageDraw.ImageDraw) -> None:
    d.polygon([(320, 100), (220, 640), (420, 640)], fill=(120, 140, 200, 180))
    d.ellipse((270, 140, 370, 260), fill=(180, 200, 240, 200))
    d.ellipse((300, 180, 325, 210), fill='#4060a0')
    d.ellipse((330, 180, 355, 210), fill='#4060a0')


def draw_troll(d: ImageDraw.ImageDraw) -> None:
    d.ellipse((180, 320, 460, 660), fill='#4a5848')
    d.ellipse((220, 100, 420, 340), fill='#5a6858')
    d.ellipse((270, 180, 310, 230), fill='#101010')
    d.ellipse((360, 180, 400, 230), fill='#101010')
    d.rectangle((120, 380, 180, 600), fill='#3a4838')
    d.rectangle((460, 380, 520, 600), fill='#3a4838')
    d.polygon([(520, 400), (620, 340), (560, 500)], fill='#6a6050')


def draw_imp(d: ImageDraw.ImageDraw) -> None:
    d.ellipse((260, 420, 380, 600), fill='#8b2020')
    d.ellipse((270, 260, 370, 420), fill='#a82828')
    d.polygon([(270, 280), (250, 200), (290, 260)], fill='#601010')
    d.polygon([(370, 280), (390, 200), (350, 260)], fill='#601010')
    d.polygon([(300, 500), (280, 660), (320, 620)], fill='#601010')
    d.polygon([(360, 500), (380, 660), (340, 620)], fill='#601010')


def draw_bear(d: ImageDraw.ImageDraw) -> None:
    d.ellipse((140, 440, 500, 660), fill='#5a4030')
    d.ellipse((220, 240, 420, 480), fill='#6a5040')
    d.ellipse((230, 200, 280, 260), fill='#5a4030')
    d.ellipse((370, 200, 420, 260), fill='#5a4030')
    d.ellipse((280, 300, 315, 340), fill='#101010')
    d.ellipse((350, 300, 385, 340), fill='#101010')
    d.ellipse((310, 350, 340, 380), fill='#2a1810')


def draw_bandit(d: ImageDraw.ImageDraw) -> None:
    d.rectangle((290, 220, 350, 640), fill='#3a3028')
    d.ellipse((270, 150, 370, 250), fill='#d8c0a0')
    d.rectangle((265, 150, 375, 200), fill='#2a2420')
    d.ellipse((300, 185, 325, 210), fill='#101010')
    d.ellipse((330, 185, 355, 210), fill='#101010')
    d.rectangle((200, 300, 260, 520), fill='#4a3828')
    d.polygon([(440, 300), (520, 380), (440, 460)], fill='#8a8a94')


def draw_lizardman(d: ImageDraw.ImageDraw) -> None:
    d.ellipse((240, 380, 400, 640), fill='#3a6848')
    d.ellipse((260, 180, 380, 380), fill='#4a7858')
    d.ellipse((290, 230, 320, 265), fill='#102818')
    d.ellipse((340, 230, 370, 265), fill='#102818')
    d.polygon([(380, 400), (480, 360), (420, 480)], fill='#5a8868')
    d.line([(400, 640), (440, 700)], fill='#3a6848', width=12)
    d.line([(260, 640), (220, 700)], fill='#3a6848', width=12)


def draw_mushroom(d: ImageDraw.ImageDraw) -> None:
    d.rectangle((300, 400, 340, 660), fill='#e8e0d0')
    d.ellipse((220, 220, 420, 420), fill='#a82828')
    d.ellipse((260, 260, 290, 290), fill='#f0f0e8')
    d.ellipse((350, 300, 380, 330), fill='#f0f0e8')
    d.ellipse((300, 340, 330, 370), fill='#f0f0e8')


def draw_ghost(d: ImageDraw.ImageDraw) -> None:
    d.polygon([(320, 120), (240, 640), (400, 640)], fill=(200, 220, 255, 160))
    d.ellipse((280, 160, 360, 260), fill=(230, 240, 255, 200))
    d.ellipse((305, 200, 325, 225), fill='#6080c0')
    d.ellipse((335, 200, 355, 225), fill='#6080c0')
    for x in range(250, 390, 35):
        d.arc((x, 600, x + 40, 680), 0, 180, fill=(200, 220, 255, 160), width=8)


def draw_boss_hydra(d: ImageDraw.ImageDraw) -> None:
    d.ellipse((120, 480, 520, 680), fill='#2a5848')
    for i, ox in enumerate([180, 280, 380]):
        d.ellipse((ox, 120 + i * 30, ox + 120, 320 + i * 30), fill='#3a7868')
        d.ellipse((ox + 35, 180 + i * 30, ox + 55, 205 + i * 30), fill='#101010')
        d.ellipse((ox + 75, 180 + i * 30, ox + 95, 205 + i * 30), fill='#101010')


def draw_boss_dragon(d: ImageDraw.ImageDraw) -> None:
    d.ellipse((100, 420, 540, 680), fill='#4a1818')
    d.ellipse((280, 80, 480, 380), fill='#6a2020')
    d.polygon([(480, 200), (620, 160), (520, 300)], fill='#5a1818')
    d.ellipse((340, 180, 375, 220), fill='#ffcc20')
    d.ellipse((400, 180, 435, 220), fill='#ffcc20')
    d.polygon([(300, 320), (260, 420), (340, 380)], fill='#3a1010')


def draw_boss_lich(d: ImageDraw.ImageDraw) -> None:
    d.polygon([(320, 60), (260, 200), (380, 200)], fill='#2a2040')
    d.rectangle((290, 200, 350, 640), fill='#3a2850')
    d.ellipse((300, 240, 325, 270), fill='#80c0ff')
    d.ellipse((335, 240, 360, 270), fill='#80c0ff')
    d.polygon([(250, 300), (180, 500), (260, 480)], fill='#4a3868')
    d.polygon([(390, 300), (460, 500), (380, 480)], fill='#4a3868')
    d.ellipse((260, 500, 380, 680), fill=(80, 60, 120, 120))


DRAWERS = {
    'goblin': draw_goblin,
    'wolf': draw_wolf,
    'skeleton': draw_skeleton,
    'slime': draw_slime,
    'spider': draw_spider,
    'orc': draw_orc,
    'bat': draw_bat,
    'zombie': draw_zombie,
    'wraith': draw_wraith,
    'troll': draw_troll,
    'imp': draw_imp,
    'bear': draw_bear,
    'bandit': draw_bandit,
    'lizardman': draw_lizardman,
    'mushroom': draw_mushroom,
    'ghost': draw_ghost,
}

BOSSES = {
    'boss_swamp_hydra': draw_boss_hydra,
    'boss_sand_colossus': draw_boss_dragon,
    'boss_frost_lich': draw_boss_lich,
}


def render(name: str, drawer) -> None:
    im, d = new_draw()
    drawer(d)
    out = normalize_baseline(im)
    path = OUT / f'{name}.png'
    path.parent.mkdir(parents=True, exist_ok=True)
    out.save(path, 'PNG', optimize=True)
    print(f'  stance {path.name} {out.size[0]}x{out.size[1]}')


def render_boss(name: str, drawer) -> None:
    im, d = new_draw()
    drawer(d)
    out = normalize_baseline(im)
    BOSS_OUT.mkdir(parents=True, exist_ok=True)
    path = BOSS_OUT / f'{name}.png'
    out.save(path, 'PNG', optimize=True)
    print(f'  boss {path.name} {out.size[0]}x{out.size[1]}')


def main() -> None:
    for name, fn in DRAWERS.items():
        render(name, fn)
    for name, fn in BOSSES.items():
        render_boss(name, fn)
    print('Done.')


if __name__ == '__main__':
    main()
