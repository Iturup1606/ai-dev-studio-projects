const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');
const { applyStatusToTarget, isSkipControlled } = require('../combat/statuses');

// Пункт 3 плана после аудита навыков: контроль не тратится впустую.
// Замер до правки: 13% станов в PvP ложились на уже оглушённых (и продлевали
// блок), 4% дебаффов в PvP и 21% в PvE вешались на убитых этим же ударом.

function mkFighter(name, extra = {}) {
  return {
    name, role: 'cavalry', level: 40,
    stats: { str: 60, int: 20, sta: 50, agi: 1, acc: 200 },
    maxHp: 3000, skills: [],
    ...extra,
  };
}

const stunSkill = (name) => ({
  slot: 1, icon: '⚡', name, desc: `${name} test skill.`,
  unlockLevel: 1, damagePct: 20, durationTurns: 2, cooldown: 2,
  behavior: { stun: true },
});

const stunEntries = (result) => result.log.filter((e) =>
  e.statusApply === 'stun' || (e.behaviorStatuses || []).includes('stun'));

describe('контроль', () => {
  it('повторный стан по оглушённой цели не продлевает блок', () => {
    const target = { name: 'T', stats: { str: 50, int: 0 }, statuses: [] };
    assert.equal(applyStatusToTarget(target, 'stun', 1, 3, 1), 1);
    assert.equal(isSkipControlled(target), true);
    const skips = target.statuses[0].remainingSkips;
    // Счётчик затухания общий для стана/заморозки/сна (аудит 13.09) — ключ 'skip'.
    const dr = target.ccDr.skip.count;
    assert.equal(applyStatusToTarget(target, 'stun', 2, 3, 1), 0, 'новое наложение отклонено');
    assert.equal(target.statuses[0].remainingSkips, skips, 'срок блока не вырос');
    assert.equal(target.ccDr.skip.count, dr, 'затухание не копится впустую');
  });

  it('после стана цель снова можно оглушить', () => {
    const target = { name: 'T', stats: { str: 50, int: 0 }, statuses: [{ type: 'stun', expiresRound: 2, remainingSkips: 0 }] };
    assert.equal(isSkipControlled(target), false);
    assert.ok(applyStatusToTarget(target, 'stun', 1, 9, 1) > 0);
  });

  it('второй станящий бьёт того, кто ещё ходит', () => {
    const teamA = [mkFighter('Stunner A', { skills: [stunSkill('Bash A')] }), mkFighter('Stunner B', { skills: [stunSkill('Bash B')] })];
    const teamB = [
      mkFighter('Dummy 1', { role: 'tank', maxHp: 200000, stats: { str: 1, int: 1, sta: 50, agi: 1, acc: 1 } }),
      mkFighter('Dummy 2', { role: 'tank', maxHp: 200000, stats: { str: 1, int: 1, sta: 50, agi: 1, acc: 1 } }),
    ];
    const result = simulateBattle(teamA, teamB, null, { seed: 'control-spread', maxRounds: 6 });
    const stunned = new Set(stunEntries(result).map((e) => e.target));
    assert.equal(stunned.size, 2, `оглушены обе цели, а не одна дважды: ${[...stunned].join(', ')}`);
  });

  it('убитый ударом не получает статусов', () => {
    const bleed = {
      slot: 1, icon: '🩸', name: 'Rend', desc: 'Rend test skill.',
      unlockLevel: 1, damagePct: 400, durationTurns: 3, cooldown: 2,
      behavior: { bleed: true, stun: true },
    };
    let dead = 0;
    for (let i = 0; i < 20; i++) {
      const teamA = [mkFighter('Butcher', { stats: { str: 400, int: 20, sta: 50, agi: 1, acc: 300 }, skills: [bleed] })];
      const teamB = [1, 2, 3].map((n) => mkFighter(`Victim ${n}`, { maxHp: 900, stats: { str: 1, int: 1, sta: 10, agi: 1, acc: 1 } }));
      const result = simulateBattle(teamA, teamB, null, { seed: `control-dead-${i}`, maxRounds: 10 });
      for (const e of result.log) {
        if (e.kind === 'heal' || e.kind === 'buff' || !(e.targetHpLeft <= 0)) continue;
        dead += 1;
        assert.equal(e.statusApply || null, null, `статус на убитом: ${e.target} ${e.statusApply}`);
        assert.equal(e.behaviorStatuses, undefined, `behavior-статусы на убитом: ${e.target}`);
      }
    }
    assert.ok(dead > 0, 'в выборке есть добивающие удары');
  });
});
