// Эталонные бои (golden master) — страховка для разбиения combat-engine.js на
// модули (аудит боя, P2). Восемь фиксированных боёв на СИНТЕТИЧЕСКИХ бойцах
// (не из heroes-config: правка баланса героев не должна трогать эталон — он
// сторожит код движка) с фиксированным seed; хэш лога сверяется со снимком
// tests/fixtures/combat-golden.json.
//
// Упал тест — поведение боя изменилось. Если так и задумано (правка баланса или
// механики движка), обновите снимок и приложите причину к коммиту:
//   UPDATE_GOLDEN=1 node --test tests/combat-golden.test.js
// При рефакторинге без смены механики снимок обновлять НЕЛЬЗЯ — в этом смысл.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { simulateBattle } = require('../combat-engine');
const { hashBattleLog } = require('../battle-log');

const SNAPSHOT = path.join(__dirname, 'fixtures', 'combat-golden.json');
const PVP = { pvp: true, damageScale: 1 / 4, hpScale: 1 };

function fighter(name, role, element, { str = 300, int = 80, sta = 260, agi = 90, acc = 90, hp = 42000, rarity = 'epic', skills = [], ...extra } = {}) {
  return {
    name, templateId: `golden_${name}`, role, combatRole: role, element, rarity, level: 40,
    stats: { str, int, sta, agi, acc }, maxHp: hp, skills, ...extra,
  };
}
const S = {
  strike: (lv = 4) => ({ slot: 1, name: 'Golden Strike', damagePct: 180, cooldown: 2, durationTurns: 2, level: lv, behavior: { bleed: true } }),
  ward: (lv = 3) => ({ slot: 2, name: 'Golden Ward', damagePct: 0, cooldown: 4, durationTurns: 2, level: lv, behavior: { shield: true, taunt: true, cleanse: true } }),
  storm: (lv = 5) => ({ slot: 3, name: 'Golden Storm', damagePct: 200, cooldown: 4, durationTurns: 1, level: lv, behavior: { aoe: true, stun: true } }),
  frost: (lv = 5) => ({ slot: 3, name: 'Golden Frost', damagePct: 160, cooldown: 4, durationTurns: 2, level: lv, behavior: { aoe: true, freeze: true, slow: true } }),
  bolt: (lv = 4) => ({ slot: 1, name: 'Golden Bolt', damagePct: 210, cooldown: 2, durationTurns: 2, level: lv, behavior: { burn: true, expose: true } }),
  mend: (lv = 4) => ({ slot: 2, name: 'Golden Mend', damagePct: 0, healPct: 30, cooldown: 3, durationTurns: 2, level: lv, behavior: { teamHeal: true, regen: true } }),
  rally: (lv = 3) => ({ slot: 2, name: 'Golden Rally', damagePct: 0, cooldown: 4, durationTurns: 2, level: lv, behavior: { buffAtk: true, cleanse: true, teamBuff: true } }),
  blight: (lv = 5) => ({ slot: 3, name: 'Golden Blight', damagePct: 150, cooldown: 4, durationTurns: 3, level: lv, behavior: { aoe: true, poison: true, curse: true, wither: true } }),
  passive: (id) => ({ slot: 4, name: `Golden ${id}`, passive: true, damagePct: 0, cooldown: 0, level: 3, behavior: { passive: true, passiveId: id, passiveAtk: 0.1, passiveDef: 0.05 } }),
};

const tank = (n, lv) => fighter(n, 'tank', 'earth', { str: 220, sta: 420, hp: 62000, skills: [S.strike(lv), S.ward(lv), S.storm(lv), S.passive('ironshell')] });
const attacker = (n, lv) => fighter(n, 'attacker', 'fire', { str: 380, agi: 120, hp: 38000, skills: [S.strike(lv), S.rally(lv), S.storm(lv), S.passive('berserk')] });
const mage = (n, lv) => fighter(n, 'mage', 'water', { str: 120, int: 400, hp: 34000, skills: [S.bolt(lv), S.rally(lv), S.frost(lv), S.passive('static')] });
const support = (n, lv) => fighter(n, 'support', 'nature', { str: 150, int: 320, hp: 40000, skills: [S.bolt(lv), S.mend(lv), S.blight(lv), S.passive('warcry')] });

