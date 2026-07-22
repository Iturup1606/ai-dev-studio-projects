#!/usr/bin/env python3
"""
Разовая перегенерация дефектных боевых стоек (аудит 2026-07).

Генерирует N кандидатов на спрайт через pollinations (flux),
чистит фон (rembg), нормализует кадр (~450-550px по большей стороне,
фигура 85-95% высоты, низ у нижнего края) и складывает кандидатов в
outputs/regen-stances/<id>_cand<n>.webp для ручного выбора.

Usage:
  python3 scripts/regen-battle-stances.py --only harpy --candidates 3
  python3 scripts/regen-battle-stances.py --candidates 2 --delay 4
"""
from __future__ import annotations

import argparse
import sys
import time
import urllib.parse
import urllib.request
from io import BytesIO
from pathlib import Path

os_env = __import__('os')
os_env.environ.setdefault('NUMBA_DISABLE_JIT', '1')
os_env.environ.setdefault('ORT_DISABLE_COREML', '1')

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / 'outputs' / 'regen-stances'

CANVAS_MAX = 512          # большая сторона кадра
FIGURE_FRAC = 0.92        # доля высоты кадра, занимаемая фигурой

STYLE_MONSTER = (
    '3D rendered dark fantasy RPG monster, Unreal Engine 5 CGI, photorealistic PBR '
    'skin bone and cloth, cinematic studio rim light matching epic battle game, '
    'ONE single character only, full body visible head to feet, centered, '
    'solid pure black background only, no scenery no floor no text no watermark'
)
STYLE_BOSS = (
    '3D rendered epic dark fantasy RPG boss, Unreal Engine 5 CGI, photorealistic, '
    'cinematic rim light, ONE single character only, full body visible, centered, '
    'solid pure black background only, no scenery no floor no text'
)
STYLE_HERO = (
    '3D rendered dark fantasy RPG hero champion, Unreal Engine 5 CGI, photorealistic PBR '
    'armor metal and skin, cinematic rim light, ONE single character only, '
    'full body visible head to feet, centered, heroic battle stance, '
    'solid pure black background only, no scenery no floor no text no watermark'
)

JOBS = {
    'harpy': {
        'style': STYLE_MONSTER,
        'subject': (
            'ferocious harpy in strict SIDE PROFILE facing RIGHT, winged predatory bird-woman, '
            'one large feathered wing raised behind her, fierce female face with hooked beak-like nose, '
            'feathered body, sharp taloned bird legs, COMPLETE full body head wings torso legs talons visible'
        ),
    },
    'boss_frost_lich': {
        'style': STYLE_BOSS,
        'subject': (
            'frost lich king, undead sorcerer wearing ornate spiked ice crown, '
            'heavy tattered dark blue and silver robes, glowing cyan eyes, frost staff, '
            'SOLID OPAQUE body NOT translucent NOT ghostly NOT fading, '
            'clear readable sharp silhouette, facing RIGHT'
        ),
    },
    'skeleton-archer': {
        'style': STYLE_MONSTER,
        'subject': (
            'lone skeleton archer drawing a wooden longbow, arrow nocked and aimed to the RIGHT, '
            'tattered hood and ragged cloak, quiver with arrows on back, '
            'single character alone in frame, side view facing RIGHT'
        ),
    },
    'skeleton-shield-warrior': {
        'style': STYLE_MONSTER,
        'subject': (
            'lone skeleton warrior holding a large round battered shield in front and a rusty '
            'sword, tattered cloth rags, defensive battle stance, '
            'single character alone in frame, facing viewer slightly turned LEFT'
        ),
    },
    'slime': {
        'style': STYLE_MONSTER,
        'subject': (
            'large green slime blob monster, amorphous gelatinous jelly ooze with glowing '
            'toxic core inside, dripping goo and acid bubbles, semi-translucent gel body, '
            'NO limbs NO legs NO face NO tail, shapeless oozing mound, facing RIGHT'
        ),
    },
    'blood_titan_arvok': {
        'style': STYLE_HERO,
        'subject': (
            'massive blood titan warrior, giant muscular dark-skinned body with glowing red '
            'rune cracks, crimson and black heavy armor, huge brutal war hammer held in both '
            'hands, head held upright with fierce clearly visible face looking RIGHT, '
            'head NOT tilted back, side profile facing RIGHT'
        ),
    },
}


def generate_pollinations(prompt: str, seed: int) -> Image.Image:
    encoded = urllib.parse.quote(prompt[:3000], safe='')
    url = (
        f'https://image.pollinations.ai/prompt/{encoded}'
        f'?width=768&height=1024&nologo=true&enhance=true&model=flux&seed={seed}'
    )
    req = urllib.request.Request(url, headers={'User-Agent': 'AgeOfBlood/1.0'})
    with urllib.request.urlopen(req, timeout=240) as resp:
        return Image.open(BytesIO(resp.read()))


_rembg_session = None


