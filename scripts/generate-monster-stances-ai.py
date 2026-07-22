#!/usr/bin/env python3
"""
Generate photorealistic PvE monster battle stances (transparent PNG, 1024px baseline).

Outputs:
  frontend/public/images/monsters/battle-stance/{id}.png
  frontend/public/images/monsters/battle-stance/{boss_id}.png

Providers (pick one):
  pollinations — free, no API key (default)
  openai       — DALL-E 3 (OPENAI_API_KEY)
  replicate    — flux-schnell (REPLICATE_API_TOKEN)

Usage:
  python scripts/generate-monster-stances-ai.py --dry-run
  python scripts/generate-monster-stances-ai.py --limit 3
  python scripts/generate-monster-stances-ai.py --provider openai
  python scripts/generate-monster-stances-ai.py --force
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from io import BytesIO
from pathlib import Path

os.environ.setdefault('NUMBA_DISABLE_JIT', '1')
os.environ.setdefault('ORT_DISABLE_COREML', '1')

try:
    from PIL import Image, ImageFilter
except ImportError:
    raise SystemExit('pip install pillow')

ROOT = Path(__file__).resolve().parents[1]
PROMPTS = ROOT / 'frontend' / 'scripts' / 'monster-prompts.json'
STANCE_OUT = ROOT / 'frontend' / 'public' / 'images' / 'monsters' / 'stance'
BOSS_OUT = ROOT / 'frontend' / 'public' / 'images' / 'monsters' / 'battle-stance'
MANIFEST = STANCE_OUT / 'ai-manifest.json'
TARGET_H = 1024
BOTTOM_MARGIN = 28
TOP_MARGIN = 36


def load_dotenv() -> None:
    for env_path in (ROOT / '.env', ROOT / 'frontend' / '.env'):
        if not env_path.exists():
            continue
        for line in env_path.read_text(encoding='utf-8').splitlines():
            line = line.strip()
            if not line or line.startswith('#') or '=' not in line:
                continue
            key, _, val = line.partition('=')
            key, val = key.strip(), val.strip().strip('"').strip("'")
            if key and key not in os.environ:
                os.environ[key] = val


def load_prompts() -> dict:
    return json.loads(PROMPTS.read_text(encoding='utf-8'))


def build_prompt(subject: str, style: str) -> str:
    return f'{style}. {subject}. Photorealistic NOT cartoon NOT flat vector NOT anime.'


def trim_alpha(im: Image.Image) -> Image.Image:
    if im.mode != 'RGBA':
        im = im.convert('RGBA')
    bbox = im.getbbox()
    return im.crop(bbox) if bbox else im


def lowest_opaque_row(im: Image.Image) -> int:
    alpha = im.getchannel('A')
    w, h = im.size
    for y in range(h - 1, -1, -1):
        for x in range(w):
            if alpha.getpixel((x, y)) > 8:
                return y
    return h - 1


def normalize_baseline(im: Image.Image) -> Image.Image:
    im = trim_alpha(im)
    w, h = im.size
    if h <= 0:
        return im
    max_body_h = TARGET_H - BOTTOM_MARGIN - TOP_MARGIN
    if h > max_body_h:
        scale = max_body_h / h
        im = im.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.LANCZOS)
        w, h = im.size
    foot_row = lowest_opaque_row(im)
    feet_to_bottom = (h - 1) - foot_row
    y = TARGET_H - BOTTOM_MARGIN - feet_to_bottom - foot_row
    y = max(TOP_MARGIN, min(y, TARGET_H - h))
    canvas = Image.new('RGBA', (max(w, 64), TARGET_H), (0, 0, 0, 0))
    canvas.paste(im, ((canvas.width - w) // 2, y))
    return canvas


def key_black_to_alpha(im: Image.Image, threshold: int = 42) -> Image.Image:
    """Fallback: treat near-black pixels as transparent (prompt uses black bg)."""
    im = im.convert('RGBA')
    px = im.load()
    w, h = im.size
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if r <= threshold and g <= threshold and b <= threshold:
                px[x, y] = (r, g, b, 0)
            else:
                px[x, y] = (r, g, b, a)
    return im


def remove_background(im: Image.Image) -> Image.Image:
    try:
        from rembg import new_session, remove
        if not hasattr(remove_background, '_session'):
            remove_background._session = new_session('u2net')
        out = remove(im, session=remove_background._session, post_process_mask=False)
        if isinstance(out, bytes):
            out = Image.open(BytesIO(out))
        return out.convert('RGBA')
    except Exception as exc:
        print(f'    rembg skipped ({exc}), using black-key fallback', file=sys.stderr)
        return key_black_to_alpha(im)


def postprocess(raw: Image.Image, rembg: bool) -> Image.Image:
    img = raw.convert('RGBA')
    if rembg:
        img = remove_background(img)
    # Crop generous vertical slice (portrait ratio for side-view creatures)
    w, h = img.size
    target_ratio = 0.72
    if w / max(h, 1) > target_ratio:
        new_w = int(h * target_ratio)
        left = (w - new_w) // 2
        img = img.crop((left, 0, left + new_w, h))
    img = normalize_baseline(img)
    img = img.filter(ImageFilter.UnsharpMask(radius=1.0, percent=60, threshold=3))
    return img


def generate_pollinations(prompt: str) -> Image.Image:
    encoded = urllib.parse.quote(prompt[:3000], safe='')
    url = (
        f'https://image.pollinations.ai/prompt/{encoded}'
        f'?width=768&height=1024&nologo=true&enhance=true&model=flux'
    )
    req = urllib.request.Request(url, headers={'User-Agent': 'AgeOfBlood/1.0'})
    with urllib.request.urlopen(req, timeout=180) as resp:
        return Image.open(BytesIO(resp.read()))


def generate_openai(prompt: str, api_key: str) -> Image.Image:
    body = json.dumps({
        'model': 'dall-e-3',
        'prompt': prompt[:4000],
        'n': 1,
        'size': '1024x1024',
        'response_format': 'b64_json',
        'quality': 'standard',
        'style': 'vivid',
    }).encode('utf-8')
    req = urllib.request.Request(
        'https://api.openai.com/v1/images/generations',
        data=body,
        headers={
            'Authorization': f'Bearer {api_key}',
            'Content-Type': 'application/json',
        },
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=180) as resp:
        data = json.loads(resp.read().decode('utf-8'))
    b64 = data['data'][0]['b64_json']
    return Image.open(BytesIO(base64.b64decode(b64)))


def generate_replicate(prompt: str, token: str) -> Image.Image:
    create_body = json.dumps({
        'version': '5599ed30703defd1b160a25a63321b4dec97101d3b14e6e26296112817913456',
        'input': {
            'prompt': prompt[:4000],
            'go_fast': True,
            'megapixels': '1',
            'num_outputs': 1,
            'aspect_ratio': '3:4',
            'output_format': 'png',
            'output_quality': 90,
        },
    }).encode('utf-8')
    req = urllib.request.Request(
        'https://api.replicate.com/v1/predictions',
        data=create_body,
        headers={
            'Authorization': f'Bearer {token}',
            'Content-Type': 'application/json',
            'Prefer': 'wait=120',
        },
        method='POST',
    )
    with urllib.request.urlopen(req, timeout=180) as resp:
        pred = json.loads(resp.read().decode('utf-8'))
    if pred.get('status') != 'succeeded':
        raise RuntimeError(f'Replicate {pred.get("status")}: {pred.get("error")}')
    output = pred.get('output')
    url = output[0] if isinstance(output, list) else output
    with urllib.request.urlopen(url, timeout=120) as resp:
        return Image.open(BytesIO(resp.read()))


def generate(provider: str, prompt: str) -> Image.Image:
    if provider == 'openai':
        key = os.environ.get('OPENAI_API_KEY', '').strip()
        if not key:
            raise RuntimeError('OPENAI_API_KEY not set')
        return generate_openai(prompt, key)
    if provider == 'replicate':
        token = os.environ.get('REPLICATE_API_TOKEN', '').strip()
        if not token:
            raise RuntimeError('REPLICATE_API_TOKEN not set')
        return generate_replicate(prompt, token)
    return generate_pollinations(prompt)


def main() -> int:
    load_dotenv()
    parser = argparse.ArgumentParser(description='Generate AI monster battle stances')
    parser.add_argument('--provider', choices=('pollinations', 'openai', 'replicate'), default='pollinations')
    parser.add_argument('--limit', type=int, default=0)
    parser.add_argument('--force', action='store_true')
    parser.add_argument('--dry-run', action='store_true')
    parser.add_argument('--rembg', action='store_true', default=True)
    parser.add_argument('--no-rembg', dest='rembg', action='store_false')
    parser.add_argument('--delay', type=float, default=2.5)
    parser.add_argument('--continue-on-error', action='store_true')
    args = parser.parse_args()

    cfg = load_prompts()
    style = cfg['style']
    boss_style = cfg.get('boss_style', style)
    manifest: dict = {}
    if MANIFEST.exists():
        manifest = json.loads(MANIFEST.read_text(encoding='utf-8'))

    jobs: list[dict] = []
    for mid, desc in cfg.get('monsters', {}).items():
        jobs.append({
            'id': mid,
            'kind': 'monster',
            'out': STANCE_OUT / f'{mid}.png',
            'prompt': build_prompt(desc, style),
        })
    for bid, desc in cfg.get('bosses', {}).items():
        jobs.append({
            'id': bid,
            'kind': 'boss',
            'out': BOSS_OUT / f'{bid}.png',
            'prompt': build_prompt(desc, boss_style),
        })

    pending = []
    for j in jobs:
        if args.force or not j['out'].exists() or j['id'] not in manifest:
            pending.append(j)

    print(f'Monsters: {len(cfg.get("monsters", {}))}, bosses: {len(cfg.get("bosses", {}))}')
    print(f'Pending: {len(pending)} (provider={args.provider}, force={args.force})')

    if args.dry_run:
        for j in pending[: args.limit or None]:
            print(f'\n— {j["id"]} ({j["kind"]})')
            print(f'  {j["prompt"][:220]}…')
        return 0

    batch = pending if args.limit <= 0 else pending[: args.limit]
    if not batch:
        print('Nothing to generate.')
        return 0

    STANCE_OUT.mkdir(parents=True, exist_ok=True)
    BOSS_OUT.mkdir(parents=True, exist_ok=True)

    ok = 0
    fail = 0
    for i, j in enumerate(batch, 1):
        print(f'[{i}/{len(batch)}] {j["id"]}…')
        try:
            raw = generate(args.provider, j['prompt'])
            img = postprocess(raw, rembg=args.rembg)
            j['out'].parent.mkdir(parents=True, exist_ok=True)
            img.save(j['out'], 'PNG', optimize=True)
            manifest[j['id']] = {
                'kind': j['kind'],
                'provider': args.provider,
                'size': list(img.size),
                'prompt': j['prompt'],
            }
            MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
            print(f'  → {j["out"].name} {img.size[0]}x{img.size[1]}')
            ok += 1
        except Exception as exc:
            print(f'  FAILED: {exc}', file=sys.stderr)
            fail += 1
            if not args.continue_on_error:
                return 1
        if i < len(batch) and args.delay > 0:
            time.sleep(args.delay)

    print(f'\nDone: {ok} generated, {fail} failed')
    return 1 if fail and not ok else 0


if __name__ == '__main__':
    raise SystemExit(main())
