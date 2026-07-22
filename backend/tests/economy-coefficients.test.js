const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const economy = require('../economy');

const ECON_SRC = fs.readFileSync(path.join(__dirname, '..', 'economy.js'), 'utf8');

/**
 * Locks the 1.2.0-audit balance decision (sign-off applied in this commit):
 *   RESOURCE_BUILDING_GROWTH          1.5  -> 1.45
 * Everything else in that audit was kept. These constants must not drift
 * silently — a change here should be a deliberate, reviewed edit.
 *
 * 1.4.2: пин PRODUCTION_BUILDING_UPGRADE_GROWTH (1.6 -> 1.65) снят вместе с
 * самой кривой — все четыре добывающих здания на карте города и их цены всегда
 * считались через buildings-progression.js, старая ветка была мёртвым кодом.
 */
describe('economy coefficients — pinned by balance sign-off', () => {
  it('resource production growth is 1.45', () => {
    assert.equal(economy.RESOURCE_BUILDING_GROWTH, 1.45);
  });

  it('untouched neighbours stay as the audit left them', () => {
    assert.equal(economy.ECON_SCALE, 10);
  });

  it('dead production-upgrade curve is gone — town map owns production prices', () => {
    assert.equal(economy.PRODUCTION_BUILDING_UPGRADE_GROWTH, undefined);
    assert.equal(economy.PRODUCTION_BUILDING_UPGRADE_BASE, undefined);
    assert.ok(!ECON_SRC.includes('PRODUCTION_BUILDING_UPGRADE'), 'curve must not creep back into economy.js');
    const BP = require('../buildings-progression');
    const price = BP.upgradeCostFor('gold_mine', 2);
    assert.ok(price && Object.values(price).reduce((a, b) => a + b, 0) > 0,
      'production building prices must come from buildings-progression');
  });
});

describe('economy curve — shape stays sane', () => {
  const income = (level) => 1000 * Math.pow(economy.RESOURCE_BUILDING_GROWTH, level - 1);

  it('L1 total passive income is exactly 1000/h', () => {
    assert.equal(income(1), 1000);
  });

  it('income is strictly increasing with building level', () => {
    let prev = 0;
    for (let L = 1; L <= 20; L++) {
      const v = income(L);
      assert.ok(v > prev, `income must rise at L${L}`);
      prev = v;
    }
  });

  it('1.45 sits strictly between the old 1.35 floor and the 1.5 it replaced', () => {
    // Sanity: the chosen growth is the middle-ground the sign-off intended.
    assert.ok(economy.RESOURCE_BUILDING_GROWTH > 1.35 && economy.RESOURCE_BUILDING_GROWTH < 1.5);
  });

  it('legacy off-map buildings keep the 25000 × 2^L curve (kazarma, sokrovischnitsa)', () => {
    // Эти здания НЕ на карте города и качаются через /api/building/upgrade —
    // их кривая жива и остаётся под пином.
    const round500 = (x) => Math.round(x / 500) * 500;
    for (const L of [1, 5, 10]) {
      const expected = round500(25000 * Math.pow(2, L));
      assert.equal(economy.upgradeCost('kazarma', L), expected, `kazarma L${L} cost`);
      assert.equal(economy.upgradeCost('sokrovischnitsa', L), expected, `sokrovischnitsa L${L} cost`);
    }
  });

  it('laboratoriya: кривая 250 × 1.22^L, кумулятив 1→19 = 59 250💎', () => {
    // 1.4.4: рост удешевлён 1.35 → 1.22 (решение владельца). При 1.35 кумулятив
    // 1→19 был 287 800💎 — много лет F2P за одно здание. Новая кривая оставляет
    // лабораторию дорогой, но достижимой (порядок исторического документа ~75k💎).
    const round50 = (x) => Math.round(x / 50) * 50;
    let cumulative = 0;
    for (let L = 1; L <= 19; L++) {
      const expected = round50(250 * Math.pow(1.22, L));
      assert.equal(economy.upgradeCost('laboratoriya', L), expected, `laboratoriya L${L} cost`);
      cumulative += expected;
    }
    assert.equal(cumulative, 59250, 'кумулятив 1→19 зафиксирован');
  });
});
