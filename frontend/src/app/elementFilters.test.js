// Фильтры героев: три ряда и отбор по стихии (1.9.44).
//
// Владелец: «фильтры все в одном ряду, поэтому неудобно — по редкости
// отдельно, по танкам/ассасинам отдельно и три стихии отдельно». Раньше 17
// кнопок стояли одной лентой и до нужной надо было листать половину ряда.
import { describe, it, expect } from 'vitest';
import { CODEX_FILTERS, CODEX_FILTER_GROUPS, heroMatchesCodexFilter } from './gameUiShared';
import { HEROES_CATALOG } from '../data/heroesCatalog';

describe('ряды фильтров', () => {
  it('ровно три ряда: редкость, класс, стихия', () => {
    expect(CODEX_FILTER_GROUPS.map((g) => g.group)).toEqual(['rarity', 'class', 'element']);
  });

  it('каждый фильтр приписан к ряду — иначе кнопка нигде не покажется', () => {
    const orphans = CODEX_FILTERS.filter((f) => !f.group);
    expect(orphans.map((f) => f.key)).toEqual([]);
  });

  it('в каждом ряду есть кнопки', () => {
    for (const { group } of CODEX_FILTER_GROUPS) {
      expect(CODEX_FILTERS.filter((f) => f.group === group).length).toBeGreaterThan(0);
    }
  });

  it('ряд стихий — ровно три кнопки', () => {
    const els = CODEX_FILTERS.filter((f) => f.group === 'element');
    expect(els.map((f) => f.key)).toEqual(['element:fire', 'element:ice', 'element:lightning']);
    // У каждой есть element — по нему рисуется значок в кнопке.
    expect(els.every((f) => f.element)).toBe(true);
  });
});

describe('отбор по стихии', () => {
  const hero = (elementKey, extra = {}) => ({ elementKey, rarity: 'common', class: 'танк', ...extra });

  it('оставляет только свою стихию', () => {
    expect(heroMatchesCodexFilter(hero('ice'), 'element:ice')).toBe(true);
    expect(heroMatchesCodexFilter(hero('fire'), 'element:ice')).toBe(false);
  });

  it('стихия берётся из elementKey, а не из лорной подписи', () => {
    // На карточке у героя может стоять «Кровь» или «Смерть» — на бой это не
    // влияет, механическая стихия отдельная.
    const h = hero('lightning', { element: '🩸', elementLabel: 'Ironblood' });
    expect(heroMatchesCodexFilter(h, 'element:lightning')).toBe(true);
    expect(heroMatchesCodexFilter(h, 'element:fire')).toBe(false);
  });

  it('прежние фильтры не сломаны', () => {
    expect(heroMatchesCodexFilter(hero('fire'), 'all')).toBe(true);
    expect(heroMatchesCodexFilter(hero('fire'), 'common')).toBe(true);
    expect(heroMatchesCodexFilter(hero('fire'), 'legendary')).toBe(false);
    expect(heroMatchesCodexFilter(hero('fire'), 'class:танк')).toBe(true);
    expect(heroMatchesCodexFilter(hero('fire'), 'class:маг')).toBe(false);
  });

  it('каждый герой каталога попадает ровно в один ряд стихий', () => {
    for (const h of HEROES_CATALOG) {
      const hits = ['element:fire', 'element:ice', 'element:lightning']
        .filter((f) => heroMatchesCodexFilter(h, f));
      expect(hits.length, `${h.name}: стихия ${h.elementKey}`).toBe(1);
    }
  });

  it('три фильтра вместе покрывают весь каталог', () => {
    const total = ['element:fire', 'element:ice', 'element:lightning']
      .reduce((s, f) => s + HEROES_CATALOG.filter((h) => heroMatchesCodexFilter(h, f)).length, 0);
    expect(total).toBe(HEROES_CATALOG.length);
  });
});
