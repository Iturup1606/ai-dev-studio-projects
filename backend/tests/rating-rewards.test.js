// Награды сезонных рейтингов (1.9.79, постановка владельца).
//
// Первую тройку задал владелец: застройка 10К/6К/4К, арена 7К/4К/3К, карты —
// мифик первому и легендарки второму с третьим. Остальные доски без наград.
// Тесты держат договорённость, а не мои подобранные ступени 4–50.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const r = require('../rating-rewards');

describe('награды застройки', () => {
  // Раскладка карт 1.9.83: тройка — мифик, 4–10 — легендарка, 11–20 — пять
  // обычных карт призыва. Алмазную лестницу владелец не менял.
  it('первая тройка получает мифик', () => {
    for (const p of [1, 2, 3]) {
      assert.deepEqual(r.rewardForPlace('prosperity', p).cards, { mythic: 1 }, `место ${p}`);
    }
    assert.equal(r.rewardForPlace('prosperity', 1).crystals, 10000);
    assert.equal(r.rewardForPlace('prosperity', 2).crystals, 6000);
    assert.equal(r.rewardForPlace('prosperity', 3).crystals, 4000);
  });

  it('места 4–10 получают по легендарке', () => {
    for (const p of [4, 5, 6, 7, 10]) {
      assert.deepEqual(r.rewardForPlace('prosperity', p).cards, { legendary: 1 }, `место ${p}`);
    }
  });

  it('внутри топ-10 у 4 и 5 места своя цена (1.9.84)', () => {
    assert.equal(r.rewardForPlace('prosperity', 4).crystals, 4000);
    assert.equal(r.rewardForPlace('prosperity', 5).crystals, 3000);
    for (const p of [6, 8, 10]) {
      assert.equal(r.rewardForPlace('prosperity', p).crystals, 2000, `место ${p}`);
    }
    // 3 и 4 место сравнялись по алмазам и различаются только картой — так
    // задал владелец. Тест фиксирует это осознанно, а не как случайность.
    assert.equal(
      r.rewardForPlace('prosperity', 3).crystals,
      r.rewardForPlace('prosperity', 4).crystals,
    );
  });

  it('места 11–20 получают пять карт призыва, а не карту по редкости', () => {
    for (const p of [11, 15, 20]) {
      const x = r.rewardForPlace('prosperity', p);
      assert.equal(x.summonCards, 5, `место ${p}`);
      assert.deepEqual(x.cards, {}, `место ${p} не даёт карту по редкости`);
    }
    // Сразу за границей пачки уже ничего.
    assert.equal(r.rewardForPlace('prosperity', 21).summonCards, 0);
    assert.equal(r.rewardForPlace('prosperity', 10).summonCards, 0);
  });

  it('ниже двадцатого карт нет вовсе', () => {
    for (const p of [21, 25, 30, 50]) {
      const x = r.rewardForPlace('prosperity', p);
      assert.deepEqual(x.cards, {}, `место ${p}`);
      assert.equal(x.summonCards, 0, `место ${p}`);
    }
  });

  it('подиум отличается КАРТОЙ, а не только алмазами', () => {
    // Прежний тест требовал обрыва вдвое за третьим местом. С 1.9.84 алмазы у
    // 3 и 4 места равны — тройку теперь выделяет мифик против легендарки.
    assert.deepEqual(r.rewardForPlace('prosperity', 3).cards, { mythic: 1 });
    assert.deepEqual(r.rewardForPlace('prosperity', 4).cards, { legendary: 1 });
  });

  it('награды не растут вниз по таблице', () => {
    let prev = Infinity;
    for (let p = 1; p <= 50; p += 1) {
      const cur = r.rewardForPlace('prosperity', p).crystals;
      assert.ok(cur <= prev, `место ${p} даёт больше предыдущего`);
      prev = cur;
    }
  });
});

