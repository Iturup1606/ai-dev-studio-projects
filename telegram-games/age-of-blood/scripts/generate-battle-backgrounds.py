#!/usr/bin/env python3
"""Procedural battle arena backgrounds — flat ground foreground, distant scenery only."""
from __future__ import annotations

import random
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "frontend" / "public" / "images" / "battle-bg"
W, H = 768, 1024
RNG = random.Random(42)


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
        for i in range(len(stops) - 1):
            t0, c0 = stops[i]
            t1, c1 = stops[i + 1]
            if t0 <= t <= t1:
                local = (t - t0) / max(t1 - t0, 1e-6)
                col = lerp3(c0, c1, local)
                break
        else:
            col = stops[-1][1]
        for x in range(w):
            px[x, y] = col
    return img


def noise_overlay(base: Image.Image, strength: float = 0.08, seed: int = 0) -> Image.Image:
    w, h = base.size
    rng = random.Random(seed)
    noise = Image.new("RGB", (w, h))
    px = noise.load()
    for y in range(h):
        for x in range(w):
            n = rng.randint(-28, 28)
            px[x, y] = (128 + n, 128 + n, 128 + n)
    noise = noise.filter(ImageFilter.GaussianBlur(1.2))
    return Image.blend(base, noise, strength)


def textured_ground(
    w: int,
    h: int,
    base: tuple[int, int, int],
    dark: tuple[int, int, int],
    light: tuple[int, int, int],
    seed: int,
) -> Image.Image:
    rng = random.Random(seed)
    img = Image.new("RGB", (w, h))
    px = img.load()
    for y in range(h):
        depth = y / max(h - 1, 1)
        row_base = lerp3(base, dark, depth * 0.35)
        for x in range(w):
            n = rng.randint(0, 255)
            t = n / 255.0
            col = lerp3(row_base, light if t > 0.55 else dark, abs(t - 0.5) * 0.45)
            px[x, y] = col
    return img.filter(ImageFilter.GaussianBlur(0.35))


def draw_pines(d: ImageDraw.ImageDraw, horizon: int, rng: random.Random, count: tuple[int, int] = (8, 14)) -> None:
    for _ in range(rng.randint(*count)):
        cx = rng.randint(-20, W + 20)
        scale = rng.uniform(0.55, 1.35)
        by = horizon + rng.randint(-8, 18)
        tw = max(2, int(4 * scale))
        th = int(12 * scale)
        d.rectangle([cx - tw, by - th, cx + tw, by], fill=(72, 48, 28))
        for i, (bw, bh, col) in enumerate([
            (int(18 * scale), int(22 * scale), (28, 78, 34)),
            (int(14 * scale), int(18 * scale), (38, 98, 42)),
            (int(10 * scale), int(14 * scale), (52, 118, 50)),
        ]):
            ty = by - th - i * int(bh * 0.75)
            d.polygon([(cx, ty - bh), (cx - bw, ty), (cx + bw, ty)], fill=col)


def draw_deciduous_trees(d: ImageDraw.ImageDraw, horizon: int, rng: random.Random, count: tuple[int, int] = (6, 12)) -> None:
    """Round-canopy deciduous trees for lush forest backdrop."""
    for _ in range(rng.randint(*count)):
        cx = rng.randint(-30, W + 30)
        scale = rng.uniform(0.6, 1.5)
        by = horizon + rng.randint(-12, 22)
        tw = max(3, int(5 * scale))
        th = int(18 * scale)
        d.rectangle([cx - tw, by - th, cx + tw, by], fill=(82, 58, 32))
        cr = int(22 * scale)
        cy = by - th - int(8 * scale)
        d.ellipse([cx - cr, cy - cr, cx + cr, cy + cr], fill=(42, 108, 48))
        d.ellipse([cx - int(10 * scale), cy - int(6 * scale), cx + int(8 * scale), cy + int(10 * scale)], fill=(58, 128, 58))
        d.ellipse([cx + int(6 * scale), cy - int(4 * scale), cx + cr + 4, cy + int(8 * scale)], fill=(48, 112, 52))


