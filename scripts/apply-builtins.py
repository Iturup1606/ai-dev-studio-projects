#!/usr/bin/env python3
"""Post-process AI-generated skill icons from Cursor assets into public/skills."""
import json
import os
import re
from pathlib import Path
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
ASSETS = Path('/Users/azamat/.cursor/projects/Users-azamat-Desktop-age-of-blood-full/assets')
OUT = ROOT / 'frontend' / 'public' / 'images' / 'skills'
SKILL_ICONS_JS = ROOT / 'frontend' / 'src' / 'utils' / 'skillIcons.js'
OUT_SIZE = 256


def postprocess(raw: Image.Image) -> Image.Image:
    img = raw.convert('RGBA')
    w, h = img.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    img = img.crop((left, top, left + side, top + side))
    margin = int(side * 0.04)
    if margin > 0:
        img = img.crop((margin, margin, side - margin, side - margin))
    img = img.resize((OUT_SIZE, OUT_SIZE), Image.Resampling.LANCZOS)
    return img.filter(ImageFilter.UnsharpMask(radius=1.2, percent=80, threshold=2))


def bump_skill_icon_ver():
    if not SKILL_ICONS_JS.exists():
        return
    text = SKILL_ICONS_JS.read_text(encoding='utf-8')
    m = re.search(r"export const SKILL_ICON_VER = '(\d+)';", text)
    if m:
        ver = int(m.group(1)) + 1
        text = re.sub(r"export const SKILL_ICON_VER = '\d+';", f"export const SKILL_ICON_VER = '{ver}';", text)
        SKILL_ICONS_JS.write_text(text, encoding='utf-8')
        print(f"Bumped SKILL_ICON_VER to '{ver}'")


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    ai_manifest_path = OUT / 'ai-manifest.json'
    ai_manifest = {}
    if ai_manifest_path.exists():
        ai_manifest = json.loads(ai_manifest_path.read_text(encoding='utf-8'))

    prompts_path = ROOT / 'scripts' / 'all_skills_prompts.json'
    all_skills = json.loads(prompts_path.read_text(encoding='utf-8'))
    skills_by_slug = {s['slug']: s for s in all_skills}

    processed = 0
    for filename in os.listdir(ASSETS):
        if not filename.endswith('.png'):
            continue
        slug = filename[:-4]
        if slug not in skills_by_slug:
            continue
        src_path = ASSETS / filename
        dest_path = OUT / filename
        try:
            with Image.open(src_path) as raw:
                postprocess(raw).save(dest_path, 'PNG', optimize=True)
            skill_data = skills_by_slug[slug]
            ai_manifest[skill_data['name']] = {
                'slug': slug,
                'theme': skill_data['theme'],
                'slot': skill_data['slot'],
                'provider': 'builtin-cursor',
                'prompt': skill_data['prompt'],
            }
            processed += 1
            print(f'Applied {slug}')
        except Exception as exc:
            print(f'Error {slug}: {exc}')

    if processed:
        ai_manifest_path.write_text(json.dumps(ai_manifest, ensure_ascii=False, indent=2), encoding='utf-8')
        bump_skill_icon_ver()
    print(f'Done: {processed} icons applied, total AI: {len(ai_manifest)}/{len(all_skills)}')


if __name__ == '__main__':
    main()