const SCENARIOS = {
  'pve-3v3-mixed': () => [[tank('a1'), attacker('a2'), mage('a3')], [tank('b1'), mage('b2'), support('b3')], { seed: 'golden-1' }],
  'pvp-3v3-mixed': () => [[tank('a1'), attacker('a2'), mage('a3')], [tank('b1'), mage('b2'), support('b3')], { seed: 'golden-2', ...PVP }],
  'pvp-healer-vs-dps': () => [[support('a1'), support('a2'), tank('a3')], [attacker('b1'), attacker('b2'), mage('b3')], { seed: 'golden-3', ...PVP }],
  'pvp-cc-heavy': () => [[mage('a1'), mage('a2'), tank('a3')], [mage('b1'), tank('b2'), tank('b3')], { seed: 'golden-4', ...PVP }],
  'pve-1v1': () => [[tank('a1')], [mage('b1')], { seed: 'golden-5' }],
  'pvp-perks-lv9': () => [[attacker('a1', 9), mage('a2', 9), support('a3', 9)], [attacker('b1', 1), mage('b2', 1), support('b3', 1)], { seed: 'golden-6', ...PVP }],
  'pve-boss': () => [
    [attacker('a1'), mage('a2'), support('a3')],
    [fighter('boss', 'tank', 'dark', { str: 520, int: 200, sta: 600, hp: 260000, isBoss: true, unitType: 'monster', skills: [S.strike(6), S.storm(6), S.blight(6)] })],
    { seed: 'golden-7' },
  ],
  'pvp-dot-heavy': () => [[support('a1'), mage('a2'), attacker('a3')], [support('b1'), support('b2'), mage('b3')], { seed: 'golden-8', ...PVP }],
};

function runScenario(name) {
  const [a, b, opts] = SCENARIOS[name]();
  return simulateBattle(a, b, null, opts);
}

const current = {};
for (const name of Object.keys(SCENARIOS)) {
  const first = runScenario(name);
  const again = runScenario(name);
  current[name] = { hash: hashBattleLog(first), winner: first.winner, events: first.log.length };
  test(`эталон ${name}: бой детерминирован (тот же seed — тот же лог)`, () => {
    assert.ok(first.log.length > 0, 'бой что-то сделал');
    assert.equal(hashBattleLog(again), current[name].hash, 'два прогона с одним seed разошлись — в движке случайность мимо seed');
  });
}

test('эталонные бои совпадают со снимком (tests/fixtures/combat-golden.json)', () => {
  if (process.env.UPDATE_GOLDEN === '1' || !fs.existsSync(SNAPSHOT)) {
    fs.mkdirSync(path.dirname(SNAPSHOT), { recursive: true });
    fs.writeFileSync(SNAPSHOT, `${JSON.stringify(current, null, 2)}\n`);
    return;
  }
  const saved = JSON.parse(fs.readFileSync(SNAPSHOT, 'utf8'));
  const diff = Object.keys(current).filter((k) => !saved[k] || saved[k].hash !== current[k].hash)
    .map((k) => `${k}: было ${saved[k] ? `${saved[k].hash} (${saved[k].winner}, ${saved[k].events} соб.)` : '—'} → стало ${current[k].hash} (${current[k].winner}, ${current[k].events} соб.)`);
  assert.deepEqual(diff, [],
    `Поведение боя изменилось:\n  ${diff.join('\n  ')}\nНамеренно (баланс/механика) — UPDATE_GOLDEN=1 node --test tests/combat-golden.test.js; при рефакторинге — ищите, что сломалось.`);
});
