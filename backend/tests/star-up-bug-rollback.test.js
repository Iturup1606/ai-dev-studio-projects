// Откат звёзд, поднятых на баге «звезда только за пыль» (2026-09-13).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  STAR_UP_BUG_FROM, ROLLBACK_FLAG, planStarUpBugRollback, applyStarUpBugRollbackOnce,
} = require('../star-up-bug-rollback');

const T = STAR_UP_BUG_FROM + 60_000;

// Запись журнала, как её пишет chargeResources в каждой версии роута.
const bugEntry = (heroUid, stars, dust, at = T) => ({
  actionType: 'hero_star_up', deltas: { heroDust: -dust }, createdAt: at,
  meta: { heroUid, stars, dust },
});
const fixedEntry = (heroUid, stars, dust) => ({
  actionType: 'hero_star_up', deltas: { heroDust: -dust }, createdAt: T,
  meta: { heroUid, stars, dust, cards: stars - 1 },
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

  it('звёзды до бага и после исправления (с картами) не трогает', () => {
    const u = user(
      [{ uid: 'A', stars: 3 }, { uid: 'B', stars: 3 }, { uid: 'C', stars: 2 }],
      [
        fixedEntry('A', 3, 120), fixedEntry('A', 2, 60), // честно: карты + пыль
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

  it('полный журнал, начатый после выкладки, помечается для ручной проверки', () => {
    const log = Array.from({ length: 200 }, () => ({ actionType: 'battle_reward', createdAt: T }));
    assert.equal(planStarUpBugRollback(user([], log)).logMayBeTruncated, true);
    assert.equal(planStarUpBugRollback(user([], log.slice(0, 50))).logMayBeTruncated, false);
  });
});
