import { describe, it, expect } from 'vitest';
import {
  rollBonusForWearer,
  gearCombatBonusForHero,
  combatBonusToStatDelta,
} from './gearBonus';

// База носителя — боевые значения героя БЕЗ шмота (как heroCombatBase на бэке).
const WEARER = { hp: 5000, atk: 1000, def: 200, spd: 100, int: 300, crit: 0 };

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
});

describe('combatBonusToStatDelta — зеркало combatBonusToFighterMods', () => {
  it('боевой бонус → дельта статов карточки', () => {
    const d = combatBonusToStatDelta({ atk: 100, int: 30, hp: 700, def: 50, spd: 12, crit: 4 });
    expect(d).toEqual({
      str: 100,
      int: 30,
      sta: Math.round(700 / 35) + Math.round(50 * 0.4), // 20 + 20
      agi: 12,
      acc: Math.round(4 * 2.5) + Math.round(50 * 0.5),  // 10 + 25
      hp: 700,
    });
  });

  it('пустой бонус — нулевая дельта', () => {
    expect(combatBonusToStatDelta({})).toEqual({ str: 0, int: 0, sta: 0, agi: 0, acc: 0, hp: 0 });
  });
});
