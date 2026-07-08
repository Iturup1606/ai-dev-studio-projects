#!/usr/bin/env node
/**
 * Copy src/assets/heroes → public/images/heroes (portraits, battle, battle-stance).
 * Keeps originals in src; public paths match /images/heroes/... URLs in the app.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src/assets/heroes');
const DEST = path.join(ROOT, 'public/images/heroes');

const catalogPath = path.join(ROOT, 'src/data/heroesCatalog.js');
const catalogSrc = fs.readFileSync(catalogPath, 'utf8');
const catalogIds = [...catalogSrc.matchAll(/templateId:\s*'([^']+)'/g)].map((m) => m[1]);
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

function copyDir(srcDir, destDir) {
  if (!fs.existsSync(srcDir)) return 0;
  fs.mkdirSync(destDir, { recursive: true });
  let n = 0;
  for (const name of fs.readdirSync(srcDir)) {
    if (name.startsWith('.') || name === 'README.txt') continue;
    const from = path.join(srcDir, name);
    const to = path.join(destDir, name);
    const lst = fs.lstatSync(from);
    if (lst.isDirectory()) {
      n += copyDir(from, to);
      continue;
    }
    if (!/\.(png|webp|jpe?g)$/i.test(name)) continue;
    const st = fs.statSync(from);
    const destStat = fs.existsSync(to) ? fs.statSync(to) : null;
    if (!destStat || destStat.mtimeMs < st.mtimeMs || destStat.size !== st.size) {
      fs.copyFileSync(from, to);
    }
    n += 1;
  }
  return n;
}

const copied = copyDir(SRC, DEST);
const pruned = pruneOrphans(DEST);
console.log(`[sync-hero-assets] ${copied} file(s) copied, ${pruned} orphan(s) removed`);

const stanceDir = path.join(DEST, 'battle-stance');
const missing = catalogIds.filter((id) => !fs.existsSync(path.join(stanceDir, `${id}.png`)));
if (missing.length) {
  console.warn(
    `[sync-hero-assets] missing battle-stance (${missing.length}): ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? '…' : ''}`,
  );
}
