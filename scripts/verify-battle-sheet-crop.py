#!/usr/bin/env python3
"""
Проверка обрезки боевых листов (scripts/crop-battle-sheets.py): игрок должен
видеть ровно ту же картинку.

Прямоугольники drawImage берутся из НАСТОЯЩЕЙ функции движка frameDrawRect
(frontend/public/arena/sheet-geom.js, через node) — для исходного полного листа
и для обрезанного. Обе отрисовки эмулируются одним и тем же билинейным
сэмплером (премультиплицированная альфа, выборка зажата в прямоугольник
источника — как drawImage в Chrome) в холст 400×400, кадр за кадром.

  A. Геометрия: обрезанная ячейка, вырезанная из оригинала в памяти (без кодека),
     против оригинала — расхождение должно быть 0 (только float-погрешность).
  B. Файл: декодированный обрезанный WebP против оригинала — показывает потери
     перекодирования lossy WebP (исходники тоже lossy, побитово совпасть не могут).

Запуск: python3 scripts/verify-battle-sheet-crop.py <папка с исходными листами norm> [id героя ...]
Исходники можно достать из git: git archive <коммит до обрезки> frontend/public/arena/assets/norm
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ARENA = ROOT / 'frontend' / 'public' / 'arena'
SAMPLE = ['helena', 'stormherald', 'frostmourne', 'malachar', 'aeon', 'reaper', 'soulbinder',
          'pharaoh', 'thornweaver', 'arachnid', 'frostclaw', 'sovereign', 'lionheart', 'voidreaper']
# (dx, dy, dw, dh) для ПОЛНОГО кадра — разные масштабы и дробные сдвиги, как в бою
DRAWS = [(0.0, 0.0, 400.0, 400.0), (37.3, 61.7, 301.9, 301.9), (120.4, 180.2, 131.7, 131.7)]
INSET = 0.5  # как в drawUnit
GEOM_TOL = 0.01   # 0..255
FILE_MEAN_TOL = 1.0
FILE_P999_TOL = 16.0

NODE = r"""
const [, arena, idsJson, drawsJson, inset] = process.argv;
const { ROSTER } = await import(arena + '/heroes.js');
const { frameDrawRect } = await import(arena + '/sheet-geom.js');
const ids = JSON.parse(idsJson), draws = JSON.parse(drawsJson), out = [];
for (const h of ROSTER) {
  if (!ids.includes(h.id)) continue;
  for (const [kind, s] of Object.entries(h.sheets || {})) {
    if (!s.crop) throw new Error(h.id + ' ' + kind + ': нет crop');
    const full = { cols: s.cols, rows: s.rows, frames: s.frames };
    const fullImg = { width: s.frameW * s.cols, height: s.frameH * s.rows };
    const cropImg = { width: s.crop[2] * s.cols, height: s.crop[3] * s.rows };
    const frames = [];
    for (let f = 0; f < s.frames; f++) frames.push(draws.map((d) => ({
      full: frameDrawRect(full, fullImg, f, +inset, ...d),
      crop: frameDrawRect(s, cropImg, f, +inset, ...d),
    })));
    out.push({ id: h.id, kind, src: s.src, crop: s.crop, frameW: s.frameW, frameH: s.frameH, cols: s.cols, rows: s.rows, frames });
  }
}
console.log(JSON.stringify(out));
"""


def premul(a: np.ndarray) -> np.ndarray:
    a = a.astype(np.float64)
    return np.concatenate([a[..., :3] * a[..., 3:] / 255.0, a[..., 3:]], -1)


def draw(img: np.ndarray, r, size=400) -> np.ndarray:
    """drawImage(img, sx,sy,sw,sh, dx,dy,dw,dh) в пустой холст: билинейно, выборка в пределах источника."""
    sx, sy, sw, sh, dx, dy, dw, dh = r
    out = np.zeros((size, size, 4))
    xs = np.arange(size) + 0.5
    ys = np.arange(size) + 0.5
    mx = (xs >= dx) & (xs < dx + dw)
    my = (ys >= dy) & (ys < dy + dh)
    if not mx.any() or not my.any():
        return out
    u = np.clip(sx + (xs[mx] - dx) * sw / dw, sx + 0.5, sx + sw - 0.5) - 0.5
    v = np.clip(sy + (ys[my] - dy) * sh / dh, sy + 0.5, sy + sh - 0.5) - 0.5
    u0 = np.floor(u).astype(int); v0 = np.floor(v).astype(int)
    fu = (u - u0)[None, :, None]; fv = (v - v0)[:, None, None]
    u1 = np.minimum(u0 + 1, img.shape[1] - 1); v1 = np.minimum(v0 + 1, img.shape[0] - 1)
    p = (img[v0][:, u0] * (1 - fu) * (1 - fv) + img[v0][:, u1] * fu * (1 - fv)
         + img[v1][:, u0] * (1 - fu) * fv + img[v1][:, u1] * fu * fv)
    out[np.ix_(my, mx)] = p
    return out


def main() -> None:
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    orig_dir = Path(sys.argv[1])
    ids = sys.argv[2:] or SAMPLE
    res = subprocess.run(['node', '--input-type=module', '-e', NODE, str(ARENA.as_uri()), json.dumps(ids),
                          json.dumps(DRAWS), str(INSET)], capture_output=True, text=True, check=True)
    sheets = json.loads(res.stdout)
    worst_geom = 0.0
    fails = []
    print(f'героев: {len(set(s["id"] for s in sheets))}, листов: {len(sheets)}')
    for s in sheets:
        name = Path(s['src']).name
        orig = premul(np.asarray(Image.open(orig_dir / name).convert('RGBA')))
        ox, oy, cw, ch = s['crop']
        fw, fh = s['frameW'], s['frameH']
        # A: та же обрезка, но из оригинала в памяти (без кодека)
        mem = np.zeros((s['rows'] * ch, s['cols'] * cw, 4))
        for i in range(s['cols'] * s['rows']):
            c, r = i % s['cols'], i // s['cols']
            mem[r * ch:(r + 1) * ch, c * cw:(c + 1) * cw] = orig[r * fh + oy:r * fh + oy + ch, c * fw + ox:c * fw + ox + cw]
        file_ = premul(np.asarray(Image.open(ARENA / s['src']).convert('RGBA')))
        if file_.shape != mem.shape:
            fails.append(f'{name}: размер файла {file_.shape[:2]} ≠ {mem.shape[:2]}')
            continue
        g_max = 0.0
        diffs = []
        for fr in s['frames']:
            for d in fr:
                ref = draw(orig, d['full'])
                g_max = max(g_max, float(np.abs(draw(mem, d['crop']) - ref).max()))
                diffs.append(np.abs(draw(file_, d['crop']) - ref).ravel())
        dd = np.concatenate(diffs)
        f_max, f_p999, f_mean = float(dd.max()), float(np.percentile(dd, 99.9)), float(dd.mean())
        worst_geom = max(worst_geom, g_max)
        ok = g_max <= GEOM_TOL and f_mean <= FILE_MEAN_TOL and f_p999 <= FILE_P999_TOL
        print(f'{"OK  " if ok else "FAIL"} {name:40s} геометрия max={g_max:.4f}  файл: mean={f_mean:.3f} p99.9={f_p999:.1f} max={f_max:.0f}')
        if not ok:
            fails.append(name)
    print(f'худшая геометрия: {worst_geom:.4f} (допуск {GEOM_TOL})')
    if fails:
        raise SystemExit('FAIL: ' + ', '.join(fails))
    print('всё совпадает')


if __name__ == '__main__':
    main()
