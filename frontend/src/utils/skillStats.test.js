import { describe, it, expect } from 'vitest';
import {
  skillStatChips, skillLevelScale, skillEffectBonusPct, skillNextLevelGainPct,
  SKILL_MAX_LEVEL, SKILL_STEP_HERO,
} from './skillStats';

// Жалоба владельца: «улучшил навык до 3, а там нет процентов — ничего не
// поменялось». Речь про навыки контроля (Widow's Web: замедление, без урона):
// на карточке были только «1 ход» и «КД 3», и апгрейд не менял ни одного числа.
const webSkill = (level) => ({
  slot: 1, name: "Widow's Web", desc: 'Binds an enemy with sticky web, reducing SPD for 1 turn.',
  durationTurns: 1, cooldown: 3, level,
});

const dmgSkill = (level) => ({
  slot: 3, name: 'Brood Bite', desc: 'Poison + SPD down on two foes.',
  damagePct: 1030, durationTurns: 2, cooldown: 3, level,
});

const chipKeys = (skill) => skillStatChips(skill).map((c) => c.key);
const chip = (skill, key) => skillStatChips(skill).find((c) => c.key === key);

describe('карточка навыка', () => {
  it('у навыка контроля появляется процент, который растёт с уровнем', () => {
    expect(chipKeys(webSkill(0))).toContain('effect');
    expect(chip(webSkill(0), 'effect').value).toBe(0);

    const lv3 = chip(webSkill(3), 'effect').value;
    const lv5 = chip(webSkill(5), 'effect').value;
    expect(lv3).toBeGreaterThan(0);
    expect(lv5).toBeGreaterThan(lv3);
  });

  it('каждый уровень двигает число на карточке', () => {
    const seen = new Set();
    for (let lv = 0; lv <= SKILL_MAX_LEVEL; lv += 1) seen.add(chip(webSkill(lv), 'effect').value);
    expect(seen.size).toBe(SKILL_MAX_LEVEL + 1);
  });

  it('у урона свой чип — лишний «эффект» не дублируется', () => {
    expect(chipKeys(dmgSkill(0))).toContain('dmg');
    expect(chipKeys(dmgSkill(0))).not.toContain('effect');
  });

  it('урон навыка тоже растёт от уровня', () => {
    const base = chip(dmgSkill(0), 'dmg').value;
    const maxed = chip(dmgSkill(5), 'dmg').value;
    expect(maxed).toBeGreaterThan(base * 1.3);
  });

  it('длительность и КД остаются на месте', () => {
    expect(chipKeys(webSkill(2))).toEqual(expect.arrayContaining(['dur', 'cd']));
  });
});

describe('прирост за уровень', () => {
  it('пятый уровень даёт +40%, а не +15% как раньше', () => {
    expect(skillLevelScale({ level: SKILL_MAX_LEVEL })).toBeCloseTo(1 + SKILL_STEP_HERO * SKILL_MAX_LEVEL, 5);
    expect(skillEffectBonusPct({ level: SKILL_MAX_LEVEL })).toBe(40);
  });

  it('кнопка улучшения показывает прирост следующего уровня', () => {
    expect(skillNextLevelGainPct({ level: 0 })).toBe(8);
    expect(skillNextLevelGainPct({ level: 4 })).toBe(8);
    expect(skillNextLevelGainPct({ level: SKILL_MAX_LEVEL })).toBe(0);
  });
});
