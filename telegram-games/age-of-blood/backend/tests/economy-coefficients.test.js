const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const economy = require('../economy');

const ECON_SRC = fs.readFileSync(path.join(__dirname, '..', 'economy.js'), 'utf8');

/**
 * Locks the 1.2.0-audit balance decision (sign-off applied in this commit):
 *   RESOURCE_BUILDING_GROWTH          1.5  -> 1.45
 *   PRODUCTION_BUILDING_UPGRADE_GROWTH 1.6 -> 1.65
 * Everything else in that audit was kept. These constants must not drift
 * silently — a change here should be a deliberate, reviewed edit.
 */
describe('economy coefficients — pinned by balance sign-off', () => {
  it('resource production growth is 1.45', () => {
    assert.equal(economy.RESOURCE_BUILDING_GROWTH, 1.45);
  });

  it('production building upgrade growth is 1.65', () => {
    assert.equal(economy.PRODUCTION_BUILDING_UPGRADE_GROWTH, 1.65);
  });

  it('untouched neighbours stay as the audit left them', () => {
    // Iron cap base 5000 (source), castle-invest scaled by ECON_SCALE.
    assert.match(ECON_SRC, /const PRODUCTION_BUILDING_UPGRADE_BASE = 500 \* ECON_SCALE;/);
    assert.equal(economy.ECON_SCALE, 10);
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

  it('upgrade cost grows faster than before (1.65 > 1.6) — late upgrades are not near-free', () => {
    assert.ok(economy.PRODUCTION_BUILDING_UPGRADE_GROWTH > 1.6 && economy.PRODUCTION_BUILDING_UPGRADE_GROWTH < 1.75);
  });

  it('upgradeCost for a production building follows 5000 × 1.65^level', () => {
    // roundNice to 500 — compare on the rounded value.
    const round500 = (x) => Math.round(x / 500) * 500;
    for (const L of [1, 5, 10]) {
      const expected = round500(5000 * Math.pow(1.65, L));
      assert.equal(economy.upgradeCost('gold_mine', L), expected, `L${L} cost`);
    }
  });
});
