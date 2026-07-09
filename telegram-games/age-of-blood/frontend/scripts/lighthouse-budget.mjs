#!/usr/bin/env node
/**
 * CI budget check after vite build — no browser required.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { gzipSync } from 'zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(__dirname, '..', 'dist');

const BUDGETS = {
  'index-*.js': 85 * 1024,
  'vendor-react-*.js': 50 * 1024,
  'index-*.css': 45 * 1024,
};

function gzipSize(file) {
  return gzipSync(fs.readFileSync(file)).length;
}

function matchBudget(name, pattern) {
  const re = new RegExp('^' + pattern.replace(/\*/g, '.*') + '$');
  return re.test(name);
}

let failed = false;
const assetsDir = path.join(DIST, 'assets');
if (!fs.existsSync(assetsDir)) {
  console.error('[lighthouse-budget] dist/assets missing — run npm run build first');
  process.exit(1);
}

for (const [pattern, maxGzip] of Object.entries(BUDGETS)) {
  const files = fs.readdirSync(assetsDir).filter((f) => matchBudget(f, pattern));
  if (!files.length) {
    console.warn(`[lighthouse-budget] skip: no file for ${pattern}`);
    continue;
  }
  for (const file of files) {
    const gz = gzipSize(path.join(assetsDir, file));
    const ok = gz <= maxGzip;
    console.log(`${ok ? '✓' : '✗'} ${file}: ${(gz / 1024).toFixed(1)} KB gzip (max ${(maxGzip / 1024).toFixed(0)} KB)`);
    if (!ok) failed = true;
  }
}

const sw = path.join(DIST, 'sw.js');
if (fs.existsSync(sw)) {
  const swText = fs.readFileSync(sw, 'utf8');
  const entries = (swText.match(/url:"[^"]+"/g) || swText.match(/"url":/g) || []).length;
  console.log(`PWA precache entries: ${entries} (target ≤ 40)`);
  if (entries > 40) failed = true;
}

if (failed) process.exit(1);
console.log('[lighthouse-budget] all checks passed');
