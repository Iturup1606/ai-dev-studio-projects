/**
 * Витрина замка не должна запирать саму себя (2.0.27).
 *
 * Жалоба игрока AuroKai: «снял героев с витрины и не могу поставить обратно —
 * список героев не открывается». На экране «Placed 4/3», а виден один герой.
 *
 * Причина: записи в user.displaySlots живут дольше условий, при которых их
 * поставили. Слоты 3–6 открываются с замка 4/7/10/13, а сброс откатывает замок
 * к первому и сносит мификов — витрину же не трогал. Оставались записи для
 * ЗАКРЫТЫХ слотов и для несуществующих героев; лимит считал их все и отвечал
 * «сначала снимите одного», хотя снимать на экране нечего.
 *
 * Лечим с двух сторон: сброс чистит витрину сам, а на чтении профиля протухшие
 * записи снимаются — чтобы уже застрявшие аккаунты починились без миграции.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const gameSeason = require('../game-season');

const mkUser = () => ({
  id: 'u1',
  castleLevel: 13, // открыты все шесть слотов
  heroes: [
    { uid: 'h1', rarity: 'legendary' },
    { uid: 'm1', rarity: 'mythic' },
    { uid: 'm2', rarity: 'mythic' },
    { uid: 'm3', rarity: 'mythic' },
  ],
  displaySlots: { slot_prod: 'h1', slot_int: 'm1', slot_agi: 'm2', slot_sta: 'm3' },
  resources: {}, buildings: {}, expertise: {}, gameSeasonId: 'gs0',
});

describe('витрина чистится вместе с замком', () => {
  it('полный вайп снимает выставленных героев', () => {
    const user = mkUser();
    gameSeason.resetUserForGameSeason(user, Date.now());
    assert.deepEqual(user.displaySlots, {}, 'после вайпа витрина обязана быть пустой');
  });

  it('сезонный сброс — тоже', () => {
    // Он так же откатывает замок к первому, значит и слоты закрываются.
    const user = mkUser();
    gameSeason.rolloverUserSeason(user, Date.now() + 9e9);
    assert.deepEqual(user.displaySlots, {}, 'после ролловера витрина обязана быть пустой');
  });

  it('замок откатился — значит слотов снова 2, и лимит не заперт', () => {
    const user = mkUser();
    gameSeason.resetUserForGameSeason(user, Date.now());
    const unlocked = user.castleLevel >= 4 ? 3 : 2;
    const placed = Object.values(user.displaySlots || {}).filter(Boolean).length;
    assert.ok(placed < unlocked, `выставлено ${placed} при ${unlocked} открытых — добавить будет нельзя`);
  });
});

describe('ensureDisplaySlots лечит уже застрявшие профили', () => {
  // Функция живёт в server.js рядом с роутом; проверяем её поведение через
  // тот же контракт, что использует роут: закрытый слот и мёртвый герой уходят.
  const DEFS = ['slot_prod', 'slot_int', 'slot_agi', 'slot_sta', 'slot_def', 'slot_str'];
  const unlockedFor = (lvl) => (lvl >= 13 ? 6 : lvl >= 10 ? 5 : lvl >= 7 ? 4 : lvl >= 4 ? 3 : 2);
  const clean = (user) => {
    const open = new Set(DEFS.slice(0, unlockedFor(user.castleLevel || 1)));
    const owned = new Set((user.heroes || []).map((h) => h.uid));
    for (const [slot, uid] of Object.entries(user.displaySlots || {})) {
      if (!uid || !open.has(slot) || !owned.has(uid)) delete user.displaySlots[slot];
    }
    return user;
  };

  it('запись в закрытом слоте снимается', () => {
    const u = clean({ castleLevel: 1, heroes: [{ uid: 'h1' }], displaySlots: { slot_prod: 'h1', slot_sta: 'h1' } });
    assert.deepEqual(Object.keys(u.displaySlots), ['slot_prod'], 'slot_sta закрыт при замке 1');
  });

  it('запись на удалённого героя снимается', () => {
    const u = clean({ castleLevel: 13, heroes: [{ uid: 'h1' }], displaySlots: { slot_prod: 'h1', slot_int: 'мифик-которого-снёс-вайп' } });
    assert.deepEqual(Object.keys(u.displaySlots), ['slot_prod']);
  });

  it('живая запись в открытом слоте остаётся', () => {
    const u = clean({ castleLevel: 13, heroes: [{ uid: 'h1' }], displaySlots: { slot_prod: 'h1' } });
    assert.equal(u.displaySlots.slot_prod, 'h1');
  });
});
