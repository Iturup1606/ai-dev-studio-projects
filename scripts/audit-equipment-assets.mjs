#!/usr/bin/env node
/**
 * Audit equipment catalog vs on-disk WebP icons.
 * Run: node scripts/audit-equipment-assets.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const EQUIP_DIR = path.join(ROOT, 'frontend/public/images/equipment');

function loadIds() {
  const fromBackend = path.join(ROOT, 'backend/equipment-data.js');
  const src = fs.readFileSync(fromBackend, 'utf8');
  const ids = [...src.matchAll(/"id"\s*:\s*"([^"]+)"/g)].map((m) => m[1]);
  return [...new Set(ids)];
}

const errors = [];
const ids = loadIds();
const onDisk = new Set(
  fs.existsSync(EQUIP_DIR)
    ? fs.readdirSync(EQUIP_DIR).filter((f) => f.endsWith('.webp'))
    : [],
);

for (const id of ids) {
  const file = `${id}.webp`;
  if (!onDisk.has(file)) {
    errors.push(`${id}: missing ${file}`);
  }
}

for (const file of onDisk) {
  const id = file.replace(/\.webp$/, '');
  if (!ids.includes(id) && id !== 'placeholder') {
    console.warn(`[equipment:audit] orphan file: ${file}`);
  }
}

if (errors.length) {
  console.error('[equipment:audit] FAILED');
  errors.forEach((e) => console.error('  -', e));
  process.exit(1);
}

console.log(`[equipment:audit] OK — ${ids.length} items, ${onDisk.size} webp files`);
