import { describe, it, expect } from 'vitest';
import { gearOwnerMap, sortByOwner, groupByOwner } from './gearOwners';

// 2.0.5 (просьба игрока): «было бы удобно сортировать при ковке предметы по
// героям, на которых они надеты». Витрина кузницы — плоский список инвентаря,
// и найти в нём меч конкретного бойца можно было только по памяти.
const heroes = [
  { uid: 'h1', name: 'Жрец', templateId: 'a', gear: { weapon: 'i1', armor: 'i2', helm: null } },
  { uid: 'h2', name: 'Лучник', templateId: 'b', gear: { weapon: 'i3' } },
  { uid: 'h3', name: 'Медик', templateId: 'c', gear: {} },
];
const items = [
  { itemUid: 'i5' }, { itemUid: 'i3' }, { itemUid: 'i1' }, { itemUid: 'i4' }, { itemUid: 'i2' },
];

describe('кто носит предмет', () => {
  it('карта строится по hero.gear и пропускает пустые слоты', () => {
    const map = gearOwnerMap(heroes);
    expect(map.get('i1').name).toBe('Жрец');
    expect(map.get('i1').slot).toBe('weapon');
    expect(map.get('i3').name).toBe('Лучник');
    expect(map.size).toBe(3); // null-слоты не считаются предметами
  });

  it('герой без экипировки и пустой ростер ничего не ломают', () => {
    expect(gearOwnerMap([]).size).toBe(0);
    expect(gearOwnerMap(null).size).toBe(0);
    expect(gearOwnerMap([{ uid: 'x' }]).size).toBe(0);
  });
});

describe('сортировка витрины по носителю', () => {
  it('надетое идёт первым, в порядке ростера; свободное — в конце', () => {
    const order = sortByOwner(items, heroes).map((i) => i.itemUid);
    // i1, i2 — на Жреце (первый в ростере), i3 — на Лучнике, i5 и i4 в рюкзаке.
    expect(order).toEqual(['i1', 'i2', 'i3', 'i5', 'i4']);
  });

  it('порядок внутри одного героя сохраняется — витрина не пляшет', () => {
    const order = sortByOwner(items, heroes).map((i) => i.itemUid);
    expect(order.indexOf('i1')).toBeLessThan(order.indexOf('i2'));
  });

  it('без ростера порядок остаётся исходным', () => {
    expect(sortByOwner(items, []).map((i) => i.itemUid)).toEqual(items.map((i) => i.itemUid));
  });
});

describe('группировка витрины по героям', () => {
  it('группы идут в порядке ростера, рюкзак — последним', () => {
    const groups = groupByOwner(items, heroes);
    expect(groups.map((g) => g.hero?.name ?? null)).toEqual(['Жрец', 'Лучник', null]);
    expect(groups[0].items.map((i) => i.itemUid)).toEqual(['i1', 'i2']);
    expect(groups[2].items.map((i) => i.itemUid)).toEqual(['i5', 'i4']);
  });

  it('герой без предметов группы не получает — пустых заголовков быть не должно', () => {
    expect(groupByOwner(items, heroes).some((g) => g.hero?.name === 'Медик')).toBe(false);
  });

  it('всё в рюкзаке — одна группа без героя', () => {
    const groups = groupByOwner([{ itemUid: 'z1' }], heroes);
    expect(groups).toHaveLength(1);
    expect(groups[0].hero).toBeNull();
  });

  it('ни один предмет не теряется и не дублируется', () => {
    const flat = groupByOwner(items, heroes).flatMap((g) => g.items.map((i) => i.itemUid));
    expect(flat.sort()).toEqual(items.map((i) => i.itemUid).sort());
  });
});
