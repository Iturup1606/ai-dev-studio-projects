/**
 * Обезличивание прод-дампов для базовой линии капа DoT (fix/boss-dot-cap).
 * Запускает владелец данных на своей машине. ТОЛЬКО читает входные файлы,
 * пишет новые с суффиксом .anon.json — исходники не трогает.
 *
 *   node scripts/boss-dot-anonymize.js --state=wb.json --users=users-raw.json
 *
 * Вход:
 *   --state  — сырое значение KV-ключа aob:world_boss (JSON-объект
 *              { current, previous, ... }).
 *   --users  — профили участников: {"users": {"<id>": {...}}} (как
 *              backend/game-data.json) или просто {"<id>": {...}}.
 *
 * Выход (рядом с входными):
 *   wb.anon.json      — для boss-dot-baseline.js --state=
 *   users.anon.json   — для boss-dot-baseline.js --users=
 *
 * Что делает:
 *   - заменяет все userId на anon_0001… (ОДНА карта для обоих файлов —
 *     join урона и отрядов сохраняется);
 *   - из профилей оставляет ТОЛЬКО то, что нужно расчёту:
 *     id, battleTeam, activeSquad, heroes[].{uid, templateId, level, stars,
 *     tier, rarity, base, expertise, statLevels};
 *   - ники, имена, почта, кошельки, рефералы, ресурсы, покупки, Telegram —
 *     всё вырезается.
 */
const fs = require('fs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const m = a.match(/^--([^=]+)(?:=(.*))?$/);
  return m ? [m[1], m[2] ?? true] : [a, true];
}));
if (!args.state || !args.users) {
  console.error('Нужны --state=wb.json и --users=users-raw.json');
  process.exit(1);
}

const HERO_FIELDS = ['uid', 'templateId', 'level', 'stars', 'tier', 'rarity', 'base', 'expertise', 'statLevels'];

const world = JSON.parse(fs.readFileSync(String(args.state), 'utf8'));
const usersRaw = JSON.parse(fs.readFileSync(String(args.users), 'utf8'));
const usersMap = usersRaw.users && typeof usersRaw.users === 'object' ? usersRaw.users : usersRaw;

// ── Единая карта id: сначала участники из дампа босса, потом остальные ──
const idMap = new Map();
const anonId = (id) => {
  const key = String(id);
  if (!idMap.has(key)) idMap.set(key, `anon_${String(idMap.size + 1).padStart(4, '0')}`);
  return idMap.get(key);
};

function anonState(state) {
  if (!state || typeof state !== 'object') return state;
  const out = { ...state };
  if (out.damage && typeof out.damage === 'object') {
    out.damage = Object.fromEntries(Object.entries(out.damage).map(([id, d]) => [anonId(id), d]));
  }
  if (out.attacks && typeof out.attacks === 'object') {
    out.attacks = Object.fromEntries(Object.entries(out.attacks).map(([id, a]) => [anonId(id), a]));
  }
  if (Array.isArray(out.ranking)) {
    out.ranking = out.ranking.map((r) => (r && r.userId ? { ...r, userId: anonId(r.userId) } : r));
  }
  return out;
}

const anonWorld = { ...world };
if (world.current) anonWorld.current = anonState(world.current);
if (world.previous) anonWorld.previous = anonState(world.previous);
if (world.championId) anonWorld.championId = anonId(world.championId);

// ── Профили: белый список полей ──
const anonUsers = {};
let heroesKept = 0;
for (const [oldId, u] of Object.entries(usersMap)) {
  if (!u || typeof u !== 'object') continue;
  const id = anonId(oldId);
  const heroes = (Array.isArray(u.heroes) ? u.heroes : []).map((h) => {
    const slim = {};
    for (const f of HERO_FIELDS) if (h[f] !== undefined) slim[f] = h[f];
    heroesKept += 1;
    return slim;
  });
  anonUsers[id] = {
    id,
    battleTeam: Array.isArray(u.battleTeam) ? u.battleTeam : [],
    activeSquad: Array.isArray(u.activeSquad) ? u.activeSquad : [],
    heroes,
  };
}

const stateOut = String(args.state).replace(/\.json$/i, '') + '.anon.json';
const usersOut = String(args.users).replace(/\.json$/i, '') + '.anon.json';
fs.writeFileSync(stateOut, JSON.stringify(anonWorld));
fs.writeFileSync(usersOut, JSON.stringify({ users: anonUsers }));
console.log(`Готово:\n  ${stateOut}\n  ${usersOut}`);
console.log(`id заменено: ${idMap.size}, героев оставлено: ${heroesKept}`);
console.log('Проверка: node scripts/boss-dot-baseline.js --state=' + stateOut + ' --users=' + usersOut);
