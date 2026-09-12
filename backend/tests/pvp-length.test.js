const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');
const {
  PVP_DAMAGE_SCALE, PVP_DAMAGE_RAMP, PVP_RESILIENCE_REF_POWER, PVP_RESILIENCE_MAX, pvpResilienceMult,
} = require('../combat-scale');

// Длина PvP (2026-09-12): стойкость от мощи + разгон урона. Проверяем ручки,
// а не конкретные раунды — замеры живут в комментарии combat-scale.
const fighter = (name) => ({
  name,
  stats: { str: 400, int: 40, sta: 200, agi: 60, acc: 60 },
  maxHp: 20000,
  level: 40,
  skills: [],
});
const firstRoundDamage = (r) => r.log
  .filter((e) => e.round === 1 && e.damage > 0 && e.actionType !== 'status_tick')
  .reduce((s, e) => s + e.damage, 0);
const lastRound = (r) => r.log.reduce((m, e) => Math.max(m, Number(e.round) || 0), 0);

describe('PvP: стойкость по мощи', () => {
  it('на опорной мощи и ниже — без прибавки', () => {
    assert.equal(pvpResilienceMult(PVP_RESILIENCE_REF_POWER), 1);
    assert.equal(pvpResilienceMult(1000), 1);
    assert.equal(pvpResilienceMult(undefined), 1);
  });
  it('растёт с мощью и упирается в потолок', () => {
    const a = pvpResilienceMult(PVP_RESILIENCE_REF_POWER * 2);
    const b = pvpResilienceMult(PVP_RESILIENCE_REF_POWER * 3);
    assert.ok(a > 1 && b > a, `${a} → ${b}`);
    assert.equal(pvpResilienceMult(PVP_RESILIENCE_REF_POWER * 100), PVP_RESILIENCE_MAX);
  });
});

describe('PvP: разгон урона', () => {
  const base = { pvp: true, damageScale: PVP_DAMAGE_SCALE, seed: 'ramp-1' };
  it('первый раунд бьёт долей от полного урона', () => {
    const plain = simulateBattle([fighter('A')], [fighter('B')], null, base);
    const ramped = simulateBattle([fighter('A')], [fighter('B')], null, { ...base, damageRamp: PVP_DAMAGE_RAMP });
    const ratio = firstRoundDamage(ramped) / firstRoundDamage(plain);
    assert.ok(ratio > PVP_DAMAGE_RAMP.start * 0.7 && ratio < PVP_DAMAGE_RAMP.start * 1.4, `доля ${ratio.toFixed(2)}`);
    assert.ok(lastRound(ramped) > lastRound(plain), `${lastRound(plain)} → ${lastRound(ramped)}`);
  });
  it('без опции бой прежний', () => {
    const a = simulateBattle([fighter('A')], [fighter('B')], null, base);
    const b = simulateBattle([fighter('A')], [fighter('B')], null, { ...base, damageRamp: null });
    assert.deepEqual(a.log, b.log);
  });
});
