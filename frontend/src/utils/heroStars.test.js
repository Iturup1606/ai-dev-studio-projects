import { describe, expect, it } from 'vitest';

import { heroStarCount, heroStarsText } from './heroStars';

// Жалоба владельца: «в истории боёв у меня 3 звезды, а отображается 4».
// Причина — два правила показа: карточка героя считала stars−1, а история
// PvP, состав отряда и альянс печатали stars как есть.
describe('heroStarCount', () => {
  it('свежий герой (stars = 1) — ноль заработанных звёзд', () => {
    expect(heroStarCount(1)).toBe(0);
    expect(heroStarCount(undefined)).toBe(0);
    expect(heroStarCount(null)).toBe(0);
  });

  it('stars = 4 значит ЧЕТЫРЕ звезды в данных и ТРИ на экране', () => {
    expect(heroStarCount(4)).toBe(3);
    expect(heroStarsText(4)).toBe('★★★');
  });

  it('не уходит в минус и не превышает потолок строки', () => {
    expect(heroStarCount(0)).toBe(0);
    expect(heroStarsText(20)).toBe('★★★★★');
  });
});
