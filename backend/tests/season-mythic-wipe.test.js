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

/**
 * Вайп не должен отменяться сам собой (2.0.23, жалоба владельца: «нажал
 * сбросить сезон, но уровни, прокачка героев, звёзды — ничего не сбросилось»).
 *
 * hero-migration.js держит `_heroesSnapshot` — копию отряда со всей прокачкой,
 * страховку от потери героев при миграциях. Вайп сносит мификов, ростер
 * становится меньше пика, и при следующем ЗАХОДЕ recoverHeroRosterIfNeeded
 * возвращал весь прокачанный состав обратно — вместе с мификами.
 *
 * Тест воспроизводит ровно этот путь: загрузка → вайп → загрузка.
 */
describe('вайп переживает следующий заход в игру', () => {
  const { reconcileHeroRoster } = require('../hero-migration');
  const cfg = require('../../shared/heroes-config.json');
  const all = cfg.heroes || cfg.templates || [];
  const ctx = {
    validIds: new Set(all.map((h) => h.id)),
    heroNameById: {},
    portraitById: {},
    templatesById: Object.fromEntries(all.map((h) => [h.id, h])),
  };
  // Порог восстановления: пик ≥ 4 и осталось меньше 75% — берём 8 героев,
  // из них 3 мифика, чтобы вайп гарантированно опустил ростер ниже порога.
  const loaded = () => {
    const heroes = all.slice(0, 8).map((tpl, i) => ({
      uid: `h${i}`, templateId: tpl.id,
      rarity: i < 3 ? 'mythic' : 'legendary',
      level: 50, stars: 6,
      skills: [{ slot: 1, name: 'Удар', level: 5 }],
      statLevels: { attack: 9 }, expertise: { str: 8 },
      gear: { weapon: 'eq_old' },
    }));
    const user = mkUser(heroes);
    reconcileHeroRoster(user, ctx); // как при обычном чтении профиля
    return user;
  };

  it('снимок ростера не воскрешает прокачку', () => {
    const user = loaded();
    assert.equal(user._heroesSnapshot.length, 8, 'снимок должен был сняться до вайпа');
    gameSeason.resetUserForGameSeason(user, Date.now());
    reconcileHeroRoster(user, ctx); // игрок зашёл в игру

    assert.equal(user.heroes.length, 5, 'мифики вернулись из снимка');
    for (const h of user.heroes) {
      assert.equal(h.level, 1, `уровень героя ${h.uid} вернулся`);
      assert.equal(h.stars, 1, `звёзды героя ${h.uid} вернулись`);
      assert.ok((h.skills || []).every((s) => !s.level), 'навыки вернулись');
      assert.equal(h.statLevels?.attack, 1, 'улучшения характеристик вернулись');
      assert.deepEqual(h.gear, {}, 'снаряжение вернулось');
    }
  });

  it('пик и снимок обнуляются вместе с ростером', () => {
    // Иначе протухший снимок воскресит старый состав позже — при любой
    // законной потере героя в новом сезоне.
    const user = loaded();
    gameSeason.resetUserForGameSeason(user, Date.now());
    assert.equal(user._heroesSnapshot, undefined);
    assert.equal(user._heroesPeakCount, user.heroes.length);
  });

  it('история арены не переезжает в новый сезон', () => {
    const user = loaded();
    user.pvpLog = [{ id: 'old', attacker: 'кто-то' }];
    gameSeason.resetUserForGameSeason(user, Date.now());
    assert.deepEqual(user.pvpLog, []);
  });
});

/**
 * Награды после вайпа снова можно забрать (2.0.25, жалоба владельца:
 * «награды за вход в игру не берутся»).
 *
 * Вайп обнулял флаги «уже забрано» (dailyClaimedToday, dailyQuests,
 * claimedRankTiers, списки сезонного пропуска), но АНТИ-ПОВТОРНЫЕ МЕТКИ в
 * user.security.claims живут 90 дней, и их он не трогал. Получалась глухая
 * стена: клиент видит «не забрано» и рисует кнопку, сервер отвечает «Награда
 * уже получена» — 400. В проде так сыпались отказы сразу по четырём ручкам:
 * daily/claim, quests/claim, rank/claim и season-pass/claim.
 *
 * Метки, привязанные к настоящим деньгам, чистить нельзя ни при каком сбросе.
 */
