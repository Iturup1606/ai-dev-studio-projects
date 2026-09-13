const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle, ELIMINATION_MAX_ROUNDS, PVP_MAX_ROUNDS } = require('../combat-engine');
const { PVP_DAMAGE_SCALE } = require('../combat-scale');

// Решение владельца 2026-09-13: «ничьи не должно быть, бьётся до 50 раундов».
// Два толстых танка без навыков — худший случай для длины боя.
const tank = (name) => ({
  name,
  stats: { str: 5, int: 5, sta: 80, agi: 5, acc: 5 },
  maxHp: 8000,
  level: 40,
  skills: [],
  damageScale: PVP_DAMAGE_SCALE,
});
const lastRound = (r) => r.log.reduce((m, e) => Math.max(m, Number(e.round) || 0), 0);
const alive = (side) => side.filter((u) => (u.hpLeft || 0) > 0).length;

describe('PvP: до 50 раундов и без ничьих', () => {
  it('бой не длиннее 50 раундов и всегда кончается победой одной стороны', () => {
    assert.equal(PVP_MAX_ROUNDS, 50);
    for (const seed of ['cap50-1', 'cap50-2', 'cap50-3', 'cap50-4']) {
      const r = simulateBattle([tank('A')], [tank('B')], null, { seed, pvp: true });
      assert.ok(lastRound(r) <= PVP_MAX_ROUNDS, `${seed}: бой шёл ${lastRound(r)} раундов`);
      assert.ok(r.winner === 'A' || r.winner === 'B', `${seed}: итог ${r.winner}`);
    }
  });

  it('одновременная гибель обеих сторон в PvP — не ничья; в PvE — как было', () => {
    // По 1 HP и смертельному ожогу: тик в начале первого раунда убивает обоих.
    const dying = (name) => ({ ...tank(name), hp: 1, statuses: [{ type: 'burn', expiresRound: 99, power: 2.5 }] });
    for (const seed of ['both-dead-1', 'both-dead-2', 'both-dead-3']) {
      const pvp = simulateBattle([dying('A')], [dying('B')], null, { seed, pvp: true, useCurrentHp: true });
      assert.equal(alive(pvp.teamAResult) + alive(pvp.teamBResult), 0, 'обе стороны пали');
      assert.ok(pvp.winner === 'A' || pvp.winner === 'B', `${seed}: PvP-итог ${pvp.winner}`);
      const pve = simulateBattle([dying('A')], [dying('B')], null, { seed, useCurrentHp: true });
      assert.equal(pve.winner, 'draw');
    }
  });

  it('PvE без явного предела по-прежнему держит страховку 44', () => {
    const r = simulateBattle([tank('A')], [tank('B')], null, { seed: 'pve-cap' });
    assert.ok(lastRound(r) <= ELIMINATION_MAX_ROUNDS);
  });
});
