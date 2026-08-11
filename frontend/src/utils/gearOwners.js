/**
 * Кто носит предмет (2.0.5, просьба игрока).
 *
 * «Было бы удобно сортировать при ковке предметы по героям, на которых они
 * надеты». В кузнице список — плоская витрина инвентаря: у игрока с полусотней
 * предметов найти в ней меч конкретного героя можно только по памяти, а надет
 * он или лежит в рюкзаке — вообще не видно.
 *
 * Источник правды — hero.gear = { <слот>: itemUid } (backend/hero-gear.js).
 * Один и тот же предмет не может висеть на двух героях: сервер вычищает дубли
 * в ensureHeroGear, поэтому карта здесь однозначна.
 */

/** @returns {Map<string, {uid, name, templateId, slot}>} itemUid → носитель. */
export function gearOwnerMap(heroes) {
  const map = new Map();
  for (const hero of heroes || []) {
    const gear = hero?.gear;
    if (!gear || typeof gear !== 'object') continue;
    for (const [slot, itemUid] of Object.entries(gear)) {
      if (!itemUid) continue;
      map.set(itemUid, {
        uid: hero.uid,
        name: hero.name,
        templateId: hero.templateId,
        slot,
      });
    }
  }
  return map;
}

/**
 * Сортировка витрины по носителю: сначала надетые — сгруппированные по герою,
 * в порядке ростера, — потом лежащее в рюкзаке.
 *
 * Порядок героев берём из массива heroes, а не по алфавиту: игрок помнит свой
 * ростер именно в этом порядке (он же на экране героев и в отряде).
 *
 * @param items      витрина; у каждого элемента есть itemUid
 * @param heroes     ростер игрока (порядок важен)
 * @param keyOf      как достать itemUid из элемента витрины
 */
export function sortByOwner(items, heroes, keyOf = (i) => i.itemUid) {
  const owners = gearOwnerMap(heroes);
  const heroOrder = new Map((heroes || []).map((h, i) => [h?.uid, i]));
  // Стабильная сортировка: внутри одного героя порядок остаётся прежним —
  // витрина не перетасовывается на каждой перерисовке.
  return [...(items || [])].sort((a, b) => {
    const oa = owners.get(keyOf(a));
    const ob = owners.get(keyOf(b));
    if (oa && !ob) return -1;
    if (!oa && ob) return 1;
    if (!oa && !ob) return 0;
    const ia = heroOrder.has(oa.uid) ? heroOrder.get(oa.uid) : Number.MAX_SAFE_INTEGER;
    const ib = heroOrder.has(ob.uid) ? heroOrder.get(ob.uid) : Number.MAX_SAFE_INTEGER;
    return ia - ib;
  });
}

/**
 * Витрина, разбитая на группы по носителю: [{ hero, items }], в конце —
 * группа без героя (hero === null) для того, что лежит в рюкзаке.
 * Пустые группы не возвращаются.
 */
export function groupByOwner(items, heroes, keyOf = (i) => i.itemUid) {
  const owners = gearOwnerMap(items ? heroes : []);
  const groups = new Map();
  const loose = [];
  for (const item of items || []) {
    const owner = owners.get(keyOf(item));
    if (!owner) {
      loose.push(item);
      continue;
    }
    if (!groups.has(owner.uid)) groups.set(owner.uid, { hero: owner, items: [] });
    groups.get(owner.uid).items.push(item);
  }
  // Порядок групп — по ростеру, а не по порядку встречи в инвентаре.
  const ordered = (heroes || [])
    .map((h) => groups.get(h?.uid))
    .filter(Boolean);
  if (loose.length) ordered.push({ hero: null, items: loose });
  return ordered;
}
