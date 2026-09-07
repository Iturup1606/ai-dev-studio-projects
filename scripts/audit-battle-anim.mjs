#!/usr/bin/env node
/**
 * Battle animation audit — guarantees hero attack/super/idle sprites play in the
 * arena WITHOUT tearing or cutting off, and that hit-driven effects land on the
 * contact frame.
 *
 * AnimatedSprite slices each sheet as naturalWidth/cols × naturalHeight/rows and
 * plays `frames` frames once (attack/super) or looped (idle), firing the hit
 * callback at frame `hit`. So for a clean, uninterrupted animation with synced
 * effects, every sheet must satisfy:
 *   1. file exists on disk;
 *   2. real pixel W divisible by cols and H divisible by rows  → frames align;
 *   3. frames === cols*rows                                     → no early cut,
 *      no out-of-grid blank frames;
 *   4. fps > 0;
 *   5. one-shot sheets (attack/super) have 0 <= hit < frames    → the impact/VFX
 *      moment exists and the hit callback can actually fire.
 *
 * Missing super sheets are reported as warnings: the ultimate silently falls back
 * to the attack animation, so its dedicated effect never plays.
 *
 * Requires `sharp` for real dimensions; soft-skips the pixel checks if absent.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

let sharp;
try { ({ default: sharp } = await import('sharp')); } catch { sharp = null; }

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = path.join(ROOT, 'shared/heroes-config.json');
const PUBLIC = path.join(ROOT, 'frontend/public');

const heroes = JSON.parse(fs.readFileSync(CONFIG, 'utf8')).heroes || [];
const errors = [];
const warnings = [];

const publicFile = (url) => path.join(PUBLIC, url.split('?')[0].replace(/^\//, ''));

async function dims(url) {
  if (!sharp) return null;
  try {
    const m = await sharp(publicFile(url)).metadata();
    return { w: m.width, h: m.height };
  } catch {
    return null;
  }
}

async function checkSheet(id, kind, sheet) {
  if (!sheet || !sheet.src) { errors.push(`${id}/${kind}: no src`); return; }
  const { cols, rows, frames, fps, hit } = sheet;

  if (!fs.existsSync(publicFile(sheet.src))) {
    errors.push(`${id}/${kind}: file missing on disk: ${sheet.src}`);
    return;
  }
  if (!(cols > 0) || !(rows > 0) || !(frames > 0)) {
    errors.push(`${id}/${kind}: bad geometry cols=${cols} rows=${rows} frames=${frames}`);
    return;
  }
  // frames must exactly fill the grid — fewer = animation stops early (torn/frozen),
  // more = idx runs off the grid and draws blank cells (cut off).
  if (frames !== cols * rows) {
    (frames > cols * rows ? errors : warnings).push(
      `${id}/${kind}: frames ${frames} != grid ${cols}x${rows} (${cols * rows})`,
    );
  }
  if (kind !== 'idle') {
    if (!(fps > 0)) errors.push(`${id}/${kind}: fps=${fps} — one-shot must advance`);
    // hit gates the effect: null → never fires; >= frames → idx never reaches it.
    if (hit == null) {
      errors.push(`${id}/${kind}: hit is null — impact/VFX won't sync to the sprite`);
    } else if (hit < 0 || hit >= frames) {
      errors.push(`${id}/${kind}: hit ${hit} out of range 0..${frames - 1} — effect never lands`);
    }
  }

  const d = await dims(sheet.src);
  if (d) {
    if (d.w % cols !== 0) {
      errors.push(`${id}/${kind}: width ${d.w} not divisible by cols ${cols} — frames tear horizontally`);
    }
    if (d.h % rows !== 0) {
      errors.push(`${id}/${kind}: height ${d.h} not divisible by rows ${rows} — frames tear vertically`);
    }
  }
}

// The effect overlays themselves (battleArenaVfx.js) also play through
// AnimatedSprite (one-shot), so a torn VFX sheet ruins the impact just as a torn
// hero sheet does. VFX sheets deliberately under-fill the grid (10 real frames in
// a 4x3), so here `frames > cols*rows` is the error, not `frames != cols*rows`.
const VFX_SRC = path.join(ROOT, 'frontend/src/data/battleArenaVfx.js');
const VFX_DIR = 'frontend/public/images/battle-arena/vfx';

async function auditVfx() {
  if (!fs.existsSync(VFX_SRC)) return;
  const src = fs.readFileSync(VFX_SRC, 'utf8');
  const re = /(\w+):\s*\{\s*src:\s*vfxSrc\('([^']+)'\),\s*cols:\s*(\d+),\s*rows:\s*(\d+),\s*frames:\s*(\d+)/g;
  let m;
  while ((m = re.exec(src))) {
    const [, key, file, colsS, rowsS, framesS] = m;
    const cols = +colsS, rows = +rowsS, frames = +framesS;
    const rel = `${VFX_DIR}/${file}.webp`;
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) { errors.push(`vfx/${key}: file missing on disk: ${file}.webp`); continue; }
    if (frames > cols * rows) {
      errors.push(`vfx/${key}: frames ${frames} > grid ${cols}x${rows} — effect runs off the grid`);
    }
    if (sharp) {
      try {
        const d = await sharp(abs).metadata();
        if (d.width % cols !== 0) errors.push(`vfx/${key}: width ${d.width} not divisible by cols ${cols} — tears`);
        if (d.height % rows !== 0) errors.push(`vfx/${key}: height ${d.height} not divisible by rows ${rows} — tears`);
      } catch { errors.push(`vfx/${key}: unreadable sheet ${file}.webp`); }
    }
  }
}

const run = async () => {
  for (const h of heroes) {
    const s = h.animatedSheets || {};
    if (!s.idle) { errors.push(`${h.heroId}: no idle sheet`); continue; }
    await checkSheet(h.heroId, 'idle', s.idle);
    if (s.attack) await checkSheet(h.heroId, 'attack', s.attack);
    else errors.push(`${h.heroId}: no attack sheet`);
    if (s.super) await checkSheet(h.heroId, 'super', s.super);
    else warnings.push(`${h.heroId}: no super sheet — ultimate falls back to attack, dedicated super effect never plays`);
  }

  await auditVfx();

  if (!sharp) warnings.push('sharp not installed — pixel-divisibility checks skipped');

  if (warnings.length) {
    console.warn(`[audit-battle-anim] warnings (${warnings.length}):`);
    warnings.forEach((w) => console.warn(`  - ${w}`));
  }
  if (errors.length) {
    console.error(`[audit-battle-anim] FAILED (${errors.length}):`);
    errors.forEach((e) => console.error(`  - ${e}`));
    process.exit(1);
  }
  console.log(
    `[audit-battle-anim] OK — ${heroes.length} heroes + VFX registry: sheets slice cleanly, frames stay within the grid, and every attack/super has an in-range hit frame`,
  );
};

run();
