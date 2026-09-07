#!/usr/bin/env node
/**
 * Import new hero idle-stance sheets into the battle-arena roster.
 *
 * Drop 5x5 (25-frame) stance sheets named "<Hero Display Name>-battle_idle.png"
 * into frontend/public/arena/assets/bg/. This script maps each by display name to
 * its heroId (shared/heroes-config.json → heroes[].name), converts the PNG to
 * webp, and overwrites /images/battle-arena/heroes/<id>/idle.webp — so both the
 * battle scene and the campaign map (which pulls the same idle sheet) update at
 * once.
 *
 * The catalog idle geometry is expected to be 5x5=25. If a hero's idle is still
 * a static 1x1 frame, the script reports it so the config can be flipped to
 * animated deliberately (it never rewrites the whole config file).
 *
 * Usage: node scripts/import-battle-idle-stances.mjs [--write]
 *   without --write: dry run (reports what it would do, touches nothing)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import sharp from 'sharp';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(ROOT, 'frontend/public/arena/assets/bg');
const HEROES_DIR = path.join(ROOT, 'frontend/public/images/battle-arena/heroes');
const CONFIG = path.join(ROOT, 'shared/heroes-config.json');
const SUFFIX = '-battle_idle.png';
const WRITE = process.argv.includes('--write');

const cfg = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
const byName = new Map(cfg.heroes.map((h) => [h.name, h]));

const files = fs.readdirSync(SRC_DIR).filter((f) => f.endsWith(SUFFIX));
if (!files.length) {
  console.log(`[import-idle] no *${SUFFIX} files in ${path.relative(ROOT, SRC_DIR)}`);
  process.exit(0);
}

const done = [];
const needConfig = [];
const skipped = [];

for (const file of files) {
  const displayName = file.slice(0, -SUFFIX.length);
  const hero = byName.get(displayName);
  if (!hero) {
    skipped.push(`${file}: no hero named "${displayName}" in catalog`);
    continue;
  }
  const src = path.join(SRC_DIR, file);
  const meta = await sharp(src).metadata();
  if (meta.width % 5 !== 0 || meta.height % 5 !== 0) {
    skipped.push(`${file}: ${meta.width}x${meta.height} not divisible by 5x5 — not a clean 25-frame sheet`);
    continue;
  }

  const outRel = `/images/battle-arena/heroes/${hero.heroId}/idle.webp`;
  const outAbs = path.join(HEROES_DIR, hero.heroId, 'idle.webp');
  const idle = hero.animatedSheets?.idle;
  const alreadyAnimated = idle && idle.cols === 5 && idle.rows === 5 && idle.frames === 25;

  if (WRITE) {
    await sharp(src).webp({ quality: 90, effort: 4 }).toFile(outAbs);
  }
  if (alreadyAnimated) {
    done.push(`${displayName} → ${hero.heroId}: idle.webp ${WRITE ? 'written' : '(dry)'} (${meta.width}x${meta.height}), config already 5x5=25`);
  } else {
    needConfig.push(`${displayName} → ${hero.heroId}: idle.webp ${WRITE ? 'written' : '(dry)'}, but catalog idle is ${idle ? `${idle.cols}x${idle.rows}=${idle.frames}` : 'missing'} — set it to cols:5 rows:5 frames:25 (fps 12) manually`);
  }
}

console.log(`[import-idle] ${WRITE ? 'WRITE' : 'DRY RUN'} — ${files.length} sheet(s)`);
if (done.length) { console.log('written / config-ok:'); done.forEach((d) => console.log('  ✓ ' + d)); }
if (needConfig.length) { console.log('written, NEEDS config flip to animated:'); needConfig.forEach((d) => console.log('  ! ' + d)); }
if (skipped.length) { console.log('skipped:'); skipped.forEach((s) => console.log('  - ' + s)); }
