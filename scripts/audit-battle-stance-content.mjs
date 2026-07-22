#!/usr/bin/env node
/**
 * Content audit for hero battle stances — detects framed cards / portraits that
 * slipped into /battle-stance/ (path + extension pass but the pixels are a card).
 *
 * A clean side stance has substantial transparency around the character and
 * transparent edges. A framed card has little transparency and opaque edges
 * (border touches the canvas edge). Requires `sharp`; if it is not installed
 * the audit soft-skips so it never breaks a build that lacks the encoder.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

let sharp;
try {
  ({ default: sharp } = await import('sharp'));
} catch {
  console.log('[audit-battle-stance-content] skipped — sharp not installed');
  process.exit(0);
}

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'frontend/public/images/heroes/battle-stance');

const MIN_TRANSPARENCY = 0.05; // some transparency around the character is required
const MAX_EDGE_OPAQUE = 0.2;   // clean stances keep transparent edges (~0-4%);
                               // framed cards push opaque pixels to the border (~30%+)

const files = fs.existsSync(DIR)
  ? fs.readdirSync(DIR).filter((f) => f.endsWith('.webp'))
  : [];
const errors = [];

for (const f of files) {
  try {
    const meta = await sharp(path.join(DIR, f)).metadata();
    if (!meta.hasAlpha) {
      errors.push(`${f}: no alpha channel — opaque rectangular art (card/portrait)`);
      continue;
    }
    const { data, info } = await sharp(path.join(DIR, f)).ensureAlpha().raw()
      .toBuffer({ resolveWithObject: true });
    const { width: W, height: H, channels: C } = info;
    const total = W * H;
    let transparent = 0;
    let edgeOpaque = 0;
    let edge = 0;
    for (let i = 0; i < total; i += 1) {
      const a = data[i * C + (C - 1)];
      if (a < 16) transparent += 1;
      const x = i % W;
      const y = (i / W) | 0;
      if (x < 3 || y < 3 || x >= W - 3 || y >= H - 3) {
        edge += 1;
        if (a > 240) edgeOpaque += 1;
      }
    }
    const tr = transparent / total;
    const eo = edge ? edgeOpaque / edge : 1;
    if (tr < MIN_TRANSPARENCY || eo > MAX_EDGE_OPAQUE) {
      errors.push(`${f}: looks like a framed card (transparency ${(tr * 100).toFixed(1)}%, opaque edges ${(eo * 100).toFixed(1)}%)`);
    }
  } catch (e) {
    errors.push(`${f}: ${e.message}`);
  }
}

if (errors.length) {
  console.error(`[audit-battle-stance-content] FAILED (${errors.length}):`);
  errors.forEach((e) => console.error(`  - ${e}`));
  process.exit(1);
}

console.log(`[audit-battle-stance-content] OK — ${files.length} battle stances are clean side art (transparent, no card frame)`);
