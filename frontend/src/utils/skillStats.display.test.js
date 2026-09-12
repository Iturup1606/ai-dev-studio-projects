import { describe, it, expect } from 'vitest';
import { skillCombatStats, skillCooldownAtLevel, skillStatChips, effectiveSkillDamage } from './skillStats';

// Карточка навыка обязана показывать то, что считает бой (аудит отображения
// 216 навыков): перезарядку с перками уровня, урон с множителем редкости и
// длительность только у навыков, у которых есть что-то «на N ходов».
const strike = (over = {}) => ({ slot: 1, name: 'Test Strike', damagePct: 200, healPct: 0, cooldown: 5, durationTurns: 2, behavior: { bleed: true }, ...over });

describe('карточка навыка = бой', () => {
  it('перезарядка короче на ход с 3 уровня и ещё на ход с 7-го, не меньше двух', () => {
    expect(skillCooldownAtLevel(strike({ level: 1 }))).toBe(5);
    expect(skillCooldownAtLevel(strike({ level: 3 }))).toBe(4);
    expect(skillCooldownAtLevel(strike({ level: 7 }))).toBe(3);
    expect(skillCooldownAtLevel(strike({ level: 10, cooldown: 3 }))).toBe(2);
    const cd = skillStatChips(strike({ level: 7 })).find((c) => c.key === 'cd');
    expect(cd.value).toBe(3);
  });

  it('урон на карточке включает множитель редкости, присланный сервером', () => {
    const base = skillCombatStats(strike({ level: 1 })).damagePct;
    const mythic = skillCombatStats(strike({ level: 1, rarityMult: 1.4 })).damagePct;
    expect(mythic).toBe(Math.round(base * 1.4));
    expect(effectiveSkillDamage(strike({ level: 1, rarityMult: 1.4 }), { atk: 1000 }))
      .toBe(Math.round(effectiveSkillDamage(strike({ level: 1 }), { atk: 1000 }) * 1.4));
  });

  it('чип «N ходов» — только у навыка с длительным эффектом', () => {
    const timed = skillStatChips(strike({ level: 1 }));
    expect(timed.some((c) => c.key === 'dur')).toBe(true);
    const cleanseOnly = skillStatChips(strike({ level: 1, damagePct: 0, behavior: { cleanse: true } }));
    expect(cleanseOnly.some((c) => c.key === 'dur')).toBe(false);
    const plainHit = skillStatChips(strike({ level: 1, behavior: {} }));
    expect(plainHit.some((c) => c.key === 'dur')).toBe(false);
  });
});
