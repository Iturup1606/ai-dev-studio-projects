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
  // обычных карт призыва. Алмазная лестница переписана в 2.0.25.
  it('первая тройка получает мифик', () => {
    for (const p of [1, 2, 3]) {
      assert.deepEqual(r.rewardForPlace('prosperity', p).cards, { mythic: 1 }, `место ${p}`);
    }
    // Числа задал владелец — фиксируем дословно, чтобы не съехали молча.
    assert.equal(r.rewardForPlace('prosperity', 1).crystals, 20000);
    assert.equal(r.rewardForPlace('prosperity', 2).crystals, 15000);
    assert.equal(r.rewardForPlace('prosperity', 3).crystals, 10000);
  });

  it('места 4–10 получают по легендарке', () => {
    for (const p of [4, 5, 6, 7, 10]) {
      assert.deepEqual(r.rewardForPlace('prosperity', p).cards, { legendary: 1 }, `место ${p}`);
    }
  });

  it('каждое место топ-10 стоит своё (2.0.25)', () => {
    // Владелец назвал 4-е…6-е: 8000 / 7000 / 6000. Ниже — наш расчёт, но
    // «полок» внутри десятки быть не должно: делить призовое место с соседом
    // обесценивает борьбу за него.
    const want = { 4: 8000, 5: 7000, 6: 6000, 7: 5000, 8: 4000, 9: 3500, 10: 3000 };
    for (const [place, crystals] of Object.entries(want)) {
      assert.equal(r.rewardForPlace('prosperity', Number(place)).crystals, crystals, `место ${place}`);
    }
    const top10 = [...Array(10)].map((_, i) => r.rewardForPlace('prosperity', i + 1).crystals);
    assert.equal(new Set(top10).size, 10, 'внутри топ-10 не должно быть одинаковых цен');
  });

  it('пятидесятое место платит ровно 1000 — как задал владелец', () => {
    assert.equal(r.rewardForPlace('prosperity', 50).crystals, 1000);
    assert.equal(r.rewardForPlace('prosperity', 51), null, 'за топ-50 призов нет');
  });

  it('лестница идёт только вниз, без ступенек вверх', () => {
    // Место ниже не может платить больше — иначе выгодно НЕ подниматься.
    let prev = Infinity;
    for (let place = 1; place <= 50; place += 1) {
      const c = r.rewardForPlace('prosperity', place).crystals;
      assert.ok(c <= prev, `место ${place}: ${c} больше, чем у ${place - 1} (${prev})`);
      prev = c;
    }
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
    assert.deepEqual(r.rewardForPlace('pvp', 1), { crystals: 15000, cards: { mythic: 1 }, summonCards: 0 });
    assert.deepEqual(r.rewardForPlace('pvp', 2), { crystals: 12000, cards: { legendary: 1 }, summonCards: 0 });
    assert.deepEqual(r.rewardForPlace('pvp', 3), { crystals: 9000, cards: { legendary: 1 }, summonCards: 0 });
  });

  it('лестница арены тоже идёт только вниз', () => {
    let prev = Infinity;
    for (let place = 1; place <= 50; place += 1) {
      const c = r.rewardForPlace('pvp', place).crystals;
      assert.ok(c <= prev, `место ${place}: ${c} больше, чем у ${place - 1} (${prev})`);
      prev = c;
    }
    assert.equal(r.rewardForPlace('pvp', 51), null);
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
    assert.ok(sent.some((m) => m.rewards.crystals === 20000), 'алмазы отправлены');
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
    const crystalMail = sent.find((m) => m.rewards.crystals === 20000);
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
    assert.equal(granted[1].crystals, 10000, 'третий получает приз третьего, а не второго');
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

/**
 * Приз обязан ПРОЛЕЗАТЬ в письмо (2.0.25).
 *
 * Награды рейтинга уезжают победителям через deliverRewardMail, а тот режет всё
 * по REWARD_LIMITS. Когда призовые подняли до 20 000💎, старый потолок письма
 * (10 000) начал бросать «Превышен лимит награды crystals» — и выдача падала на
 * ПЕРВОМ же победителе, то есть верхние места не получали ничего.
 *
 * Тест связывает две таблицы, которые живут в разных файлах и меняются в разное
 * время: поднимут приз, забыв про лимит, — упадёт здесь, а не в проде.
 */
describe('призы пролезают в письмо', () => {
  const { REWARD_LIMITS } = require('../mail-system');

  it('ни один приз не превышает лимит письма', () => {
    for (const board of r.REWARDED_BOARDS) {
      for (let place = 1; place <= r.prizeDepth(board); place += 1) {
        const w = r.rewardForPlace(board, place);
        if (!w) continue;
        assert.ok(
          w.crystals <= REWARD_LIMITS.crystals,
          `${board}, место ${place}: ${w.crystals}💎 больше лимита письма ${REWARD_LIMITS.crystals}`,
        );
        assert.ok(
          (w.summonCards || 0) <= REWARD_LIMITS.summonCards,
          `${board}, место ${place}: карт больше лимита письма`,
        );
      }
    }
  });

  it('у лимита остаётся запас над верхним призом', () => {
    // Лимит — защита от опечатки в админской рассылке, а не потолок призов.
    // Если запас исчез, значит следующее повышение призовых снова всё сломает.
    const top = Math.max(...r.REWARDED_BOARDS.map((b) => r.rewardForPlace(b, 1).crystals));
    assert.ok(REWARD_LIMITS.crystals > top, `лимит ${REWARD_LIMITS.crystals} должен быть строго выше приза ${top}`);
  });
});
