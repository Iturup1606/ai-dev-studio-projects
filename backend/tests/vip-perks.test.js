const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

/**
 * VIP source-of-truth guards. server.js runs a live HTTP app on require, so we
 * assert against its source text — the same approach the shop-balance tests use.
 */
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

describe('VIP perks', () => {
  it('VIP_LEVELS no longer carries the dead shopDiscount field', () => {
    const block = SERVER.match(/const VIP_LEVELS = \[([\s\S]*?)\];/);
    assert.ok(block, 'VIP_LEVELS must exist');
    assert.ok(!/shopDiscount/.test(block[1]), 'shopDiscount must be gone from VIP_LEVELS');
    assert.ok(/bonusIncome/.test(block[1]) && /bonusCombat/.test(block[1]), 'live perks must remain');
  });

  it('thresholds are unchanged (2000/5000/12000/25000/50000)', () => {
    const block = SERVER.match(/const VIP_LEVELS = \[([\s\S]*?)\];/)[1];
    const needs = [...block.matchAll(/need:\s*(\d+)/g)].map((m) => Number(m[1]));
    assert.deepEqual(needs, [0, 2000, 5000, 12000, 25000, 50000]);
  });

  it('nothing reads getVipTier(...).shopDiscount anywhere', () => {
    assert.ok(!/\.shopDiscount/.test(SERVER), 'no code path may read shopDiscount');
  });

  it('the VIP combat bonus is zeroed in PvP', () => {
    // The multiplier must use a PvP-gated vip value, not the raw one.
    assert.ok(
      /effectiveVip\s*=\s*isPvp\s*\?\s*0\s*:\s*vipBonus/.test(SERVER),
      'applyBuildingCombatBonus must zero the VIP bonus when isPvp'
    );
    assert.ok(
      /const mult = kazarmaBonus \* arenaBonus \* \(1 \+ researchBonus \+ effectiveVip/.test(SERVER),
      'the combat multiplier must use effectiveVip, not vipBonus'
    );
  });

  it('gold→diamond purchase stays disabled (no privilege can revive it)', () => {
    assert.ok(/CRYSTALS_GOLD_DISABLED/.test(SERVER), 'buy-crystals must still 403');
  });
});
