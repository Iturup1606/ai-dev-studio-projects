// Кнопка «Начать бета-тест» обязана обнулять прогресс ПОЛНОСТЬЮ.
//
// Раньше resetUserForBeta трогал только рейтинг арены и мягкие ресурсы: города,
// уровни героев, навыки, экспертиза, снаряжение, ковка, башня и данж уезжали в
// «новый» тест как были, и сравнивать баланс было не с чем. Постановка
// владельца 2.0.22: сбрасывается всё, кроме героев до легендарной, альянса и
// оплаченных кристаллов.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const { resetUserForBeta } = require('../game-season');

function veteran() {
  return {
    id: 'guest_veteran',
    arenaRating: 2800, seasonPoints: 900, seasonPvpWins: 40, seasonPvpLosses: 3,
    castleLevel: 14, buildings: { market: { level: 9 }, kuznitsa: { level: 11 } },
    research: { tier1: true }, territory: { north: 1 },
    towerFloor: 41, pveTier: 7, mapProgress: { forest: 12, desert: 3, winter: 1 },
    forgeLevels: { kuznitsa: 8 },
    equipmentInventory: [{ id: 'sword' }], equipmentInstances: { i1: {} }, equipped: { weapon: 'i1' },
    backpackItems: { 'card:orc': 3 }, materials: { steel: 90 },
    expertise: { str: { level: 9 } },
    lordLevel: 22, lordXp: 5000, bloodRubies: 400, heroDust: 700,
    wins: 300, losses: 40,
    resources: { gold: 9_000_000, wood: 8_000_000, stone: 7_000_000, iron: 500_000, crystals: 9000 },
    purchasedCrystalsBalance: 500,
    guildId: 'guild_1',
    heroes: [
      { uid: 'h1', rarity: 'legendary', level: 60, stars: 4, skills: [{ id: 's1', level: 5 }], statLevels: { str: 40 } },
      { uid: 'h2', rarity: 'mythic', level: 75, skills: [{ id: 's2', level: 5 }] },
      { uid: 'h3', rarity: 'epic', level: 45, expertise: { str: 8, int: 4, sta: 6, agi: 3, acc: 2 } },
    ],
    battleTeam: ['h1', 'h2'], activeSquad: ['h2'], activeHeroId: 'h2',
  };
}

describe('старт бета-теста', () => {
  it('обнуляет соревновательный и городской прогресс', () => {
    const u = veteran();
    resetUserForBeta(u);
    assert.equal(u.arenaRating, 1000);
    assert.equal(u.seasonPoints, 0);
    assert.equal(u.seasonPvpWins, 0);
    assert.equal(u.seasonPvpLosses, 0);
    assert.equal(u.castleLevel, 1);
    assert.equal(u.buildings.market.level, 1);
    assert.deepEqual(u.research, {});
    assert.deepEqual(u.territory, {});
    assert.equal(u.wins, 0);
    assert.equal(u.losses, 0);
    assert.equal(u.lordLevel, 1);
  });

  it('обнуляет башню, данж и карту', () => {
    const u = veteran();
    resetUserForBeta(u);
    assert.equal(u.towerFloor, 0);
    assert.equal(u.pveTier, 0);
    assert.deepEqual(u.mapProgress, { forest: 0, desert: -1, winter: -1 });
  });

  it('обнуляет снаряжение, ковку и рюкзак', () => {
    const u = veteran();
    resetUserForBeta(u);
    assert.deepEqual(u.equipmentInventory, []);
    assert.deepEqual(u.equipmentInstances, {});
    assert.deepEqual(u.equipped, {});
    assert.deepEqual(u.forgeLevels, {}, 'уровни кузницы переживали даже полный вайп');
    assert.deepEqual(u.backpackItems, {});
    assert.equal(u.heroDust, 0);
    assert.equal(u.bloodRubies, 0);
  });

  it('обнуляет уровни героев, звёзды, навыки и обе экспертизы', () => {
    const u = veteran();
    resetUserForBeta(u);
    for (const hero of u.heroes) {
      assert.equal(hero.level, 1, `${hero.uid}: уровень не сброшен`);
      // Звёзды тоже уходят: сезон начинается с героев без вложений. Базовое
      // значение 1, а не 0 — от него считается звёздный множитель.
      assert.equal(hero.stars, 1, `${hero.uid}: звёзды не сброшены`);
      (hero.skills || []).forEach((s) => assert.equal(s.level, 0, `${hero.uid}: навык не сброшен`));
      assert.deepEqual(hero.expertise, { str: 0, int: 0, sta: 0, agi: 0, acc: 0 });
    }
    // Экспертиза аккаунта уходит к значениям по умолчанию, а не к старым уровням.
    assert.ok(!u.expertise?.str?.level, 'экспертиза аккаунта осталась прокачанной');
  });

  it('мифики исчезают, герои до легендарной остаются', () => {
    const u = veteran();
    resetUserForBeta(u);
    const rarities = u.heroes.map((h) => h.rarity);
    assert.ok(!rarities.includes('mythic'), 'мифик пережил бету');
    assert.deepEqual(rarities, ['legendary', 'epic']);
    // Отряды чистятся от исчезнувшего героя, иначе бой падает на пустой ссылке.
    assert.deepEqual(u.battleTeam, ['h1']);
    assert.deepEqual(u.activeSquad, []);
    assert.equal(u.activeHeroId, 'h1');
  });

  it('альянс и оплаченные кристаллы не трогаются', () => {
    const u = veteran();
    resetUserForBeta(u);
    assert.equal(u.guildId, 'guild_1', 'состав альянса не является прогрессом игрока');
    assert.equal(u.resources.crystals, 500, 'оплаченное реальными деньгами сбрасывать нельзя');
  });

  it('перед сбросом остаётся архив профиля', () => {
    const u = veteran();
    const result = resetUserForBeta(u);
    assert.ok(result?.archiveId, 'вайп без архива откатить нечем');
    assert.equal(u.seasonArchives?.[0]?.progress?.castleLevel, 14);
  });
});