def remove_background(im: Image.Image) -> Image.Image:
    global _rembg_session
    try:
        from rembg import new_session, remove
        if _rembg_session is None:
            _rembg_session = new_session('u2net')
        out = remove(im, session=_rembg_session, post_process_mask=False)
        if isinstance(out, bytes):
            out = Image.open(BytesIO(out))
        return out.convert('RGBA')
    except Exception as exc:
        print(f'    rembg failed ({exc}), black-key fallback', file=sys.stderr)
        arr = np.array(im.convert('RGBA'))
        dark = (arr[..., 0] <= 42) & (arr[..., 1] <= 42) & (arr[..., 2] <= 42)
        arr[..., 3] = np.where(dark, 0, arr[..., 3])
        return Image.fromarray(arr, 'RGBA')


def clean_alpha(im: Image.Image) -> Image.Image:
    """Убирает шум альфы: мелкие оторванные куски и полупрозрачный мусор."""
    arr = np.array(im)
    alpha = arr[..., 3]
    # жёсткий порог на совсем слабые пиксели
    alpha[alpha < 32] = 0
    mask = alpha > 0
    if not mask.any():
        return im
    # оставляем компоненты >= 1.5% площади главной компоненты
    labels, n = ndimage.label(mask)
    if n > 1:
        sizes = ndimage.sum(mask, labels, range(1, n + 1))
        main = sizes.max()
        keep = {i + 1 for i, s in enumerate(sizes) if s >= main * 0.015}
        drop = ~np.isin(labels, list(keep))
        alpha[drop & mask] = 0
    arr[..., 3] = alpha
    im = Image.fromarray(arr, 'RGBA')
    # контроль полупрозрачности: если >5% видимых пикселей «грязные» — крутим кривую
    a = np.array(im.getchannel('A')).astype(np.float32)
    visible = a > 0
    if visible.any():
        semi = ((a > 8) & (a < 240)).sum() / visible.sum()
        if semi > 0.05:
            # S-кривая: тянем к 0 или 255, оставляя тонкий антиалиасинг на краях
            a = np.clip((a - 110.0) * (255.0 / 70.0), 0, 255)
            a[a < 40] = 0
            im.putalpha(Image.fromarray(a.astype(np.uint8), 'L'))
    return im


def normalize_frame(im: Image.Image) -> Image.Image:
    """Обрезка по альфе, масштаб: фигура 92% высоты, низ у нижнего края."""
    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    w, h = im.size
    if h <= 0:
        return im
    target_h = int(CANVAS_MAX * FIGURE_FRAC)
    scale = target_h / h
    new_w, new_h = max(1, round(w * scale)), target_h
    if new_w > CANVAS_MAX:
        scale = CANVAS_MAX / new_w
        new_w = CANVAS_MAX
        new_h = max(1, round(new_h * scale))
    im = im.resize((new_w, new_h), Image.Resampling.LANCZOS)
    canvas_h = round(new_h / FIGURE_FRAC)  # небольшой воздух сверху, низ вплотную
    canvas = Image.new('RGBA', (new_w, canvas_h), (0, 0, 0, 0))
    canvas.paste(im, (0, canvas_h - new_h), im)
    return canvas


def postprocess(raw: Image.Image) -> Image.Image:
    im = remove_background(raw.convert('RGBA'))
    im = clean_alpha(im)
    im = normalize_frame(im)
    im = im.filter(ImageFilter.UnsharpMask(radius=1.0, percent=60, threshold=3))
    return im


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--only', nargs='*', default=None)
    parser.add_argument('--candidates', type=int, default=2)
    parser.add_argument('--seed-base', type=int, default=1000)
    parser.add_argument('--delay', type=float, default=3.0)
    args = parser.parse_args()

    ids = args.only or list(JOBS.keys())
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    fails = 0
    for jid in ids:
        job = JOBS[jid]
        prompt = f'{job["style"]}. {job["subject"]}. Photorealistic NOT cartoon NOT anime NOT flat vector.'
        for c in range(1, args.candidates + 1):
            seed = args.seed_base + c * 17
            out_path = OUT_DIR / f'{jid}_cand{c}.webp'
            print(f'[{jid}] кандидат {c}/{args.candidates} (seed={seed})…')
            try:
                raw = generate_pollinations(prompt, seed)
                raw.convert('RGB').save(OUT_DIR / f'{jid}_cand{c}_raw.jpg', quality=88)
                img = postprocess(raw)
                img.save(out_path, 'WEBP', quality=92, method=6)
                a = np.array(img.getchannel('A'))
                visible = (a > 0).sum()
                semi = ((a > 8) & (a < 240)).sum() / max(visible, 1)
                print(f'  → {out_path.name} {img.size[0]}x{img.size[1]}, semi={semi:.3f}')
            except Exception as exc:
                print(f'  FAILED: {exc}', file=sys.stderr)
                fails += 1
            time.sleep(args.delay)
    print(f'\nГотово, ошибок: {fails}')
    return 1 if fails else 0


if __name__ == '__main__':
    raise SystemExit(main())