def draw_forest_canopy(d: ImageDraw.ImageDraw, horizon: int, rng: random.Random) -> None:
    """Soft layered tree-line haze behind the arena."""
    for layer, (alpha, y_off, col) in enumerate([
        (38, -90, (34, 72, 38)),
        (52, -55, (42, 88, 44)),
        (68, -20, (52, 102, 50)),
    ]):
        pts = [(0, horizon + y_off + 40)]
        x = 0
        while x <= W:
            bump = rng.randint(-28, 28)
            pts.append((x, horizon + y_off + bump))
            x += rng.randint(48, 88)
        pts.append((W, horizon + y_off + 40))
        pts.append((W, horizon + 60))
        pts.append((0, horizon + 60))
        d.polygon(pts, fill=(*col, alpha))


def draw_grass_patches(d: ImageDraw.ImageDraw, ground_y: int, gh: int, rng: random.Random) -> None:
    """Subtle grass tufts on the playable ground strip."""
    for _ in range(rng.randint(120, 180)):
        gx = rng.randint(0, W)
        gy = rng.randint(ground_y + int(gh * 0.08), ground_y + gh - 8)
        h = rng.randint(4, 14)
        lean = rng.randint(-4, 4)
        col = rng.choice([(68, 118, 52), (78, 132, 58), (58, 108, 48)])
        d.line([(gx, gy), (gx + lean, gy - h)], fill=col, width=rng.randint(1, 2))


def draw_mountains(d: ImageDraw.ImageDraw, horizon: int, cols: list[tuple[int, int, int]]) -> None:
    peaks = [(0, horizon), (120, horizon - 180), (260, horizon - 90), (420, horizon - 210),
             (580, horizon - 120), (700, horizon - 190), (W, horizon - 80), (W, horizon)]
    for i in range(len(peaks) - 1):
        col = cols[i % len(cols)]
        d.polygon([peaks[i], peaks[i + 1], (peaks[i + 1][0], horizon + 2), (peaks[i][0], horizon + 2)], fill=col)


def draw_castle_silhouette(d: ImageDraw.ImageDraw, horizon: int) -> None:
    cx = W // 2 + 40
    by = horizon + 6
    d.polygon([(cx, by - 120), (cx - 90, by), (cx + 90, by)], fill=(88, 82, 92))
    for tx in (cx - 55, cx, cx + 55):
        d.rectangle([tx - 14, by - 70, tx + 14, by], fill=(96, 90, 100))
        d.polygon([(tx, by - 88), (tx - 18, by - 62), (tx + 18, by - 62)], fill=(108, 102, 112))


def compose_arena(
    sky_stops: list[tuple[float, tuple[int, int, int]]],
    ground_y: int,
    ground_h: int,
    ground_fn,
    decor_fn,
    vignette: float = 0.12,
) -> Image.Image:
    img = vertical_gradient((W, H), sky_stops)
    decor = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    decor_fn(ImageDraw.Draw(decor))
    img = Image.alpha_composite(img.convert("RGBA"), decor).convert("RGB")

    ground = ground_fn(W, ground_h)
    ground = noise_overlay(ground, 0.06, seed=ground_y)
    img.paste(ground, (0, ground_y))

    # Soft horizon blend
    blend = Image.new("RGBA", (W, 48), (0, 0, 0, 0))
    bd = ImageDraw.Draw(blend)
    for i in range(48):
        a = int(90 * (1 - i / 47))
        bd.line([(0, i), (W, i)], fill=(20, 24, 18, a))
    img = img.convert("RGBA")
    img.alpha_composite(blend, (0, ground_y - 24))
    img = img.convert("RGB")

    # Ground shadow band at feet level
    shade = Image.new("RGBA", (W, int(H * 0.12)), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shade)
    for i in range(shade.height):
        a = int(55 * (i / max(shade.height - 1, 1)))
        sd.line([(0, i), (W, i)], fill=(0, 0, 0, a))
    img = img.convert("RGBA")
    img.alpha_composite(shade, (0, H - shade.height))
    img = img.convert("RGB")

    if vignette > 0:
        vig = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        vd = ImageDraw.Draw(vig)
        vd.ellipse([-W * 0.08, H * 0.15, W * 1.08, H * 1.08], fill=(0, 0, 0, int(255 * vignette)))
        img = Image.alpha_composite(img.convert("RGBA"), vig).convert("RGB")

    return img


