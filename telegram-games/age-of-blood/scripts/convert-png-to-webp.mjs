#!/usr/bin/env node
/** Convert PNG dirs to WebP (keeps PNG until webp exists). */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execSync } from 'child_process';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'frontend/public/images');

const DIRS = ['battle-fx', 'monsters/stance', 'monsters/battle-stance', 'monsters'];

function hasCwebp() {
  try {
    execSync('which cwebp', { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function convertFile(pngPath) {
  const webpPath = pngPath.replace(/\.png$/i, '.webp');
  if (fs.existsSync(webpPath)) return false;
  if (hasCwebp()) {
    execSync(`cwebp -q 88 "${pngPath}" -o "${webpPath}"`, { stdio: 'ignore' });
  } else {
    // fallback: sharp via npx if available
    try {
      execSync(`npx --yes sharp-cli -i "${pngPath}" -o "${webpPath}" -f webp`, { stdio: 'ignore', cwd: ROOT });
    } catch {
      console.warn('skip (no cwebp):', pngPath);
      return false;
    }
  }
  return true;
}

function walk(dir) {
  if (!fs.existsSync(dir)) return 0;
  let n = 0;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) n += walk(full);
    else if (name.endsWith('.png')) {
      if (convertFile(full)) {
        console.log('webp:', path.relative(PUB, full).replace(/\.png$/, '.webp'));
        n += 1;
      }
    }
  }
  return n;
}

let total = 0;
for (const d of DIRS) total += walk(path.join(PUB, d));
console.log(`[convert-png-to-webp] ${total} file(s) converted`);
