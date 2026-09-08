// Фильтры героев в кодексе (1.9.44 → ребейз под WIP 04.09).
//
// БЫЛО (1.9.44): три ряда — редкость, класс (русские названия), стихия —
// по заказу владельца «фильтры все в одном ряду, поэтому неудобно».
// СТАЛО (WIP 04.09): ряд стихий убран, классы переведены на боевые роли
// battle-arena (tank/dps/aoe/control/assassin/support/healer, см. ROLE_LABEL).
// Интент тестов прежний: рядами удобно пользоваться, каждый фильтр работает
// и вместе фильтры покрывают каталог.
import { describe, it, expect } from 'vitest';
import { CODEX_FILTERS, CODEX_FILTER_GROUPS, ROLE_LABEL, heroMatchesCodexFilter } from './gameUiShared';
import HEROES_CONFIG from '../../../shared/heroes-config.json';
import { HEROES_CATALOG } from '../data/heroesCatalog';

describe('ряды фильтров', () => {
  it('ровно два ряда: редкость и класс (ряд стихий убран WIP 04.09)', () => {
    expect(CODEX_FILTER_GROUPS.map((g) => g.group)).toEqual(['rarity', 'class']);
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

  it('ряд классов — боевые роли battle-arena, у каждой есть подпись', () => {
    const cls = CODEX_FILTERS.filter((f) => f.group === 'class');
    // 2.1.x: ряд сведён к четырём классам, которые игрок видит на карточке
    // героя. Прежние семь были из словаря battle-arena и не находили никого.
    expect(cls.map((f) => f.key)).toEqual([
      'class:tank', 'class:attacker', 'class:mage', 'class:support',
    ]);
    // Каждая роль имеет русскую метку для тега на карточке.
    for (const f of cls) expect(ROLE_LABEL[f.key.slice(6)], f.key).toBeTruthy();
  });
});

describe('отбор по классу', () => {
  it('класс берётся из массива classes героя', () => {
    const h = { rarity: 'common', classes: ['tank', 'support'] };
    expect(heroMatchesCodexFilter(h, 'class:tank')).toBe(true);
    expect(heroMatchesCodexFilter(h, 'class:support')).toBe(true);
    expect(heroMatchesCodexFilter(h, 'class:dps')).toBe(false);
  });

  it('без classes — отбор по боевой роли героя', () => {
    // Сравнение с hero.class не работало вовсе: там русское слово,
    // а ключ фильтра латинский («танк» ≠ «tank»).
    const tank = { rarity: 'common', class: 'танк', combatRole: 'tank' };
    expect(heroMatchesCodexFilter(tank, 'class:tank')).toBe(true);
    expect(heroMatchesCodexFilter(tank, 'class:attacker')).toBe(false);
    // Кавалерия, ассасин и лучник показываются игроку атакерами.
    for (const role of ['cavalry', 'assassin', 'archer']) {
      const h = { rarity: 'common', class: 'атакер', combatRole: role };
      expect(heroMatchesCodexFilter(h, 'class:attacker'), role).toBe(true);
    }
  });

  it('кнопки ряда классов находят героев каталога', () => {
    // Флаг WIP от 04.09: фильтры сверялись с hero.classes, которого нет ни у
    // одного героя, и каждая кнопка опустошала кодекс. Считаем по живому
    // конфигу: сумма по кнопкам обязана покрыть весь каталог, без пустых.
    const cls = CODEX_FILTERS.filter((f) => f.group === 'class');
    let covered = 0;
    for (const f of cls) {
      const found = HEROES_CONFIG.heroes.filter((h) => heroMatchesCodexFilter(h, f.key));
      expect(found.length, `${f.key} не находит никого`).toBeGreaterThan(0);
      covered += found.length;
    }
    expect(covered).toBe(HEROES_CONFIG.heroes.length);
  });

  it('прежние фильтры не сломаны: all и редкость', () => {
    const h = { rarity: 'common', classes: ['tank'] };
    expect(heroMatchesCodexFilter(h, 'all')).toBe(true);
    expect(heroMatchesCodexFilter(h, 'common')).toBe(true);
    expect(heroMatchesCodexFilter(h, 'legendary')).toBe(false);
  });
});

describe('отбор по редкости', () => {
  // 'all' живёт в ряду редкости и матчит всё — в разбор покрытия не входит.
  const rarityFilters = CODEX_FILTERS.filter((f) => f.group === 'rarity' && f.key !== 'all').map((f) => f.key);

  it('каждый герой каталога попадает ровно в один фильтр редкости', () => {
    for (const h of HEROES_CATALOG) {
      const hits = rarityFilters.filter((f) => heroMatchesCodexFilter(h, f));
      expect(hits.length, `${h.name}: редкость ${h.rarity}`).toBe(1);
    }
  });

  it('фильтры редкости вместе покрывают весь каталог', () => {
    const total = rarityFilters
      .reduce((s, f) => s + HEROES_CATALOG.filter((h) => heroMatchesCodexFilter(h, f)).length, 0);
    expect(total).toBe(HEROES_CATALOG.length);
  });
});
