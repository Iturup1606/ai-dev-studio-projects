#!/usr/bin/env python3
"""Isometric fantasy kingdom sprites — RoK / Lords Mobile style."""
from __future__ import annotations

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parent.parent / "frontend" / "public" / "images" / "kingdom"
OUT.mkdir(parents=True, exist_ok=True)


def save(img: Image.Image, name: str) -> None:
    img.save(OUT / name, "PNG", optimize=True)
    print(f"  {name} {img.size}")


def lerp(a: int, b: int, t: float) -> int:
    return int(a + (b - a) * t)


def iso_grass_tile(w: int = 128, h: int = 64) -> Image.Image:
    """Diamond isometric grass tile."""
    img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    cx, cy = w // 2, h // 2
    diamond = [(cx, 2), (w - 2, cy), (cx, h - 2), (2, cy)]
    for i in range(80):
        t = i / 80
        col = (lerp(52, 72, t), lerp(112, 142, t), lerp(44, 58, t))
        shrink = i * 0.4
        pts = [(cx, 2 + shrink), (w - 2 - shrink, cy), (cx, h - 2 - shrink), (2 + shrink, cy)]
        d.polygon(pts, fill=(*col, 255))
    d.polygon(diamond, outline=(68, 128, 58))
    d.line([(cx, 4), (w - 4, cy)], fill=(78, 138, 66), width=1)
    return img