describe('награды арены', () => {
  it('подиум — как решил владелец', () => {
    // Арену владелец не переигрывал — раскладка прежняя.
    assert.deepEqual(r.rewardForPlace('pvp', 1), { crystals: 7000, cards: { mythic: 1 }, summonCards: 0 });
    assert.deepEqual(r.rewardForPlace('pvp', 2), { crystals: 4000, cards: { legendary: 1 }, summonCards: 0 });
    assert.deepEqual(r.rewardForPlace('pvp', 3), { crystals: 3000, cards: { legendary: 1 }, summonCards: 0 });
  });

  it('арена платит меньше застройки на каждом месте', () => {
    for (const p of [1, 2, 3, 5, 20, 40]) {
      assert.ok(r.rewardForPlace('pvp', p).crystals < r.rewardForPlace('prosperity', p).crystals);
    }
  });
});

describe('границы призовой зоны', () => {
  it('пятидесятое место ещё платит, пятьдесят первое — нет', () => {
    for (const b of ['prosperity', 'pvp']) {
      assert.ok(r.rewardForPlace(b, 50).crystals > 0);
      assert.equal(r.rewardForPlace(b, 51), null);
    }
  });

  it('остальные доски без наград — решение владельца', () => {
    for (const b of ['guild', 'tower', 'alliance']) assert.equal(r.rewardForPlace(b, 1), null);
    assert.deepEqual(r.REWARDED_BOARDS, ['prosperity', 'pvp']);
  });

  it('мусорное место не роняет расчёт', () => {
    assert.equal(r.rewardForPlace('prosperity', 0), null);
    assert.equal(r.rewardForPlace('prosperity', -3), null);
    assert.equal(r.rewardForPlace('prosperity', 'первое'), null);
  });

  it('таблица отдаётся клиенту целиком', () => {
    const pub = r.publicRatingRewards();
    assert.ok(pub.boards.prosperity && pub.boards.pvp);
    assert.deepEqual(pub.rewardedBoards, ['prosperity', 'pvp']);
  });
});

describe('выдача наград по итогам сезона', () => {
  const mkUsers = (n) => Array.from({ length: n }, (_, i) => ({ id: `u${i + 1}` }));

  it('без grantHero карта уезжает по-старому — отдельным письмом', () => {
    // Обратная совместимость: зависимость не передали, поведение прежнее.
    const sent = [];
    const granted = r.grantRatingRewards('prosperity', mkUsers(1), (u, m) => sent.push({ u: u.id, ...m }));
    assert.equal(sent.length, 2, 'алмазы и карта идут разными письмами');
    assert.ok(sent.some((m) => m.rewards.summonCards === 1), 'карта призыва отправлена');
    assert.ok(sent.some((m) => m.rewards.crystals === 10000), 'алмазы отправлены');
    assert.equal(granted[0].place, 1);
  });

  // Мифик и легендарка — это ГЕРОЙ такой редкости, а не карта призыва. Раньше
  // и то и другое уезжало как `summonCards: 1`, и первое место получало одну
  // обычную карту — меньше, чем одиннадцатое с пятью.
  it('первая тройка получает настоящего героя, а не карту призыва', () => {
    const sent = [];
    const users = mkUsers(1);
    const granted = r.grantRatingRewards('prosperity', users, (u, m) => sent.push(m), {
      grantHero: (u, rarity) => ({ templateId: `t_${rarity}`, name: `Герой ${rarity}` }),
    });
    assert.deepEqual(granted[0].heroes, [{ templateId: 't_mythic', name: 'Герой mythic', rarity: 'mythic' }]);
    assert.ok(!sent.some((m) => m.rewards.summonCards), 'карта призыва вместо героя НЕ выдаётся');
  });

  it('о герое сказано в письме — иначе игрок его не заметит', () => {
    // deliverRewardMail без наград молча возвращает null (hasRewards), поэтому
    // отдельным «информационным» письмом о герое сообщить нельзя: строка
    // обязана попасть в письмо с алмазами.
    const sent = [];
    r.grantRatingRewards('prosperity', mkUsers(1), (u, m) => sent.push(m), {
      grantHero: () => ({ templateId: 't_mythic', name: 'Вархан' }),
    });
    const crystalMail = sent.find((m) => m.rewards.crystals === 10000);
    assert.ok(crystalMail, 'письмо с алмазами есть');
    assert.match(crystalMail.body, /Вархан/, 'в письме назван полученный герой');
  });

  it('места 11–20 героя не получают — только пачку карт', () => {
    const users = mkUsers(11);
    const sent = [];
    const granted = r.grantRatingRewards('prosperity', users, (u, m) => sent.push({ u: u.id, ...m }), {
      grantHero: () => ({ templateId: 't', name: 'H' }),
    });
    assert.deepEqual(granted[10].heroes, []);
    assert.equal(granted[10].summonCards, 5);
    assert.ok(sent.some((m) => m.u === 'u11' && m.rewards.summonCards === 5));
  });

  it('платят ровно первым пятидесяти', () => {
    assert.equal(r.grantRatingRewards('pvp', mkUsers(60), () => {}).length, 50);
  });

  it('доска без наград не выдаёт ничего', () => {
    const sent = [];
    assert.equal(r.grantRatingRewards('guild', mkUsers(10), (u, m) => sent.push(m)).length, 0);
    assert.equal(sent.length, 0);
  });

  it('без функции доставки выдача не падает', () => {
    assert.deepEqual(r.grantRatingRewards('prosperity', mkUsers(3), null), []);
  });

  it('дыра в топе не поднимает нижних на чужой приз', () => {
    const users = mkUsers(3);
    users[1] = null; // профиль второго места не загрузился
    const granted = r.grantRatingRewards('prosperity', users, () => {});
    assert.deepEqual(granted.map((g) => g.place), [1, 3]);
    assert.equal(granted[1].crystals, 4000, 'третий получает приз третьего, а не второго');
  });
});

