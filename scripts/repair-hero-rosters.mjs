#!/usr/bin/env node
/**
 * One-shot repair: run v4 hero migration on all users in game-data.json.
 * Does NOT delete heroes — only remaps legacy IDs and syncs catalog skills.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'backend', 'game-data.json');
const heroesConfig = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared', 'heroes-config.json'), 'utf8'));

const { migrateUserHeroData, reconcileHeroRoster } = await import('../backend/hero-migration.js');

const catalogVersion = heroesConfig.version;

const templates = heroesConfig.heroes.map((h) => ({
  id: h.heroId,
  name: h.name,
  maxStars: h.maxStars,
  element: h.backendElement,
  base: h.base,
  portrait: h.portrait,
  skills: h.skills,
}));
const validIds = new Set(templates.map((t) => t.id));
const ctx = {
  validIds,
  heroNameById: Object.fromEntries(templates.map((t) => [t.id, t.name])),
  portraitById: Object.fromEntries(templates.map((t) => [t.id, t.portrait])),
  templatesById: Object.fromEntries(templates.map((t) => [t.id, t])),
};

const data = JSON.parse(fs.readFileSync(DATA, 'utf8'));
let repaired = 0;
for (const user of Object.values(data.users || {})) {
  const before = user.heroes?.length || 0;
  user.heroMigrationVersion = Math.min(user.heroMigrationVersion || 0, 3);
  user.catalogSyncVersion = 0; // force re-sync metadata only
  migrateUserHeroData(user, ctx);
  reconcileHeroRoster(user, ctx);
  const after = user.heroes?.length || 0;
  if (after !== before || user.heroMigrationVersion === 4) repaired += 1;
  console.log(`${user.id}: heroes ${before} → ${after} (migration v${user.heroMigrationVersion}, catalogSync pending v${catalogVersion})`);
}

data.savedAt = Date.now();
fs.writeFileSync(DATA, JSON.stringify(data));
console.log(`\nRepaired ${repaired} users. Catalog v${heroesConfig.version}, ${templates.length} heroes.`);
