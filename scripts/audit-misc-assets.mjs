#!/usr/bin/env node
/**
 * Audit materials, crafted, amulets, buildings, extra resources.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'frontend/public/images');

const MATERIALS = [
  'iron_ore', 'wood_mat', 'stone_dust', 'beast_leather',
  'silver_shard', 'blood_crystal', 'rune_shard', 'magic_essence',
  'boss_heart', 'ancient_seal', 'dragon_shard', 'dark_relic',
];
const CRAFTED = ['leather_armor', 'sharpening_stone', 'blood_amulet', 'rune_elixir', 'hero_seal', 'dragon_bulwark'];
const AMULETS = ['seal_piercing', 'seal_thorns', 'seal_vampire', 'seal_endurance'];
const BUILDINGS = ['castle', 'altar', 'market', 'forge', 'academy', 'barracks', 'beacon'];
const EXTRA_RES = ['res-hero-dust', 'res-blood-ruby'];
const UI_MISC_ICONS = [
  'resource-box', 'material-pack', 'xp-scroll', 'crown', 'power',
  'vip', 'gears', 'pickaxe', 'locked', 'sword',
];
const BOSS_CHESTS = ['boss_common_chest', 'boss_rare_chest', 'boss_epic_chest'];

function check(dir, ids, ext = 'webp') {
  const errors = [];
  for (const id of ids) {
    const file = path.join(PUB, dir, `${id}.${ext}`);
    if (!fs.existsSync(file)) errors.push(`${dir}/${id}.${ext}`);
  }
  return errors;
}

// Battle-arena: фоны и VFX-листы донора. Пути VFX вычитываются из реестра
// frontend/src/data/battleArenaVfx.js — добавил лист в реестр, аудит сам
// начнёт требовать файл на диске.
const BATTLE_ARENA_BG = ['forest', 'desert'];
const VFX_REGISTRY = fs.readFileSync(
  path.join(ROOT, 'frontend/src/data/battleArenaVfx.js'),
  'utf8',
);
const vfxFiles = [...VFX_REGISTRY.matchAll(/VFX_BASE\}\/([\w.-]+\.webp)/g)].map((m) => m[1]);

const errors = [
  ...check('materials', MATERIALS),
  ...check('crafted', CRAFTED),
  ...check('amulets', AMULETS),
  ...check('buildings', BUILDINGS),
  ...check('battle-arena/bg', BATTLE_ARENA_BG),
  ...vfxFiles.map((f) => {
    const p = path.join(PUB, 'battle-arena/vfx', f);
    return fs.existsSync(p) && fs.statSync(p).size > 0 ? null : `battle-arena/vfx/${f}`;
  }).filter(Boolean),
  ...EXTRA_RES.map((f) => {
    const p = path.join(PUB, 'ui/res', `${f}.webp`);
    return fs.existsSync(p) ? null : `ui/res/${f}.webp`;
  }).filter(Boolean),
  ...BOSS_CHESTS.map((id) => {
    const p = path.join(PUB, 'ui/chest', `${id}.webp`);
    return fs.existsSync(p) ? null : `ui/chest/${id}.webp`;
  }).filter(Boolean),
  ...UI_MISC_ICONS.map((id) => {
    const p = path.join(PUB, 'ui/misc', `icon-${id}.webp`);
    return fs.existsSync(p) ? null : `ui/misc/icon-${id}.webp`;
  }).filter(Boolean),
];

if (errors.length) {
  console.error('[audit-misc-assets] FAILED');
  errors.forEach((e) => console.error('  -', e));
  process.exit(1);
}
console.log(`[audit-misc-assets] OK — ${MATERIALS.length + CRAFTED.length + AMULETS.length + BUILDINGS.length + EXTRA_RES.length + BOSS_CHESTS.length + UI_MISC_ICONS.length + BATTLE_ARENA_BG.length + vfxFiles.length} assets`);