describe('после вайпа награды снова доступны', () => {
  const ac = require('../anti-cheat/idempotency');
  const { touchStreak } = require('../daily-streak');
  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

  const claimedUser = () => {
    const user = mkUser([{ uid: 'l', rarity: 'legendary', name: 'Л', level: 20 }]);
    user.loginStreak = 5;
    user.lastLoginDay = today;
    user.dailyClaimedToday = true;
    ac.recordClaim(user, 'daily', `daily_${today}`, {});
    ac.recordClaim(user, 'quest', 'q_battles', {});
    ac.recordClaim(user, 'rank', 'tier_3', {});
    ac.recordClaim(user, 'season_pass', 'day_21_free', {});
    ac.recordClaim(user, 'real_shop', 'order_777', {});
    ac.recordClaim(user, 'token_claim', 'tx_abc', {});
    return user;
  };

  it('дневная награда берётся после вайпа и повторного входа', () => {
    const user = claimedUser();
    gameSeason.resetUserForGameSeason(user, Date.now());
    touchStreak(user, today, yesterday); // /api/init считает серию заново

    // Клиент рисует окно ровно по этим двум полям (canShowDailyLogin).
    assert.equal(user.dailyClaimedToday, false);
    assert.ok((user.loginStreak || 0) >= 1);
    // …и сервер обязан согласиться, а не ответить «Награда уже получена».
    assert.equal(ac.assertNotClaimed(user, 'daily', `daily_${today}`).ok, true);
  });

  it('задания, ранги и сезонный пропуск тоже разблокированы', () => {
    const user = claimedUser();
    gameSeason.resetUserForGameSeason(user, Date.now());
    for (const [type, id] of [['quest', 'q_battles'], ['rank', 'tier_3'], ['season_pass', 'day_21_free']]) {
      assert.equal(ac.assertNotClaimed(user, type, id).ok, true, `${type} остался заблокирован`);
    }
  });

  it('покупки за деньги и выдача токенов НЕ сбрасываются', () => {
    // Иначе вайп становился бы способом получить оплаченное дважды.
    const user = claimedUser();
    gameSeason.resetUserForGameSeason(user, Date.now());
    assert.equal(ac.assertNotClaimed(user, 'real_shop', 'order_777').ok, false);
    assert.equal(ac.assertNotClaimed(user, 'token_claim', 'tx_abc').ok, false);
  });

  it('профиль без блока security не роняет вайп', () => {
    const user = mkUser([{ uid: 'l', rarity: 'legendary', name: 'Л' }]);
    delete user.security;
    assert.doesNotThrow(() => gameSeason.resetUserForGameSeason(user, Date.now()));
  });
});

/**
 * Профили, вайпнутые ДО фикса меток, лечатся сами (2.0.26).
 *
 * 2.0.25 научила вайп чистить анти-повторные метки, но это спасает только
 * будущие сбросы. У тех, кого вайпнули раньше, метка осталась висеть, и награды
 * у них по-прежнему не брались — в проде продолжали сыпаться отказы по
 * daily/claim и season-pass/claim. Владелец: «опять не получается забрать
 * ежедневную награду за вход».
 *
 * Поэтому метки отсекаются ещё и ПО ВРЕМЕНИ: записанная до gameSeasonResetAt
 * стерегла прогресс, которого больше нет. Лечение происходит при первой же
 * проверке (pruneOldClaims внутри assertNotClaimed) — без миграций.
 */
describe('старые метки не блокируют награды после вайпа', () => {
  const ac = require('../anti-cheat/idempotency');
  const today = new Date().toISOString().slice(0, 10);

  const wipedEarlier = () => {
    const user = mkUser([{ uid: 'l', rarity: 'legendary', name: 'Л' }]);
    user.dailyClaimedToday = false;
    user.loginStreak = 1;
    user.gameSeasonResetAt = Date.now();          // вайп только что
    user.security = { claims: {} };
    const before = Date.now() - 3600_000;         // метки — часом РАНЬШЕ вайпа
    for (const [type, id] of [['daily', `daily_${today}`], ['quest', 'q_battles'],
      ['rank', 'tier_3'], ['season_pass', 'day_21_free'],
      ['real_shop', 'order_777'], ['token_claim', 'tx_abc']]) {
      user.security.claims[`${type}:${id}`] = { type, id, at: before };
    }
    return user;
  };

  it('метки старше вайпа перестают блокировать', () => {
    const user = wipedEarlier();
    for (const [type, id] of [['daily', `daily_${today}`], ['quest', 'q_battles'],
      ['rank', 'tier_3'], ['season_pass', 'day_21_free']]) {
      assert.equal(ac.assertNotClaimed(user, type, id).ok, true, `${type} остался заблокирован`);
    }
  });

  it('деньги защищены и здесь: покупки и токены не воскресают', () => {
    const user = wipedEarlier();
    assert.equal(ac.assertNotClaimed(user, 'real_shop', 'order_777').ok, false);
    assert.equal(ac.assertNotClaimed(user, 'token_claim', 'tx_abc').ok, false);
  });

  it('метка, записанная ПОСЛЕ вайпа, продолжает защищать от повтора', () => {
    // Иначе вместе с лечением мы бы сняли защиту от двойного клика.
    const user = wipedEarlier();
    ac.recordClaim(user, 'daily', 'daily_fresh', {});
    assert.equal(ac.assertNotClaimed(user, 'daily', 'daily_fresh').ok, false);
  });

  it('профиль без вайпа в истории работает как раньше', () => {
    const user = mkUser([{ uid: 'l', rarity: 'legendary', name: 'Л' }]);
    delete user.gameSeasonResetAt;
    ac.recordClaim(user, 'daily', 'daily_x', {});
    assert.equal(ac.assertNotClaimed(user, 'daily', 'daily_x').ok, false, 'без вайпа метка обязана держать');
  });
});
