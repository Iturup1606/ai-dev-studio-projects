#!/usr/bin/env python3
"""Нормализация боевых стоек (battle-stance).

Что делает:
1. Обрезка «битых» кадров героев (фигура 35-39% высоты внизу кадра 213-360x768):
   crop по alpha-bbox, затем паддинг до канваса ~450x500 (фигура 90% высоты,
   низ фигуры в 3% от нижнего края, центрирование по X).
2. Срез нижнего прозрачного зазора у «висящих» героев (только низ, 2.5% отступ).
3. Горизонтальное зеркалирование героев, смотрящих влево (движок ждёт вправо).
4. Чистка грязной альфы у монстров: alpha < 40 -> 0; мелкие изолированные
   полупрозрачные компоненты (40-128), не связанные с основным силуэтом, -> 0.
5. Обновление battleSide в shared/heroes-config.json на новые *_v4.webp.
6. Удаление мёртвых файлов, на которые после правок не ссылается ни один battleSide.

Герои сохраняются как <id>_v4.webp (исходники удаляются только на шаге 6,
если стали мёртвыми). Монстры — теми же именами (кэш сбрасывается версией).
"""
import json
import os
import shutil
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HERO_DIR = os.path.join(ROOT, 'frontend/public/images/heroes/battle-stance')
MONSTER_DIR = os.path.join(ROOT, 'frontend/public/images/monsters/battle-stance')
CONFIG = os.path.join(ROOT, 'shared/heroes-config.json')

# --- Целевая геометрия канваса (п.1) ---
CANVAS_W, CANVAS_H = 450, 500
FIG_H_FRAC = 0.90      # высота фигуры = 90% высоты кадра
BOTTOM_FRAC = 0.03     # низ фигуры в 3% от нижнего края
MAX_FIG_W_FRAC = 0.92  # если фигура шире — канвас расширяется, фигура не растягивается

# п.1: «битые» кадры 213-360x768 — обрезка + паддинг
CROP_IDS = [
    'ash_village_archer',
    'bloodline_militia_spearman',
    'candle_acolyte',
    'grave_mist_adept',
    'graveyard_brawler',
    'iron_chapel_guard',
    'rust_guard_recruit',
]

# п.2: «висят» — срез только нижнего зазора (src -> герой id для _v4)
BOTTOM_TRIM = {
    'rimehoof_vanguard.webp': 'rimehoof_vanguard',
    'stormwrath_dreadknight.webp': 'stormwrath_dreadknight',
    'blood_candle_sister_v3.webp': 'blood_candle_sister',
}
BOTTOM_KEEP_FRAC = 0.025  # оставляем ~2.5% под ногами

# п.3: смотрят влево — зеркалим (src -> герой id для _v4)
FLIP = {
    'crimson_veil_assassin.webp': 'crimson_veil_assassin',
    'frost_guard_knight.webp': 'frost_guard_knight',
    'crimson_rune_seer.webp': 'crimson_rune_seer',
    'red_anvil_veteran_v3.webp': 'red_anvil_veteran',
}

# п.4: монстры с грязной альфой (имена НЕ меняются)
MONSTERS = ['spider', 'skeleton', 'slime', 'lizardman', 'bat']

ALPHA_FLOOR = 40        # всё прозрачнее — мусор фона
SOLID_EDGE = 128        # 40..128 — полупрозрачная дымка/края

# battleSide для параллельно регенерируемого спрайта (файл создаст другой агент)
EXTERNAL_V4 = {'blood_titan_arvok': 'blood_titan_arvok_v4.webp'}
# не удалять: параллельный агент может читать исходник как референс
DELETE_EXCLUDE = {'blood_titan_arvok.webp'}


def save_webp(im, path):
    im.save(path, 'WEBP', quality=95, method=6)


def alpha_bbox(im):
    return im.getchannel('A').getbbox()


