const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');

// Аудит 2026-09-12: у лечащего навыка блок баффов вызывался дважды за каст —
// щит Starfall Grace ложился два раза (54% действий с баффами), а лог писался
// только из второго вызова и не видел невосприимчивость и крепость (Eternal
// Rewind, World-Tree Ascendant): реплей не показывал их значки.
const unit = (name, over = {}) => ({
  name, level: 40, rarity: 'legendary', role: 'support',
  stats: { str: 200, int: 600, sta: 800, agi: 300, acc: 300 },
  maxHp: 400000, skills: [], ...over,
});
const healSkill = (behavior) => ({
  slot: 1, name: 'Test Grace', damagePct: 0, healPct: 15, cooldown: 2, durationTurns: 2, unlockLevel: 1, level: 5, behavior,
});

function buffEvents(behavior) {
  const healer = unit('HEALER', { skills: [healSkill(behavior)] });
  const ally = unit('ALLY', { role: 'cavalry', hp: 150000 });
  const foe = unit('FOE', { role: 'cavalry', stats: { str: 50, int: 10, sta: 800, agi: 10, acc: 10 } });
  const r = simulateBattle([healer, ally], [foe], null, { seed: 'heal-buffs-once', useCurrentHp: true, maxRounds: 8 });
  return r.log.filter((e) => e.skillName === 'Test Grace' && Array.isArray(e.appliedStatuses));
}

describe('баффы лечащего навыка — один раз за каст и видны в логе', () => {
  it('щит: одна запись баффа на каст', () => {
    const evs = buffEvents({ teamHeal: true, shield: true });
    assert.ok(evs.length > 0, 'бафф лечащего навыка не виден в логе');
    const perRound = {};
    for (const e of evs) perRound[e.round] = (perRound[e.round] || 0) + 1;
    for (const [round, n] of Object.entries(perRound)) assert.equal(n, 1, `раунд ${round}: ${n} записи баффа за каст`);
  });

  it('невосприимчивость у лечащего навыка видна в логе', () => {
    const evs = buffEvents({ teamHeal: true, immune: true });
    assert.ok(evs.some((e) => e.appliedStatuses.some((s) => s.type === 'immune')), 'невосприимчивость не видна в логе');
  });
});
