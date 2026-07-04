#!/usr/bin/env python3
"""Process AI-generated kingdom sprites: remove bg, resize, copy to public."""
from __future__ import annotations

from collections import deque
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / ".cursor" / "projects" / "Users-azamat-Desktop-age-of-blood-full" / "assets"
# fallback if assets in workspace assets folder
ALT_SRC = Path("/Users/azamat/.cursor/projects/Users-azamat-Desktop-age-of-blood-full/assets")
OUT = ROOT / "frontend" / "public" / "images" / "kingdom"

SIZES = {
    "kingdom-tile-grass.png": (256, 256),
    "kingdom-decor-forest.png": (220, 200),
    "kingdom-decor-mountain.png": (260, 220),
    "kingdom-decor-river.png": (180, 180),
    "kingdom-mine-gold.png": (200, 180),
    "kingdom-mine-stone.png": (200, 180),
    "kingdom-mine-wood.png": (200, 180),
    "kingdom-troop.png": (140, 120),
    "kingdom-camp.png": (160, 140),
}

NO_BG = {
    "kingdom-decor-forest.png",
    "kingdom-decor-mountain.png",
    "kingdom-decor-river.png",
    "kingdom-mine-gold.png",
    "kingdom-mine-stone.png",
    "kingdom-mine-wood.png",
    "kingdom-troop.png",
    "kingdom-camp.png",
}


def src_dir() -> Path:
    if SRC.exists():
        return SRC
    return ALT_SRC


def color_dist(a, b) -> float:
    return sum(abs(a[i] - b[i]) for i in range(3))


def flood_transparent(img: Image.Image, tolerance: float = 38) -> Image.Image:
    img = img.convert("RGBA")
    w, h = img.size
    px = img.load()
    visited = [[False] * w for _ in range(h)]

    seeds = []
    for x in range(w):
        seeds.append((x, 0))
        seeds.append((x, h - 1))
    for y in range(h):
        seeds.append((0, y))
        seeds.append((w - 1, y))

    ref_colors = []
    for x, y in seeds[: min(40, len(seeds))]:
        if px[x, y][3] > 0:
            ref_colors.append(px[x, y][:3])
    if not ref_colors:
        return img
    ref = tuple(sum(c[i] for c in ref_colors) // len(ref_colors) for i in range(3))

    q = deque()
    for x, y in seeds:
        if visited[y][x]:
            continue
        if color_dist(px[x, y][:3], ref) <= tolerance:
            visited[y][x] = True
            q.append((x, y))

    while q:
        x, y = q.popleft()
        px[x, y] = (px[x, y][0], px[x, y][1], px[x, y][2], 0)
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx]:
                if color_dist(px[nx, ny][:3], ref) <= tolerance:
                    visited[ny][nx] = True
                    q.append((nx, ny))
    return img


def fit(img: Image.Image, size: tuple[int, int], transparent: bool) -> Image.Image:
    tw, th = size
    if transparent:
        canvas = Image.new("RGBA", (tw, th), (0, 0, 0, 0))
        img = img.convert("RGBA")
        img.thumbnail((tw, th), Image.Resampling.LANCZOS)
        ox = (tw - img.width) // 2
        oy = th - img.height
        canvas.paste(img, (ox, max(0, oy)), img)
        return canvas
    return img.resize((tw, th), Image.Resampling.LANCZOS)


def main() -> None:
    src = src_dir()
    OUT.mkdir(parents=True, exist_ok=True)
    print(f"Source: {src}\nOutput: {OUT}")

    for name, size in SIZES.items():
        path = src / name
        if not path.exists():
            print(f"  SKIP missing {name}")
            continue
        img = Image.open(path)
        transparent = name in NO_BG
        if transparent:
            img = flood_transparent(img)
        img = fit(img, size, transparent)
        out_path = OUT / name
        img.save(out_path, "PNG", optimize=True)
        mode = img.mode
        print(f"  ✓ {name} → {size[0]}x{size[1]} ({mode})")

    print("Done.")


if __name__ == "__main__":
    main()
