// 1.5.2: rollChestRewards выбирал 2 ресурса через sort(() => Math.random() - 0.5) —
// смещённый shuffle, пары выпадали неравномерно. Заменено на выбор двух
// distinct индексов (каждая из 6 пар равновероятна).
// Харнесс повторяет выбор из server.js (как pickFromRarityPool в gold-altar),
// привязка к коду — контрактным тестом по исходнику.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const RES_KEYS = ['gold', 'wood', 'stone', 'iron'];

// Точная копия выбора из rollChestRewards (server.js).
function pickTwo() {
  const first = Math.floor(Math.random() * RES_KEYS.length);
  let second = Math.floor(Math.random() * (RES_KEYS.length - 1));
  if (second >= first) second += 1;
  return [RES_KEYS[first], RES_KEYS[second]];
}

describe('контракт server.js: rollChestRewards без смещённого shuffle', () => {
  const src = fs.readFileSync(require.resolve('../server.js'), 'utf8');
  const start = src.indexOf('function rollChestRewards');
  const chunk = src.slice(start, start + 3000);

  it('sort(() => Math.random() - 0.5) удалён', () => {
    assert.ok(start >= 0, 'rollChestRewards не найден');
    assert.ok(!chunk.includes('RES_KEYS.sort('), 'остался смещённый shuffle');
  });

  it('выбор — два distinct индекса', () => {
    assert.ok(chunk.includes('if (second >= first) second += 1;'), 'нет выбора distinct индексов');
  });
});

describe('выбор двух ресурсов сундука — поведение', () => {
  it('всегда ровно 2 разных ресурса', () => {
    for (let i = 0; i < 1000; i += 1) {
      const pair = pickTwo();
      assert.equal(pair.length, 2);
      assert.notEqual(pair[0], pair[1], 'ресурсы должны быть разными');
      for (const k of pair) assert.ok(RES_KEYS.includes(k));
    }
  });

  it('все 6 пар выпадают равномерно (±5σ)', () => {
    const RUNS = 60_000;
    const counts = new Map();
    for (let i = 0; i < RUNS; i += 1) {
      const key = pickTwo().sort().join('+');
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    assert.equal(counts.size, 6, 'должны выпадать все 6 пар');
    const expected = RUNS / 6;
    // Биномиальное σ = sqrt(N·p·(1-p)) ≈ 91.3 для N=60000, p=1/6; порог 5σ.
    const tolerance = 5 * Math.sqrt(RUNS * (1 / 6) * (5 / 6));
    for (const [pair, count] of counts) {
      assert.ok(
        Math.abs(count - expected) <= tolerance,
        `пара ${pair}: ${count} вне ±5σ от ${expected}`,
      );
    }
  });
});
