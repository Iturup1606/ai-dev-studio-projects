#!/usr/bin/env python3
"""
Обрезка боевых спрайт-листов героев (frontend/public/arena/assets/norm) по общей
рамке силуэта — ради памяти: лист 2000×2000 декодируется в 16 МБ, а герой
занимает в среднем ~38% кадра.

Для каждого листа из ROSTER (arena/heroes.js): объединённая альфа-рамка всех
кадров в координатах кадра + поле 4 px, лист перепаковывается с теми же
cols/rows/frames, но ячейкой размера рамки. В описание листа дописывается
`crop: [ox, oy, cw, ch], frameW, frameH` — движок (sheet-geom.js) рисует ячейку
в том же месте и масштабе, что и полный кадр; вся раскладка и sheet-fit.js
остаются в координатах исходного кадра.

Уже обрезанные листы (есть crop) пропускаются. Новый/переимпортированный лист
нужно положить полным и убрать у него crop — тогда скрипт обрежет его заново.

Запуск из корня репозитория:  python3 scripts/crop-battle-sheets.py [--dry-run]
Проверка:                     python3 scripts/verify-battle-sheet-crop.py <папка-с-оригиналами>
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ARENA = ROOT / 'frontend' / 'public' / 'arena'
HEROES_JS = ARENA / 'heroes.js'
PAD = 4
WEBP = dict(quality=90, method=6, alpha_quality=100)

SHEET_RE = re.compile(r"\{\s*src:\s*'(assets/norm/[^']+)'([^{}]*?)\s*\}")


def num(body: str, key: str) -> int:
    m = re.search(rf'\b{key}:\s*(\d+)', body)
    if not m:
        raise ValueError(f'нет {key} в {body!r}')
    return int(m.group(1))


def union_bbox(alpha: np.ndarray, cols: int, rows: int, frames: int, fw: int, fh: int):
    cells = alpha.reshape(rows, fh, cols, fw).transpose(0, 2, 1, 3).reshape(-1, fh, fw)
    ys, xs = np.nonzero((cells[:frames] > 0).any(0))
    if not len(xs):
        return 0, 0, fw, fh
    x0, x1 = max(0, xs.min() - PAD), min(fw, xs.max() + 1 + PAD)
    y0, y1 = max(0, ys.min() - PAD), min(fh, ys.max() + 1 + PAD)
    return int(x0), int(y0), int(x1 - x0), int(y1 - y0)


def main() -> None:
    dry = '--dry-run' in sys.argv
    src_js = HEROES_JS.read_text(encoding='utf8')
    done: dict[str, str] = {}
    before = after = 0

    def repl(m: re.Match) -> str:
        nonlocal before, after
        src, body = m.group(1), m.group(2)
        if 'crop:' in body:
            return m.group(0)
        cols, rows, frames = num(body, 'cols'), num(body, 'rows'), num(body, 'frames')
        path = ARENA / src
        if src not in done:
            im = Image.open(path).convert('RGBA')
            W, H = im.size
            if W % cols or H % rows:
                raise SystemExit(f'{src}: {W}×{H} не делится на {cols}×{rows}')
            fw, fh = W // cols, H // rows
            ox, oy, cw, ch = union_bbox(np.asarray(im)[:, :, 3], cols, rows, frames, fw, fh)
            out = Image.new('RGBA', (cols * cw, rows * ch), (0, 0, 0, 0))
            for i in range(cols * rows):
                c, r = i % cols, i // cols
                cell = im.crop((c * fw + ox, r * fh + oy, c * fw + ox + cw, r * fh + oy + ch))
                out.paste(cell, (c * cw, r * ch))
            if not dry:
                out.save(path, 'WEBP', **WEBP)
            before += W * H * 4
            after += out.size[0] * out.size[1] * 4
            done[src] = f', crop: [{ox}, {oy}, {cw}, {ch}], frameW: {fw}, frameH: {fh}'
            print(f'{src}: {W}×{H} → {out.size[0]}×{out.size[1]}  crop={ox},{oy},{cw},{ch}')
        return '{ src: ' + f"'{src}'" + body.rstrip() + done[src] + ' }'

    new_js = SHEET_RE.sub(repl, src_js)
    if not dry and new_js != src_js:
        HEROES_JS.write_text(new_js, encoding='utf8')
    mb = 1024 * 1024
    print(f'листов обрезано: {len(done)}; декод. память всех листов: {before / mb:.0f} МБ → {after / mb:.0f} МБ')


if __name__ == '__main__':
    main()
