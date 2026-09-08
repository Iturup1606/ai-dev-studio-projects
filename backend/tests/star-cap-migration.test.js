const test = require('node:test');
const assert = require('node:assert/strict');
const { STAR_CAP_VERSION, ONE_STAR, setEpicLegendaryOneStar } = require('../star-cap-migration');

const RBT = { leg_a: 'legendary', epic_a: 'epic', rare_a: 'rare', common_a: 'common', myth_a: 'mythic' };

function mkUser() {
  return {
    heroes: [
      { uid: 1, templateId: 'leg_a', stars: 5 },   // легендарка 5 → 2 (1 звезда)
      { uid: 2, templateId: 'epic_a', stars: 3 },  // эпик 3 → 2
      { uid: 3, templateId: 'leg_a', stars: 1 },   // «без звёзд» → 2 (тоже 1 звезда)
      { uid: 4, templateId: 'leg_a', stars: 2 },   // уже 1 звезда — не трогаем
      { uid: 5, templateId: 'rare_a', stars: 4 },  // rare не трогаем
      { uid: 6, templateId: 'common_a', stars: 2 },// common не трогаем
      { uid: 7, templateId: 'myth_a', stars: 5 },  // mythic не трогаем
      { uid: 8, rarity: 'epic', stars: 6 },        // редкость из hero.rarity
    ],
  };
}

test('ONE_STAR = 2 (карточка рисует stars−1, значит 1 звезда на экране)', () => {
  assert.equal(ONE_STAR, 2);
  assert.equal(STAR_CAP_VERSION, 2);
});

test('epic/legendary получают ровно stars=2 (1 звезда)', () => {
  const u = mkUser();
  const changed = setEpicLegendaryOneStar(u, RBT);
  const byUid = Object.fromEntries(u.heroes.map((h) => [h.uid, h.stars]));
  assert.equal(byUid[1], 2, 'легендарка 5→2');
  assert.equal(byUid[2], 2, 'эпик 3→2');
  assert.equal(byUid[3], 2, '«без звёзд» (1)→2');
  assert.equal(byUid[8], 2, 'эпик по hero.rarity 6→2');
  assert.equal(changed, 4, 'изменено 4 (uid 4 уже был 2)');
});

test('уже stars=2 не трогается', () => {
  const u = mkUser();
  setEpicLegendaryOneStar(u, RBT);
  assert.equal(u.heroes.find((h) => h.uid === 4).stars, 2);
});

test('rare/common/mythic не трогаются', () => {
  const u = mkUser();
  setEpicLegendaryOneStar(u, RBT);
  const byUid = Object.fromEntries(u.heroes.map((h) => [h.uid, h.stars]));
  assert.equal(byUid[5], 4, 'rare');
  assert.equal(byUid[6], 2, 'common');
  assert.equal(byUid[7], 5, 'mythic');
});

test('идемпотентно: второй прогон ничего не меняет', () => {
  const u = mkUser();
  setEpicLegendaryOneStar(u, RBT);
  const second = setEpicLegendaryOneStar(u, RBT);
  assert.equal(second, 0);
});

test('пустой/битый ростер не роняет', () => {
  assert.equal(setEpicLegendaryOneStar({}, RBT), 0);
  assert.equal(setEpicLegendaryOneStar({ heroes: [null, {}, { stars: 3 }] }, RBT), 0);
});
