// Награды сезонных рейтингов (1.9.79, постановка владельца).
//
// Первую тройку задал владелец: застройка 10К/6К/4К, арена 7К/4К/3К, карты —
// мифик первому и легендарки второму с третьим. Остальные доски без наград.
// Тесты держат договорённость, а не мои подобранные ступени 4–50.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const r = require('../rating-rewards');

describe('награды застройки', () => {
  it('подиум — ровно как решил владелец', () => {
    assert.deepEqual(r.rewardForPlace('power', 1), { crystals: 10000, cards: { mythic: 1 } });
    assert.deepEqual(r.rewardForPlace('power', 2), { crystals: 6000, cards: { legendary: 1 } });
    assert.deepEqual(r.rewardForPlace('power', 3), { crystals: 4000, cards: { legendary: 1 } });
  });

  it('карты дают только первой тройке', () => {
    for (const p of [4, 10, 25, 50]) {
      assert.deepEqual(r.rewardForPlace('power', p).cards, {}, `место ${p} не должно давать карту`);
    }
  });

  it('за подиумом обрыв — иначе борьба за тройку теряет смысл', () => {
    assert.ok(r.rewardForPlace('power', 4).crystals <= r.rewardForPlace('power', 3).crystals / 2);
  });

  it('награды не растут вниз по таблице', () => {
    let prev = Infinity;
    for (let p = 1; p <= 50; p += 1) {
      const cur = r.rewardForPlace('power', p).crystals;
      assert.ok(cur <= prev, `место ${p} даёт больше предыдущего`);
      prev = cur;
    }
  });
});

describe('награды арены', () => {
  it('подиум — как решил владелец', () => {
    assert.deepEqual(r.rewardForPlace('arena', 1), { crystals: 7000, cards: { mythic: 1 } });
    assert.deepEqual(r.rewardForPlace('arena', 2), { crystals: 4000, cards: { legendary: 1 } });
    assert.deepEqual(r.rewardForPlace('arena', 3), { crystals: 3000, cards: { legendary: 1 } });
  });

  it('арена платит меньше застройки на каждом месте', () => {
    for (const p of [1, 2, 3, 5, 20, 40]) {
      assert.ok(r.rewardForPlace('arena', p).crystals < r.rewardForPlace('power', p).crystals);
    }
  });
});

describe('границы призовой зоны', () => {
  it('пятидесятое место ещё платит, пятьдесят первое — нет', () => {
    for (const b of ['power', 'arena']) {
      assert.ok(r.rewardForPlace(b, 50).crystals > 0);
      assert.equal(r.rewardForPlace(b, 51), null);
    }
  });

  it('остальные доски без наград — решение владельца', () => {
    for (const b of ['guild', 'tower', 'alliance']) assert.equal(r.rewardForPlace(b, 1), null);
    assert.deepEqual(r.REWARDED_BOARDS, ['power', 'arena']);
  });

  it('мусорное место не роняет расчёт', () => {
    assert.equal(r.rewardForPlace('power', 0), null);
    assert.equal(r.rewardForPlace('power', -3), null);
    assert.equal(r.rewardForPlace('power', 'первое'), null);
  });

  it('таблица отдаётся клиенту целиком', () => {
    const pub = r.publicRatingRewards();
    assert.ok(pub.boards.power && pub.boards.arena);
    assert.deepEqual(pub.rewardedBoards, ['power', 'arena']);
  });
});

describe('выдача наград по итогам сезона', () => {
  const mkUsers = (n) => Array.from({ length: n }, (_, i) => ({ id: `u${i + 1}` }));

  it('первый получает алмазы и карту разными письмами', () => {
    const sent = [];
    const granted = r.grantRatingRewards('power', mkUsers(1), (u, m) => sent.push({ u: u.id, ...m }));
    assert.equal(sent.length, 2, 'алмазы и карта идут разными письмами');
    assert.deepEqual(sent[0].rewards, { crystals: 10000 });
    assert.deepEqual(sent[1].rewards, { summonCards: 1 });
    assert.equal(granted[0].place, 1);
  });

  it('платят ровно первым пятидесяти', () => {
    assert.equal(r.grantRatingRewards('arena', mkUsers(60), () => {}).length, 50);
  });

  it('доска без наград не выдаёт ничего', () => {
    const sent = [];
    assert.equal(r.grantRatingRewards('guild', mkUsers(10), (u, m) => sent.push(m)).length, 0);
    assert.equal(sent.length, 0);
  });

  it('без функции доставки выдача не падает', () => {
    assert.deepEqual(r.grantRatingRewards('power', mkUsers(3), null), []);
  });
});
