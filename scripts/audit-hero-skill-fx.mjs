#!/usr/bin/env node
/**
 * Сверка «какой навык применил сервер» ↔ «какой эффект показала арена».
 *
 * Бой у нас идёт реплеем: сервер присылает skillName, движок обязан взять
 * ИМЕННО эту способность. Пока он угадывал первую урончащую, Storm Herald
 * вместо «Chain Lightning» (vfx storm — молния) всегда махал глефой
 * («Glaive Discharge», vfx melee) — и так у каждого героя с разными
 * эффектами на разных навыках.
 *
 * Проверяем две вещи:
 *   1) имена навыков сервера совпадают с именами способностей арены;
 *   2) движок выбирает способность по имени, а не по порядку.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'shared/heroes-config.json'), 'utf8'));
// Пять старых героев носят в каталоге не ba_-id (velvet_hellblade → helena …):
// без карты они выпадали из сверки, и она рапортовала «всё совпадает».
const idMap = JSON.parse(fs.readFileSync(path.join(root, 'frontend/src/data/arenaIdMap.json'), 'utf8'));
const heroesSrc = fs.readFileSync(path.join(root, 'frontend/public/arena/heroes.js'), 'utf8');
const engine = fs.readFileSync(path.join(root, 'frontend/public/arena/engine.js'), 'utf8');

// Разбор ростера арены: id героя → [{ name, vfx, ult, mult }]
const arena = new Map();
{
  let cur = null;
  for (const line of heroesSrc.split('\n')) {
    const id = line.match(/^\s{4}id: '([a-z_0-9]+)', name:/);
    if (id) { cur = id[1]; arena.set(cur, []); continue; }
    if (!cur) continue;
    // Имя бывает в одинарных и в ДВОЙНЫХ кавычках («Twin Slash», «Demon's
    // Wrath») и может нести экранированный апостроф («Pharaoh\'s Wrath»).
    const NAME = /name: (?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/;
    const unesc = (m) => (m[1] ?? m[2] ?? '').replace(/\\(['"])/g, '$1');
    // Пассивка живёт отдельным полем, а на сервере это 4-й слот навыков —
    // без неё сверка имён давала 40 ложных расхождений.
    const pas = line.match(/^\s+passive: \{ id: '([a-z_0-9]+)',[^\n]*?/);
    if (pas) {
      const nm = line.match(NAME);
      if (nm) arena.get(cur).push({ id: pas[1], name: unesc(nm), vfx: null, ult: false, mult: 0, passive: true });
      continue;
    }
    const ab = line.match(/\{ id: '([a-z_0-9]+)',/);
    if (ab && /vfx:/.test(line)) {
      const nm = line.match(NAME);
      arena.get(cur).push({
        id: ab[1],
        name: nm ? unesc(nm) : ab[1],
        vfx: (line.match(/vfx: '([a-z_0-9]+)'/) || [])[1] || null,
        ult: /ult: true/.test(line),
        mult: Number((line.match(/mult: ([0-9.]+)/) || [])[1] ?? NaN),
      });
    }
  }
}

const problems = [];
let pairs = 0; let matched = 0; const noVfxVariety = [];

for (const hero of cfg.heroes || []) {
  const arenaId = idMap[hero.heroId] || String(hero.heroId || '').replace(/^ba_/, '');
  const abs = arena.get(arenaId);
  if (!abs || !abs.length) continue;               // герой не из ростера арены
  const byName = new Map(abs.map((a) => [a.name, a]));
  for (const s of hero.skills || []) {
    if (!s.name) continue;
    pairs += 1;
    if (byName.has(s.name)) matched += 1;
    else problems.push(`${hero.heroId}: навык «${s.name}» не найден среди способностей арены (${abs.map((a) => a.name).join(', ')})`);
  }
  // герои, у которых разные навыки дают РАЗНЫЕ эффекты: именно им выбор
  // способности по порядку ломает картину
  const dmgVfx = new Set(abs.filter((a) => !a.ult && a.mult > 0).map((a) => a.vfx));
  if (dmgVfx.size > 1) noVfxVariety.push(`${arenaId} (${[...dmgVfx].join('/')})`);
}

// Движок обязан искать способность по имени события — проверяем ТЕЛО функции,
// а не «где-то дальше по файлу».
const pickFn = (engine.match(/function pickReplayAbility[\s\S]*?\n\}/) || [''])[0];
if (!pickFn) problems.push('функция pickReplayAbility не найдена в движке');
else if (!/skillName/.test(pickFn)) {
  problems.push('pickReplayAbility не смотрит на skillName — эффект берётся по порядку способностей, а не по применённому навыку');
}

if (problems.length) {
  console.error(`✗ эффекты навыков: ${problems.length} расхождени(й)`);
  for (const p of problems.slice(0, 20)) console.error('  •', p);
  if (problems.length > 20) console.error(`  … и ещё ${problems.length - 20}`);
  process.exit(1);
}
console.log(`✓ эффекты навыков: ${matched}/${pairs} имён совпадают, движок выбирает способность по имени`);
console.log(`  героев с РАЗНЫМИ эффектами на разных навыках: ${noVfxVariety.length} — им выбор по порядку ломал картину`);