def grass_flat(size: int = 256) -> Image.Image:
    img = Image.new("RGB", (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            n = ((x * 11 + y * 23) ^ (x * 7)) & 255
            t = n / 255.0
            px[x, y] = (lerp(54, 74, t), lerp(116, 146, t), lerp(46, 60, t))
    return img.filter(ImageFilter.GaussianBlur(0.3))


def pine(d: ImageDraw.ImageDraw, cx: int, by: int, sc: float = 1.0) -> None:
    tw, th = max(2, int(5 * sc)), int(13 * sc)
    d.rectangle([cx - tw, by - th, cx + tw, by], fill=(82, 52, 26))
    for i, (w, h, col) in enumerate([
        (int(20 * sc), int(24 * sc), (26, 72, 32)),
        (int(16 * sc), int(20 * sc), (36, 92, 40)),
        (int(12 * sc), int(16 * sc), (48, 110, 50)),
    ]):
        ty = by - th - i * int(h * 0.8)
        d.polygon([(cx, ty - h), (cx - w, ty), (cx + w, ty)], fill=col)


def oak(d: ImageDraw.ImageDraw, cx: int, by: int, sc: float = 1.0) -> None:
    r = int(16 * sc)
    d.rectangle([cx - int(3 * sc), by - int(10 * sc), cx + int(3 * sc), by], fill=(78, 48, 24))
    d.ellipse([cx - r, by - int(28 * sc), cx + r, by - int(6 * sc)], fill=(42, 98, 38))
    d.ellipse([cx - r + 4, by - int(32 * sc), cx + r - 2, by - int(10 * sc)], fill=(58, 118, 48))


def decor_forest() -> Image.Image:
    img = Image.new("RGBA", (300, 260), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    by = 248
    for cx, sc, fn in [(60, 1.0, pine), (130, 1.2, pine), (210, 0.95, oak), (170, 0.85, oak), (95, 0.75, pine)]:
        fn(d, cx, by, sc)
    d.ellipse([30, by - 4, 270, by + 12], fill=(0, 0, 0, 38))
    return img


def decor_mountain() -> Image.Image:
    img = Image.new("RGBA", (320, 280), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    by = 268
    for pts, col in [
        ([(20, by), (80, 30), (140, by)], (96, 94, 104)),
        ([(100, by), (170, 15), (240, by)], (84, 82, 92)),
        ([(200, by), (260, 50), (310, by)], (90, 88, 98)),
    ]:
        d.polygon(pts, fill=col)
        mx = sum(p[0] for p in pts) // 3
        top = min(p[1] for p in pts)
        d.polygon([(mx, top), (mx - 16, top + 26), (mx + 16, top + 26)], fill=(248, 250, 255, 235))
    d.ellipse([10, by - 6, 310, by + 14], fill=(0, 0, 0, 42))
    return img


def decor_river() -> Image.Image:
    img = Image.new("RGBA", (200, 120), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.polygon([(10, 60), (100, 10), (190, 60), (100, 110)], fill=(188, 162, 112, 200))
    d.polygon([(20, 60), (100, 22), (180, 60), (100, 98)], fill=(38, 118, 188, 235))
    d.polygon([(35, 60), (100, 32), (165, 60), (100, 88)], fill=(68, 152, 212, 200))
    return img


def decor_bridge() -> Image.Image:
    img = Image.new("RGBA", (160, 100), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([20, 38, 140, 68], radius=6, fill=(108, 72, 38))
    d.rounded_rectangle([22, 40, 138, 66], radius=5, fill=(138, 98, 52))
    for x in range(30, 130, 18):
        d.rectangle([x, 30, x + 6, 74], fill=(92, 58, 28))
    d.line([(20, 38), (140, 38)], fill=(72, 46, 22), width=2)
    return img


def decor_road() -> Image.Image:
    img = Image.new("RGBA", (128, 64), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.polygon([(64, 4), (124, 32), (64, 60), (4, 32)], fill=(168, 138, 98, 220))
    d.polygon([(64, 10), (112, 32), (64, 54), (16, 32)], fill=(188, 158, 112, 200))
    return img


def castle_sprite() -> Image.Image:
    img = Image.new("RGBA", (280, 300), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    by = 288
    d.polygon([(140, 40), (40, by), (240, by)], fill=(148, 148, 158))
    d.polygon([(140, 40), (140, by), (240, by)], fill=(118, 118, 128))
    for tx in [70, 140, 210]:
        d.rectangle([tx - 18, 80, tx + 18, by], fill=(128, 128, 138))
        d.polygon([(tx, 50), (tx - 22, 90), (tx + 22, 90)], fill=(158, 158, 168))
        d.rectangle([tx - 6, 120, tx + 6, 150], fill=(80, 120, 180))
    d.polygon([(140, 20), (120, 60), (160, 60)], fill=(180, 50, 45))
    d.ellipse([30, by - 6, 250, by + 12], fill=(0, 0, 0, 45))
    return img


def mine_base(d: ImageDraw.ImageDraw, by: int) -> None:
    d.polygon([(50, by), (90, 80), (130, by)], fill=(102, 96, 88))
    d.ellipse([40, by - 4, 140, by + 8], fill=(0, 0, 0, 40))


def mine_gold() -> Image.Image:
    img = Image.new("RGBA", (180, 160), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    mine_base(d, 148)
    for cx, cy in [(80, 90), (110, 75)]:
        d.polygon([(cx, cy - 14), (cx - 10, cy + 4), (cx + 10, cy + 4)], fill=(255, 200, 45))
    return img


def mine_stone() -> Image.Image:
    img = Image.new("RGBA", (180, 160), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    mine_base(d, 148)
    d.polygon([(90, 148), (110, 85), (130, 148)], fill=(78, 76, 72))
    return img


def mine_wood() -> Image.Image:
    img = Image.new("RGBA", (180, 160), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    by = 148
    d.rounded_rectangle([60, by - 12, 130, by - 4], radius=4, fill=(128, 82, 42))
    pine(d, 140, by, 0.5)
    d.ellipse([50, by - 4, 140, by + 8], fill=(0, 0, 0, 38))
    return img


def mine_iron() -> Image.Image:
    img = Image.new("RGBA", (180, 160), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    mine_base(d, 148)
    d.polygon([(85, 148), (105, 82), (125, 148)], fill=(68, 72, 78))
    d.polygon([(95, 110), (105, 88), (115, 110)], fill=(140, 148, 158))
    return img


def troop_sprite() -> Image.Image:
    img = Image.new("RGBA", (180, 150), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    by = 138
    for i, ox in enumerate([50, 90, 130]):
        d.ellipse([ox - 11, by - 34, ox + 11, by - 12], fill=(168, 44, 38))
        d.rectangle([ox - 9, by - 12, ox + 9, by], fill=(48, 54, 68))
        d.line([(ox, by - 28), (ox + (7 if i % 2 else -7), by - 42)], fill=(170, 170, 180), width=3)
    d.ellipse([35, by - 2, 145, by + 8], fill=(0, 0, 0, 35))
    return img


def main() -> None:
    print(f"→ {OUT}")
    save(iso_grass_tile(), "kingdom-iso-grass.png")
    save(grass_flat(), "kingdom-tile-grass.png")
    for fn, name in [
        (decor_forest, "kingdom-decor-forest.png"),
        (decor_mountain, "kingdom-decor-mountain.png"),
        (decor_river, "kingdom-decor-river.png"),
        (decor_bridge, "kingdom-decor-bridge.png"),
        (decor_road, "kingdom-decor-road.png"),
        (castle_sprite, "kingdom-castle.png"),
        (mine_gold, "kingdom-mine-gold.png"),
        (mine_stone, "kingdom-mine-stone.png"),
        (mine_wood, "kingdom-mine-wood.png"),
        (mine_iron, "kingdom-mine-iron.png"),
        (troop_sprite, "kingdom-troop.png"),
    ]:
        save(fn(), name)
    print("Done.")


if __name__ == "__main__":
    main()
