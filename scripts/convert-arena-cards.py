#!/usr/bin/env python3
"""
Карточный арт боевого движка (frontend/public/arena/assets/card/*.png,
1024×1536 ≈ 2–3 МБ каждая) → WebP шириной 768 px, качество 82.

Карта показывается в сетке ростера (3 колонки на телефоне) и кружком портрета
в очереди ходов — 768 px с запасом даже для DPR 3. Ссылки 'assets/card/X.png'
в arena/heroes.js переписываются на .webp; PNG, на которые больше никто не
ссылается, удаляются. PNG без ссылки в heroes.js (сироты) не трогаются.

Запуск из корня репозитория:  python3 scripts/convert-arena-cards.py [--dry-run]
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ARENA = ROOT / 'frontend' / 'public' / 'arena'
CARD = ARENA / 'assets' / 'card'
HEROES_JS = ARENA / 'heroes.js'
WIDTH = 768
QUALITY = 82


def main() -> None:
    dry = '--dry-run' in sys.argv
    js = HEROES_JS.read_text(encoding='utf8')
    used = sorted(set(re.findall(r"'assets/card/([^'/]+)\.png'", js)))
    before = after = 0
    for stem in used:
        png = CARD / f'{stem}.png'
        im = Image.open(png)
        w, h = im.size
        out = im.convert('RGBA' if 'A' in im.getbands() else 'RGB')
        if w > WIDTH:
            out = out.resize((WIDTH, round(h * WIDTH / w)), Image.LANCZOS)
        webp = CARD / f'{stem}.webp'
        if not dry:
            out.save(webp, 'WEBP', quality=QUALITY, method=6)
            after += webp.stat().st_size
        before += png.stat().st_size
        print(f'{stem}: {w}×{h} {png.stat().st_size // 1024} КБ → {out.size[0]}×{out.size[1]}'
              + ('' if dry else f' {webp.stat().st_size // 1024} КБ'))
    if not dry:
        HEROES_JS.write_text(re.sub(r"('assets/card/[^'/]+)\.png'", r"\1.webp'", js), encoding='utf8')
        for stem in used:
            (CARD / f'{stem}.png').unlink()
    print(f'карт: {len(used)}; {before / 1e6:.1f} МБ PNG → {after / 1e6:.1f} МБ WebP')


if __name__ == '__main__':
    main()
