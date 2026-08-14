import { describe, it, expect } from 'vitest';
import { computeBattleStats, computeHeroDamageStats, buildLossReasons } from './battleOutcome';
import { battleLogDamageText, battleLogRowClass } from './battleLog';

const teamA = [{ name: 'Hero', combatantId: 'A-hero-0', hpLeft: 50, maxHp: 100 }];
const teamB = [{ name: 'Foe', combatantId: 'B-foe-0', hpLeft: 0, maxHp: 100 }];

function mkResult(log) {
  return { winner: 'A', log, teamAResult: teamA, teamBResult: teamB };
}

describe('battle stats ignore self DoT/regen ticks', () => {
  const log = [
    { round: 1, attacker: 'Hero', attackerId: 'A-hero-0', attackerSide: 'A', target: 'Foe', damage: 100, kind: 'attack' },
    // Self-запись: герой горит — это НЕ его нанесённый урон
    { round: 2, attacker: 'Hero', attackerId: 'A-hero-0', attackerSide: 'A', target: 'Hero', targetId: 'A-hero-0', damage: 12, kind: 'dot', dotType: 'burn' },
    { round: 2, attacker: 'Hero', attackerId: 'A-hero-0', attackerSide: 'A', target: 'Hero', targetId: 'A-hero-0', damage: -8, kind: 'regen' },
    { round: 3, attacker: 'Hero', attackerId: 'A-hero-0', attackerSide: 'A', target: 'Foe', damage: 40, kind: 'crit' },
  ];

  it('computeBattleStats counts only real dealt damage', () => {
    const stats = computeBattleStats(mkResult(log));
    expect(stats.damageDealt).toBe(140);
    expect(stats.crits).toBe(1);
  });

  it('computeHeroDamageStats excludes self dot ticks', () => {
    const rows = computeHeroDamageStats(mkResult(log));
    expect(rows[0].damage).toBe(140);
    expect(rows[0].hits).toBe(2);
  });
});

describe('battle log damage text', () => {
  it('regen shows +N instead of --N', () => {
    expect(battleLogDamageText({ kind: 'regen', damage: -50 })).toBe('+50');
  });

  it('buff entries show dash instead of -0', () => {
    expect(battleLogDamageText({ kind: 'buff', damage: 0 })).toBe('—');
  });

  it('reflect shows reflect arrow', () => {
    expect(battleLogDamageText({ kind: 'reflect', damage: 30 })).toBe('↺ -30');
  });

  it('row classes cover regen/dot', () => {
    expect(battleLogRowClass({ kind: 'regen' })).toBe('battle-log-row--heal');
    expect(battleLogRowClass({ kind: 'dot' })).toBe('battle-log-row--dot');
    expect(battleLogRowClass({ kind: 'reflect' })).toBe('battle-log-row--dot');
  });
});

// 2.0.3: экран поражения объяснял проигрыш одной общей фразой, и игрок уходил
// с ним, не понимая, что чинить. Разбор собирается из УЖЕ имеющегося лога —
// эти проверки стерегут именно ту логику, которая превращает лог в советы.
describe('разбор поражения', () => {
  const t = (key, opts = {}) => `${key}:${JSON.stringify(opts)}`;

  function mkLoss({ log = [], allies, foes, powerA = 1000, powerB = 1000 } = {}) {
    return {
      winner: 'B',
      log,
      powerA,
      powerB,
      teamAResult: allies || [{ name: 'Hero', combatantId: 'A-0', role: 'dps', hpLeft: 0, maxHp: 100 }],
      teamBResult: foes || [{ name: 'Foe', combatantId: 'B-0', hpLeft: 50, maxHp: 100 }],
    };
  }

  it('победа и ничья разбора не получают', () => {
    expect(buildLossReasons({ ...mkLoss(), winner: 'A' }, {}, t)).toEqual([]);
    expect(buildLossReasons({ ...mkLoss(), winner: 'draw' }, {}, t)).toEqual([]);
  });

  it('разрыв в силе считается по боевой оценке из разбора', () => {
    const reasons = buildLossReasons(mkLoss(), { combatReport: { powerA: 1000, powerB: 1500 } }, t);
    const power = reasons.find((r) => r.key === 'power');
    expect(power).toBeTruthy();
    expect(power.body).toContain('"pct":50');
  });

  it('разрыв меньше 8% причиной не считается — это шум, а не диагноз', () => {
    const reasons = buildLossReasons(mkLoss(), { combatReport: { powerA: 1000, powerB: 1050 } }, t);
    expect(reasons.find((r) => r.key === 'power')).toBeFalsy();
  });

  it('гибель лекаря названа лекарем, а не «выбыл»', () => {
    const result = mkLoss({
      allies: [
        { name: 'Medic', combatantId: 'A-0', role: 'healer', hpLeft: 0, maxHp: 100 },
        { name: 'Hero', combatantId: 'A-1', role: 'dps', hpLeft: 0, maxHp: 100 },
      ],
      log: [
        { round: 3, targetSide: 'A', targetId: 'A-0', target: 'Medic', targetHpLeft: 0, damage: 90 },
        { round: 9, targetSide: 'A', targetId: 'A-1', target: 'Hero', targetHpLeft: 0, damage: 90 },
      ],
    });
    const fallen = buildLossReasons(result, {}, t).find((r) => r.key === 'fallen');
    expect(fallen.head).toContain('reasonHealerHead');
    expect(fallen.head).toContain('"round":3');
    // Раундов боя всего 9 — без лечения отряд бился ещё 6.
    expect(fallen.body).toContain('"rounds":6');
  });

  it('гибель в последних раундах причиной не считается — это финал, а не причина', () => {
    const result = mkLoss({
      log: [{ round: 5, targetSide: 'A', targetId: 'A-0', target: 'Hero', targetHpLeft: 0, damage: 90 }],
    });
    expect(buildLossReasons(result, {}, t).find((r) => r.key === 'fallen')).toBeFalsy();
  });

  it('почти победа и «не пробиваем» — разные советы, а не оттенки одного', () => {
    const near = mkLoss({ foes: [{ name: 'Foe', combatantId: 'B-0', hpLeft: 20, maxHp: 100 }] });
    expect(buildLossReasons(near, {}, t).find((r) => r.key === 'near')).toBeTruthy();

    const wall = mkLoss({ foes: [{ name: 'Foe', combatantId: 'B-0', hpLeft: 80, maxHp: 100 }] });
    const wallReasons = buildLossReasons(wall, {}, t);
    expect(wallReasons.find((r) => r.key === 'wall')).toBeTruthy();
    expect(wallReasons.find((r) => r.key === 'near')).toBeFalsy();
  });

  it('причин не больше трёх — экран не должен превращаться в отчёт', () => {
    const result = mkLoss({
      powerA: 1000,
      powerB: 3000,
      foes: [{ name: 'Foe', combatantId: 'B-0', hpLeft: 10, maxHp: 100 }],
      log: [
        { round: 2, targetSide: 'A', targetId: 'A-0', target: 'Hero', targetHpLeft: 0, damage: 90 },
        { round: 12, targetSide: 'B', targetId: 'B-0', target: 'Foe', targetHpLeft: 10, damage: 5 },
      ],
    });
    expect(buildLossReasons(result, {}, t).length).toBeLessThanOrEqual(3);
  });
});