// Кнопку в админке жмут вручную, и жмут повторно — «а точно отправилось?».
// Флаг в памяти процесса тут не работает: на serverless инстансов несколько,
// второе нажатие уедет на соседний с чистой памятью и выдаст призы заново.
describe('повторная выдача', () => {
  const mkUsers = (n) => Array.from({ length: n }, (_, i) => ({ id: `u${i + 1}` }));

  it('второе нажатие не начисляет призы дважды', () => {
    const users = mkUsers(5);
    const sent = [];
    const deliver = (u, m) => sent.push({ u: u.id, ...m });
    r.grantRatingRewards('prosperity', users, deliver, { seasonId: 's1' });
    const before = sent.length;
    const again = r.grantRatingRewards('prosperity', users, deliver, { seasonId: 's1' });
    assert.equal(sent.length, before, 'повтор не отправил ни одного письма');
    assert.deepEqual(again.map((g) => g.skipped), Array(5).fill('already_granted'));
  });

  it('отметка живёт в профиле — переживает перезапуск и соседний инстанс', () => {
    const users = mkUsers(1);
    r.grantRatingRewards('prosperity', users, () => {}, { seasonId: 's1' });
    assert.ok(r.alreadyGranted(users[0], 'prosperity', 's1'));
    assert.deepEqual(users[0].ratingRewardClaims, ['s1:prosperity']);
  });

  it('новый сезон и другая доска выдаются заново', () => {
    const users = mkUsers(1);
    r.grantRatingRewards('prosperity', users, () => {}, { seasonId: 's1' });
    assert.equal(r.grantRatingRewards('prosperity', users, () => {}, { seasonId: 's2' })[0].skipped, undefined);
    assert.equal(r.grantRatingRewards('pvp', users, () => {}, { seasonId: 's1' })[0].skipped, undefined);
  });

  it('глубина призовой зоны — из самой таблицы, а не из числа в коде', () => {
    assert.equal(r.prizeDepth('prosperity'), 50);
    assert.equal(r.prizeDepth('pvp'), 50);
    assert.equal(r.prizeDepth('guild'), 0);
  });
});
