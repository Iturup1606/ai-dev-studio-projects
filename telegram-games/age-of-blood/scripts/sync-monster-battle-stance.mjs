#!/usr/bin/env node
/**
 * Copy monster stance WebP → battle-stance for PvE combat sprites.
 * Boss battle-stance files are kept as-is.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const STANCE = path.join(ROOT, 'frontend/public/images/monsters/stance');
const BATTLE = path.join(ROOT, 'frontend/public/images/monsters/battle-stance');

const BOSS_IDS = new Set(['boss_swamp_hydra', 'boss_sand_colossus', 'boss_frost_lich']);

function main() {
  fs.mkdirSync(BATTLE, { recursive: true });
  let copied = 0;
  if (!fs.existsSync(STANCE)) {
    console.error('[sync-monster-battle-stance] no stance dir');
    process.exit(1);
  }
  for (const file of fs.readdirSync(STANCE)) {
    if (!file.endsWith('.webp')) continue;
    const id = file.replace(/\.webp$/, '');
    if (BOSS_IDS.has(id)) continue;
    const dest = path.join(BATTLE, file);
    fs.copyFileSync(path.join(STANCE, file), dest);
    copied += 1;
  }
  console.log(`[sync-monster-battle-stance] OK — ${copied} stance → battle-stance`);
}

main();
