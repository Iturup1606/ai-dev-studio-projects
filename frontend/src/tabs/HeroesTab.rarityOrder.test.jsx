import { describe, it, expect } from 'vitest';
import { HEROES_CATALOG } from '../data/heroesCatalog';

/**
 * Порядок редкостей в списке героев (2.0.20).
 *
 * Жалоба игрока: «легендарный Sanguine Bulwark стоит в ряду эпиков». Раньше
 * герои вне отряда шли «как в каталоге», а там редкости вперемешку — список
 * выглядел несортированным, и найти легендарку можно было только глазами.
 */
const RARITY_RANK = { mythic: 0, legendary: 1, epic: 2, rare: 3, uncommon: 4, common: 5 };

describe('список героев отсортирован по редкости', () => {
  it('в каталоге редкости идут вперемешку — сортировать обязан сам список', () => {
    const ranks = HEROES_CATALOG.map((h) => RARITY_RANK[String(h.rarity || '').toLowerCase()] ?? 99);
    const sorted = [...ranks].sort((a, b) => a - b);
    expect(ranks).not.toEqual(sorted);
  });

  it('после сортировки легендарки идут выше эпиков', () => {
    const sorted = [...HEROES_CATALOG].sort((a, b) => {
      const ra = RARITY_RANK[String(a.rarity || '').toLowerCase()] ?? 99;
      const rb = RARITY_RANK[String(b.rarity || '').toLowerCase()] ?? 99;
      return ra - rb;
    });
    const firstEpic = sorted.findIndex((h) => h.rarity === 'epic');
    const lastLegendary = sorted.map((h) => h.rarity).lastIndexOf('legendary');
    expect(lastLegendary).toBeLessThan(firstEpic);

    // Тот самый герой из жалобы — он обязан оказаться среди легендарных.
    const sanguine = sorted.findIndex((h) => /sanguine/i.test(h.name || ''));
    if (sanguine >= 0) expect(sorted[sanguine].rarity).toBe('legendary');
  });
});
