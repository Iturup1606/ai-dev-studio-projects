// Откат звёзд, поднятых на баге «звезда только за пыль» (2026-09-13).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  STAR_UP_BUG_FROM, STAR_UP_NO_OTHER_CARDS_FROM, ROLLBACK_FLAG, ROLLBACK_FLAGS,
  planStarUpBugRollback, applyStarUpBugRollbackOnce, isStarUpRollbackDone,
} = require('../star-up-bug-rollback');
const { backpackCount } = require('../backpack');

const T = STAR_UP_BUG_FROM + 60_000;
const T2 = STAR_UP_NO_OTHER_CARDS_FROM + 60_000;

// Запись журнала, как её пишет chargeResources в каждой версии роута.
const bugEntry = (heroUid, stars, dust, at = T) => ({
  actionType: 'hero_star_up', deltas: { heroDust: -dust }, createdAt: at,
  meta: { heroUid, stars, dust },
});
// 14:41–…: карты героя есть, карт других героев нет.
const noOtherEntry = (heroUid, stars, dust, at = T2) => ({
  actionType: 'hero_star_up', deltas: { heroDust: -dust }, createdAt: at,
  meta: { heroUid, stars, dust, cards: stars - 1 },
});
// Правильная цена: карты героя + карты других героев + пыль.
const fixedEntry = (heroUid, stars, dust, at = T2) => ({
  actionType: 'hero_star_up', deltas: { heroDust: -dust }, createdAt: at,
  meta: { heroUid, stars, dust, cards: stars - 1, otherCards: { other_tpl: stars - 1 } },
});
const oldEntry = (heroUid, dust) => ({
  actionType: 'hero_star_up', deltas: { heroDust: -dust }, createdAt: T, meta: { heroUid },
});

function user(heroes, log, heroDust = 0) {
  return {
    id: 'u1', heroDust, resources: {}, heroes,
    security: { resourcesLog: log },
  };
}

describe('откат баговых звёзд', () => {
  it('снимает звёзды, поднятые без карт, и возвращает за них пыль', () => {
    // Легенда 1★ → 4★ на баге: 300 + 600 + 900 пыли (журнал — свежие первыми).
    const u = user(
      [{ uid: 'L', templateId: 'leg', stars: 4, maxStars: 10 }],
      [bugEntry('L', 4, 900), bugEntry('L', 3, 600), bugEntry('L', 2, 300)],
      50,
    );
    const r = applyStarUpBugRollbackOnce(u);
    assert.deepEqual({ heroes: r.heroes, stars: r.stars, dust: r.dust }, { heroes: 1, stars: 3, dust: 1800 });
    assert.equal(u.heroes[0].stars, 1);
    assert.equal(u.heroDust, 1850);
    assert.equal(u[ROLLBACK_FLAG], true);
    // Возврат виден в журнале.
    assert.equal(u.security.resourcesLog[0].actionType, 'star_up_bug_rollback');
  });

  it('второй раз ничего не делает', () => {
    const u = user([{ uid: 'L', stars: 3 }], [bugEntry('L', 3, 600), bugEntry('L', 2, 300)]);
    applyStarUpBugRollbackOnce(u);
    const again = applyStarUpBugRollbackOnce(u);
    assert.equal(again.applied, false);
    assert.equal(u.heroes[0].stars, 1);
    assert.equal(u.heroDust, 900);
  });

  it('звёзды до бага и по правильной цене не трогает', () => {
    const u = user(
      [{ uid: 'A', stars: 3 }, { uid: 'B', stars: 3 }, { uid: 'C', stars: 2 }],
      [
        fixedEntry('A', 3, 120), fixedEntry('A', 2, 60), // честно: все карты + пыль
        oldEntry('B', 400), oldEntry('B', 200),          // до бага: meta без stars
        bugEntry('C', 2, 30, STAR_UP_BUG_FROM - 60_000), // раньше выкладки
      ],
      0,
    );
    const r = applyStarUpBugRollbackOnce(u);
    assert.equal(r.stars, 0);
    assert.deepEqual(u.heroes.map((h) => h.stars), [3, 3, 2]);
    assert.equal(u.heroDust, 0);
    assert.equal(u[ROLLBACK_FLAG], true);
  });

  it('после бага честно добавленная звезда остаётся, снимается только баговая', () => {
    // 1★ → 2★ на баге, потом 2★ → 3★ уже с картами.
    const u = user([{ uid: 'E', stars: 3 }], [fixedEntry('E', 3, 300), bugEntry('E', 2, 150)]);
    applyStarUpBugRollbackOnce(u);
    assert.equal(u.heroes[0].stars, 2);
    assert.equal(u.heroDust, 150);
  });

  it('ниже 1★ не опускает; пропавшего героя пропускает', () => {
    const u = user(
      [{ uid: 'X', stars: 2 }],
      [bugEntry('X', 3, 600), bugEntry('X', 2, 300), bugEntry('GONE', 2, 300)],
    );
    const r = applyStarUpBugRollbackOnce(u);
    assert.equal(u.heroes[0].stars, 1);
    // Снята одна звезда — возвращена пыль за одну (самую свежую запись).
    assert.equal(r.dust, 600);
  });

  it('окно 14:41: звезда без карт других героев снимается, пыль и карты героя возвращаются', () => {
    const u = user(
      [{ uid: 'P', templateId: 'epic_a', stars: 3, maxStars: 10 }],
      [noOtherEntry('P', 3, 300), noOtherEntry('P', 2, 150)],
    );
    const r = applyStarUpBugRollbackOnce(u);
    assert.equal(r.stars, 2);
    assert.equal(u.heroes[0].stars, 1);
    assert.equal(u.heroDust, 450);
    assert.equal(backpackCount(u, 'card', 'epic_a'), 3); // 2 + 1 карты героя
    assert.ok(isStarUpRollbackDone(u));
  });

  it('звезда по правильной цене (с картами других героев) остаётся', () => {
    const u = user([{ uid: 'F', stars: 2 }], [fixedEntry('F', 2, 150)]);
    applyStarUpBugRollbackOnce(u);
    assert.equal(u.heroes[0].stars, 2);
    assert.equal(u.heroDust, 0);
  });

  it('игрок, у которого первый откат уже прошёл, получает только второй', () => {
    // Баговая запись V1 осталась в журнале, но звезда за неё уже снята.
    const u = user(
      [{ uid: 'L', templateId: 'leg', stars: 2 }],
      [noOtherEntry('L', 2, 300), bugEntry('L', 3, 600)],
    );
    u[ROLLBACK_FLAG] = true;
    applyStarUpBugRollbackOnce(u);
    assert.equal(u.heroes[0].stars, 1);
    assert.equal(u.heroDust, 300);
    assert.ok(ROLLBACK_FLAGS.every((f) => u[f]));
  });

  it('полный журнал, начатый после выкладки, помечается для ручной проверки', () => {
    const log = Array.from({ length: 200 }, () => ({ actionType: 'battle_reward', createdAt: T }));
    assert.equal(planStarUpBugRollback(user([], log)).logMayBeTruncated, true);
    assert.equal(planStarUpBugRollback(user([], log.slice(0, 50))).logMayBeTruncated, false);
  });
});
