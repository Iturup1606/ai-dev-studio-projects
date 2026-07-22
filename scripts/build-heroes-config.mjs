#!/usr/bin/env node
/**
 * Refresh shared/heroes-config.json backend fields from server.js HERO_TEMPLATES block.
 * Frontend fields (name, skills, stats, etc.) are edited in heroes-config.json directly.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG_PATH = path.join(ROOT, 'shared', 'heroes-config.json');

const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
const serverSrc = fs.readFileSync(path.join(ROOT, 'backend/server.js'), 'utf8');
const m = serverSrc.match(/heroesConfig\.heroes\.map/);
if (!m) {
  // Backend loads from JSON — rebuild backend fields from existing config only
  console.log(`[build-heroes-config] ${config.heroes.length} heroes (no server override block)`);
  process.exit(0);
}

// If server still had inline templates, merge; currently server reads JSON so just validate counts.
const ids = new Set(config.heroes.map((h) => h.heroId));
if (ids.size !== config.heroes.length) {
  throw new Error('Duplicate heroId in heroes-config.json');
}
// combatRole — явная боевая роль (аудит ролей): атакерам запрещён tank,
// универсалы без combatRole остаются stat-inferred (flexible DPS, дизайн).
const VALID_COMBAT_ROLES = new Set(['tank', 'mage', 'archer', 'assassin', 'cavalry', 'support']);
for (const h of config.heroes) {
  if (h.combatRole === undefined) continue;
  if (!VALID_COMBAT_ROLES.has(h.combatRole)) {
    throw new Error(`Invalid combatRole "${h.combatRole}" for ${h.heroId}`);
  }
  if (h.class === 'атакер' && h.combatRole === 'tank') {
    throw new Error(`attacker ${h.heroId} must not be a combat tank (cavalry/assassin only)`);
  }
}
console.log(`[build-heroes-config] ${config.heroes.length} heroes validated in ${path.relative(ROOT, CONFIG_PATH)}`);
