#!/usr/bin/env python3
"""Install AI-generated kingdom assets into public folder (resize + optional bg cut)."""
from __future__ import annotations

from collections import deque
from pathlib import Path

from PIL import Image

SRC = Path("/Users/azamat/.cursor/projects/Users-azamat-Desktop-age-of-blood-full/assets")
OUT = Path(__file__).resolve().parent.parent / "frontend" / "public" / "images" / "kingdom"
UI_OUT = Path(__file__).resolve().parent.parent / "frontend" / "public" / "images" / "ui"

# name -> (max_w, max_h, cut_bg)
KINGDOM = {
    "kingdom-tile-grass.png": (512, 512, False),
    "kingdom-decor-forest.png": (320, 280, True),
    "kingdom-decor-mountain.png": (340, 300, True),
    "kingdom-decor-river.png": (240, 160, True),
    "kingdom-castle.png": (320, 340, True),
    "kingdom-mine-gold.png": (220, 200, True),
    "kingdom-mine-stone.png": (220, 200, True),
    "kingdom-mine-wood.png": (220, 200, True),
    "kingdom-mine-iron.png": (220, 200, True),
    "kingdom-troop.png": (200, 170, True),
}


def color_dist(a, b) -> float:
    return sum(abs(a[i] - b[i]) for i in range(3))


def flood_transparent(img: Image.Image, tolerance: float = 42) -> Image.Image:
    img = img.convert("RGBA")
    w, h = img.size
    px = img.load()
    visited = [[False] * w for _ in range(h)]
    seeds = [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]
    ref = px[0, 0][:3]
    q = deque()
    for x, y in seeds:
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


def fit(img: Image.Image, mw: int, mh: int, cut: bool) -> Image.Image:
    if cut:
        img = flood_transparent(img)
        canvas = Image.new("RGBA", (mw, mh), (0, 0, 0, 0))
        img.thumbnail((mw, mh), Image.Resampling.LANCZOS)
        ox = (mw - img.width) // 2
        oy = mh - img.height
        canvas.paste(img, (ox, max(0, oy)), img)
        return canvas
    return img.resize((mw, mh), Image.Resampling.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    UI_OUT.mkdir(parents=True, exist_ok=True)
    print(f"Kingdom → {OUT}")

    for name, (mw, mh, cut) in KINGDOM.items():
        src = SRC / name
        if not src.exists():
            print(f"  SKIP {name}")
            continue
        img = Image.open(src)
        img = fit(img, mw, mh, cut)
        img.save(OUT / name, "PNG", optimize=True)
        print(f"  ✓ {name} ({img.size[0]}x{img.size[1]})")

    loading = SRC / "loading-background.jpg"
    if loading.exists():
        img = Image.open(loading).convert("RGB")
        img = img.resize((1080, 1920), Image.Resampling.LANCZOS)
        img.save(UI_OUT / "loading-background.jpg", "JPEG", quality=88, optimize=True)
        print(f"  ✓ loading-background.jpg → ui/")

    print("Done.")


if __name__ == "__main__":
    main()
