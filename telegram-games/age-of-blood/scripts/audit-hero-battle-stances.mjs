#!/usr/bin/env node
/**
 * Audit hero battle-stance assets (catalog vs disk).
 * Run: node scripts/audit-hero-battle-stances.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'frontend/public');
const CONFIG = path.join(ROOT, 'shared/heroes-config.json');

const MIN_BATTLE_BYTES = 12_000;
const MIN_PORTRAIT_BYTES = 8_000;

function publicFile(urlPath) {
  if (!urlPath) return null;
  return path.join(PUBLIC, urlPath.split('?')[0].replace(/^\//, ''));
}

function isWebp(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return false;
  const buf = fs.readFileSync(filePath).subarray(0, 12);
  return buf.toString('ascii').includes('WEBP');
}

const heroes = JSON.parse(fs.readFileSync(CONFIG, 'utf8')).heroes || [];
const errors = [];
const warnings = [];
const ok = [];

for (const hero of heroes) {
  const id = hero.heroId;
  const battlePath = publicFile(hero.battleSide);
  const portraitPath = publicFile(hero.portrait);

  if (!hero.battleSide) {
    errors.push(`${id}: missing battleSide in catalog`);
    continue;
  }
  if (!hero.battleSide.includes('/battle-stance/')) {
    errors.push(`${id}: battleSide not in battle-stance/: ${hero.battleSide}`);
  }
  if (!battlePath || !fs.existsSync(battlePath)) {
    errors.push(`${id}: battle file missing: ${hero.battleSide}`);
    continue;
  }
  const battleSize = fs.statSync(battlePath).size;
  if (battleSize < MIN_BATTLE_BYTES) {
    warnings.push(`${id}: battle stance small (${battleSize} B) — ${path.basename(battlePath)}`);
  }
  if (!isWebp(battlePath)) {
    errors.push(`${id}: battle file is not WebP: ${hero.battleSide}`);
  }

  if (!portraitPath || !fs.existsSync(portraitPath)) {
    errors.push(`${id}: portrait missing: ${hero.portrait}`);
  } else {
    const portraitSize = fs.statSync(portraitPath).size;
    if (portraitSize < MIN_PORTRAIT_BYTES) {
      warnings.push(`${id}: portrait small (${portraitSize} B)`);
    }
  }

  ok.push(id);
}

const stanceDir = path.join(PUBLIC, 'images/heroes/battle-stance');
const onDisk = fs.existsSync(stanceDir)
  ? fs.readdirSync(stanceDir).filter((f) => f.endsWith('.webp')).map((f) => f.replace(/\.webp$/, ''))
  : [];
// Expected filenames come from each hero's battleSide path (not the heroId),
// so versioned assets like *_v2.webp are supported.
const referenced = new Set(
  heroes
    .map((h) => (h.battleSide || '').split('?')[0].split('/').pop().replace(/\.webp$/, ''))
    .filter(Boolean),
);
const orphans = onDisk.filter((f) => !referenced.has(f));
const missingOnDisk = [...referenced].filter((f) => !onDisk.includes(f));

if (orphans.length) {
  warnings.push(`orphan battle-stance files: ${orphans.join(', ')}`);
}
if (missingOnDisk.length) {
  errors.push(`referenced battle-stance file missing on disk: ${missingOnDisk.join(', ')}`);
}

if (warnings.length) {
  console.warn(`[audit-hero-battle-stances] warnings (${warnings.length}):`);
  warnings.forEach((w) => console.warn(`  - ${w}`));
}

if (errors.length) {
  console.error(`[audit-hero-battle-stances] FAILED (${errors.length}):`);
  errors.forEach((e) => console.error(`  - ${e}`));
  process.exit(1);
}

console.log(`[audit-hero-battle-stances] OK — ${ok.length}/${heroes.length} heroes, ${onDisk.length} battle-stance webp`);
