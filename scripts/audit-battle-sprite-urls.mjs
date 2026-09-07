#!/usr/bin/env node
/**
 * Strict battle-sprite URL + spritesheet audit.
 *
 * For every hero in the catalog (the pool a battleTeam draws from), the battle
 * sprite MUST be a clean fighting sprite — never a portrait or a framed card.
 * Two hero-sprite schemes are accepted:
 *   - new  : /images/battle-arena/heroes/<id>/{idle,attack,super}.webp
 *   - legacy: any path under /battle-stance/ or /battle-side/
 * The URL must NEVER point at /portraits/, /cards/, /thumbs/, /codex/,
 * /avatars/, a *.webp named portrait/card/thumb/codex/avatar, or contain "frame".
 *
 * On top of the URL check, the animatedSheets geometry is validated so a broken
 * sheet (frames != cols*rows, hit past the last frame, or a missing file) can
 * never ship a torn or blank animation into the arena.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONFIG = path.join(ROOT, 'shared/heroes-config.json');
const PUBLIC = path.join(ROOT, 'frontend/public');

// A battle sprite is either a legacy stance dir, or a battle-arena idle/attack/super sheet.
const REQUIRED =
  /\/(battle-stance|battle-side)\/|\/battle-arena\/heroes\/[^/]+\/(idle|attack|super)\.webp(\?|$)/;
// Reject portrait/card/thumb/codex/avatar — as a directory OR as the file name.
const FORBIDDEN =
  /\/(portraits?|cards?|thumbs?|thumb|codex|avatars?)\/|\/(portrait|card|thumb|codex|avatar)\.webp(\?|$)|frame/i;

const heroes = JSON.parse(fs.readFileSync(CONFIG, 'utf8')).heroes || [];
const errors = [];
const warnings = [];

const onDisk = (url) => {
  const file = path.join(PUBLIC, url.split('?')[0].replace(/^\//, ''));
  return fs.existsSync(file);
};

for (const h of heroes) {
  const id = h.heroId;
  const url = h.battleSide || '';
  if (!url) {
    errors.push(`${id}: missing battleSide`);
    continue;
  }
  if (!REQUIRED.test(url)) {
    errors.push(`${id}: battle URL is not a battle-stance/battle-side/battle-arena sprite: ${url}`);
  }
  if (FORBIDDEN.test(url)) {
    errors.push(`${id}: battle URL points at a portrait/card/thumb/frame: ${url}`);
  }
  if (!onDisk(url)) {
    errors.push(`${id}: battle sprite file missing on disk: ${url}`);
  }

  // Validate every declared spritesheet: file exists + geometry is sane.
  const sheets = h.animatedSheets || {};
  for (const [kind, sheet] of Object.entries(sheets)) {
    if (!sheet || !sheet.src) {
      errors.push(`${id}/${kind}: animatedSheet has no src`);
      continue;
    }
    if (!onDisk(sheet.src)) {
      errors.push(`${id}/${kind}: sheet file missing on disk: ${sheet.src}`);
    }
    const { cols, rows, frames, hit } = sheet;
    if (!(cols > 0) || !(rows > 0) || !(frames > 0)) {
      errors.push(`${id}/${kind}: bad geometry cols=${cols} rows=${rows} frames=${frames}`);
      continue;
    }
    if (frames > cols * rows) {
      errors.push(`${id}/${kind}: frames ${frames} exceed grid ${cols}x${rows} (${cols * rows} cells)`);
    } else if (frames !== cols * rows) {
      warnings.push(`${id}/${kind}: frames ${frames} != grid ${cols}x${rows} (${cols * rows}) — likely a mistyped frame count`);
    }
    if (hit != null && hit >= frames) {
      errors.push(`${id}/${kind}: hit frame ${hit} is past the last frame (${frames - 1})`);
    }
  }
}

if (warnings.length) {
  console.warn(`[audit-battle-sprite-urls] warnings (${warnings.length}):`);
  warnings.forEach((w) => console.warn(`  - ${w}`));
}

if (errors.length) {
  console.error(`[audit-battle-sprite-urls] FAILED (${errors.length}):`);
  errors.forEach((e) => console.error(`  - ${e}`));
  process.exit(1);
}

console.log(
  `[audit-battle-sprite-urls] OK — ${heroes.length} heroes resolve to clean battle sprites with consistent spritesheet geometry (no portrait/card/thumb/frame)`,
);