def crop_and_pad(src, dst):
    """Обрезка по alpha-bbox + паддинг до канваса CANVAS_W x CANVAS_H."""
    im = Image.open(src).convert('RGBA')
    bbox = alpha_bbox(im)
    if not bbox:
        raise RuntimeError(f'{src}: пустая альфа')
    fig = im.crop(bbox)
    fw, fh = fig.size
    fig_h = round(CANVAS_H * FIG_H_FRAC)
    scale = fig_h / fh
    fig_w = max(1, round(fw * scale))
    canvas_w = max(CANVAS_W, round(fig_w / MAX_FIG_W_FRAC))
    fig_r = fig.resize((fig_w, fig_h), Image.LANCZOS)
    canvas = Image.new('RGBA', (canvas_w, CANVAS_H), (0, 0, 0, 0))
    x = (canvas_w - fig_w) // 2
    y = CANVAS_H - round(CANVAS_H * BOTTOM_FRAC) - fig_h
    canvas.paste(fig_r, (x, y), fig_r)
    save_webp(canvas, dst)
    return f'{im.size[0]}x{im.size[1]} -> {canvas_w}x{CANVAS_H} (fig {fig_w}x{fig_h})'


def trim_bottom(src, dst):
    """Срез только нижнего прозрачного зазора, отступ ~2.5% под ногами."""
    im = Image.open(src).convert('RGBA')
    w, h = im.size
    bbox = alpha_bbox(im)
    if not bbox:
        raise RuntimeError(f'{src}: пустая альфа')
    y1 = bbox[3]
    keep = round(y1 * BOTTOM_KEEP_FRAC / (1 - BOTTOM_KEEP_FRAC))
    new_h = min(h, y1 + keep)
    out = im.crop((0, 0, w, new_h))
    save_webp(out, dst)
    return f'{w}x{h} -> {w}x{new_h} (низ {h - y1}px -> {new_h - y1}px)'


def flip_horizontal(src, dst):
    im = Image.open(src).convert('RGBA')
    save_webp(im.transpose(Image.FLIP_LEFT_RIGHT), dst)
    return f'{im.size[0]}x{im.size[1]} зеркально'


def clean_monster_alpha(path):
    """Консервативная чистка альфы: мусор < 40 -> 0, мелкие изолированные
    полупрозрачные компоненты (max alpha <= 128), не связанные с главным
    силуэтом, -> 0. Компоненты с непрозрачными пикселями (> 128) не трогаем,
    даже если оторваны — может быть часть фигуры."""
    im = Image.open(path).convert('RGBA')
    px = np.array(im)
    alpha = px[..., 3].astype(np.int32)
    before_nonzero = int((alpha > 0).sum())

    alpha[alpha < ALPHA_FLOOR] = 0

    mask = alpha >= ALPHA_FLOOR
    labels, count = ndimage.label(mask, structure=np.ones((3, 3), dtype=int))
    removed_comp = 0
    if count > 1:
        sizes = np.bincount(labels.ravel())
        sizes[0] = 0
        main_label = int(sizes.argmax())
        main_size = int(sizes[main_label])
        min_size = max(32, int(0.01 * main_size))
        for lbl in range(1, count + 1):
            if lbl == main_label or sizes[lbl] >= min_size:
                continue
            comp = labels == lbl
            if alpha[comp].max() <= SOLID_EDGE:
                alpha[comp] = 0
                removed_comp += 1

    px[..., 3] = alpha.astype(np.uint8)
    after_nonzero = int((alpha > 0).sum())
    save_webp(Image.fromarray(px), path)
    return (f'непрозрачных {before_nonzero} -> {after_nonzero} '
            f'(-{100 * (before_nonzero - after_nonzero) / max(before_nonzero, 1):.1f}%), '
            f'компонент удалено: {removed_comp}')


