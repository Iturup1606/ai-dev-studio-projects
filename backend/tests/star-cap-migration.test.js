const test = require('node:test');
const assert = require('node:assert/strict');
const { STAR_CAP_VERSION, capEpicLegendaryStars, applyStarCapOnce } = require('../star-cap-migration');

const RBT = { leg_a: 'legendary', epic_a: 'epic', rare_a: 'rare', common_a: 'common', myth_a: 'mythic' };

function mkUser() {
  return {
    heroes: [
      { uid: 1, templateId: 'leg_a', stars: 5 },   // легендарка 5★ → 1
      { uid: 2, templateId: 'epic_a', stars: 3 },  // эпик 3★ → 1
      { uid: 3, templateId: 'leg_a', stars: 1 },   // 1★ не трогаем
      { uid: 4, templateId: 'leg_a', stars: 0 },   // 0★ остаётся 0
      { uid: 5, templateId: 'rare_a', stars: 4 },  // rare не трогаем
      { uid: 6, templateId: 'common_a', stars: 2 },// common не трогаем
      { uid: 7, templateId: 'myth_a', stars: 5 },  // mythic не трогаем
      { uid: 8, rarity: 'epic', stars: 2 },        // редкость из hero.rarity
    ],
  };
}

test('epic/legendary со звёздами >1 режутся до 1', () => {
  const u = mkUser();
  const changed = capEpicLegendaryStars(u, RBT);
  const byUid = Object.fromEntries(u.heroes.map((h) => [h.uid, h.stars]));
  assert.equal(byUid[1], 1, 'легендарка 5→1');
  assert.equal(byUid[2], 1, 'эпик 3→1');
  assert.equal(byUid[8], 1, 'эпик по hero.rarity 2→1');
  assert.equal(changed, 3, 'изменено ровно 3 героя');
});

test('0 и 1 звезда не трогаются, у кого 0 — остаётся 0', () => {
  const u = mkUser();
  capEpicLegendaryStars(u, RBT);
  const byUid = Object.fromEntries(u.heroes.map((h) => [h.uid, h.stars]));
  assert.equal(byUid[3], 1, '1★ остаётся 1');
  assert.equal(byUid[4], 0, '0★ остаётся 0');
});

test('rare/common/mythic не трогаются', () => {
  const u = mkUser();
  capEpicLegendaryStars(u, RBT);
  const byUid = Object.fromEntries(u.heroes.map((h) => [h.uid, h.stars]));
  assert.equal(byUid[5], 4, 'rare не тронут');
  assert.equal(byUid[6], 2, 'common не тронут');
  assert.equal(byUid[7], 5, 'mythic не тронут');
});

test('applyStarCapOnce идемпотентна: второй прогон ничего не меняет', () => {
  const u = mkUser();
  const first = applyStarCapOnce(u, RBT);
  assert.equal(first, 3, 'первый прогон режет 3');
  assert.equal(u.starCapVersion, STAR_CAP_VERSION, 'флаг версии выставлен');
  // Игрок дофьюзил заново — второй прогон НЕ должен резать (правка одноразовая).
  u.heroes[0].stars = 4;
  const second = applyStarCapOnce(u, RBT);
  assert.equal(second, 0, 'повторно не режет');
  assert.equal(u.heroes[0].stars, 4, 'честно набитые после правки звёзды остаются');
});

test('пустой/битый ростер не роняет', () => {
  assert.equal(capEpicLegendaryStars({}, RBT), 0);
  assert.equal(capEpicLegendaryStars({ heroes: [null, {}, { stars: 3 }] }, RBT), 0);
});
