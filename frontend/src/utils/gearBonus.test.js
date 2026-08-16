import { describe, it, expect } from 'vitest';
import {
  rollBonusForWearer,
  gearCombatBonusForHero,
  combatBonusToStatDelta,
  forgeStatMultiplier,
  applyForgeToBonus,
} from './gearBonus';

// База носителя — боевые значения героя БЕЗ шмота (как heroCombatBase на бэке).
const WEARER = { hp: 5000, atk: 1000, def: 200, spd: 100, int: 300, crit: 0 };

// Независимая копия серверной формулы (backend/gear-forging.js), НЕ импортированная
// из клиентского модуля — сверяем два независимых расчёта одних и тех же чисел,
// а не то, что клиент согласен сам с собой. MAX_FORGE_LEVEL=10, +4% за уровень.
function serverForgeMultiplier(forgeLevel) {
  const lvl = Math.max(0, Math.min(10, Math.floor(forgeLevel || 0)));
  return 1 + lvl * 0.04;
}
function serverApplyForgeToBonus(bonus, forgeLevel) {
  const mult = serverForgeMultiplier(forgeLevel);
  if (!bonus || mult === 1) return bonus;
  const out = {};
  for (const [key, value] of Object.entries(bonus)) {
    out[key] = typeof value === 'number' ? Math.round(value * mult) : value;
  }
  return out;
}

describe('rollBonusForWearer — процентные роллы v3', () => {
  it('процент считается от статов носителя, минимум +1', () => {
    const roll = {
      v: 3,
      bonus: {},
      props: [
        { key: 'atk', value: 20, isPercent: true },   // +200
        { key: 'hp', value: 10, isPercent: true },    // +500
        { key: 'spd', value: 0.4, isPercent: true },  // 0.4 → минимум +1
      ],
    };
    const b = rollBonusForWearer(roll, WEARER);
    expect(b.atk).toBe(200);
    expect(b.hp).toBe(500);
    expect(b.spd).toBe(1);
  });

  it('пустой wearer даёт нули по процентным свойствам (как на бэке)', () => {
    const roll = { props: [{ key: 'atk', value: 50, isPercent: true }] };
    expect(rollBonusForWearer(roll, {}).atk).toBe(0);
  });

  it('неизвестные ключи props игнорируются', () => {
    const roll = { props: [{ key: 'goldFind', value: 25, isPercent: true }] };
    expect(rollBonusForWearer(roll, WEARER)).toEqual({ hp: 0, atk: 0, def: 0, spd: 0, crit: 0, int: 0 });
  });
});

describe('rollBonusForWearer — легаси-роллы без props', () => {
  it('плоский bonus в боевых ключах читается как раньше', () => {
    const roll = { bonus: { atk: 5, hp: 70 } };
    const b = rollBonusForWearer(roll, WEARER);
    expect(b.atk).toBe(5);
    expect(b.hp).toBe(70);
  });

  it('легаси-bonus str/sta маппится в боевые ключи (legacyToCombatMid)', () => {
    const roll = { bonus: { str: 10, sta: 4, acc: 8 } };
    const b = rollBonusForWearer(roll, WEARER);
    expect(b.atk).toBe(10);
    expect(b.hp).toBe(Math.round(4 * 35));
    expect(b.def).toBe(Math.round(4 * 0.35 + 8 * 0.25));
  });
});

describe('gearCombatBonusForHero — сумма по надетым предметам', () => {
  const resolve = (v) => v;
  it('суммирует предметы всех слотов от ОДНОЙ базы носителя', () => {
    const hero = { gear: { weapon: 'eq_1', ring: 'eq_2', helm: null } };
    const rolls = {
      eq_1: { props: [{ key: 'atk', value: 10, isPercent: true }] }, // +100
      eq_2: { props: [{ key: 'atk', value: 5, isPercent: true }] },  // +50
    };
    const total = gearCombatBonusForHero(hero, rolls, resolve, WEARER);
    expect(total.atk).toBe(150);
  });

  it('пропускает пустые слоты и роллы, которых нет в рюкзаке', () => {
    const hero = { gear: { weapon: 'eq_1', helm: 'eq_missing' } };
    const rolls = { eq_1: { props: [{ key: 'def', value: 10, isPercent: true }] } };
    const total = gearCombatBonusForHero(hero, rolls, resolve, WEARER);
    expect(total.def).toBe(20); // 10% от 200
  });

  it('без forgeLevels — бонус как раньше, без множителя (обратная совместимость)', () => {
    const hero = { gear: { weapon: 'eq_1' } };
    const rolls = { eq_1: { props: [{ key: 'atk', value: 10, isPercent: true }] } }; // +100
    const total = gearCombatBonusForHero(hero, rolls, resolve, WEARER);
    expect(total.atk).toBe(100);
  });

  it('форджд-множитель применяется К ПРЕДМЕТУ до суммирования по ключу gear[slot] (не recipeId)', () => {
    // Значение слота ('eq_1') — тот же raw id, что сервер кладёт в user.forgeLevels[id]
    // (server.js getHeroGearItems: id = hero.gear[slot], тот же id идёт и в recipeOf).
    const hero = { gear: { weapon: 'eq_1' } };
    const rolls = { eq_1: { props: [{ key: 'atk', value: 10, isPercent: true }] } }; // rawBonus.atk = 100
    const forgeLevels = { eq_1: 5 }; // +20% (5 × 4%)
    const total = gearCombatBonusForHero(hero, rolls, resolve, WEARER, forgeLevels);
    expect(total.atk).toBe(Math.round(100 * 1.2)); // 120
  });

  it('форджд-уровень другого предмета не просачивается на этот (ключ строго по слоту)', () => {
    const hero = { gear: { weapon: 'eq_1', ring: 'eq_2' } };
    const rolls = {
      eq_1: { props: [{ key: 'atk', value: 10, isPercent: true }] }, // +100
      eq_2: { props: [{ key: 'atk', value: 10, isPercent: true }] }, // +100
    };
    const total = gearCombatBonusForHero(hero, rolls, resolve, WEARER, { eq_1: 10 }); // только eq_1 закован
    // eq_1: 100 × 1.4 (10 × 4%) = 140; eq_2: 100 × 1 = 100 → 240
    expect(total.atk).toBe(240);
  });
});

