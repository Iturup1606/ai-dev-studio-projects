import { describe, it, expect } from 'vitest';
import {
  skillStatChips, skillCcChips, skillLevelScale, skillEffectBonusPct, skillNextLevelGainPct,
  skillNextLevelHint, skillCombatStats, effectiveSkillDamage,
  SKILL_MAX_LEVEL, SKILL_STEP_HERO, SKILL_DAMAGE_CAP_PCT,
} from './skillStats';

// Жалоба владельца: «улучшил навык до 3, а там нет процентов — ничего не
// поменялось». Речь про навыки контроля (Widow's Web: замедление, без урона):
// на карточке были только «1 ход» и «КД 3», и апгрейд не менял ни одного числа.
// С 1.9.60 у контроля — конкретные числа: сила эффекта или длительность в ходах.
const webSkill = (level) => ({
  slot: 1, name: "Widow's Web", desc: 'Binds an enemy with sticky web, reducing SPD for 1 turn.',
  durationTurns: 1, cooldown: 3, level,
});

const dmgSkill = (level) => ({
  slot: 3, name: 'Brood Bite', desc: 'Poison + SPD down on two foes.',
  damagePct: 1030, durationTurns: 2, cooldown: 3, level,
});

// Чистый бафф без контроля и без урона/хила — общий чип «Эффект +N%».
const buffSkill = (level) => ({
  slot: 2, name: 'Warm Light', desc: 'Blesses the party with warm light.',
  durationTurns: 2, cooldown: 3, level,
});

const stunSkill = (level) => ({
  slot: 2, name: 'Test Stun', desc: 'Hits one enemy.',
  damagePct: 150, durationTurns: 1, cooldown: 2, level, behavior: { stun: true },
});

const silenceSkill = (level) => ({
  slot: 3, name: 'Test Silence', desc: 'Utility.',
  durationTurns: 2, cooldown: 3, level, behavior: { silence: true },
});

const antiHealSkill = (level) => ({
  slot: 3, name: 'Test Hex', desc: 'Utility.',
  durationTurns: 2, cooldown: 3, level, behavior: { antiHeal: true },
});

const chipKeys = (skill) => skillStatChips(skill).map((c) => c.key);
const chip = (skill, key) => skillStatChips(skill).find((c) => c.key === key);

describe('карточка навыка: контроль с числами (1.9.60)', () => {
  it('у замедления виден процент, который растёт с уровнем', () => {
    expect(chipKeys(webSkill(0))).toContain('slow');
    expect(chip(webSkill(0), 'slow').value).toBe(18); // −18% скорости на 0 ур
    expect(chip(webSkill(0), 'slow').labelParams).toEqual({ a: 18, b: 25 });
    expect(chip(webSkill(0), 'slow').labelKey).toBe('skillChip.slowPct');
    expect(chip(webSkill(5), 'slow').value).toBe(25); // ×1.4 на 5 ур
    expect(chip(webSkill(5), 'slow').labelKey).toBe('skillChip.slowPctMax');
  });

  it('каждый уровень двигает число на карточке', () => {
    const seen = new Set();
    for (let lv = 0; lv <= SKILL_MAX_LEVEL; lv += 1) seen.add(chip(webSkill(lv), 'slow').value);
    expect(seen.size).toBe(SKILL_MAX_LEVEL + 1);
  });

  it('общий чип «Эффект» остаётся только навыкам без конкретных чисел', () => {
    expect(chipKeys(webSkill(0))).not.toContain('effect'); // есть чип slow
    expect(chipKeys(buffSkill(0))).toContain('effect');
    expect(chip(buffSkill(3), 'effect').value).toBeGreaterThan(0);
  });

  it('стан показывает длительность в ходах: 1 → 2 на 5 уровне', () => {
    const cur = chip(stunSkill(0), 'stun');
    expect(cur.labelParams).toEqual({ a: 1, b: 2 });
    expect(cur.labelKey).toBe('skillChip.stunTurns');
    const maxed = chip(stunSkill(5), 'stun');
    expect(maxed.labelParams).toEqual({ a: 2, b: 2 });
    expect(maxed.labelKey).toBe('skillChip.stunTurnsMax');
  });

  it('молчание растёт в длительности: 2 → 3 хода', () => {
    expect(chip(silenceSkill(0), 'silence').labelParams).toEqual({ a: 2, b: 3 });
  });

  it('анти-хил растёт в силе: −55% → −77% лечения', () => {
    expect(chip(antiHealSkill(0), 'antiHeal').labelParams).toEqual({ a: 55, b: 77 });
  });

  it('плашка mark/antiHeal не дублируется поверх числового чипа', () => {
    const keys = chipKeys(antiHealSkill(0));
    expect(keys.filter((k) => k === 'antiHeal')).toHaveLength(1);
  });
});

describe('карточка навыка: урон и кламп ×4.5', () => {
  it('зажатый клампом урон показывается честно, с пометкой «макс»', () => {
    // Brood Bite 1030% в бою зажат до 450% (skillDamageMultiplier).
    const c = chip(dmgSkill(0), 'dmg');
    expect(c.value).toBe(450);
    expect(c.labelKey).toBe('skillChip.dmgPctCapped');
    expect(chip(dmgSkill(5), 'dmg').value).toBe(630); // 450% × 1.4
    expect(SKILL_DAMAGE_CAP_PCT).toBe(450);
  });

  it('урон навыка растёт от уровня и после клампа', () => {
    const base = chip(dmgSkill(0), 'dmg').value;
    const maxed = chip(dmgSkill(5), 'dmg').value;
    expect(maxed).toBeGreaterThan(base * 1.3);
  });

  it('незажатый урон — без пометки', () => {
    const plain = { ...dmgSkill(0), damagePct: 200 };
    expect(chip(plain, 'dmg').labelKey).toBe('skillChip.dmgPct');
    expect(chip(plain, 'dmg').value).toBe(200);
  });

  it('эффективный урон: кламп ДО шкалы уровня, как в бою', () => {
    // Атака 1000: 1030% → бой считает ×4.5; на 5 ур ×4.5 × 1.4 = ×6.3.
    expect(effectiveSkillDamage(dmgSkill(0), 1000)).toBe(4500);
    expect(effectiveSkillDamage(dmgSkill(5), 1000)).toBe(6300);
  });

  it('skillCombatStats помечает зажатые навыки', () => {
    expect(skillCombatStats(dmgSkill(0)).damageCapped).toBe(true);
    expect(skillCombatStats({ damagePct: 300, level: 0 }).damageCapped).toBe(false);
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

  it('для навыков с числами подсказка — процент силы', () => {
    expect(skillNextLevelHint(dmgSkill(0))).toEqual({ kind: 'pct', n: 8 });
    expect(skillNextLevelHint(webSkill(0))).toEqual({ kind: 'pct', n: 8 });
  });

  it('для чистого контроля длительности подсказка — ходы, и только когда они растут', () => {
    // Молчание 2 хода: ур.1 → round(2×1.1)=2 (без прироста), ур.3 → 3 хода.
    expect(skillNextLevelHint(silenceSkill(0))).toBeNull();
    expect(skillNextLevelHint(silenceSkill(2))).toEqual({ kind: 'turns', n: 1 });
    expect(skillNextLevelHint(silenceSkill(SKILL_MAX_LEVEL))).toBeNull();
  });
});
