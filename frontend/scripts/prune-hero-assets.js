#!/usr/bin/env node
/**
 * Prune orphan hero images from public/images/heroes (portraits, battle-stance).
 * Catalog IDs from shared/heroes-config.json; keeps placeholder.png.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const DEST = path.join(ROOT, 'public/images/heroes');
const CONFIG = path.join(ROOT, '..', 'shared', 'heroes-config.json');

const heroes = JSON.parse(fs.readFileSync(CONFIG, 'utf8')).heroes;
const catalogIds = heroes.map((h) => h.heroId);
const allowed = new Set([...catalogIds, 'placeholder']);

function pruneOrphans(dir) {
  if (!fs.existsSync(dir)) return 0;
  let removed = 0;
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('.') || name === 'README.txt') continue;
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) {
      removed += pruneOrphans(full);
      continue;
    }
    if (!/\.(png|webp|jpe?g)$/i.test(name)) continue;
    const id = name.replace(/\.[^.]+$/, '');
    if (!allowed.has(id)) {
      fs.unlinkSync(full);
      removed += 1;
    }
  }
  return removed;
}

const pruned = pruneOrphans(DEST);
console.log(`[prune-hero-assets] ${pruned} orphan(s) removed`);

const stanceDir = path.join(DEST);
const missing = catalogIds.filter((id) => {
  const hero = heroes.find((h) => h.heroId === id);
  const battlePath = hero?.battleSide?.replace(/^\//, '') || `images/heroes/${id}.png`;
  return !fs.existsSync(path.join(ROOT, 'public', battlePath));
});
if (missing.length) {
  console.warn(
    `[prune-hero-assets] missing battleSide (${missing.length}): ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? '…' : ''}`,
  );
}