describe('forgeStatMultiplier / applyForgeToBonus — зеркало backend/gear-forging.js', () => {
  it('+4% за уровень, потолок на MAX_FORGE_LEVEL=10', () => {
    expect(forgeStatMultiplier(0)).toBe(1);
    expect(forgeStatMultiplier(3)).toBeCloseTo(1.12, 10);
    expect(forgeStatMultiplier(10)).toBeCloseTo(1.4, 10);
    expect(forgeStatMultiplier(999)).toBeCloseTo(1.4, 10); // клампится на MAX_FORGE_LEVEL
  });

  it('масштабирует только числовые поля бонуса', () => {
    const scaled = applyForgeToBonus({ atk: 100, hp: 250, label: 'legendary' }, 5);
    expect(scaled.atk).toBe(120); // 100 × 1.2
    expect(scaled.hp).toBe(300);  // 250 × 1.2
    expect(scaled.label).toBe('legendary');
  });

  it('уровень 0 — бонус не трогается вообще (тот же объект)', () => {
    const bonus = { atk: 100 };
    expect(applyForgeToBonus(bonus, 0)).toBe(bonus);
  });
});

describe('Сверка клиент/сервер: одна и та же формула на разных уровнях форджа', () => {
  // Сырой бонус предмета ДО форджа — то, что вернул бы gearBonusForWearer/
  // rollBonusForWearer на бэке и на клиенте (для процентного ролла atk=20%
  // от WEARER.atk=1000 → 200).
  const roll = { props: [{ key: 'atk', value: 20, isPercent: true }, { key: 'hp', value: 10, isPercent: true }] };
  const rawBonus = rollBonusForWearer(roll, WEARER); // { atk: 200, hp: 500, ... }

  it.each([0, 1, 3, 5, 7, 10])('уровень форджа %i — клиент и «сервер» дают одинаковое число', (level) => {
    const clientBonus = applyForgeToBonus(rawBonus, level);
    const serverBonus = serverApplyForgeToBonus(rawBonus, level);
    expect(clientBonus).toEqual(serverBonus);
  });

  it('гейтовый прогон через gearCombatBonusForHero совпадает с прямым applyForgeToBonus для одного предмета', () => {
    const hero = { gear: { weapon: 'eq_1' } };
    const rolls = { eq_1: roll };
    for (const level of [0, 4, 10]) {
      const total = gearCombatBonusForHero(hero, rolls, (v) => v, WEARER, { eq_1: level });
      const expected = applyForgeToBonus(rawBonus, level);
      expect(total.atk).toBe(expected.atk);
      expect(total.hp).toBe(expected.hp);
    }
  });
});

describe('combatBonusToStatDelta — зеркало combatBonusToFighterMods', () => {
  it('боевой бонус → дельта статов карточки', () => {
    // 2.0.11 (решение владельца «проценты — только на свой стат, без формул»):
    // раньше защита растекалась в стойкость и точность, здоровье добавляло ещё
    // и стойкость, крит шёл в точность с коэффициентом 2.5 — из-за этого две
    // строки одной вещи с равным процентом весили по-разному.
    const d = combatBonusToStatDelta({ atk: 100, int: 30, hp: 700, def: 50, spd: 12, crit: 4 });
    expect(d).toEqual({
      str: 100,
      int: 30,
      sta: 50,
      agi: 12,
      acc: 4,
      hp: 700,
    });
  });

  it('пустой бонус — нулевая дельта', () => {
    expect(combatBonusToStatDelta({})).toEqual({ str: 0, int: 0, sta: 0, agi: 0, acc: 0, hp: 0 });
  });
});
