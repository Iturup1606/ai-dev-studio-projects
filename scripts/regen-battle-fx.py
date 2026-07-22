#!/usr/bin/env python3
"""
Перегенерация дефектных боевых FX (аудит battle-fx 2026-07).

Генерирует N кандидатов через pollinations (flux) на чисто чёрном фоне,
извлекает альфу (luminance-key для светящихся FX, rembg для плотных объектов),
нормализует кадр под целевой размер и складывает кандидатов в
outputs/regen-battle-fx/<id>_cand<n>.webp для ручного выбора.

Usage:
  python3 scripts/regen-battle-fx.py --only proj-ice-bolt --candidates 3
  python3 scripts/regen-battle-fx.py --candidates 3 --delay 4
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
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / 'outputs' / 'regen-battle-fx'

STYLE = (
    'game VFX sprite, ONE single effect only, centered, '
    'solid pure black background only, no scenery no floor no text no watermark'
)

JOBS = {
    'proj-ice-bolt': {
        # 96x96: ледяной снаряд, должен читаться на малом размере
        'subject': (
            'ONE single straight ice bolt projectile in flight, a lone sharp crystal icicle '
            'arrow pointing to the RIGHT with intense bright cyan-white glow and a short '
            'sparkling frost trail behind it, horizontal orientation, side view, '
            'NOT crossed NOT X shape NOT multiple shards'
        ),
        'key': 'luminance',
        'size': (512, 512),
    },
    'impact-ultimate': {
        # 192x192: мощный многослойный взрыв, золото+фиолет
        'subject': (
            'massive ultimate ability explosion, huge multi-layered energy blast, '
            'bright golden core with violet and purple outer flames, concentric shockwave '
            'rings, radiating light beams and sparks, symmetrical top-down burst, '
            'epic and overwhelmingly powerful'
        ),
        'key': 'luminance',
        'size': (768, 768),
    },
    'impact-slam': {
        # 224x224: удар об землю — кольцевая ударная волна + трещины
        'subject': (
            'ground slam impact, top-down view, one big bright glowing pale-gold circular '
            'shockwave dust ring expanding outward, bold radial cracks in dark dirt inside '
            'the ring, small rock debris flying outward, high contrast, vivid, clearly '
            'visible, game ground impact VFX'
        ),
        'key': 'luminance',
        'size': (768, 768),
    },
    'status-slow-icon': {
        # иконка для плашки status-slow: песочные часы
        'subject': (
            'small fantasy hourglass game icon with glowing cyan sand inside, '
            'ornate metal frame, slight magic glow, single object, side view'
        ),
        'key': 'rembg',
        'size': (512, 512),
    },
    'ground-crack': {
        # 256x96: трещина в земле с осколками, вид сверху, широкая полоса
        'subject': (
            'top-down view of dry cracked earth ground, ONE long jagged horizontal crack '
            'fissure running straight across the middle from left edge to right edge, '
            'deep dark fissure with branching splits, broken rock shards and debris '
            'scattered along the crack, brown gray stone plates, fills the entire frame '
            'edge to edge, wide horizontal banner composition'
        ),
        'key': 'rembg',
        'size': (1024, 512),
    },
}


def generate_pollinations(prompt: str, seed: int, size: tuple[int, int]) -> Image.Image:
    encoded = urllib.parse.quote(prompt[:3000], safe='')
    url = (
        f'https://image.pollinations.ai/prompt/{encoded}'
        f'?width={size[0]}&height={size[1]}&nologo=true&enhance=true&model=flux&seed={seed}'
    )
    req = urllib.request.Request(url, headers={'User-Agent': 'AgeOfBlood/1.0'})
    last_exc: Exception | None = None
    for attempt in range(1, 5):
        try:
            with urllib.request.urlopen(req, timeout=240) as resp:
                return Image.open(BytesIO(resp.read()))
        except Exception as exc:
            last_exc = exc
            wait = 30 * attempt
            print(f'    попытка {attempt} failed ({exc}), жду {wait}с', file=sys.stderr, flush=True)
            time.sleep(wait)
    raise last_exc  # type: ignore[misc]


_rembg_session = None


def extract_alpha(im: Image.Image, mode: str) -> Image.Image:
    if mode == 'luminance':
        # светящийся FX на чёрном фоне: альфа = яркость, цвет не трогаем
        rgb = np.array(im.convert('RGB')).astype(np.float32)
        a = rgb.max(axis=2)
        # придавливаем остаточный фоновый шум
        a = np.clip((a - 18.0) * (255.0 / 200.0), 0, 255)
        out = np.dstack([rgb.astype(np.uint8), a.astype(np.uint8)])
        return Image.fromarray(out, 'RGBA')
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
        print(f'    rembg failed ({exc}), luminance fallback', file=sys.stderr)
        return extract_alpha(im, 'luminance')


def normalize(im: Image.Image, fill: float = 0.9) -> Image.Image:
    """Обрезка по альфе и масштаб: объект занимает fill большей стороны 512-кадра."""
    bbox = im.getbbox()
    if bbox:
        im = im.crop(bbox)
    w, h = im.size
    if not w or not h:
        return im
    target = int(512 * fill)
    scale = target / max(w, h)
    im = im.resize((max(1, round(w * scale)), max(1, round(h * scale))), Image.Resampling.LANCZOS)
    canvas = Image.new('RGBA', (512, 512), (0, 0, 0, 0))
    canvas.paste(im, ((512 - im.size[0]) // 2, (512 - im.size[1]) // 2), im)
    return canvas


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument('--only', nargs='*', default=None)
    parser.add_argument('--candidates', type=int, default=3)
    parser.add_argument('--seed-base', type=int, default=5000)
    parser.add_argument('--delay', type=float, default=4.0)
    args = parser.parse_args()

    ids = args.only or list(JOBS.keys())
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    fails = 0
    for jid in ids:
        job = JOBS[jid]
        prompt = f'{STYLE}. {job["subject"]}.'
        for c in range(1, args.candidates + 1):
            seed = args.seed_base + c * 31
            out_path = OUT_DIR / f'{jid}_cand{c}.webp'
            print(f'[{jid}] кандидат {c}/{args.candidates} (seed={seed})…', flush=True)
            try:
                raw = generate_pollinations(prompt, seed, job['size'])
                raw.convert('RGB').save(OUT_DIR / f'{jid}_cand{c}_raw.jpg', quality=88)
                img = extract_alpha(raw, job['key'])
                img = normalize(img)
                img.save(out_path, 'WEBP', quality=92, method=6)
                a = np.array(img.getchannel('A'))
                print(f'  → {out_path.name} visible={(a > 8).mean():.3f}', flush=True)
            except Exception as exc:
                print(f'  FAILED: {exc}', file=sys.stderr, flush=True)
                fails += 1
            time.sleep(args.delay)
    print(f'\nГотово, ошибок: {fails}')
    return 1 if fails else 0


if __name__ == '__main__':
    raise SystemExit(main())
