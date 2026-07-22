#!/usr/bin/env node
/**
 * Procedural cosmetic frames (original art, drawn from code — no external assets).
 *
 * Mirrors the Python/Pillow generators: run locally, commit the resulting WebP.
 * Vercel builds use the committed assets only — never run this in prebuild.
 *
 *   Local:  npm install --no-save sharp
 *   Then:   node ../scripts/generate-cosmetic-frames.mjs   (from frontend/)
 *
 * Design constraints (see the cosmetics spec):
 *  - WebP, transparent background, no text, no logos.
 *  - Must read well around BOTH a circular and a square avatar: the ornament sits
 *    in the corners + cardinal points, and the inner cut-out is a squircle, so a
 *    circle mask and a rounded-square mask both sit inside it cleanly.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = dirname(fileURLToPath(import.meta.url));

// This script lives in scripts/ but sharp is installed in frontend/node_modules,
// so resolve it from there explicitly (ESM resolves from the module's own path).
let sharp;
try {
  const requireFromFrontend = createRequire(resolve(HERE, '..', 'frontend', 'package.json'));
  sharp = requireFromFrontend('sharp');
} catch {
  console.error(
    'sharp is required for frame generation.\n'
    + '  Local:  npm install --no-save sharp   (from frontend/)\n'
    + '  Then:   node ../scripts/generate-cosmetic-frames.mjs\n'
    + 'Vercel builds use committed WebP assets only — do not run this in prebuild.',
  );
  process.exit(1);
}
const OUT_DIR = resolve(HERE, '..', 'frontend', 'public', 'images', 'ui', 'cosmetics');
const SIZE = 512;

// Game palette (index.css): --gold #e8b94d, --gold-bright #f6cd5f, --crimson #8b1a2a.
const GOLD = '#e8b94d';
const GOLD_BRIGHT = '#f6cd5f';
const GOLD_DEEP = '#8a6a1e';
const CRIMSON = '#8b1a2a';

/** One corner flourish, drawn at the top-left and mirrored by the caller. */
function cornerOrnament(cx, cy, s) {
  return `
    <g transform="translate(${cx} ${cy})">
      <path d="M 0 ${s * 0.9} C 0 ${s * 0.36}, ${s * 0.36} 0, ${s * 0.9} 0"
            fill="none" stroke="url(#rim)" stroke-width="${s * 0.14}" stroke-linecap="round"/>
      <path d="M ${s * 0.18} ${s * 1.05} C ${s * 0.18} ${s * 0.5}, ${s * 0.5} ${s * 0.18}, ${s * 1.05} ${s * 0.18}"
            fill="none" stroke="${GOLD_DEEP}" stroke-width="${s * 0.05}" opacity="0.75"/>
      <circle cx="${s * 0.26}" cy="${s * 0.26}" r="${s * 0.115}" fill="url(#gem)"/>
      <circle cx="${s * 0.26}" cy="${s * 0.26}" r="${s * 0.115}" fill="none" stroke="${GOLD_BRIGHT}" stroke-width="${s * 0.03}"/>
      <path d="M ${s * 0.62} ${s * 0.1} l ${s * 0.16} ${s * 0.1} l ${-s * 0.16} ${s * 0.1} z" fill="${GOLD_BRIGHT}" opacity="0.9"/>
      <path d="M ${s * 0.1} ${s * 0.62} l ${s * 0.1} ${s * 0.16} l ${s * 0.1} ${-s * 0.16} z" fill="${GOLD_BRIGHT}" opacity="0.9"/>
    </g>`;
}

/** A cardinal (mid-edge) crest — keeps the frame readable on a circular avatar. */
function cardinalCrest(cx, cy, s, rot) {
  return `
    <g transform="translate(${cx} ${cy}) rotate(${rot})">
      <path d="M ${-s * 0.5} 0 L 0 ${-s * 0.42} L ${s * 0.5} 0 L 0 ${s * 0.12} Z" fill="url(#rim)"/>
      <path d="M ${-s * 0.5} 0 L 0 ${-s * 0.42} L ${s * 0.5} 0" fill="none" stroke="${GOLD_BRIGHT}" stroke-width="${s * 0.06}" stroke-linejoin="round"/>
      <circle cx="0" cy="${-s * 0.12}" r="${s * 0.13}" fill="url(#gem)" stroke="${GOLD_BRIGHT}" stroke-width="${s * 0.035}"/>
    </g>`;
}

/** Rounded-square path — the shape the whole frame is built from. */
function squirclePath(c, half, rx) {
  const x = c - half; const y = c - half; const s = half * 2;
  return `M ${x + rx} ${y} H ${x + s - rx} A ${rx} ${rx} 0 0 1 ${x + s} ${y + rx}
          V ${y + s - rx} A ${rx} ${rx} 0 0 1 ${x + s - rx} ${y + s}
          H ${x + rx} A ${rx} ${rx} 0 0 1 ${x} ${y + s - rx}
          V ${y + rx} A ${rx} ${rx} 0 0 1 ${x + rx} ${y} Z`;
}

