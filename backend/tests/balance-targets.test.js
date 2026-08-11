// BALANCE_TARGETS (backend/economy.js) — справочный ориентир, НЕ влияет на
// экономику: ни один runtime-путь его не читает (это доказывают тесты ниже).
// Актуальный расчёт баланса — economy-balance.js и season-economy-simulator.js.
const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const economy = require('../economy');

const ROOT = path.join(__dirname, '..');

/**
 * BALANCE_TARGETS is reference analytics only — never a game gate. These tests
 * prove it is inert: mutating it changes nothing about income, upgrade cost,
 * skill cost, rewards, shop or the player, because no runtime path reads it.
 */
describe('BALANCE_TARGETS — inert reference, not a gate', () => {
  it('is referenced only in economy.js (never imported anywhere else)', () => {
    const hits = [];
    const walk = (dir) => {
      for (const name of fs.readdirSync(dir)) {
        if (['node_modules', '.git', 'dist'].includes(name)) continue;
        const full = path.join(dir, name);
        // Файл мог исчезнуть между readdirSync и statSync: рядом лежат рабочие
        // json-ы сервера (shop-orders-data.json и т.п.), которые создаются и
        // удаляются на ходу. Обход каталога из-за этого падать не должен.
        let st;
        try {
          st = fs.statSync(full);
        } catch {
          continue;
        }
        if (st.isDirectory()) walk(full);
        else if (/\.(js|jsx|mjs)$/.test(name) && fs.readFileSync(full, 'utf8').includes('BALANCE_TARGETS')) {
          hits.push(path.relative(ROOT, full).split('\\').join('/'));
        }
      }
    };
    walk(ROOT);
    // Only its own definition file may mention it (and this test).
    const offenders = hits.filter((f) => f !== 'economy.js' && f !== 'tests/balance-targets.test.js');
    assert.deepEqual(offenders, [], `BALANCE_TARGETS leaked into: ${offenders.join(', ')}`);
  });

  it('mutating BALANCE_TARGETS does NOT change income or upgrade cost', () => {
    const before = {
      prodL5: economy.resourceProductionPerHour({ gold_mine: { level: 5 } }, 'gold'),
      prodL10: economy.resourceProductionPerHour({ iron_mine: { level: 10 } }, 'iron'),
      upg1: economy.upgradeCost('gold_mine', 1),
      upg10: economy.upgradeCost('gold_mine', 10),
      castleUpg: economy.upgradeCost('kazarma', 5),
      skill: economy.skillUpgradeCost ? economy.skillUpgradeCost(3) : null,
    };

    // Corrupt every number inside BALANCE_TARGETS in place, then restore — the
    // point is to prove the live object being garbage changes no economy output.
    const bt = economy.BALANCE_TARGETS;
    const original = JSON.parse(JSON.stringify(bt));
    for (const day of Object.values(bt)) {
      for (const [k, v] of Object.entries(day)) {
        if (Array.isArray(v)) day[k] = v.map((n) => n * 999);
        else if (typeof v === 'number') day[k] = v * 999;
        else if (typeof v === 'string') day[k] = 'CORRUPTED';
      }
    }

    const after = {
      prodL5: economy.resourceProductionPerHour({ gold_mine: { level: 5 } }, 'gold'),
      prodL10: economy.resourceProductionPerHour({ iron_mine: { level: 10 } }, 'iron'),
      upg1: economy.upgradeCost('gold_mine', 1),
      upg10: economy.upgradeCost('gold_mine', 10),
      castleUpg: economy.upgradeCost('kazarma', 5),
      skill: economy.skillUpgradeCost ? economy.skillUpgradeCost(3) : null,
    };

    // Restore so the shared module object stays intact for other tests.
    for (const [dayKey, day] of Object.entries(original)) Object.assign(bt[dayKey], day);

    assert.deepEqual(after, before, 'economy outputs must be identical after corrupting BALANCE_TARGETS');
  });

  it('the live coefficients (which DO drive economy) are untouched', () => {
    // Guards against confusing BALANCE_TARGETS with the real knobs.
    // 1.9.38: реальный «рычаг» дохода — затухающие полосы роста.
    assert.deepEqual(economy.RESOURCE_GROWTH_BANDS.map((b) => b.rate), [1.45, 1.30, 1.18]);
  });
});

describe('BALANCE_TARGETS — shape of the refreshed reference', () => {
  const bt = require('../economy').BALANCE_TARGETS;

  it('covers day1 / day7 / day14 / day30', () => {
    assert.deepEqual(Object.keys(bt).sort(), ['day1', 'day14', 'day30', 'day7']);
  });

  it('day1 pins the exact L1 base (unchanged by either coefficient)', () => {
    assert.deepEqual(bt.day1.passiveTotalPerHour, [12000, 12000]);
    assert.deepEqual(bt.day1.passiveGoldPerHour, [3000, 3000]);
    assert.deepEqual(bt.day1.passiveIronPerHour, [3000, 3000]);
  });

  it('income is given as ascending [min,max] ranges, rising day7→day14→day30', () => {
    for (const day of ['day7', 'day14', 'day30']) {
      const [lo, hi] = bt[day].passiveTotalPerHour;
      assert.ok(lo < hi, `${day} range must be [min,max]`);
    }
    assert.ok(bt.day7.passiveTotalPerHour[1] < bt.day14.passiveTotalPerHour[1]);
    assert.ok(bt.day14.passiveTotalPerHour[1] < bt.day30.passiveTotalPerHour[1]);
  });

  it('диапазоны идут по живой кривой (середина уровня попадает внутрь)', () => {
    const inc = (L) => 12000 * economy.resourceGrowthMultiplier(L);
    // day30 anchored around L12–14 → its midpoint income must sit in-range.
    const mid = inc(13);
    const [lo, hi] = bt.day30.passiveTotalPerHour;
    assert.ok(mid >= lo && mid <= hi, `L13 income ${Math.round(mid)} should fall in day30 range [${lo},${hi}]`);
  });

  it('gold≈25% and iron≈25% of the total band (1.5.8: equal shares)', () => {
    for (const day of ['day7', 'day14', 'day30']) {
      const t = bt[day].passiveTotalPerHour;
      const g = bt[day].passiveGoldPerHour;
      const ir = bt[day].passiveIronPerHour;
      assert.ok(Math.abs(g[1] / t[1] - 0.25) < 0.03, `${day} gold share ~25%`);
      assert.ok(Math.abs(ir[1] / t[1] - 0.25) < 0.03, `${day} iron share ~25%`);
    }
  });
});
