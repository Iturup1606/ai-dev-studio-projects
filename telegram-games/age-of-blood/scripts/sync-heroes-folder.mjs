#!/usr/bin/env node
/**
 * Sync heroes-config.json asset paths from frontend/public/images/heroes/
 * and regenerate thumbs from portrait webp files.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const HERO_DIR = path.join(ROOT, 'frontend/public/images/heroes');
const THUMB_DIR = path.join(HERO_DIR, 'thumbs');
const STANCE_DIR = path.join(HERO_DIR, 'battle-stance');
const CONFIG_PATH = path.join(ROOT, 'shared/heroes-config.json');

const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
const diskIds = new Set(
  fs.readdirSync(HERO_DIR)
    .filter((f) => /^[a-z0-9_]+\.webp$/i.test(f))
    .map((f) => f.replace(/\.webp$/i, '')),
);

let updated = 0;
let thumbs = 0;
for (const hero of config.heroes) {
  const id = hero.heroId;
  const portraitWebp = `/images/heroes/${id}.webp`;
  const portraitPng = `/images/heroes/${id}.png`;
  const stanceWebp = `/images/heroes/battle-stance/${id}.webp`;

  const hasWebp = diskIds.has(id);
  const nextPortrait = hasWebp ? portraitWebp : (fs.existsSync(path.join(HERO_DIR, `${id}.png`)) ? portraitPng : hero.portrait);
  const nextStance = fs.existsSync(path.join(STANCE_DIR, `${id}.webp`)) ? stanceWebp : hero.battleSide;

  if (hero.portrait !== nextPortrait) {
    hero.portrait = nextPortrait;
    updated += 1;
  }
  if (hero.battleSide !== nextStance) {
    hero.battleSide = nextStance;
    updated += 1;
  }

  if (hasWebp) {
    fs.mkdirSync(THUMB_DIR, { recursive: true });
    const src = path.join(HERO_DIR, `${id}.webp`);
    const dst = path.join(THUMB_DIR, `${id}.webp`);
    const srcStat = fs.statSync(src);
    const needsCopy = !fs.existsSync(dst) || fs.statSync(dst).mtimeMs < srcStat.mtimeMs;
    if (needsCopy) {
      fs.copyFileSync(src, dst);
      thumbs += 1;
    }
  }
}

const missingOnDisk = config.heroes.filter((h) => !diskIds.has(h.heroId) && !fs.existsSync(path.join(HERO_DIR, `${h.heroId}.png`)));
const onDiskNotInConfig = [...diskIds].filter((id) => !config.heroes.some((h) => h.heroId === id));

config.version = (config.version || 0) + 1;
fs.writeFileSync(CONFIG_PATH, `${JSON.stringify(config, null, 2)}\n`);

console.log(`[sync-heroes-folder] catalog v${config.version}, ${config.heroes.length} heroes`);
console.log(`  paths updated: ${updated}, thumbs refreshed: ${thumbs}`);
if (missingOnDisk.length) {
  console.warn(`  missing assets for ${missingOnDisk.length} catalog heroes`);
  missingOnDisk.slice(0, 5).forEach((h) => console.warn(`    - ${h.heroId}`));
}
if (onDiskNotInConfig.length) {
  console.warn(`  on disk but not in catalog: ${onDiskNotInConfig.join(', ')}`);
}
