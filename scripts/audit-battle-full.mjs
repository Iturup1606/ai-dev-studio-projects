#!/usr/bin/env node
/**
 * Full battle-scene audit — every asset the arena can reference must resolve on
 * disk so a fight renders correctly: backgrounds, hit/impact/ground/projectile
 * FX, status icons, and the boss/monster battle sprites still in play.
 *
 * Hero sprite sheets + the battle-arena VFX registry are audited separately by
 * audit-battle-anim.mjs; this script covers everything else the scene draws.
 * Paths are parsed from the real source (battleEffects.js, BattleScene.jsx) so
 * the audit tracks the code instead of a hand-kept list.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'frontend/public');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = (url) => fs.existsSync(path.join(PUBLIC, url.split('?')[0].replace(/^\//, '')));

const errors = [];
const checked = { bg: 0, fx: 0, status: 0, boss: 0, skillIcon: 0 };

// ── 1. Battle backgrounds (battle-arena/bg) ──────────────────────────────────
const scene = read('frontend/src/components/BattleScene.jsx');
const bgFallback = (scene.match(/BATTLE_BG_FALLBACK\s*=\s*'([^']+)'/) || [])[1] || 'forest';
const bgThemes = [...(scene.match(/BATTLE_BG_THEMES\s*=\s*new Set\(\[([^\]]*)\]/)?.[1] || '')
  .matchAll(/'([^']+)'/g)].map((m) => m[1]);
const bgSlugs = new Set([bgFallback, ...bgThemes]);
for (const slug of bgSlugs) {
  checked.bg++;
  if (!exists(`/images/battle-arena/bg/${slug}.webp`)) {
    errors.push(`background: /images/battle-arena/bg/${slug}.webp missing — fights on theme "${slug}" render with no ground`);
  }
}

// ── 2. Battle FX assets (/images/battle-fx via fxImg) ────────────────────────
const fxSrc = read('frontend/src/utils/battleEffects.js');
const fxBase = (fxSrc.match(/FX_BASE\s*=\s*'([^']+)'/) || [])[1] || '/images/battle-fx';
// Every literal fxImg('name') anywhere in the FX module.
const fxNames = new Set([...fxSrc.matchAll(/fxImg\('([^']+)'\)/g)].map((m) => m[1]));
for (const name of fxNames) {
  checked.fx++;
  if (!exists(`${fxBase}/${name}.webp`)) {
    errors.push(`fx: ${fxBase}/${name}.webp missing — its effect draws nothing`);
  }
}

// ── 3. Status icons ──────────────────────────────────────────────────────────
// Primary: STATUS_VFX_ICON → /images/vfx/effects/<ic>.webp
const iconBlock = fxSrc.match(/STATUS_VFX_ICON\s*=\s*\{([\s\S]*?)\};/)?.[1] || '';
const iconFiles = new Set([...iconBlock.matchAll(/'([^']+)'|:\s*'([^']+)'/g)]
  .map((m) => m[2]).filter(Boolean));
for (const ic of iconFiles) {
  checked.status++;
  if (!exists(`/images/vfx/effects/${ic}.webp`)) {
    errors.push(`status-icon: /images/vfx/effects/${ic}.webp missing — status badge renders blank`);
  }
}
// Fallback path: every STATUS_META type must resolve to SOME icon
// (STATUS_VFX_ICON, or the /images/battle-fx/status-<alias|type>.webp legacy file).
// Event markers (dispel/cleanse) live in STATUS_META for their floater emoji/label
// but are filtered out of unitStatuses, so they never render a StatusIconLive
// badge and legitimately need no icon file.
const EVENT_MARKER_STATUSES = new Set(['dispel', 'cleanse']);
const metaTypes = [...(fxSrc.match(/STATUS_META\s*=\s*\{([\s\S]*?)\n\};/)?.[1] || '')
  .matchAll(/^\s{2}(\w+):\s*\{/gm)].map((m) => m[1]).filter((t) => !EVENT_MARKER_STATUSES.has(t));
const iconKeys = new Set([...iconBlock.matchAll(/(\w+):\s*'/g)].map((m) => m[1]));
const aliasBlock = fxSrc.match(/STATUS_ICON_ALIAS\s*=\s*\{([\s\S]*?)\};/)?.[1] || '';
const alias = Object.fromEntries([...aliasBlock.matchAll(/(\w+):\s*'([^']+)'/g)].map((m) => [m[1], m[2]]));
for (const type of metaTypes) {
  if (iconKeys.has(type)) continue; // covered by vfx/effects check above
  const file = alias[type] || type;
  if (!exists(`${fxBase}/status-${file}.webp`)) {
    errors.push(`status-icon: ${type} → ${fxBase}/status-${file}.webp missing and not in STATUS_VFX_ICON — badge blank`);
  }
}

// ── 4. Boss / monster battle sprites still resolved by id ────────────────────
// Regular map/dungeon enemies are battle-arena heroes now; only these non-hero
// bosses fall through to /images/monsters/battle-stance/<id>.webp.
const BOSS_IDS = [
  'gravemaw_colossus_prime', 'varkhan_world_devourer', 'tharos_abyssal_leviathan', 'morvella_blood_eclipse',
  'boss_gravemaw_colossus', 'boss_bloodroot_matriarch', 'boss_abyssal_chain_tyrant',
  'boss_frosthorn_behemoth', 'boss_stormscale_devourer',
];
for (const id of BOSS_IDS) {
  checked.boss++;
  if (!exists(`/images/monsters/battle-stance/${id}.webp`)) {
    errors.push(`boss-sprite: /images/monsters/battle-stance/${id}.webp missing — boss fight has no art`);
  }
}

// ── 5. Skill / passive icons (shown when a skill is used in battle) ──────────
const heroes = JSON.parse(read('shared/heroes-config.json')).heroes || [];
for (const h of heroes) {
  const icons = [...(h.skills || []).map((s) => s.icon), h.passive?.icon].filter(Boolean);
  for (const icon of icons) {
    if (!icon.startsWith('/images/')) continue;
    checked.skillIcon++;
    if (!exists(icon)) {
      errors.push(`skill-icon: ${h.heroId} → ${icon} missing — skill button/badge renders blank`);
    }
  }
}

// ── Verdict ──────────────────────────────────────────────────────────────────
if (errors.length) {
  console.error(`[audit-battle-full] FAILED (${errors.length}):`);
  errors.forEach((e) => console.error(`  - ${e}`));
  process.exit(1);
}
console.log(
  `[audit-battle-full] OK — backgrounds ${checked.bg}, battle-fx ${checked.fx}, status icons ${checked.status}, boss sprites ${checked.boss}, skill icons ${checked.skillIcon}: every referenced asset resolves on disk`,
);
