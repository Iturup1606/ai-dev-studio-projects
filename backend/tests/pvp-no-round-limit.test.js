const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle, ELIMINATION_MAX_ROUNDS } = require('../combat-engine');
const { PVP_DAMAGE_SCALE } = require('../combat-scale');

// Решение владельца: у PvP нет предела раундов — бой идёт до гибели стороны,
// итога «по доле HP» нет. Два толстых танка без навыков — худший случай:
// раньше такой бой обрывался на 44-м раунде, теперь его добивает sudden death.
const tank = (name) => ({
  name,
  stats: { str: 5, int: 5, sta: 80, agi: 5, acc: 5 },
  maxHp: 8000,
  level: 40,
  skills: [],
  damageScale: PVP_DAMAGE_SCALE,
});

describe('PvP без предела раундов', () => {
  it('бой идёт дальше прежних 44 раундов и кончается добиванием', () => {
    for (const seed of ['nolimit-1', 'nolimit-2', 'nolimit-3']) {
      const r = simulateBattle([tank('A')], [tank('B')], null, { seed, pvp: true });
      const last = r.log.reduce((m, e) => Math.max(m, Number(e.round) || 0), 0);
      assert.ok(last > ELIMINATION_MAX_ROUNDS, `${seed}: бой кончился на ${last}, ждали дольше ${ELIMINATION_MAX_ROUNDS}`);
      const alive = (side) => side.filter((u) => (u.hpLeft || 0) > 0).length;
      assert.equal(Math.min(alive(r.teamAResult), alive(r.teamBResult)), 0, `${seed}: обе стороны живы на раунде ${last}`);
    }
  });

  it('PvE без явного предела по-прежнему держит страховку 44', () => {
    const r = simulateBattle([tank('A')], [tank('B')], null, { seed: 'pve-cap' });
    const last = r.log.reduce((m, e) => Math.max(m, Number(e.round) || 0), 0);
    assert.ok(last <= ELIMINATION_MAX_ROUNDS);
  });
});
