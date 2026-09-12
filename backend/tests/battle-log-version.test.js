// Версия формата лога боя: сервер ставит logVersion в результат, клиентский
// движок реплея сообщает свою в ba:ready (ENGINE_LOG_VERSION), и хост
// пересоздаёт движок, открытый до деплоя. Версии обязаны идти вместе.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { simulateBattle, BATTLE_LOG_VERSION } = require('../combat-engine');

function fighter(name, side) {
  return {
    name, templateId: `t_${name}`, role: 'attacker', element: 'fire', level: 10,
    stats: { str: 60, int: 20, sta: 40, agi: 20, acc: 20 }, maxHp: 2000, side,
    skills: [],
  };
}

test('результат боя несёт logVersion = BATTLE_LOG_VERSION', () => {
  const res = simulateBattle([fighter('a', 'A')], [fighter('b', 'B')], null, { seed: 'log-version' });
  assert.ok(Number.isInteger(BATTLE_LOG_VERSION) && BATTLE_LOG_VERSION >= 1);
  assert.equal(res.logVersion, BATTLE_LOG_VERSION);
});

test('движок реплея понимает текущую версию лога (ENGINE_LOG_VERSION = BATTLE_LOG_VERSION)', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../frontend/public/arena/engine.js'), 'utf8');
  const m = src.match(/const ENGINE_LOG_VERSION = (\d+);/);
  assert.ok(m, 'в engine.js объявлен ENGINE_LOG_VERSION');
  assert.equal(Number(m[1]), BATTLE_LOG_VERSION,
    'подняли BATTLE_LOG_VERSION — обновите реплей в engine.js и ENGINE_LOG_VERSION вместе с ним');
});
