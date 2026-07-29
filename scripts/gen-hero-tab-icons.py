#!/usr/bin/env python3
"""
Генерация иконок нижних вкладок страницы героя (1.7.0).

4 иконки: hero-tab-hero / hero-tab-expertise / hero-tab-stars / hero-tab-skills.
Стиль — тёмное фэнтези Age of Blood, как иконки магазина: pollinations flux →
rembg → нормализация кадра → WebP 128x128 с прозрачным фоном.

Кандидаты складываются в outputs/regen-hero-tab-icons/<id>_cand<n>.webp,
финалы (по --pick, иначе cand1) — в frontend/public/images/ui/<id>.webp.

Usage:
  python3 scripts/gen-hero-tab-icons.py --candidates 2
  python3 scripts/gen-hero-tab-icons.py --finalize --pick hero:2 stars:1
"""
from __future__ import annotations

import argparse
import importlib.util
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / 'outputs' / 'regen-hero-tab-icons'
FINAL_DIR = ROOT / 'frontend' / 'public' / 'images' / 'ui'
ICON_SIZE = 128

# Ядро (pollinations/rembg/нормализация) — из генератора иконок магазина.
_spec = importlib.util.spec_from_file_location('gen_shop_icons', ROOT / 'scripts' / 'gen-shop-icons.py')
_core = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_core)

JOBS = {
    'hero-tab-hero': (
        'a heroic knight bust emblem: ornate dark steel pauldron and closed '
        'helm with crimson plume, gothic medieval armor, gold trim'
    ),
    'hero-tab-expertise': (
        'an ancient leather-bound training grimoire with a glowing golden '
        'sword sigil on the cover, mastery tome, faint magical runes'
    ),
    'hero-tab-stars': (
        'a radiant five-pointed golden star with ornate dark metal filigree '
        'frame, glowing warm inner light, epic ascension emblem'
    ),
    'hero-tab-skills': (
        'a swirling arcane spell orb of violet and crimson energy with '
        'crackling lightning arcs, dark sorcery power icon'
    ),
    # Стихии (бейдж возле звёзд) и кнопки возле имени (1.7.0).
    'element-fire': (
        'a fire sigil: ornate dark metal diamond-shaped frame with a roaring '
        'crimson-orange flame crystal burning in the center, ember sparks'
    ),
    'element-ice': (
        'an ice sigil: ornate dark metal diamond-shaped frame with a glowing '
        'pale-blue frozen snowflake crystal in the center, sharp frost shards'
    ),
    'element-lightning': (
        'a storm sigil: ornate dark metal diamond-shaped frame with a '
        'crackling golden-violet lightning bolt crystal in the center, electric arcs'
    ),
    'element-neutral': (
        'an earth sigil: ornate dark metal diamond-shaped frame with a rugged '
        'grey rune-carved stone crystal in the center, dust and moss'
    ),
    'hero-lock': (
        'an ornate dark iron padlock with a brass keyhole and gothic filigree, '
        'aged medieval lock, slightly rusted metal'
    ),
    'hero-codex': (
        'an open ancient codex book with glowing golden pages, dark leather '
        'cover with metal corners, gothic bookmark ribbon'
    ),
}


def generate(candidates: int, seed_base: int, delay: float, retries: int) -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    fails = 0
    for jid, subject in JOBS.items():
        prompt = f'{_core.BASE_STYLE}. Subject: {subject}.'
        for c in range(1, candidates + 1):
            seed = seed_base + c * 17
            out_path = OUT_DIR / f'{jid}_cand{c}.webp'
            if out_path.exists():
                print(f'[{jid}] кандидат {c} уже есть, пропуск', flush=True)
                continue
            print(f'[{jid}] кандидат {c}/{candidates} (seed={seed})…', flush=True)
            for attempt in range(1, retries + 1):
                try:
                    raw = _core.generate_pollinations(prompt, seed)
                    img = _core.postprocess(raw).resize((ICON_SIZE, ICON_SIZE))
                    img.save(out_path, 'WEBP', quality=92, method=6)
                    print(f'  → {out_path.name}', flush=True)
                    break
                except Exception as exc:  # noqa: BLE001
                    wait = 15 * attempt
                    print(f'  попытка {attempt} FAILED: {exc}; пауза {wait}с',
                          file=sys.stderr, flush=True)
                    if attempt == retries:
                        fails += 1
                    else:
                        time.sleep(wait)
            time.sleep(delay)
    print(f'\nГенерация завершена, ошибок: {fails}')
    return 1 if fails else 0


def finalize(picks: dict[str, int]) -> int:
    from PIL import Image
    FINAL_DIR.mkdir(parents=True, exist_ok=True)
    missing = 0
    for jid in JOBS:
        cand = OUT_DIR / f'{jid}_cand{picks.get(jid, 1)}.webp'
        if not cand.exists():
            print(f'[{jid}] нет кандидата {cand.name}', file=sys.stderr)
            missing += 1
            continue
        img = Image.open(cand).convert('RGBA').resize((ICON_SIZE, ICON_SIZE))
        out = FINAL_DIR / f'{jid}.webp'
        img.save(out, 'WEBP', quality=92, method=6)
        print(f'[{jid}] → {out.relative_to(ROOT)}', flush=True)
    return 1 if missing else 0


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--candidates', type=int, default=2)
    parser.add_argument('--seed-base', type=int, default=9100)
    parser.add_argument('--delay', type=float, default=3.0)
    parser.add_argument('--retries', type=int, default=3)
    parser.add_argument('--finalize', action='store_true')
    parser.add_argument('--pick', nargs='*', default=[],
                        help='hero-tab-hero:2 hero-tab-stars:1 …')
    args = parser.parse_args()

    picks = {}
    for item in args.pick:
        if ':' in item:
            k, v = item.split(':', 1)
            picks[k] = int(v)

    if args.finalize:
        return finalize(picks)
    return generate(args.candidates, args.seed_base, args.delay, args.retries)


if __name__ == '__main__':
    raise SystemExit(main())
