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
const heroesJs = heroes;
const fxReg = fs.readFileSync(path.join(root, 'backend/battle-effects.js'), 'utf8');

const problems = [];
const uniq = (re, src, g = 1) => [...new Set([...src.matchAll(re)].map((m) => m[g]))].sort();

// ── 1. vfx способностей → ветка в switch движка ──────────────────────────────
// heal/buff в switch не попадают — их перехватывает ветка поддержки, но только
// по признаку mult === 0. Способность с такой vfx и НЕнулевым mult молча уедет
// в default и вместо ауры нарисует взмах, поэтому проверяем сам признак.
// 'melee' и есть default — обычный взмах, так и задумано.
const SUPPORT_VFX = new Set(['heal', 'buff']);
const heroVfx = uniq(/vfx:\s*'([a-z0-9_]+)'/g, heroes);
const engineVfx = new Set(uniq(/case '([a-z0-9_]+)':/g, engine));
for (const v of heroVfx) {
  if (v === 'melee' || SUPPORT_VFX.has(v) || engineVfx.has(v)) continue;
  const users = [...heroes.matchAll(new RegExp(`\\{ id: '([a-z0-9_]+)'[^\\n]*vfx: '${v}'`, 'g'))].map((m) => m[1]);
  problems.push(`vfx '${v}' не имеет ветки в движке — рисуется обычным взмахом (${users.join(', ') || 'способности'})`);
}
for (const line of heroes.split('\n')) {
  const v = (line.match(/vfx: '([a-z0-9_]+)'/) || [])[1];
  if (!v || !SUPPORT_VFX.has(v)) continue;
  if (/mult: 0\b/.test(line)) continue;
  const id = (line.match(/\{ id: '([a-z0-9_]+)'/) || [])[1] || '?';
  problems.push(`${id}: vfx '${v}', но mult не 0 — ветка поддержки не сработает, будет взмах`);
}

// Ветка поддержки обязана быть в ОБОИХ путях: обычный бой разбирает её в
// releaseHit, реплей (наш случай — бой идёт по серверному логу) в spawnAbilityFx.
// Пока её там не было, лекарь в игре рубил союзника мечом.
if (!/function spawnAbilityFx[\s\S]*?a\.mult === 0/.test(engine)) {
  problems.push('spawnAbilityFx без ветки поддержки — в реплее лечение и баффы рисуются взмахом');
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

// ── 3. стихии эффектов с сервера (fxType) → лист движка ─────────────────────
// Сервер сообщает стихию каждого удара, движок долго её игнорировал: приходило
// «молния», а на экране не было ничего похожего.
const NO_SHEET_FX = new Set(['physical', 'ultimate']); // взмах и супернова уже играют
const serverFx = uniq(/groundFx: '([a-z]+)'/g, fxReg);
const fxMap = (engine.match(/const FXTYPE_SHEET = \{[\s\S]*?\n\};/) || [''])[0];
const vfxNames = new Set(uniq(/^\s+([a-z_0-9]+)\s*:\s*\{\s*src: 'assets\/vfx/gm, heroesJs));
for (const el of serverFx) {
  if (NO_SHEET_FX.has(el)) continue;
  const m = fxMap.match(new RegExp(`\\b${el}: \\['([a-z_0-9]+)'`));
  if (!m) problems.push(`стихия '${el}' приходит с сервера, но её нет в FXTYPE_SHEET — эффект не показывается`);
  else if (!vfxNames.has(m[1])) problems.push(`стихия '${el}' ссылается на лист '${m[1]}', которого нет в реестре VFX`);
}

// ── 4. лечение в реплее ─────────────────────────────────────────────────────
// Сервер шлёт лечение отрицательным damage. Math.max(0, …) обнулял его, и
// игрок не видел, сколько восполнилось.
if (!/function applyReplayEvent[\s\S]*?raw < 0/.test(engine)) {
  problems.push('applyReplayEvent не разбирает отрицательный damage — цифра лечения не показывается');
}

// ── 5. виды событий боя (kind) → обработка в реплее ─────────────────────────
// Список снят с настоящих логов simulateBattle, а не из чтения кода: именно так
// нашлось, что heal (29% событий), regen, dot, skip и crit рисовались либо
// ничем, либо обычными красными цифрами.
const REPLAY_KINDS = ['heal', 'power', 'buff', 'regen', 'dot', 'aoe', 'skip', 'attack', 'dodge', 'crit'];
const replayFn = (engine.match(/function applyReplayEvent[\s\S]*?\n\}/) || [''])[0];
const HANDLED_BY_DAMAGE = new Set(['power', 'aoe', 'attack', 'buff']); // обычный урон/бафф-статус
for (const k of REPLAY_KINDS) {
  if (HANDLED_BY_DAMAGE.has(k)) continue;
  const covered = k === 'heal' || k === 'regen'
    ? /raw < 0/.test(replayFn)
    : new RegExp(`kind === '${k}'`).test(replayFn);
  if (!covered) problems.push(`событие kind '${k}' приходит с сервера, но applyReplayEvent его не разбирает`);
}
if (!/dispelledBuffs/.test(replayFn)) {
  problems.push('флаг dispelledBuffs не читается — снятые баффы висят бейджами до конца срока');
}

if (problems.length) {
  console.error(`✗ эффекты боя: ${problems.length} пробел(ов)`);
  for (const p of problems) console.error('  •', p);
  process.exit(1);
}
console.log(`✓ эффекты боя: ${heroVfx.length} vfx и ${serverStatuses.length} статусов — у каждого своя отрисовка`);
