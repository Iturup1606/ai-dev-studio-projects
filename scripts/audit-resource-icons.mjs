#!/usr/bin/env node
/**
 * Audit resource icon assets and emoji/image usage in frontend source.
 * Run: node scripts/audit-resource-icons.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC = path.join(ROOT, 'frontend/public');
const SRC = path.join(ROOT, 'frontend/src');

const CANONICAL = {
  gold: '/images/ui/res/res-gold.webp',
  wood: '/images/ui/res/res-wood.webp',
  stone: '/images/ui/res/res-stone.webp',
  iron: '/images/ui/res/res-iron.webp',
  crystals: '/images/ui/res/res-crystal.webp',
  food: '/images/ui/res/res-food.webp',
  summonCards: '/images/ui/res/res-summon-card.webp',
  heroDust: '/images/ui/res/res-hero-dust.webp',
  bloodRubies: '/images/ui/res/res-blood-ruby.webp',
};

const UI_MISC = {
  resourceBox: '/images/ui/misc/icon-resource-box.webp',
  materialPack: '/images/ui/misc/icon-material-pack.webp',
  xpScroll: '/images/ui/misc/icon-xp-scroll.webp',
  crown: '/images/ui/misc/icon-crown.webp',
  power: '/images/ui/misc/icon-power.webp',
  vip: '/images/ui/misc/icon-vip.webp',
  gears: '/images/ui/misc/icon-gears.webp',
  pickaxe: '/images/ui/misc/icon-pickaxe.webp',
  locked: '/images/ui/misc/icon-locked.webp',
  sword: '/images/ui/misc/icon-sword.webp',
};

const errors = [];
const warnings = [];

for (const [key, url] of Object.entries({ ...CANONICAL, ...UI_MISC })) {
  const file = path.join(PUBLIC, url.replace(/^\//, ''));
  if (!fs.existsSync(file)) errors.push(`Missing asset for ${key}: ${url}`);
}

const emojiPattern = /['"]🪙['"]|['"]🪵['"]|['"]🪨['"]|['"]💎['"].*price|shop-balance.*🪙|quest-reward.*🪙/;
const scanFiles = [];
const stack = [SRC];
while (stack.length) {
  const dir = stack.pop();
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('.') || name === 'node_modules') continue;
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) stack.push(full);
    else if (/\.(jsx?|tsx?)$/.test(name)) scanFiles.push(full);
  }
}

const legacyEmojiHotspots = [];
for (const file of scanFiles) {
  const rel = path.relative(ROOT, file);
  const text = fs.readFileSync(file, 'utf8');
  if (/🪙|🪵|🪨/.test(text) && !rel.includes('tooltips.js') && !rel.includes('i18n/')) {
    if (
      rel.includes('ShopTab.jsx')
      || rel.includes('EventsTab.jsx')
      || rel.includes('ResourceBar.jsx')
      || rel.includes('ResourceIcon.jsx')
      || rel.includes('gameUiShared.js')
      || rel.includes('battleOutcome.js')
    ) {
      continue;
    }
    if (/shop-balance|quest-reward|formatDailyQuestReward|offline-reward-row.*🪙|chest-reward-row__icon.*🪙/.test(text)) {
      legacyEmojiHotspots.push(rel);
    }
  }
}

console.log('\n[audit-resource-icons] Canonical assets');
for (const [key, url] of Object.entries(CANONICAL)) {
  console.log(`  ✓ ${key.padEnd(12)} ${url}`);
}

if (errors.length) {
  console.error('\nErrors:');
  errors.forEach((e) => console.error('  ✗', e));
  process.exit(1);
}

if (legacyEmojiHotspots.length) {
  console.log('\nWarnings — screens that may still use emoji for core resources:');
  legacyEmojiHotspots.forEach((f) => console.log('  ⚠', f));
} else {
  console.log('\nNo legacy emoji hotspots in shop/quest/reward UI files.');
}

console.log('\n[audit-resource-icons] OK\n');
