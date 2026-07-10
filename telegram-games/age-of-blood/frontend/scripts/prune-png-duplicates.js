#!/usr/bin/env node
/**
 * Remove PNG/JPG when a same-stem WebP exists (keeps placeholder & tiny icons).
 * Safe: only deletes when .webp is present and larger than 4KB.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IMG = path.join(__dirname, '..', 'public', 'images');

const SKIP_NAMES = new Set(['placeholder.png']);
const MIN_WEBP_BYTES = 4096;
const PRUNE_DIRS = [
  'backgrounds',
  'battle-bg',
  'battle-fx',
  'ui',
  'equipment',
  'materials',
  'crafted',
  'amulets',
  'buildings',
  'rewards-bg',
  'heroes',
  'heroes/battle-stance',
  'heroes/thumbs',
  'monsters/stance',
  'monsters/battle-stance',
  'monsters',
  'skills',
];

let removed = 0;
let saved = 0;

function tryPrune(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (!['.png', '.jpg', '.jpeg'].includes(ext)) return;
  const base = path.basename(filePath);
  if (SKIP_NAMES.has(base)) return;
  const webp = filePath.replace(/\.(png|jpe?g)$/i, '.webp');
  if (!fs.existsSync(webp)) return;
  const webpSize = fs.statSync(webp).size;
  if (webpSize < MIN_WEBP_BYTES) return;
  const bytes = fs.statSync(filePath).size;
  fs.unlinkSync(filePath);
  removed += 1;
  saved += bytes;
}

function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) walk(full);
    else tryPrune(full);
  }
}

for (const rel of PRUNE_DIRS) {
  walk(path.join(IMG, rel));
}

console.log(`[prune-png-duplicates] removed ${removed} file(s), saved ${Math.round(saved / 1024)} KB`);
