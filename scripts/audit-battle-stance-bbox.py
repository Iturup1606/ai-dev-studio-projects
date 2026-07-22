#!/usr/bin/env python3
"""Аудит геометрии боевых стоек (heroes + monsters battle-stance).

Проверяет по alpha-bbox (порог alpha >= 16):
  - fill_h  — высота фигуры, % от кадра (норма 60-99; < 40 — ошибка «маленький»);
  - bottom  — прозрачный зазор под ногами, % (>= 12 — ошибка «ВИСИТ»);
  - fill_w  — заполнение ширины, % (< 45 — предупреждение);
  - fill_h < 60 — предупреждение (фигура мелкая в кадре).

Запуск: python3 scripts/audit-battle-stance-bbox.py
Код выхода 1 при любой ошибке; предупреждения не валят сборку.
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
FILL_H_ERROR_MIN = 40.0    # ниже — фигура микроскопическая (битый кадр)
FILL_H_WARN_MIN = 60.0     # ниже — предупреждение
FILL_H_MAX = 99.5          # выше — нет воздуха, похоже на карточку
BOTTOM_GAP_MAX = 12.0      # выше — «висит» над землёй
FILL_W_WARN_MIN = 45.0     # ниже — предупреждение по ширине


def analyze(path):
    im = Image.open(path).convert('RGBA')
    w, h = im.size
    alpha = im.getchannel('A').point(lambda a: 255 if a >= ALPHA_THRESHOLD else 0)
    bbox = alpha.getbbox()
    if not bbox:
        return None
    x0, y0, x1, y1 = bbox
    return {
        'size': f'{w}x{h}',
        'fill_h': (y1 - y0) / h * 100,
        'fill_w': (x1 - x0) / w * 100,
        'bottom': (h - y1) / h * 100,
    }


def main():
    errors = []
    warnings = []
    total = 0
    for group, d in DIRS:
        if not os.path.isdir(d):
            warnings.append(f'{group}: каталог не найден: {d}')
            continue
        for fname in sorted(os.listdir(d)):
            if not fname.endswith('.webp'):
                continue
            total += 1
            try:
                r = analyze(os.path.join(d, fname))
            except Exception as e:  # noqa: BLE001 — аудит обязан добежать до конца
                errors.append(f'{group}/{fname}: не читается ({e})')
                continue
            if r is None:
                errors.append(f'{group}/{fname}: пустая альфа')
                continue
            tag = f"{group}/{fname} [{r['size']}]"
            if r['fill_h'] < FILL_H_ERROR_MIN:
                errors.append(f"{tag}: фигура {r['fill_h']:.1f}% высоты кадра — битый кадр?")
            elif r['fill_h'] < FILL_H_WARN_MIN:
                warnings.append(f"{tag}: фигура {r['fill_h']:.1f}% высоты кадра (< {FILL_H_WARN_MIN:.0f}%)")
            if r['fill_h'] > FILL_H_MAX:
                errors.append(f"{tag}: фигура {r['fill_h']:.1f}% высоты — нет прозрачных полей")
            if r['bottom'] >= BOTTOM_GAP_MAX:
                errors.append(f"{tag}: зазор под ногами {r['bottom']:.1f}% — ВИСИТ")
            if r['fill_w'] < FILL_W_WARN_MIN:
                warnings.append(f"{tag}: заполнение ширины {r['fill_w']:.1f}% (< {FILL_W_WARN_MIN:.0f}%)")

    for line in warnings:
        print(f'[audit-battle-stance-bbox] WARN: {line}')
    if errors:
        print(f'[audit-battle-stance-bbox] FAILED ({len(errors)}):', file=sys.stderr)
        for line in errors:
            print(f'  - {line}', file=sys.stderr)
        return 1
    print(f'[audit-battle-stance-bbox] OK — {total} стоек, '
          f'предупреждений: {len(warnings)}')
    return 0


if __name__ == '__main__':
    sys.exit(main())
