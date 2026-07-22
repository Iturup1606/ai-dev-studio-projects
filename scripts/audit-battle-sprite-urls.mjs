#!/usr/bin/env node
/**
 * Strict battle-sprite URL audit.
 *
 * For every hero in the catalog (the pool a battleTeam draws from), the battle
 * sprite URL MUST point at a clean side stance: it must contain /battle-stance/
 * or /battle-side/, and must NEVER contain /portraits/, /cards/, /thumbs/,
 * /codex/, /avatars/ or "frame". Mirrors getStrictBattleSprite so the arena can
 * never render a portrait or framed card.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = path.join(ROOT, 'shared/heroes-config.json');
const PUBLIC = path.join(ROOT, 'frontend/public');

const REQUIRED = /\/(battle-stance|battle-side)\//;
const FORBIDDEN = /\/(portraits?|cards?|thumbs?|thumb|codex|avatars?)\/|frame/i;

const heroes = JSON.parse(fs.readFileSync(CONFIG, 'utf8')).heroes || [];
const errors = [];

for (const h of heroes) {
  const id = h.heroId;
  const url = h.battleSide || '';
  if (!url) {
    errors.push(`${id}: missing battleSide`);
    continue;
  }
  if (!REQUIRED.test(url)) {
    errors.push(`${id}: battle URL is not a battle-stance/battle-side: ${url}`);
  }
  if (FORBIDDEN.test(url)) {
    errors.push(`${id}: battle URL points at a portrait/card/thumb/frame: ${url}`);
  }
  const file = path.join(PUBLIC, url.split('?')[0].replace(/^\//, ''));
  if (!fs.existsSync(file)) {
    errors.push(`${id}: battle-stance file missing on disk: ${url}`);
  }
}

if (errors.length) {
  console.error(`[audit-battle-sprite-urls] FAILED (${errors.length}):`);
  errors.forEach((e) => console.error(`  - ${e}`));
  process.exit(1);
}

console.log(`[audit-battle-sprite-urls] OK — ${heroes.length} heroes resolve to clean battle-stance URLs (no portrait/card/thumb/frame)`);