def main():
    new_names = {}  # старое имя файла -> новое (герои)

    print('== 1. Обрезка + паддинг (7 героев) ==')
    for hid in CROP_IDS:
        src = os.path.join(HERO_DIR, f'{hid}.webp')
        dst_name = f'{hid}_v4.webp'
        info = crop_and_pad(src, os.path.join(HERO_DIR, dst_name))
        new_names[f'{hid}.webp'] = dst_name
        print(f'  {hid}: {info}')

    print('== 2. Срез нижнего зазора (3 героя) ==')
    for src_name, hid in BOTTOM_TRIM.items():
        dst_name = f'{hid}_v4.webp'
        info = trim_bottom(os.path.join(HERO_DIR, src_name),
                           os.path.join(HERO_DIR, dst_name))
        new_names[src_name] = dst_name
        print(f'  {src_name}: {info}')

    print('== 3. Зеркалирование (4 героя) ==')
    for src_name, hid in FLIP.items():
        dst_name = f'{hid}_v4.webp'
        info = flip_horizontal(os.path.join(HERO_DIR, src_name),
                              os.path.join(HERO_DIR, dst_name))
        new_names[src_name] = dst_name
        print(f'  {src_name}: {info}')

    print('== 4. Чистка альфы монстров (имена сохранены) ==')
    for mid in MONSTERS:
        p = os.path.join(MONSTER_DIR, f'{mid}.webp')
        print(f'  {mid}.webp: {clean_monster_alpha(p)}')

    print('== 5. Обновление shared/heroes-config.json ==')
    # Точечная замена значений battleSide (текстово), чтобы не переформатировать
    # остальной JSON (в файле встречаются компактные inline-объекты).
    replacements = dict(new_names)  # старое имя файла -> новое
    with open(CONFIG, encoding='utf-8') as f:
        cfg = json.load(f)
    heroes = cfg['heroes'] if isinstance(cfg, dict) else cfg
    for hero in heroes:
        hid = hero.get('heroId')
        if hid in EXTERNAL_V4:
            old = (hero.get('battleSide') or '').rsplit('/', 1)[-1]
            replacements[old] = EXTERNAL_V4[hid]
    with open(CONFIG, encoding='utf-8') as f:
        text = f.read()
    updated = []
    for old_name, new_name in sorted(replacements.items()):
        old = f'"battleSide": "/images/heroes/battle-stance/{old_name}"'
        new = f'"battleSide": "/images/heroes/battle-stance/{new_name}"'
        if old not in text:
            print(f'  ПРЕДУПРЕЖДЕНИЕ: не найден {old_name}')
            continue
        text = text.replace(old, new, 1)
        updated.append(f'{old_name} -> {new_name}')
    with open(CONFIG, 'w', encoding='utf-8') as f:
        f.write(text)
    for line in updated:
        print(f'  {line}')

    # blood_titan_arvok_v4.webp создаст параллельный агент; до тех пор —
    # плейсхолдер из текущего арта, чтобы assets:audit не падал.
    for hid, fname in EXTERNAL_V4.items():
        dst = os.path.join(HERO_DIR, fname)
        src = os.path.join(HERO_DIR, f'{hid}.webp')
        if not os.path.exists(dst) and os.path.exists(src):
            shutil.copyfile(src, dst)
            print(f'  плейсхолдер: {fname} (копия текущего {hid}.webp, будет перезаписан)')

    print('== 6. Удаление мёртвых файлов ==')
    referenced = set()
    for hero in heroes:
        bs = hero.get('battleSide') or ''
        if '/battle-stance/' in bs:
            referenced.add(bs.rsplit('/', 1)[-1])
    deleted = []
    for fname in sorted(os.listdir(HERO_DIR)):
        if not fname.endswith('.webp'):
            continue
        if fname in referenced or fname in DELETE_EXCLUDE:
            continue
        os.remove(os.path.join(HERO_DIR, fname))
        deleted.append(fname)
    for fname in deleted:
        print(f'  удалён: {fname}')
    kept = sorted(DELETE_EXCLUDE & set(os.listdir(HERO_DIR)))
    for fname in kept:
        print(f'  оставлен (внешняя регенерация): {fname}')

    print(f'\nГотово: обновлено battleSide — {len(updated)}, удалено файлов — {len(deleted)}')


if __name__ == '__main__':
    sys.exit(main())
