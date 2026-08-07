const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const {
  ECON_DAY_CRYSTAL_CAP_TOTAL,
  REFERRAL_DAILY_CRYSTAL_CAP,
  GOLD_SUMMON_DAILY_LIMIT,
  PASSIVE_OFFLINE_CAP_HOURS,
  PASSIVE_OFFLINE_CAP_SECONDS,
  PASSIVE_OFFLINE_CAP_HOURS_NEW,
  PASSIVE_OFFLINE_CAP_SECONDS_NEW,
  NEWCOMER_GRACE_DAYS,
  REFERRAL_QUALIFY_LEVEL,
  REFERRAL_QUALIFY_WINS,
  ensureCrystalEconomyDay,
  capRewardCrystals,
  capReferralCrystals,
  ensureGoldSummonDay,
  goldSummonLeft,
  publicGoldSummonStatus,
  referralMeetsQualification,
  isNewcomerAccount,
  capOfflineSeconds,
} = require('../economy-limits');

const SERVER_SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

const DAY1 = Date.UTC(2026, 0, 15, 12);
const DAY2 = Date.UTC(2026, 0, 16, 1);

describe('единый дневной кап наградных алмазов (500💎, без корзин)', () => {
  it('кap is exactly 500 per day', () => {
    assert.equal(ECON_DAY_CRYSTAL_CAP_TOTAL, 500);
  });

  it('grants up to the cap, then stops — источник не имеет значения', () => {
    const user = {};
    // Раньше это были разные «корзины» (pve/wheel/quests) — теперь один общий кап.
    assert.equal(capRewardCrystals(user, 50, DAY1), 50);   // 50
    assert.equal(capRewardCrystals(user, 30, DAY1), 30);   // 80
    assert.equal(capRewardCrystals(user, 400, DAY1), 400); // 480
    assert.equal(capRewardCrystals(user, 50, DAY1), 20, 'сверх 500 обрезается до остатка'); // 500
    assert.equal(capRewardCrystals(user, 10, DAY1), 0, 'кап исчерпан');
    assert.equal(ensureCrystalEconomyDay(user, DAY1).total, 500);
  });

  it('resets on the next UTC day', () => {
    const user = {};
    capRewardCrystals(user, 500, DAY1);
    assert.equal(capRewardCrystals(user, 1, DAY1), 0);
    assert.equal(capRewardCrystals(user, 50, DAY2), 50);
  });

  it('never grants negative or fractional junk', () => {
    const user = {};
    assert.equal(capRewardCrystals(user, 0, DAY1), 0);
    assert.equal(capRewardCrystals(user, -5, DAY1), 0);
    assert.equal(capRewardCrystals(user, 7.9, DAY1), 7);
  });
});

describe('потолка реферальных алмазов нет (1.9.44)', () => {
  // Решение владельца: сколько друзей прошли барьер — за столько и платим.
  // Раньше стояли два ограничения сразу (свой реферальный кап и общий кап
  // наградных алмазов), и приведший четверых за день получал меньше, чем
  // обещал профиль, — а понять почему было неоткуда.
  it('константа читается как «без ограничения»', () => {
    assert.equal(REFERRAL_DAILY_CRYSTAL_CAP, 0);
  });

  it('сколько бы друзей ни пришло за день — платим за всех', () => {
    const user = {};
    for (let i = 0; i < 10; i += 1) {
      assert.equal(capReferralCrystals(user, 150, DAY1), 150, `друг №${i + 1}`);
    }
  });

  it('общий кап 500💎/день реферальные алмазы НЕ режет', () => {
    // Иначе потолок вернулся бы с другой стороны и «без ограничения» стало бы
    // неправдой: четвёртый друг молча приносил бы меньше остальных.
    const user = {};
    capRewardCrystals(user, 500, DAY1); // общий дневной кап уже выбран
    assert.equal(capReferralCrystals(user, 150, DAY1), 150);
  });

  it('счётчик за день ведётся — он нужен админке и разбору жалоб', () => {
    const user = {};
    capReferralCrystals(user, 150, DAY1);
    capReferralCrystals(user, 150, DAY1);
    assert.equal(user.referralCrystalDay.amount, 300);
  });

  it('мусор на входе награды не даёт', () => {
    const user = {};
    assert.equal(capReferralCrystals(user, 0, DAY1), 0);
    assert.equal(capReferralCrystals(user, -5, DAY1), 0);
  });
});

