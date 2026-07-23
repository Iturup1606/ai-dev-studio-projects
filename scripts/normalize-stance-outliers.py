#!/usr/bin/env python3
"""Перенормализация выбросов размеров боевых стоек (heroes + monsters).

Выбросы найдены scripts/measure-stance-sizes.py:
  - герои с fillH < 0.85 (медиана героев 0.934, цель 0.92);
  - монстры с fillH < 0.80 (старая серия 768px, заметно мельче стандарта).

НЕ трогаем: boss_* (только что нормализованы), mawborn_executioner /
blood_beast / bone_scorpion (явные множители BATTLE_SCALE в BattleScene.jsx).

Логика — копия normalize_frame из scripts/regen-battle-stances.py
(CANVAS_MAX=512, FIGURE_FRAC=0.92, низ вплотную), но bbox по альфе
с порогом 16 — как в аудите, чтобы fillH совпал с замером.

Оригиналы складываются в backups/local-overrides/stance-sizes/.
Запуск: python3 scripts/normalize-stance-outliers.py [--apply]
Без --apply — только показать план (dry-run).
"""
import os
import shutil
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BACKUP_DIR = os.path.join(ROOT, 'backups', 'local-overrides', 'stance-sizes')

CANVAS_MAX = 512
FIGURE_FRAC = 0.92
ALPHA_THRESHOLD = 16
MAX_UPSCALE = 1.5  # больше — мыло, такие файлы пропускаем

# (group, файл, fillH до) — по замеру measure-stance-sizes.py
OUTLIERS = [
    ('heroes', 'rimehoof_vanguard_v4.webp', 0.798),
    ('heroes', 'red_anvil_veteran_v4.webp', 0.819),
    ('heroes', 'stormwrath_dreadknight_v4.webp', 0.822),
    ('heroes', 'blackwood_crossbowman_v3.webp', 0.823),
    ('heroes', 'alley_bloodknife_v3.webp', 0.844),
    ('monsters', 'bat.webp', 0.678),
    ('monsters', 'undead-foot-soldier.webp', 0.700),
    ('monsters', 'spider.webp', 0.767),
    ('monsters', 'ghost.webp', 0.771),
    ('monsters', 'mushroom.webp', 0.773),
    ('monsters', 'bear.webp', 0.797),
    ('monsters', 'undead-pirate-captain.webp', 0.799),
]

DIRS = {
    'heroes': os.path.join(ROOT, 'frontend/public/images/heroes/battle-stance'),
    'monsters': os.path.join(ROOT, 'frontend/public/images/monsters/battle-stance'),
}


def alpha_bbox(im):
    alpha = im.getchannel('A').point(lambda a: 255 if a >= ALPHA_THRESHOLD else 0)
    return alpha.getbbox()


def fill_h(im):
    bbox = alpha_bbox(im)
    if not bbox:
        return 0.0
    return (bbox[3] - bbox[1]) / im.size[1]


def normalize_frame(im):
    """Копия normalize_frame из regen-battle-stances.py, bbox по альфе >= 16."""
    bbox = alpha_bbox(im)
    if bbox:
        im = im.crop(bbox)
    w, h = im.size
    if h <= 0:
        return im, 1.0
    target_h = int(CANVAS_MAX * FIGURE_FRAC)
    scale = target_h / h
    new_w, new_h = max(1, round(w * scale)), target_h
    if new_w > CANVAS_MAX:
        shrink = CANVAS_MAX / new_w
        new_w = CANVAS_MAX
        new_h = max(1, round(new_h * shrink))
    im = im.resize((new_w, new_h), Image.Resampling.LANCZOS)
    canvas_h = round(new_h / FIGURE_FRAC)  # небольшой воздух сверху, низ вплотную
    canvas = Image.new('RGBA', (new_w, canvas_h), (0, 0, 0, 0))
    canvas.paste(im, (0, canvas_h - new_h), im)
    return canvas, scale


def main():
    apply = '--apply' in sys.argv
    if not apply:
        print('DRY-RUN (добавь --apply для записи)')
    changed = 0
    for group, fname, old_fill in OUTLIERS:
        path = os.path.join(DIRS[group], fname)
        im = Image.open(path).convert('RGBA')
        out, scale = normalize_frame(im)
        new_fill = fill_h(out)
        note = ''
        if scale > MAX_UPSCALE:
            note = f' ПРОПУСК: апскейл {scale:.2f}x > {MAX_UPSCALE}x (мыло)'
        print(f'{group}/{fname}: {im.size[0]}x{im.size[1]} fillH={old_fill:.3f} '
              f'-> {out.size[0]}x{out.size[1]} fillH={new_fill:.3f} '
              f'(scale {scale:.2f}x){note}')
        if not apply or note:
            continue
        backup = os.path.join(BACKUP_DIR, group, fname)
        os.makedirs(os.path.dirname(backup), exist_ok=True)
        if not os.path.exists(backup):
            shutil.copy2(path, backup)
        out.save(path, 'WEBP', quality=92, method=6)
        changed += 1
    print(f'{"Изменено" if apply else "К изменению"}: {changed if apply else len(OUTLIERS)} файлов')
    return 0


if __name__ == '__main__':
    sys.exit(main())