function buildSvg() {
  const c = SIZE / 2;
  // The avatar area. Everything is built as concentric rounded squares around it,
  // so the frame hugs a circular AND a square avatar with no dead gap.
  const inner = SIZE * 0.375;
  const innerRx = inner * 0.3;

  const band = SIZE * 0.052;                 // main ornate band width
  const bandHalf = inner + band / 2 + SIZE * 0.012;
  const bandRx = innerRx + band / 2 + SIZE * 0.012;
  const outerHalf = bandHalf + band / 2;
  const outerRx = bandRx + band / 2;

  const gem = SIZE * 0.052;
  const gemAt = bandHalf;                    // gems sit ON the band

  const corner = (sx, sy) => `
    <g transform="translate(${c + sx * bandHalf} ${c + sy * bandHalf}) scale(${sx} ${sy})">
      <path d="M ${-SIZE * 0.07} ${SIZE * 0.012} q ${SIZE * 0.05} ${-SIZE * 0.062} ${SIZE * 0.082} ${-SIZE * 0.07}"
            fill="none" stroke="url(#rim)" stroke-width="${SIZE * 0.017}" stroke-linecap="round"/>
      <circle cx="${-SIZE * 0.012}" cy="${-SIZE * 0.012}" r="${SIZE * 0.019}" fill="url(#gem)" stroke="${GOLD_BRIGHT}" stroke-width="${SIZE * 0.006}"/>
    </g>`;

  const crest = (x, y, rot) => `
    <g transform="translate(${x} ${y}) rotate(${rot})">
      <path d="M ${-gem * 1.5} 0 L 0 ${-gem * 1.25} L ${gem * 1.5} 0 L 0 ${gem * 0.62} Z"
            fill="url(#rim)" stroke="${GOLD_DEEP}" stroke-width="${SIZE * 0.004}"/>
      <circle cx="0" cy="${-gem * 0.16}" r="${gem * 0.44}" fill="url(#gem)" stroke="${GOLD_BRIGHT}" stroke-width="${SIZE * 0.007}"/>
    </g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 ${SIZE} ${SIZE}">
  <defs>
    <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${GOLD_BRIGHT}"/>
      <stop offset="42%" stop-color="${GOLD}"/>
      <stop offset="100%" stop-color="${GOLD_DEEP}"/>
    </linearGradient>
    <radialGradient id="gem" cx="35%" cy="30%">
      <stop offset="0%" stop-color="#ff8fa3"/>
      <stop offset="55%" stop-color="${CRIMSON}"/>
      <stop offset="100%" stop-color="#4a0d16"/>
    </radialGradient>
    <filter id="glow" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="${SIZE * 0.016}"/>
    </filter>
  </defs>

  <!-- soft aura behind the band -->
  <path d="${squirclePath(c, bandHalf, bandRx)}" fill="none" stroke="${GOLD}"
        stroke-width="${band * 1.9}" opacity="0.22" filter="url(#glow)"/>

  <!-- outer and inner edging: gives the band depth without a second floating ring -->
  <path d="${squirclePath(c, outerHalf, outerRx)}" fill="none" stroke="${GOLD_DEEP}" stroke-width="${SIZE * 0.009}" opacity="0.85"/>
  <path d="${squirclePath(c, bandHalf, bandRx)}" fill="none" stroke="url(#rim)" stroke-width="${band}"/>
  <path d="${squirclePath(c, bandHalf, bandRx)}" fill="none" stroke="${GOLD_BRIGHT}" stroke-width="${SIZE * 0.005}" opacity="0.65"/>
  <path d="${squirclePath(c, inner + SIZE * 0.004, innerRx)}" fill="none" stroke="${GOLD_DEEP}" stroke-width="${SIZE * 0.009}"/>

  <!-- corner flourishes, anchored on the band (not floating) -->
  ${corner(-1, -1)}${corner(1, -1)}${corner(-1, 1)}${corner(1, 1)}

  <!-- gem crests at the cardinal points, seated on the band -->
  ${crest(c, c - gemAt, 0)}
  ${crest(c, c + gemAt, 180)}
  ${crest(c - gemAt, c, -90)}
  ${crest(c + gemAt, c, 90)}
</svg>`;
}

mkdirSync(OUT_DIR, { recursive: true });
const out = resolve(OUT_DIR, 'season-elite-frame.webp');
const buf = await sharp(Buffer.from(buildSvg()))
  .resize(SIZE, SIZE)
  .webp({ quality: 92, alphaQuality: 100, effort: 6 })
  .toBuffer();
writeFileSync(out, buf);

const meta = await sharp(buf).metadata();
console.log(`season-elite-frame.webp — ${meta.width}x${meta.height}, alpha=${meta.hasAlpha}, ${(buf.length / 1024).toFixed(1)} KB`);
console.log(`→ ${out}`);
