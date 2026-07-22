#!/usr/bin/env python3
"""Procedural dark-fantasy room backgrounds (9:16 mobile RPG style)."""
from __future__ import annotations

import math
import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
BG_OUT = ROOT / "frontend" / "public" / "images" / "backgrounds"
BATTLE_OUT = ROOT / "frontend" / "public" / "images" / "battle-bg"
W, H = 768, 1024


def lerp(a: int, b: int, t: float) -> int:
    return int(a + (b - a) * t)


def lerp3(c1: tuple[int, int, int], c2: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    return (lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t))


def vertical_gradient(size: tuple[int, int], stops: list[tuple[float, tuple[int, int, int]]]) -> Image.Image:
    w, h = size
    img = Image.new("RGB", (w, h))
    px = img.load()
    for y in range(h):
        t = y / max(h - 1, 1)
        col = stops[-1][1]
        for i in range(len(stops) - 1):
            t0, c0 = stops[i]
            t1, c1 = stops[i + 1]
            if t0 <= t <= t1:
                col = lerp3(c0, c1, (t - t0) / max(t1 - t0, 1e-6))
                break
        for x in range(w):
            px[x, y] = col
    return img


def noise_layer(base: Image.Image, strength: float = 0.07, seed: int = 0) -> Image.Image:
    rng = random.Random(seed)
    w, h = base.size
    noise = Image.new("RGB", (w, h))
    px = noise.load()
    for y in range(h):
        for x in range(w):
            n = rng.randint(-24, 24)
            px[x, y] = (128 + n, 128 + n, 128 + n)
    noise = noise.filter(ImageFilter.GaussianBlur(1.4))
    return Image.blend(base, noise, strength)


def torch_glow(base: Image.Image, points: list[tuple[int, int, int]]) -> Image.Image:
    """points: (x, y, radius)"""
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for x, y, r in points:
        for i in range(5, 0, -1):
            rr = int(r * (i / 5))
            a = int(38 * (i / 5))
            d.ellipse([x - rr, y - rr, x + rr, y + rr], fill=(255, 180, 90, a))
    return Image.alpha_composite(base.convert("RGBA"), layer).convert("RGB")


def vignette(img: Image.Image, strength: float = 0.35) -> Image.Image:
    w, h = img.size
    layer = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    d.ellipse([-w * 0.1, -h * 0.05, w * 1.1, h * 1.05], fill=(0, 0, 0, int(255 * strength)))
    return Image.alpha_composite(img.convert("RGBA"), layer).convert("RGB")


