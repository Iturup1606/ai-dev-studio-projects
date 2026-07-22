import { describe, it, expect } from 'vitest';
import { userRevision } from './userRevision';

function baseUser() {
  return {
    id: 'guest_1',
    resources: { gold: 12002, wood: 6001, crystals: 50 },
    heroes: [{ uid: 'h1', level: 5 }],
    buildings: { sawmill: { level: 2 } },
    season: { msRemaining: 634413341 },
    gameSeason: { msRemaining: 634413341 },
    seasonPass: { msRemaining: 634413341 },
    msUntilNextArenaEnergy: 42000,
    updatedAt: 1784735186658,
    power: 1234.56,
  };
}

describe('userRevision — дедуп поллинга', () => {
  it('таймерный шум не меняет ревизию', () => {
    const a = baseUser();
    const b = baseUser();
    // Эмпирический шум из пары реальных поллов (см. комментарий в userRevision.js).
    b.updatedAt = 1784735189985;
    b.season.msRemaining = 634410010;
    b.gameSeason.msRemaining = 634410010;
    b.seasonPass.msRemaining = 634410010;
    b.msUntilNextArenaEnergy = 39000;
    expect(userRevision(a)).toBe(userRevision(b));
  });

  it('дробный дрейф чисел (<1) не меняет ревизию', () => {
    const a = baseUser();
    const b = baseUser();
    b.power = 1234.99;
    expect(userRevision(a)).toBe(userRevision(b));
  });

  it('реальные изменения меняют ревизию', () => {
    const a = baseUser();
    // +1 золота от пассивки — честное обновление счётчика.
    expect(userRevision({ ...baseUser(), resources: { ...baseUser().resources, gold: 12003 } }))
      .not.toBe(userRevision(a));
    // Новый герой.
    expect(userRevision({ ...baseUser(), heroes: [...baseUser().heroes, { uid: 'h2', level: 1 }] }))
      .not.toBe(userRevision(a));
    // Уровень здания (стройка завершилась).
    expect(userRevision({ ...baseUser(), buildings: { sawmill: { level: 3 } } }))
      .not.toBe(userRevision(a));
  });

  it('крайние случаи: null/undefined/пустой объект', () => {
    expect(userRevision(null)).toBe('');
    expect(userRevision(undefined)).toBe('');
    expect(userRevision({})).toBe('{}');
  });
});
