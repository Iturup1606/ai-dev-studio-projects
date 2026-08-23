// Мифические герои не переживают сезон (2.0.21, решение владельца).
//
// «После сезона остаются только герои до легендарных, мифические у всех
// исчезают». Мифик — вершина сезонной гонки, и перенос его в новый сезон делал
// бы старт неравным: у одних отряд с нуля, у других готовая вершина.
//
// Отдельно проверяется, что игрок не остаётся без бойцов: пустая коллекция
// ломает бой, отряды и сам вход в игру.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const gameSeason = require('../game-season');

const mkUser = (heroes) => ({
  id: 'u1',
  heroes,
  battleTeam: heroes.map((h) => h.uid),
  activeSquad: [heroes[0]?.uid].filter(Boolean),
  activeHeroId: heroes[0]?.uid || null,
  resources: {}, buildings: {}, expertise: {},
});

describe('сброс сезона и мифики', () => {
  it('мифический герой исчезает, остальные остаются', () => {
    const user = mkUser([
      { uid: 'm', rarity: 'mythic', name: 'Мифик', level: 40, stars: 3 },
      { uid: 'l', rarity: 'legendary', name: 'Легенда', level: 35 },
      { uid: 'c', rarity: 'common', name: 'Новичок', level: 12 },
    ]);
    gameSeason.resetUserForGameSeason(user, {});
    const left = user.heroes.map((h) => h.rarity);
    assert.ok(!left.includes('mythic'), 'мифик пережил сезон');
    assert.deepEqual(left.sort(), ['common', 'legendary']);
  });

  it('оставшиеся сбрасываются до начала сезона', () => {
    const user = mkUser([{ uid: 'l', rarity: 'legendary', name: 'Л', level: 44, statLevels: { attack: 20 } }]);
    gameSeason.resetUserForGameSeason(user, {});
    assert.equal(user.heroes[0].level, 1, 'уровень должен обнулиться');
  });

  it('отряд перестраивается — ссылок на удалённых не остаётся', () => {
    // Иначе бой попытается вывести героя, которого нет, и упадёт.
    const user = mkUser([
      { uid: 'm', rarity: 'mythic', name: 'Мифик' },
      { uid: 'l', rarity: 'legendary', name: 'Легенда' },
    ]);
    gameSeason.resetUserForGameSeason(user, {});
    assert.deepEqual(user.battleTeam, ['l']);
    assert.deepEqual(user.activeSquad, []);
    assert.equal(user.activeHeroId, 'l', 'активный герой должен перевестись на живого');
  });

  it('игрок с одними мификами не остаётся с пустыми ссылками', () => {
    const user = mkUser([{ uid: 'm1', rarity: 'mythic', name: 'М1' }, { uid: 'm2', rarity: 'mythic', name: 'М2' }]);
    gameSeason.resetUserForGameSeason(user, {});
    assert.deepEqual(user.heroes, []);
    assert.deepEqual(user.battleTeam, []);
    assert.equal(user.activeHeroId, null, 'ссылка на удалённого героя обязана обнулиться');
  });
});
