#!/usr/bin/env node
/**
 * Map English skill names from heroes-config.json to existing Russian skill icon slugs.
 * Run: node scripts/build-skill-icon-aliases.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

const heroes = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared/heroes-config.json'), 'utf8')).heroes;
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'frontend/public/images/skills/manifest.json'), 'utf8'));
const webps = new Set(
  fs.readdirSync(path.join(ROOT, 'frontend/public/images/skills'))
    .filter((f) => f.endsWith('.webp'))
    .map((f) => f.replace('.webp', '')),
);

const pool = Object.entries(manifest)
  .map(([ruName, meta]) => ({
    ruName,
    slug: meta.slug,
    theme: meta.theme,
    slot: meta.slot,
    icon: meta.icon || '',
    hasWebp: webps.has(meta.slug),
  }))
  .filter((p) => p.hasWebp);

const THEME_KEYWORDS = {
  shield: ['shield', 'guard', 'block', 'wall', 'buckler', 'stance', 'ward', 'oath', 'hold', 'line', 'defend', 'bulwark', 'aegis', 'fortify', 'barrier', 'protect', 'cover', 'shell', 'armor', 'recruit'],
  heal: ['heal', 'blessing', 'restore', 'warm light', 'purify', 'glow', 'mend', 'renew', 'recovery', 'candle', 'light', 'soothe', 'regenerat'],
  holy: ['holy', 'divine', 'sanctified', 'chapel', 'sacred', 'radiant', 'prayer', 'grace', 'seraph', 'judgment', 'judgement', 'heaven', 'celestial'],
  bow: ['arrow', 'shot', 'bolt', 'aim', 'bow', 'mark', 'hunter', 'piercing', 'volley', 'snipe', 'quiver', 'ranged'],
  wind: ['wind', 'gale', 'tornado', 'cyclone', 'breeze', 'air', 'gust', 'tempest'],
  fire: ['fire', 'flame', 'burn', 'inferno', 'blaze', 'ember', 'molten', 'forge', 'anvil', 'scorch', 'ignite'],
  ice: ['ice', 'frost', 'frozen', 'mist', 'snow', 'winter', 'glacial', 'chill', 'freeze'],
  lightning: ['lightning', 'storm', 'thunder', 'shock', 'electric', 'bolt', 'tempest'],
  poison: ['poison', 'venom', 'toxic', 'plague', 'rot', 'decay'],
  dark: ['dark', 'shadow', 'night', 'grave', 'void', 'abyss', 'silent', 'stealth', 'assassin', 'bloodknife', 'whisper', 'curse', 'doom', 'death', 'necro', 'soul'],
  arcane: ['arcane', 'magic', 'spell', 'mystic', 'rune', 'astral', 'arcana', 'enchant', 'hex', 'mana', 'wizard'],
  buff: ['frenzy', 'rage', 'fury', 'focus', 'shout', 'cry', 'roar', 'empower', 'boost', 'might', 'valor', 'inspire', 'rally', 'berserk', 'wrath'],
  physical: ['swing', 'crush', 'thrust', 'slash', 'cut', 'strike', 'blow', 'hammer', 'spear', 'blade', 'sword', 'axe', 'punch', 'kick', 'smash', 'cleave', 'rend', 'break', 'charge', 'assault', 'attack', 'melee', 'brawl'],
  cavalry: ['cavalry', 'mount', 'horse', 'charge', 'rider', 'valkyrie'],
  earth: ['earth', 'stone', 'rock', 'mountain', 'quake'],
  ultimate: ['ultimate', 'apocalypse', 'cataclysm', 'annihilation', 'devastation', 'supreme', 'final', 'doomsday'],
};

function detectThemes(text) {
  const t = text.toLowerCase();
  const scores = {};
  for (const [theme, words] of Object.entries(THEME_KEYWORDS)) {
    let s = 0;
    for (const w of words) if (t.includes(w)) s += w.length > 5 ? 2 : 1;
    if (s) scores[theme] = s;
  }
  if (!Object.keys(scores).length) scores.physical = 1;
  return scores;
}

function slotWeight(skillSlot, poolSlot) {
  return skillSlot === poolSlot ? 4 : Math.abs(skillSlot - poolSlot) === 1 ? 2 : 0;
}

const allSkills = [];
for (const h of heroes) {
  for (const s of h.skills || []) {
    if (!s.name) continue;
    allSkills.push({
      name: s.name,
      slot: s.slot,
      icon: s.icon || '',
      desc: s.desc || '',
      damagePct: s.damagePct || 0,
      healPct: s.healPct || 0,
      text: `${s.name} ${s.desc} ${h.class} ${h.elementLabel || ''}`,
    });
  }
}

const unique = [...new Map(allSkills.map((s) => [s.name, s])).values()];
const usageCount = Object.fromEntries(pool.map((p) => [p.slug, 0]));
const aliases = {};

for (const skill of unique) {
  const themes = detectThemes(skill.text);
  let best = pool[0];
  let bestScore = -1;
  for (const candidate of pool) {
    let score = themes[candidate.theme] || 0;
    score += slotWeight(skill.slot, candidate.slot);
    if (skill.icon && skill.icon === candidate.icon) score += 5;
    if (skill.healPct > 0 && (candidate.theme === 'heal' || candidate.theme === 'holy')) score += 3;
    if (skill.damagePct >= 200 && candidate.slot === 4) score += 2;
    if (skill.damagePct > 0 && skill.healPct === 0 && candidate.theme === 'physical') score += 1;
    score -= usageCount[candidate.slug] * 0.15;
    if (score > bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  aliases[skill.name] = best.slug;
  usageCount[best.slug]++;
}

const outPath = path.join(ROOT, 'frontend/src/data/skillIconAliases.json');
fs.writeFileSync(outPath, `${JSON.stringify(aliases, null, 2)}\n`);
console.log(`Wrote ${Object.keys(aliases).length} skill icon aliases → ${path.relative(ROOT, outPath)}`);
