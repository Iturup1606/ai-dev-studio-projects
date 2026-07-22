#!/usr/bin/env node
/** Audit scene backgrounds referenced in sceneBackgrounds.js */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'frontend/public/images');
const SCENE_SRC = fs.readFileSync(
  path.join(ROOT, 'frontend/src/constants/sceneBackgrounds.js'),
  'utf8',
);

const urls = [...SCENE_SRC.matchAll(/'(\/images\/[^']+)'/g)].map((m) => m[1]);
const unique = [...new Set(urls)];
const missing = unique.filter((url) => {
  const rel = url.replace(/^\//, '');
  const full = path.join(ROOT, 'frontend/public', rel);
  const alt = full.replace(/\.webp$/i, '.png').replace(/\.png$/i, '.webp');
  return !fs.existsSync(full) && !fs.existsSync(alt);
});

if (missing.length) {
  console.error(`[audit-scene-assets] FAILED — ${missing.length} missing:`);
  missing.forEach((u) => console.error(`  - ${u}`));
  process.exit(1);
}
console.log(`[audit-scene-assets] OK — ${unique.length} scene backgrounds`);