describe('золотой алтарь — дневной лимит 30 призывов', () => {
  it('limit is exactly 30 pulls per day', () => {
    assert.equal(GOLD_SUMMON_DAILY_LIMIT, 30);
  });

  it('fresh user has the full limit, ×10 spends ten pulls', () => {
    const user = {};
    assert.equal(goldSummonLeft(user, DAY1), 30);
    const day = ensureGoldSummonDay(user, DAY1);
    day.pulls += 10; // призыв ×10
    assert.equal(goldSummonLeft(user, DAY1), 20);
    day.pulls += 10;
    day.pulls += 10; // три мульти-призыва = весь лимит
    assert.equal(goldSummonLeft(user, DAY1), 0);
  });

  it('resets on the next UTC day', () => {
    const user = {};
    ensureGoldSummonDay(user, DAY1).pulls = 30;
    assert.equal(goldSummonLeft(user, DAY1), 0);
    assert.equal(goldSummonLeft(user, DAY2), 30);
  });

  it('public status has limit/used/left + pity (1.4.8) + cost (1.8.2)', () => {
    const user = {};
    ensureGoldSummonDay(user, DAY1).pulls = 12;
    assert.deepEqual(publicGoldSummonStatus(user, DAY1), {
      limit: 30,
      used: 12,
      left: 18,
      pity: 0,
      pityMax: 40,
      // 1.8.2: цена призыва с сервера (200К/2М🪙), клиент не зеркалит константу.
      cost: { single: 200000, multi: 2000000 },
    });
    user.goldSummonPity = 7;
    assert.equal(publicGoldSummonStatus(user, DAY1).pity, 7);
  });

  it('route /api/summon/gold enforces the limit and returns GOLD_SUMMON_DAILY_LIMIT', () => {
    const routeStart = SERVER_SRC.indexOf("app.post('/api/summon/gold'");
    assert.ok(routeStart > 0, 'gold summon route exists');
    const route = SERVER_SRC.slice(routeStart, routeStart + 2500);
    assert.ok(route.includes('GOLD_SUMMON_DAILY_LIMIT'), 'route checks the daily limit');
    assert.ok(route.includes("code: 'GOLD_SUMMON_DAILY_LIMIT'"), 'route returns a clear error code');
    assert.ok(route.includes('ensureGoldSummonDay'), 'route tracks pulls in the profile');
    assert.ok(route.includes('publicGoldSummonStatus'), 'route returns the remaining pulls');
  });
});

describe('реферальная квалификация — уровень Лорда 15 + 5 побед', () => {
  // 1.9.44 (решение владельца): друг засчитывается на 15 уровне Лорда, было 6.
  // Второе условие, 5 побед, оставлено: живому игроку к 15 уровню оно не мешает,
  // но не даёт пройти барьер одними донатами в казну — они тоже дают опыт Лорда.
  it('barrier constants are 15 and 5', () => {
    assert.equal(REFERRAL_QUALIFY_LEVEL, 15);
    assert.equal(REFERRAL_QUALIFY_WINS, 5);
  });

  it('qualifies only when BOTH conditions are met', () => {
    assert.equal(referralMeetsQualification({ lordLevel: 15, wins: 5 }), true);
    assert.equal(referralMeetsQualification({ lordLevel: 20, wins: 12 }), true);
    assert.equal(referralMeetsQualification({ lordLevel: 14, wins: 100 }), false, 'уровень ниже 15');
    assert.equal(referralMeetsQualification({ lordLevel: 6, wins: 50 }), false, 'прежний барьер 6 больше не проходит');
    assert.equal(referralMeetsQualification({ lordLevel: 15, wins: 4 }), false, 'побед меньше 5');
    assert.equal(referralMeetsQualification({ lordLevel: 15, wins: 0 }), false, 'уровень без боёв (донаты в казну) не проходит');
    assert.equal(referralMeetsQualification({}), false);
  });

  it('server.js gates qualification through referralMeetsQualification', () => {
    assert.ok(SERVER_SRC.includes('user.referralPending && referralMeetsQualification(user)'),
      'addLordXpServer must check both level and wins');
  });
});

