#!/usr/bin/env node
// Аудит боевых эффектов арены: каждый vfx и каждый статус, который может прийти
// в движок, обязан иметь свою ветку отрисовки. Молчаливый провал в default —
// это меч вместо ульты и белое пятно вместо бейджа статуса, и заметить его
// глазами почти невозможно: бой всё равно идёт.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const engine = fs.readFileSync(path.join(root, 'frontend/public/arena/engine.js'), 'utf8');
const heroes = fs.readFileSync(path.join(root, 'frontend/public/arena/heroes.js'), 'utf8');
const fxReg = fs.readFileSync(path.join(root, 'backend/battle-effects.js'), 'utf8');

const problems = [];
const uniq = (re, src, g = 1) => [...new Set([...src.matchAll(re)].map((m) => m[g]))].sort();

// ── 1. vfx способностей → ветка в switch движка ──────────────────────────────
// heal/buff не доходят до switch: у них a.heal / a.shield, их разбирает
// support-ветка releaseHit ещё до выбора vfx. 'melee' и есть default — взмах.
const SUPPORT_VFX = new Set(['heal', 'buff', 'melee']);
const heroVfx = uniq(/vfx:\s*'([a-z0-9_]+)'/g, heroes);
const engineVfx = new Set(uniq(/case '([a-z0-9_]+)':/g, engine));
for (const v of heroVfx) {
  if (SUPPORT_VFX.has(v) || engineVfx.has(v)) continue;
  const users = [...heroes.matchAll(new RegExp(`\\{ id: '([a-z0-9_]+)'[^\\n]*vfx: '${v}'`, 'g'))].map((m) => m[1]);
  problems.push(`vfx '${v}' не имеет ветки в движке — рисуется обычным взмахом (${users.join(', ') || 'способности'})`);
}

// ── 2. статусы с сервера → цвет и значок ─────────────────────────────────────
const serverStatuses = uniq(/'([a-z_]+)'/g,
  (fxReg.match(/OFFENSIVE_STATUSES[\s\S]*?\]\)/) || [''])[0] +
  (fxReg.match(/FRIENDLY_STATUSES[\s\S]*?\]\)/) || [''])[0]);

const mapBlock = (engine.match(/const M = \{([^}]*)\}/) || ['', ''])[1];
const remap = Object.fromEntries([...mapBlock.matchAll(/(\w+):\s*'(\w+)'/g)].map((m) => [m[1], m[2]]));

const colorBlock = (engine.match(/const STATUS_COLOR = \{([\s\S]*?)\n\};/) || ['', ''])[1];
const colored = new Set([...colorBlock.matchAll(/(\w+):/g)].map((m) => m[1]));
const iconStart = engine.indexOf('function drawStatusIcon');
const iconBody = engine.slice(iconStart, engine.indexOf('\n}', iconStart));
const drawn = new Set([...iconBody.matchAll(/type === '(\w+)'/g)].map((m) => m[1]));

for (const s of serverStatuses) {
  const t = remap[s] ?? s;
  if (!colored.has(t)) problems.push(`статус '${s}'${t !== s ? ` (→${t})` : ''}: нет цвета в STATUS_COLOR — бейдж белый`);
  if (!drawn.has(t)) problems.push(`статус '${s}'${t !== s ? ` (→${t})` : ''}: нет ветки в drawStatusIcon — вместо значка кружок`);
}

if (problems.length) {
  console.error(`✗ эффекты боя: ${problems.length} пробел(ов)`);
  for (const p of problems) console.error('  •', p);
  process.exit(1);
}
console.log(`✓ эффекты боя: ${heroVfx.length} vfx и ${serverStatuses.length} статусов — у каждого своя отрисовка`);
