import { describe, it, expect } from 'vitest';
import { computeBattleStats, computeHeroDamageStats } from './battleOutcome';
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