describe('оффлайн-кап пассивного дохода — 12 часов', () => {
  it('cap is exactly 12 hours', () => {
    assert.equal(PASSIVE_OFFLINE_CAP_HOURS, 12);
    assert.equal(PASSIVE_OFFLINE_CAP_SECONDS, 12 * 3600);
  });

  it('seconds above the cap are clipped, below pass through', () => {
    const user = {}; // без createdAt — обычный кап
    assert.equal(capOfflineSeconds(user, 13 * 3600), 12 * 3600);
    assert.equal(capOfflineSeconds(user, 7 * 24 * 3600), 12 * 3600, 'неделя оффлайна = те же 12ч');
    assert.equal(capOfflineSeconds(user, 3600), 3600);
    assert.equal(capOfflineSeconds(user, 0), 0);
    assert.equal(capOfflineSeconds(user, -10), 0);
    assert.equal(capOfflineSeconds(user, NaN), 0);
  });

  it('applyPassiveIncome applies the cap and exposes the clipped flag', () => {
    const fnStart = SERVER_SRC.indexOf('function applyPassiveIncome(user)');
    assert.ok(fnStart > 0);
    const fn = SERVER_SRC.slice(fnStart, fnStart + 1200);
    assert.ok(fn.includes('capOfflineSeconds'), 'passive income must be clipped by the offline cap');
    assert.ok(fn.includes('passiveIncomeCapped'), 'client must see that income was clipped');
  });

  it('publicState exposes goldSummonLeft and passiveIncomeCapped', () => {
    const fnStart = SERVER_SRC.indexOf('function publicState(user');
    assert.ok(fnStart > 0);
    // Окно с запасом: publicState растёт от версии к версии (в 1.9.73 туда
    // добавилась сводка витрины), и жёсткие 4000 символов уже отрезали
    // passiveIncomeCapped — тест падал на честной правке.
    const fn = SERVER_SRC.slice(fnStart, fnStart + 12000);
    assert.ok(fn.includes('goldSummonLeft'), 'altar remaining pulls go to the client');
    assert.ok(fn.includes('passiveIncomeCapped'), 'offline-cap flag goes to the client');
  });
});

describe('newcomer grace (1.4.5) — аккаунтам младше 7 дней оффлайн-кап 24 часа', () => {
  const NOW = Date.UTC(2026, 0, 15, 12);
  const DAY_MS = 24 * 3600 * 1000;

  it('grace constants: 24 hours for accounts younger than 7 days', () => {
    assert.equal(PASSIVE_OFFLINE_CAP_HOURS_NEW, 24);
    assert.equal(PASSIVE_OFFLINE_CAP_SECONDS_NEW, 24 * 3600);
    assert.equal(NEWCOMER_GRACE_DAYS, 7);
  });

  it('isNewcomerAccount определяет возраст по user.createdAt', () => {
    assert.equal(isNewcomerAccount({ createdAt: NOW - 3 * DAY_MS }, NOW), true, '3 дня — новичок');
    assert.equal(isNewcomerAccount({ createdAt: NOW - (7 * DAY_MS - 1) }, NOW), true, 'почти 7 дней — ещё новичок');
    assert.equal(isNewcomerAccount({ createdAt: NOW - 7 * DAY_MS }, NOW), false, 'ровно 7 дней — уже нет');
    assert.equal(isNewcomerAccount({ createdAt: NOW - 30 * DAY_MS }, NOW), false, 'месяц — ветеран');
    assert.equal(isNewcomerAccount({}, NOW), false, 'без createdAt — консервативно не новичок');
    assert.equal(isNewcomerAccount(null, NOW), false);
  });

  it('новичку неделя оффлайна обрезается до 24ч, ветерану — до 12ч', () => {
    const newcomer = { createdAt: NOW - 2 * DAY_MS };
    const veteran = { createdAt: NOW - 30 * DAY_MS };
    assert.equal(capOfflineSeconds(newcomer, 7 * 24 * 3600, NOW), 24 * 3600);
    assert.equal(capOfflineSeconds(newcomer, 13 * 3600, NOW), 13 * 3600, '13ч целиком проходят новичку');
    assert.equal(capOfflineSeconds(veteran, 7 * 24 * 3600, NOW), 12 * 3600);
    assert.equal(capOfflineSeconds(veteran, 13 * 3600, NOW), 12 * 3600);
  });

  it('applyPassiveIncome передаёт user в capOfflineSeconds', () => {
    const fnStart = SERVER_SRC.indexOf('function applyPassiveIncome(user)');
    assert.ok(fnStart > 0);
    const fn = SERVER_SRC.slice(fnStart, fnStart + 1200);
    assert.ok(fn.includes('capOfflineSeconds(user, rawSec)'), 'offline cap must account for account age');
  });
});
