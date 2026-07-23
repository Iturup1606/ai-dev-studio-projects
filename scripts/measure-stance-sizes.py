#!/usr/bin/env python3
"""Замер геометрии боевых стоек (heroes + monsters battle-stance).

По каждому .webp выводит:
  - size   — размер кадра;
  - fill_h — высота фигуры, доля кадра (цель ~0.92);
  - fill_w — ширина фигуры, доля кадра;
  - top    — прозрачный зазор сверху, доля кадра;
  - bottom — прозрачный зазор под ногами, доля кадра.

Запуск: python3 scripts/measure-stance-sizes.py [--csv]
"""
import os
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIRS = [
    ('heroes', os.path.join(ROOT, 'frontend/public/images/heroes/battle-stance')),
    ('monsters', os.path.join(ROOT, 'frontend/public/images/monsters/battle-stance')),
]

ALPHA_THRESHOLD = 16


def analyze(path):
    im = Image.open(path).convert('RGBA')
    w, h = im.size
    alpha = im.getchannel('A').point(lambda a: 255 if a >= ALPHA_THRESHOLD else 0)
    bbox = alpha.getbbox()
    if not bbox:
        return None
    x0, y0, x1, y1 = bbox
    return {
        'w': w, 'h': h,
        'fill_h': (y1 - y0) / h,
        'fill_w': (x1 - x0) / w,
        'top': y0 / h,
        'bottom': (h - y1) / h,
    }


def main():
    csv = '--csv' in sys.argv
    rows = []
    for group, d in DIRS:
        if not os.path.isdir(d):
            continue
        for fname in sorted(os.listdir(d)):
            if not fname.endswith('.webp'):
                continue
            r = analyze(os.path.join(d, fname))
            if r is None:
                rows.append((group, fname, None))
                continue
            rows.append((group, fname, r))

    if csv:
        print('group,file,w,h,fill_h,fill_w,top,bottom')
        for group, fname, r in rows:
            if r is None:
                print(f'{group},{fname},,,,,,')
            else:
                print(f"{group},{fname},{r['w']},{r['h']},{r['fill_h']:.4f},"
                      f"{r['fill_w']:.4f},{r['top']:.4f},{r['bottom']:.4f}")
        return 0

    for group, _ in DIRS:
        subset = [(f, r) for g, f, r in rows if g == group]
        print(f'== {group} ({len(subset)}) ==')
        subset.sort(key=lambda t: t[1]['fill_h'] if t[1] else -1)
        for fname, r in subset:
            if r is None:
                print(f'  {fname}: ПУСТАЯ АЛЬФА')
                continue
            print(f"  {fname:44s} {r['w']}x{r['h']:<4d} "
                  f"fillH={r['fill_h']:.3f} fillW={r['fill_w']:.3f} "
                  f"top={r['top']:.3f} bottom={r['bottom']:.3f}")
        vals = [r['fill_h'] for _, r in subset if r]
        if vals:
            vals.sort()
            med = vals[len(vals) // 2]
            print(f'  -- fillH: min={vals[0]:.3f} med={med:.3f} max={vals[-1]:.3f}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
