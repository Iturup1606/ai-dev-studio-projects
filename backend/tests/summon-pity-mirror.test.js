// Пити алмазного алтаря: клиент и сервер обязаны знать одно число (1.9.40).
//
// Решение владельца: гарантия каждые 30 призывов — «слишком дёшево». Дело не
// только в щедрости: пити поднимает ФАКТИЧЕСКУЮ долю легендарок над заявленной.
// На гарантии в 30 реальная доля была 4.76% против объявленных 2.6% — почти
// вдвое, и статистика в админ-панели расходилась с таблицей шансов. На сотне
// фактическая доля ≈2.8%, то есть таблица снова говорит правду.
//
// Число живёт в двух местах (сервер считает, клиент рисует шкалу), поэтому
// расхождение ловим тестом.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { SUMMON_PITY_MAX, SUMMON_ODDS, rollRarity } = require('../summon-odds');

const CLIENT_SRC = fs.readFileSync(
  path.join(__dirname, '..', '..', 'frontend', 'src', 'app', 'gameUiShared.js'), 'utf8',
);

describe('пити алмазного алтаря', () => {
  it('сервер и клиент знают одно и то же число', () => {
    const m = CLIENT_SRC.match(/export const SUMMON_PITY_MAX = (\d+);/);
    assert.ok(m, 'SUMMON_PITY_MAX не найдена в gameUiShared.js');
    assert.equal(Number(m[1]), SUMMON_PITY_MAX);
  });

  it('гарантия — сотня призывов', () => {
    assert.equal(SUMMON_PITY_MAX, 100);
  });

  it('фактическая доля легендарок сошлась с заявленной', () => {
    // Ради этого пити и поднимали: на 30 фактические 4.76% против 2.6%
    // выглядели как ошибка в таблице шансов.
    const declared = SUMMON_ODDS.find((o) => o.rarity === 'legendary').chance;
    let legendary = 0;
    const PULLS = 200000;
    let pity = 0;
    for (let i = 0; i < PULLS; i += 1) {
      pity += 1;
      const r = pity >= SUMMON_PITY_MAX ? 'legendary' : rollRarity();
      if (r === 'legendary') { legendary += 1; pity = 0; }
    }
    const actual = (legendary / PULLS) * 100;
    assert.ok(
      actual < declared * 1.35,
      `фактическая доля легендарок ${actual.toFixed(2)}% слишком далека от заявленных ${declared}%`,
    );
    assert.ok(actual >= declared, 'пити не может УМЕНЬШАТЬ шанс легендарки');
  });
});