def stone_wall(d: ImageDraw.ImageDraw, x0: int, y0: int, x1: int, y1: int, base: tuple[int, int, int]) -> None:
    rng = random.Random(x0 + y0)
    bw, bh = 48, 28
    for y in range(y0, y1, bh):
        row = (y - y0) // bh
        off = (row % 2) * (bw // 2)
        for x in range(x0 - off, x1, bw):
            shade = rng.randint(-12, 12)
            col = tuple(max(0, min(255, c + shade)) for c in base)
            d.rectangle([x, y, min(x + bw - 2, x1), min(y + bh - 2, y1)], fill=col)


def upgrades_war_room() -> Image.Image:
    img = vertical_gradient((W, H), [
        (0.0, (28, 16, 10)),
        (0.35, (42, 26, 16)),
        (0.65, (32, 20, 12)),
        (1.0, (18, 10, 6)),
    ])
    d = ImageDraw.Draw(img)
    stone_wall(d, 0, 0, W, int(H * 0.55), (58, 42, 32))
    # Oak table
    ty = int(H * 0.58)
    d.rectangle([60, ty, W - 60, ty + 28], fill=(68, 42, 22))
    d.rectangle([40, ty + 28, W - 40, ty + 38], fill=(52, 32, 18))
    # Blueprints scrolls
    for sx, sw in [(120, 140), (310, 160), (520, 130)]:
        d.rectangle([sx, ty - 90, sx + sw, ty - 8], fill=(210, 190, 150))
        d.rectangle([sx + 8, ty - 82, sx + sw - 8, ty - 16], fill=(180, 160, 120))
        d.line([(sx + 20, ty - 70), (sx + sw - 30, ty - 45)], fill=(100, 80, 60), width=2)
    # Castle model
    cx = W // 2
    d.polygon([(cx, ty - 130), (cx - 50, ty - 70), (cx + 50, ty - 70)], fill=(120, 110, 100))
    d.rectangle([cx - 35, ty - 70, cx + 35, ty - 40], fill=(100, 92, 88))
    img = torch_glow(img, [(100, int(H * 0.35), 120), (W - 100, int(H * 0.35), 120), (W // 2, int(H * 0.42), 90)])
    return vignette(noise_layer(img, seed=1))


def display_throne_room() -> Image.Image:
    img = vertical_gradient((W, H), [
        (0.0, (22, 14, 10)),
        (0.4, (38, 24, 16)),
        (1.0, (14, 8, 5)),
    ])
    d = ImageDraw.Draw(img)
    stone_wall(d, 0, 0, W, int(H * 0.72), (52, 38, 28))
    floor_y = int(H * 0.72)
    d.rectangle([0, floor_y, W, H], fill=(48, 32, 22))
    # Three pedestals
    for cx in [W * 0.22, W * 0.5, W * 0.78]:
        cx = int(cx)
        d.rectangle([cx - 55, floor_y + 40, cx + 55, floor_y + 58], fill=(72, 52, 38))
        d.rectangle([cx - 42, floor_y + 20, cx + 42, floor_y + 42], fill=(88, 68, 48))
        d.ellipse([cx - 48, floor_y + 2, cx + 48, floor_y + 28], fill=(98, 78, 55))
    # Banners
    for bx in [80, W - 120]:
        d.rectangle([bx, 80, bx + 36, 280], fill=(120, 28, 28))
        d.polygon([(bx, 80), (bx + 36, 80), (bx + 18, 110)], fill=(160, 40, 40))
    img = torch_glow(img, [(W // 2, 180, 160), (120, 220, 80), (W - 120, 220, 80)])
    return vignette(noise_layer(img, seed=2))


def arena_lobby() -> Image.Image:
    img = vertical_gradient((W, H), [
        (0.0, (18, 12, 8)),
        (0.45, (32, 20, 12)),
        (0.7, (48, 32, 18)),
        (1.0, (22, 14, 8)),
    ])
    d = ImageDraw.Draw(img)
    horizon = int(H * 0.62)
    # Coliseum arches silhouette
    for i in range(7):
        ax = 40 + i * 100
        d.arc([ax, horizon - 180, ax + 90, horizon + 20], 180, 0, fill=(28, 18, 12), width=14)
        d.rectangle([ax + 38, horizon - 40, ax + 52, horizon + 30], fill=(32, 20, 14))
    d.rectangle([0, horizon + 20, W, H], fill=(58, 38, 24))
    d.ellipse([W // 2 - 200, horizon - 30, W // 2 + 200, horizon + 80], fill=(68, 44, 28))
    img = torch_glow(img, [(W // 2, horizon - 60, 200), (160, horizon, 100), (W - 160, horizon, 100)])
    return vignette(noise_layer(img, seed=3), 0.28)


def territory_map() -> Image.Image:
    img = vertical_gradient((W, H), [
        (0.0, (38, 28, 18)),
        (0.5, (48, 36, 24)),
        (1.0, (28, 20, 14)),
    ])
    d = ImageDraw.Draw(img)
    # Leather frame
    d.rectangle([24, 48, W - 24, H - 48], fill=(210, 180, 130))
    d.rectangle([48, 72, W - 48, H - 72], fill=(228, 210, 170))
    # Parchment
    d.rectangle([64, 96, W - 64, H - 96], fill=(240, 225, 195))
    # Map stains
    rng = random.Random(4)
    for _ in range(40):
        x, y = rng.randint(80, W - 80), rng.randint(120, H - 120)
        r = rng.randint(20, 80)
        d.ellipse([x - r, y - r // 2, x + r, y + r // 2], fill=(220, 200, 165))
    # Mine markers
    markers = [(180, 320, "gold"), (400, 480, "wood"), (560, 620, "stone")]
    colors = {"gold": (200, 160, 60), "wood": (120, 80, 40), "stone": (140, 130, 120)}
    for mx, my, kind in markers:
        d.ellipse([mx - 22, my - 22, mx + 22, my + 22], fill=colors[kind])
        d.ellipse([mx - 14, my - 14, mx + 14, my + 14], fill=(240, 225, 195))
        d.ellipse([mx - 8, my - 8, mx + 8, my + 8], fill=colors[kind])
    return vignette(noise_layer(img, seed=4), 0.22)


def forge_room_v2() -> Image.Image:
    img = vertical_gradient((W, H), [
        (0.0, (22, 10, 4)),
        (0.35, (38, 18, 6)),
        (0.65, (28, 12, 4)),
        (1.0, (12, 6, 2)),
    ])
    d = ImageDraw.Draw(img)
    stone_wall(d, 0, 0, W, int(H * 0.5), (48, 32, 24))
    # Anvil
    ax, ay = W // 2, int(H * 0.55)
    d.rectangle([ax - 70, ay, ax + 70, ay + 24], fill=(58, 58, 62))
    d.polygon([(ax - 90, ay), (ax + 90, ay), (ax + 60, ay - 28), (ax - 60, ay - 28)], fill=(72, 72, 78))
    # Forge fire
    for i in range(6):
        fx = ax - 40 + i * 14
        h = 40 + (i % 3) * 18
        d.polygon([(fx, ay + 24), (fx + 10, ay + 24), (fx + 5, ay + 24 + h)], fill=(255, 120 + i * 15, 30))
    d.rectangle([ax - 50, ay + 24, ax + 50, ay + 90], fill=(38, 22, 12))
    # Tools rack
    d.rectangle([80, int(H * 0.38), 110, int(H * 0.62)], fill=(68, 42, 22))
    img = torch_glow(img, [(ax, ay + 40, 180), (100, int(H * 0.4), 90), (W - 100, int(H * 0.4), 90)])
    return vignette(noise_layer(img, seed=5))


def altar_summoning() -> Image.Image:
    img = vertical_gradient((W, H), [
        (0.0, (12, 6, 14)),
        (0.4, (22, 10, 28)),
        (0.7, (14, 6, 18)),
        (1.0, (6, 3, 8)),
    ])
    d = ImageDraw.Draw(img)
    cx, cy = W // 2, int(H * 0.58)
    # Rune circle
    for r in (180, 150, 120):
        d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(140, 80, 200), width=3)
    for angle in range(0, 360, 30):
        rad = math.radians(angle)
        x1 = cx + int(100 * math.cos(rad))
        y1 = cy + int(100 * math.sin(rad))
        x2 = cx + int(130 * math.cos(rad))
        y2 = cy + int(130 * math.sin(rad))
        d.line([(x1, y1), (x2, y2)], fill=(180, 120, 240), width=2)
    # Stone floor
    d.rectangle([0, cy + 100, W, H], fill=(32, 24, 36))
    stone_wall(d, 0, 0, W, cy - 80, (38, 28, 42))
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    ld.ellipse([cx - 160, cy - 160, cx + 160, cy + 160], fill=(160, 80, 220, 45))
    img = Image.alpha_composite(img.convert("RGBA"), layer).convert("RGB")
    img = torch_glow(img, [(cx, cy, 200), (120, int(H * 0.35), 80), (W - 120, int(H * 0.35), 80)])
    return vignette(noise_layer(img, seed=6))


def chest_vault() -> Image.Image:
    img = vertical_gradient((W, H), [
        (0.0, (18, 12, 8)),
        (0.5, (28, 18, 12)),
        (1.0, (10, 6, 4)),
    ])
    d = ImageDraw.Draw(img)
    stone_wall(d, 0, 0, W, H, (42, 32, 26))
    # Chest stacks
    for row, y in enumerate([int(H * 0.55), int(H * 0.68), int(H * 0.78)]):
        for col, x in enumerate([100, 280, 460]):
            cw, ch = 120, 72
            color = (120, 72, 28) if (row + col) % 2 == 0 else (88, 58, 32)
            d.rectangle([x, y, x + cw, y + ch], fill=color)
            d.rectangle([x + 8, y + 8, x + cw - 8, y + ch - 20], fill=(color[0] + 20, color[1] + 12, color[2] + 8))
            d.arc([x + 20, y - 20, x + cw - 20, y + 30], 0, 180, fill=(color[0] + 30, color[1] + 20, color[2] + 10), width=6)
    # Coin glints
    rng = random.Random(7)
    for _ in range(30):
        gx, gy = rng.randint(60, W - 60), rng.randint(int(H * 0.5), H - 80)
        d.ellipse([gx, gy, gx + 6, gy + 6], fill=(255, 220, 120))
    img = torch_glow(img, [(W // 2, int(H * 0.35), 140), (180, int(H * 0.5), 70), (W - 180, int(H * 0.5), 70)])
    return vignette(noise_layer(img, seed=7))


def shop_bazaar() -> Image.Image:
    img = vertical_gradient((W, H), [
        (0.0, (24, 14, 8)),
        (0.45, (42, 26, 14)),
        (1.0, (16, 10, 6)),
    ])
    d = ImageDraw.Draw(img)
    stone_wall(d, 0, int(H * 0.15), W, int(H * 0.55), (52, 38, 28))
    # Awning
    d.polygon([(40, int(H * 0.22)), (W - 40, int(H * 0.22)), (W - 20, int(H * 0.32)), (20, int(H * 0.32))], fill=(140, 48, 32))
    # Shelves
    for sy in [int(H * 0.42), int(H * 0.52)]:
        d.rectangle([60, sy, W - 60, sy + 12], fill=(82, 52, 28))
        for sx in range(90, W - 90, 100):
            d.rectangle([sx, sy - 40, sx + 60, sy], fill=(68, 42, 22))
            d.rectangle([sx + 10, sy - 35, sx + 50, sy - 5], fill=(120, 90, 50))
    d.rectangle([0, int(H * 0.62), W, H], fill=(48, 32, 20))
    img = torch_glow(img, [(W // 2, int(H * 0.28), 160), (140, int(H * 0.38), 80), (W - 140, int(H * 0.38), 80)])
    return vignette(noise_layer(img, seed=8))


def institute_library() -> Image.Image:
    img = vertical_gradient((W, H), [
        (0.0, (14, 12, 24)),
        (0.45, (22, 18, 38)),
        (1.0, (10, 8, 18)),
    ])
    d = ImageDraw.Draw(img)
    stone_wall(d, 0, 0, W, int(H * 0.65), (38, 34, 52))
    # Bookshelves
    for sx in [60, 280, 500]:
        d.rectangle([sx, 100, sx + 180, int(H * 0.62)], fill=(58, 38, 24))
        for row in range(100, int(H * 0.58), 38):
            d.rectangle([sx + 8, row, sx + 172, row + 28], fill=(80 + (row % 40), 50, 40))
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    ld.ellipse([W // 2 - 120, 200, W // 2 + 120, 440], fill=(80, 120, 255, 35))
    img = Image.alpha_composite(img.convert("RGBA"), layer).convert("RGB")
    img = torch_glow(img, [(W // 2, 280, 130), (120, 320, 70), (W - 120, 320, 70)])
    return vignette(noise_layer(img, seed=9))


def backpack_interior_v2() -> Image.Image:
    """Top-down leather backpack with 5×8 grid of pouches."""
    img = vertical_gradient((W, H), [
        (0.0, (48, 28, 14)),
        (0.25, (72, 44, 22)),
        (0.55, (58, 34, 18)),
        (1.0, (28, 16, 8)),
    ])
    d = ImageDraw.Draw(img)
    # Outer leather flap
    d.rounded_rectangle([24, 40, W - 24, H - 80], radius=28, fill=(62, 38, 20), outline=(38, 22, 10), width=4)
    d.rounded_rectangle([40, 56, W - 40, H - 96], radius=20, fill=(88, 54, 28), outline=(48, 28, 14), width=3)
    # Parchment grid area
    gx0, gy0 = 56, 72
    gx1, gy1 = W - 56, int(H * 0.82)
    d.rounded_rectangle([gx0, gy0, gx1, gy1], radius=12, fill=(210, 185, 145))
    cols, rows = 5, 8
    pad_x, pad_y = 14, 12
    cell_w = (gx1 - gx0 - pad_x * 2) // cols
    cell_h = (gy1 - gy0 - pad_y * 2) // rows
    for row in range(rows):
        for col in range(cols):
            x = gx0 + pad_x + col * cell_w
            y = gy0 + pad_y + row * cell_h
            d.rounded_rectangle([x + 2, y + 2, x + cell_w - 4, y + cell_h - 4], radius=6, fill=(178, 148, 108))
            d.rounded_rectangle([x + 6, y + 6, x + cell_w - 8, y + cell_h - 8], radius=4, fill=(148, 118, 82))
            d.line([(x + 8, y + 8), (x + cell_w - 10, y + 8)], fill=(120, 90, 58), width=1)
    # Straps
    d.rectangle([W // 2 - 18, H - 76, W // 2 + 18, H - 48], fill=(52, 32, 18))
    return vignette(noise_layer(img, seed=10), 0.2)


def dark_arena(base_fn, darken: float = 0.55) -> Image.Image:
    """Wrap arena generator with dusk palette."""
    img = base_fn()
    img = img.convert("RGB")
    px = img.load()
    w, h = img.size
    for y in range(h):
        for x in range(w):
            r, g, b = px[x, y]
            px[x, y] = (
                int(r * darken),
                int(g * darken),
                int(b * darken),
            )
    layer = Image.new("RGBA", (w, h), (40, 24, 12, 40))
    img = Image.alpha_composite(img.convert("RGBA"), layer).convert("RGB")
    return vignette(img, 0.18)


ROOM_ASSETS = {
    "upgrades-war-room-bg.png": upgrades_war_room,
    "display-throne-room-bg.png": display_throne_room,
    "arena-lobby-bg.png": arena_lobby,
    "territory-map-bg.png": territory_map,
    "forge-room-bg-v2.png": forge_room_v2,
    "altar-summoning-bg.png": altar_summoning,
    "chest-vault-bg.png": chest_vault,
    "shop-bazaar-bg.png": shop_bazaar,
    "institute-library-bg.png": institute_library,
    "backpack-interior-v2.png": backpack_interior_v2,
}


def save_png(img: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "PNG", optimize=True)
    kb = path.stat().st_size // 1024
    print(f"  {path.name} ({img.size[0]}x{img.size[1]}, {kb} KB)")


def save_battle_jpg_webp(img: Image.Image, slug: str) -> None:
    BATTLE_OUT.mkdir(parents=True, exist_ok=True)
    jpg = BATTLE_OUT / f"{slug}.jpg"
    webp = BATTLE_OUT / f"{slug}.webp"
    img.save(jpg, "JPEG", quality=88, optimize=True)
    img.save(webp, "WEBP", quality=82, method=6)
    print(f"  {slug}.jpg / .webp")


def main() -> None:
    print("Room backgrounds →", BG_OUT)
    BG_OUT.mkdir(parents=True, exist_ok=True)
    for name, fn in ROOM_ASSETS.items():
        save_png(fn(), BG_OUT / name)

    print("\nDark battle arenas →", BATTLE_OUT)
    # Import arena builders from sibling script
    import importlib.util
    spec = importlib.util.spec_from_file_location(
        "gen_battle", ROOT / "scripts" / "generate-battle-backgrounds.py"
    )
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    save_battle_jpg_webp(dark_arena(mod.desert_arena), "desert-arena-dark")
    save_battle_jpg_webp(dark_arena(mod.winter_arena), "winter-arena-dark")
    print("Done.")


if __name__ == "__main__":
    main()