def forest_arena() -> Image.Image:
    """Lush forest clearing — grass/dirt arena, dense trees in distance, NO ruins."""
    horizon = int(H * 0.48)
    forest_rng = random.Random(77)

    def decor(d: ImageDraw.ImageDraw) -> None:
        draw_forest_canopy(d, horizon - 10, forest_rng)
        draw_mountains(d, horizon - 35, [(52, 88, 58), (44, 78, 50), (62, 98, 64)])
        draw_deciduous_trees(d, horizon - 15, forest_rng, (10, 16))
        draw_pines(d, horizon - 8, forest_rng, (12, 18))
        # Sunbeams through canopy
        for _ in range(4):
            sx = forest_rng.randint(80, W - 80)
            d.polygon(
                [(sx - 18, 0), (sx + 18, 0), (sx + 42, horizon - 20), (sx - 42, horizon - 20)],
                fill=(255, 248, 210, 18),
            )

    def ground(w: int, gh: int) -> Image.Image:
        # Grass top half, dirt path lower — flat Summoners War style ground
        grass = textured_ground(w, gh // 2 + 20, (62, 118, 52), (48, 98, 42), (78, 138, 62), seed=101)
        dirt = textured_ground(w, gh, (118, 92, 58), (98, 76, 48), (138, 110, 72), seed=102)
        dirt.paste(grass, (0, 0))
        # Horizontal dirt band across center (battle lane)
        lane = Image.new("RGBA", (w, int(gh * 0.42)), (0, 0, 0, 0))
        ld = ImageDraw.Draw(lane)
        for i in range(lane.height):
            t = i / max(lane.height - 1, 1)
            base = lerp3((108, 84, 54), (128, 100, 68), t)
            ld.line([(0, i), (w, i)], fill=(*base, 255))
        lane = lane.filter(ImageFilter.GaussianBlur(2))
        dirt = dirt.convert("RGBA")
        dirt.alpha_composite(lane, (0, int(gh * 0.38)))
        patch = Image.new("RGBA", (w, gh), (0, 0, 0, 0))
        draw_grass_patches(ImageDraw.Draw(patch), 0, gh, forest_rng)
        dirt = Image.alpha_composite(dirt, patch)
        return dirt.convert("RGB")

    return compose_arena(
        [
            (0.0, (92, 168, 218)),
            (0.35, (148, 208, 232)),
            (0.52, (168, 218, 178)),
            (0.62, (118, 168, 108)),
            (1.0, (82, 128, 72)),
        ],
        ground_y=horizon,
        ground_h=H - horizon,
        ground_fn=ground,
        decor_fn=decor,
        vignette=0.1,
    )


def desert_arena() -> Image.Image:
    horizon = int(H * 0.50)

    def decor(d: ImageDraw.ImageDraw) -> None:
        draw_mountains(d, horizon - 20, [(168, 132, 88), (148, 112, 72), (178, 142, 98)])
        for _ in range(6):
            cx = RNG.randint(40, W - 40)
            r = RNG.randint(18, 42)
            d.ellipse([cx - r, horizon - r // 2, cx + r, horizon + r // 3], fill=(194, 158, 108))

    def ground(w: int, gh: int) -> Image.Image:
        return textured_ground(w, gh, (196, 158, 102), (168, 128, 78), (214, 178, 122), seed=2)

    return compose_arena(
        [(0.0, (88, 168, 228)), (0.38, (228, 198, 148)), (0.55, (210, 170, 118)), (1.0, (180, 140, 96))],
        ground_y=horizon,
        ground_h=H - horizon,
        ground_fn=ground,
        decor_fn=decor,
        vignette=0.1,
    )


def winter_arena() -> Image.Image:
    horizon = int(H * 0.51)

    def decor(d: ImageDraw.ImageDraw) -> None:
        draw_mountains(d, horizon - 35, [(148, 158, 172), (128, 138, 152), (168, 178, 188)])
        for _ in range(10):
            cx = RNG.randint(0, W)
            cy = RNG.randint(40, horizon - 40)
            r = RNG.randint(14, 28)
            d.ellipse([cx - r, cy - r // 2, cx + r, cy + r // 2], fill=(228, 236, 244))

    def ground(w: int, gh: int) -> Image.Image:
        return textured_ground(w, gh, (228, 236, 244), (198, 210, 222), (245, 248, 252), seed=3)

    return compose_arena(
        [(0.0, (148, 188, 228)), (0.45, (210, 224, 238)), (0.58, (188, 204, 218)), (1.0, (170, 186, 200))],
        ground_y=horizon,
        ground_h=H - horizon,
        ground_fn=ground,
        decor_fn=decor,
        vignette=0.08,
    )


def ruins_arena() -> Image.Image:
    """Ruins only in far background — foreground is dirt/grass."""
    horizon = int(H * 0.53)

    def decor(d: ImageDraw.ImageDraw) -> None:
        draw_mountains(d, horizon - 25, [(82, 78, 88), (72, 68, 78), (92, 88, 98)])
        for tx in (180, 320, 520):
            d.rectangle([tx - 12, horizon - 55, tx + 12, horizon + 4], fill=(98, 92, 102))
            d.polygon([(tx, horizon - 72), (tx - 18, horizon - 48), (tx + 18, horizon - 48)], fill=(108, 102, 112))

    def ground(w: int, gh: int) -> Image.Image:
        return textured_ground(w, gh, (72, 98, 52), (58, 82, 42), (88, 118, 62), seed=4)

    return compose_arena(
        [(0.0, (98, 118, 148)), (0.48, (148, 158, 172)), (0.6, (108, 128, 88)), (1.0, (78, 98, 58))],
        ground_y=horizon,
        ground_h=H - horizon,
        ground_fn=ground,
        decor_fn=decor,
    )


def castle_arena() -> Image.Image:
    horizon = int(H * 0.50)

    def decor(d: ImageDraw.ImageDraw) -> None:
        draw_castle_silhouette(d, horizon - 10)
        draw_mountains(d, horizon - 15, [(108, 102, 112), (92, 88, 98)])

    def ground(w: int, gh: int) -> Image.Image:
        return textured_ground(w, gh, (88, 118, 58), (68, 94, 44), (102, 132, 68), seed=5)

    return compose_arena(
        [(0.0, (128, 178, 228)), (0.4, (188, 208, 232)), (0.55, (148, 168, 128)), (1.0, (88, 118, 62))],
        ground_y=horizon,
        ground_h=H - horizon,
        ground_fn=ground,
        decor_fn=decor,
    )


THEMES = {
    "forest-arena": forest_arena,
    "desert-arena": desert_arena,
    "winter-arena": winter_arena,
    "ruins-arena": ruins_arena,
    "castle-arena": castle_arena,
}


def save_all() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for slug, fn in THEMES.items():
        img = fn()
        jpg = OUT / f"{slug}.jpg"
        webp = OUT / f"{slug}.webp"
        img.save(jpg, "JPEG", quality=88, optimize=True)
        img.save(webp, "WEBP", quality=82, method=6)
        print(f"  {slug}.jpg / .webp  ({W}x{H})")
    print(f"Done → {OUT}")


if __name__ == "__main__":
    save_all()
