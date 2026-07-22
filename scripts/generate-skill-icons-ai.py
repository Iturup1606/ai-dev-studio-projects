#!/usr/bin/env python3
"""
Generate photorealistic AI skill icon illustrations for all unique hero abilities.

Outputs 256×256 PNGs to frontend/public/images/skills/{slug}.png (slug matches skillIcons.js).
Tracks completed icons in ai-manifest.json; procedural placeholders are auto-replaced.

Requires one of:
  OPENAI_API_KEY      — DALL-E 3 (default provider, set in .env or environment)
  REPLICATE_API_TOKEN — Replicate flux-schnell (--provider replicate)

Optional: pip install pillow rembg  (rembg removes backgrounds after generation)

Usage:
  python scripts/generate-skill-icons-ai.py --limit 5          # test batch
  python scripts/generate-skill-icons-ai.py                    # all pending (158 on first run)
  python scripts/generate-skill-icons-ai.py --force --limit 3  # regenerate specific
  python scripts/generate-skill-icons-ai.py --dry-run          # inventory + prompts
  python scripts/generate-skill-icons-ai.py --continue-on-error  # full batch, skip failures
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from io import BytesIO
from pathlib import Path

os.environ.setdefault('NUMBA_DISABLE_JIT', '1')

try:
    from PIL import Image, ImageFilter
except ImportError:
    raise SystemExit('pip install pillow')

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / 'frontend' / 'src' / 'App.jsx'
OUT = ROOT / 'frontend' / 'public' / 'images' / 'skills'
SKILL_ICONS_JS = ROOT / 'frontend' / 'src' / 'utils' / 'skillIcons.js'
OUT_SIZE = 256

TRANSLIT = {
    'а': 'a', 'б': 'b', 'в': 'v', 'г': 'g', 'д': 'd', 'е': 'e', 'ё': 'e',
    'ж': 'zh', 'з': 'z', 'и': 'i', 'й': 'y', 'к': 'k', 'л': 'l', 'м': 'm',
    'н': 'n', 'о': 'o', 'п': 'p', 'р': 'r', 'с': 's', 'т': 't', 'у': 'u',
    'ф': 'f', 'х': 'h', 'ц': 'ts', 'ч': 'ch', 'ш': 'sh', 'щ': 'sch',
    'ъ': '', 'ы': 'y', 'ь': '', 'э': 'e', 'ю': 'yu', 'я': 'ya',
}

ELEMENT_ACCENTS = {
    'огонь': 'crimson and orange fire glow',
    'пламя': 'crimson and orange fire glow',
    'дракон': 'dragonfire orange and ember red',
    'лёд': 'cyan and frost-blue ice crystals',
    'лед': 'cyan and frost-blue ice crystals',
    'земля': 'earthy brown and moss green',
    'металл': 'steel grey and iron silver',
    'вода': 'aquamarine and deep blue water',
    'воздух': 'pale sky blue and wind white',
    'ветер': 'pale sky blue and wind white',
    'природа': 'forest green and leaf gold',
    'гроза': 'electric violet and lightning gold',
    'молния': 'electric violet and lightning gold',
    'шторм': 'storm purple and thunder yellow',
    'тьма': 'void purple and shadow black',
    'тень': 'void purple and shadow black',
    'бездна': 'abyssal purple and deep void',
    'свет': 'radiant gold and holy white',
    'рассвет': 'warm sunrise gold and amber',
    'луна': 'silver moonlight and midnight blue',
    'звёзды': 'cosmic indigo and starlight silver',
    'звезды': 'cosmic indigo and starlight silver',
    'аркана': 'arcane violet and mystic teal',
    'хаос': 'chaotic crimson and void magenta',
    'кровь': 'blood crimson and dark rust',
    'смерть': 'bone white and necrotic green',
    'яд': 'toxic green and venom purple',
    'пустошь': 'desert tan and sun-bleached ochre',
}

STYLE_PREFIX = (
    'Photorealistic square fantasy game skill ability icon, cinematic lighting, '
    'dramatic rim light and volumetric glow, shallow depth of field, '
    'dark medieval Slavic epic fantasy Age of Blood aesthetic, '
    'centered single symbolic subject, hyper-detailed textures, '
    'NOT cartoon NOT flat vector NOT anime NOT procedural, '
    'strong silhouette readable at 48px, crisp at 256px, '
    'dark vignette background, subtle ornate frame hints, '
    'no text no letters no words no watermark no UI chrome'
)

THEME_VISUALS = {
    'ice': 'crystalline frost shards, icy mist, frozen blue glow',
    'fire': 'roaring flames, ember sparks, heat distortion',
    'lightning': 'forked lightning arcs, electric plasma, storm energy',
    'poison': 'toxic green vapor, dripping venom, corrupted flora',
    'heal': 'golden healing light, restorative aura, soft green radiance',
    'shield': 'glowing magical barrier, reinforced steel and holy light',
    'holy': 'divine golden rays, sacred symbols, radiant white light',
    'dark': 'shadow tendrils, void energy, cursed purple darkness',
    'wind': 'swirling gale, airborne debris, sky-blue wind trails',
    'earth': 'cracked stone, earthen shards, moss and rock dust',
    'bow': 'drawn bowstring, arrow in flight, fletching detail',
    'cavalry': 'warhorse charge, hoof sparks, mounted lance impact',
    'ultimate': 'cataclysmic ultimate power burst, epic scale energy',
    'buff': 'surging battle aura, empowering golden energy waves',
    'arcane': 'arcane runes, mystic violet energy, spell matrix',
    'physical': 'steel weapon impact, martial force, battle-worn metal',
}

SLOT_HINTS = {
    1: 'basic ability, clean focused composition',
    2: 'advanced ability, richer detail and secondary effects',
    3: 'powerful ability, intense magical energy',
    4: 'ultimate ability, maximum epic scale and dramatic impact',
}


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


def slugify(name: str) -> str:
    out = []
    for ch in name.lower():
        if ch in TRANSLIT:
            out.append(TRANSLIT[ch])
        elif ch.isascii() and ch.isalnum():
            out.append(ch)
        elif ch in ' -_':
            out.append('-')
    slug = re.sub(r'-+', '-', ''.join(out)).strip('-')
    return slug or 'skill'


def extract_skills() -> list[dict]:
    text = APP.read_text(encoding='utf-8')
    start = text.index('const HEROES_CATALOG = [')
    end = text.index('];\n\n// ── Быстрый поиск', start)
    block = text[start:end]

    skills: list[dict] = []
    seen: set[str] = set()

    for hero_block in re.split(r'\{\s*\n\s*id:\s*\d+', block)[1:]:
        template_id = _grab(hero_block, 'templateId')
        hero_class = _grab(hero_block, 'class')
        element = _grab(hero_block, 'elementLabel')
        role = _grab(hero_block, 'role')

        for m in re.finditer(
            r"slot:\s*(\d+),\s*icon:\s*'([^']*)',\s*name:\s*'([^']+)'(?:,\s*desc:\s*'([^']*)')?",
            hero_block,
        ):
            name = m.group(3)
            if name in seen:
                continue
            seen.add(name)
            skills.append({
                'name': name,
                'desc': m.group(4) or '',
                'icon': m.group(2),
                'slot': int(m.group(1)),
                'hero_class': hero_class or '',
                'element': element or '',
                'role': role or '',
                'template_id': template_id or '',
            })

    return sorted(skills, key=lambda s: s['name'])


def _grab(block: str, key: str) -> str | None:
    m = re.search(rf"{key}:\s*'([^']+)'", block)
    return m.group(1) if m else None


def element_accent(element: str) -> str:
    key = element.lower().strip()
    for token, accent in ELEMENT_ACCENTS.items():
        if token in key:
            return accent
    return 'neutral steel and ember accent'


def load_manifest_themes() -> dict[str, str]:
    manifest_path = OUT / 'manifest.json'
    if not manifest_path.exists():
        return {}
    data = json.loads(manifest_path.read_text(encoding='utf-8'))
    return {name: info.get('theme', 'physical') for name, info in data.items()}


def build_prompt(skill: dict, theme: str = 'physical') -> str:
    name = skill['name']
    desc = skill['desc']
    hero_class = skill['hero_class']
    element = skill['element']
    role = skill['role']
    slot = skill.get('slot', 2)
    accent = element_accent(element)
    theme_visual = THEME_VISUALS.get(theme, THEME_VISUALS['physical'])
    slot_hint = SLOT_HINTS.get(slot, SLOT_HINTS[2])

    context = []
    if hero_class:
        context.append(f'hero class: {hero_class}')
    if element:
        context.append(f'element: {element}')
    if role:
        context.append(f'role: {role}')
    ctx = ', '.join(context)

    ability = f'Ability "{name}"'
    if desc:
        ability += f' — {desc}'

    return (
        f'{STYLE_PREFIX}. {ability}. '
        f'{ctx}. Visual theme: {theme_visual}. '
        f'Element accent colors: {accent}. '
        f'Slot tier: {slot_hint}. '
        f'Icon depicts the ability visually, not a character portrait.'
    )


def postprocess(raw: Image.Image, rembg: bool) -> Image.Image:
    img = raw.convert('RGBA')
    if rembg:
        try:
            from rembg import new_session, remove
            if not hasattr(postprocess, '_session'):
                postprocess._session = new_session('u2net')
            out = remove(img, session=postprocess._session, post_process_mask=False)
            if isinstance(out, bytes):
                out = Image.open(BytesIO(out))
            img = out.convert('RGBA')
        except Exception as exc:
            print(f'    rembg skipped: {exc}', file=sys.stderr)

    w, h = img.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    img = img.crop((left, top, left + side, top + side))
    margin = int(side * 0.04)
    if margin > 0:
        img = img.crop((margin, margin, side - margin, side - margin))
    img = img.resize((OUT_SIZE, OUT_SIZE), Image.Resampling.LANCZOS)
    img = img.filter(ImageFilter.UnsharpMask(radius=1.2, percent=80, threshold=2))
    return img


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
            'aspect_ratio': '1:1',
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

    status = pred.get('status')
    if status != 'succeeded':
        raise RuntimeError(f'Replicate prediction {status}: {pred.get("error")}')

    output = pred.get('output')
    url = output[0] if isinstance(output, list) else output
    if not url:
        raise RuntimeError('Replicate returned no output URL')

    with urllib.request.urlopen(url, timeout=120) as resp:
        return Image.open(BytesIO(resp.read()))


def bump_skill_icon_ver(count: int) -> None:
    text = SKILL_ICONS_JS.read_text(encoding='utf-8')
    m = re.search(r"export const SKILL_ICON_VER = '(\d+)'", text)
    if not m:
        print('Warning: could not bump SKILL_ICON_VER', file=sys.stderr)
        return
    current = int(m.group(1))
    new_ver = str(current + 1)
    text = text.replace(
        f"export const SKILL_ICON_VER = '{current}'",
        f"export const SKILL_ICON_VER = '{new_ver}'",
        1,
    )
    SKILL_ICONS_JS.write_text(text, encoding='utf-8')
    print(f'Bumped SKILL_ICON_VER: {current} → {new_ver} ({count} new icons)')


def main() -> int:
    load_dotenv()

    parser = argparse.ArgumentParser(description='Generate AI skill icons for Age of Blood')
    parser.add_argument('--limit', type=int, default=0, help='Max icons to generate (0 = all pending)')
    parser.add_argument('--force', action='store_true', help='Regenerate even if PNG exists')
    parser.add_argument('--dry-run', action='store_true', help='List skills/prompts only')
    parser.add_argument('--rembg', action='store_true', help='Remove background via rembg')
    parser.add_argument('--provider', choices=('openai', 'replicate'), default='openai')
    parser.add_argument('--delay', type=float, default=1.0, help='Seconds between API calls')
    parser.add_argument('--continue-on-error', action='store_true',
                        help='Keep going if a single icon fails (batch mode)')
    args = parser.parse_args()

    skills = extract_skills()
    themes = load_manifest_themes()
    OUT.mkdir(parents=True, exist_ok=True)

    ai_manifest_path = OUT / 'ai-manifest.json'
    ai_manifest: dict = {}
    if ai_manifest_path.exists():
        ai_manifest = json.loads(ai_manifest_path.read_text(encoding='utf-8'))

    pending = []
    for s in skills:
        slug = slugify(s['name'])
        path = OUT / f'{slug}.png'
        already_ai = s['name'] in ai_manifest
        if args.force or not path.exists() or not already_ai:
            pending.append({**s, 'slug': slug, 'path': path, 'theme': themes.get(s['name'], 'physical')})

    hero_count = len(re.findall(r'templateId:\s*', APP.read_text(encoding='utf-8')))
    ai_count = len(ai_manifest)
    print(f'Inventory: {len(skills)} unique skills from {hero_count} heroes (160 skill slots, 2 shared names)')
    print(f'Output dir: {OUT}')
    print(f'Already AI-generated: {ai_count}')
    print(f'Pending: {len(pending)} (force={args.force})')

    if not pending and not args.force:
        print('\nAll skill icons already AI-generated. Use --force to regenerate.')

    if args.dry_run:
        for s in pending[: args.limit or None]:
            print(f"\n— {s['name']} [{s['slug']}] theme={s['theme']}")
            print(f"  class={s['hero_class']} element={s['element']} slot={s['slot']}")
            print(f"  prompt: {build_prompt(s, s['theme'])[:240]}…")
        return 0

    api_key = os.environ.get('OPENAI_API_KEY', '').strip()
    rep_token = os.environ.get('REPLICATE_API_TOKEN', '').strip()

    if args.provider == 'openai' and not api_key:
        print(
            '\nNo OPENAI_API_KEY found. Set it in the environment or .env, then run:\n'
            '  export OPENAI_API_KEY=sk-...\n'
            '  python scripts/generate-skill-icons-ai.py --limit 5\n',
            file=sys.stderr,
        )
        return 1
    if args.provider == 'replicate' and not rep_token:
        print(
            '\nNo REPLICATE_API_TOKEN found. Set it, or use --provider openai with OPENAI_API_KEY.\n',
            file=sys.stderr,
        )
        return 1

    batch = pending if args.limit <= 0 else pending[: args.limit]
    if not batch:
        print('Nothing to generate — all icons exist. Use --force to regenerate.')
        return 0

    generated = 0
    failed = 0
    manifest: dict = dict(ai_manifest)

    for i, s in enumerate(batch, 1):
        prompt = build_prompt(s, s['theme'])
        print(f'[{i}/{len(batch)}] {s["name"]} → {s["slug"]}.png')

        try:
            if args.provider == 'openai':
                raw = generate_openai(prompt, api_key)
            else:
                raw = generate_replicate(prompt, rep_token)
        except urllib.error.HTTPError as exc:
            body = exc.read().decode('utf-8', errors='replace')
            print(f'  API error {exc.code}: {body[:300]}', file=sys.stderr)
            failed += 1
            if args.continue_on_error:
                continue
            return 1
        except Exception as exc:
            print(f'  Failed: {exc}', file=sys.stderr)
            failed += 1
            if args.continue_on_error:
                continue
            return 1

        img = postprocess(raw, rembg=args.rembg)
        img.save(s['path'], 'PNG', optimize=True)
        generated += 1
        manifest[s['name']] = {
            'slug': s['slug'],
            'theme': s['theme'],
            'slot': s['slot'],
            'provider': args.provider,
            'hero_class': s['hero_class'],
            'element': s['element'],
            'prompt': prompt,
        }
        ai_manifest_path.write_text(
            json.dumps(manifest, ensure_ascii=False, indent=2),
            encoding='utf-8',
        )

        if i < len(batch) and args.delay > 0:
            time.sleep(args.delay)

    if generated:
        bump_skill_icon_ver(generated)

    print(f'\nDone: generated {generated} icon(s), failed {failed} → {OUT}')
    return 1 if failed and not generated else 0


if __name__ == '__main__':
    raise SystemExit(main())
