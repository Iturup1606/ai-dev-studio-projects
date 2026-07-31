// Сезонный пропуск на уровнях (1.9.28, пакет season-pass-ui-pack-v1).
//
// Пропуск переехал с календаря (30 дней) на прогресс за игру: 40 уровней по
// 400 XP. Здесь закреплены ровно те числа, которые обещает SEASON_PASS_BALANCE.md
// пакета — если правка таблицы уведёт экономику, тест это поймает.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const L = require('../season-pass-levels');

/** Накопительные итоги: спека описывает Gold «включая Free», Diamond — «включая всё». */
function cumulative() {
  const free = L.trackTotals('free');
  const gold = L.trackTotals('gold');
  const diamond = L.trackTotals('diamond');
  const keys = new Set([...Object.keys(free), ...Object.keys(gold), ...Object.keys(diamond)]);
  const out = {};
  for (const k of keys) {
    const f = free[k] || 0;
    const g = f + (gold[k] || 0);
    out[k] = { free: f, gold: g, diamond: g + (diamond[k] || 0) };
  }
  return out;
}

describe('структура пропуска', () => {
  it('40 уровней по 400 XP — 16 000 XP до финала', () => {
    assert.equal(L.LEVELS, 40);
    assert.equal(L.XP_PER_LEVEL, 400);
    assert.equal(L.XP_TOTAL, 16000);
    assert.equal(L.SEASON_PASS_LEVELS.length, 40);
  });

  it('уровень считается по XP, Diamond даёт восемь уровней сразу', () => {
    assert.equal(L.levelFromXp(0), 0);
    assert.equal(L.levelFromXp(399), 0);
    assert.equal(L.levelFromXp(400), 1);
    assert.equal(L.levelFromXp(6800), 17);
    assert.equal(L.levelFromXp(6800, { diamond: true }), 25, 'фора Diamond — ровно 8 уровней');
    assert.equal(L.levelFromXp(999999), 40, 'выше сорокового не поднимаемся');
    assert.equal(L.levelFromXp(L.XP_TOTAL, { diamond: true }), 40, 'фора не пробивает потолок');
  });

  it('шкала показывает прогресс внутри уровня', () => {
    assert.deepEqual(L.levelProgress(6880), { inLevel: 80, perLevel: 400 });
    assert.deepEqual(L.levelProgress(0), { inLevel: 0, perLevel: 400 });
  });

  it('после финала — сундук за каждые 800 XP, не больше десяти за сезон', () => {
    assert.equal(L.bonusChestsEarned(L.XP_TOTAL), 0);
    assert.equal(L.bonusChestsEarned(L.XP_TOTAL + 799), 0);
    assert.equal(L.bonusChestsEarned(L.XP_TOTAL + 800), 1);
    assert.equal(L.bonusChestsEarned(L.XP_TOTAL + 4000), 5);
    assert.equal(L.bonusChestsEarned(L.XP_TOTAL + 100000), L.BONUS_MAX_PER_SEASON);
    assert.equal(L.BONUS_MAX_PER_DAY, 1, 'не больше одного сундука в сутки');
  });

  it('XP даётся за разные режимы, а не за один', () => {
    // Спека прямо требует: «прогресс должен начисляться за разные режимы игры».
    assert.deepEqual(L.XP_SOURCES, {
      dailyQuest: 50,
      dailyFive: 150,
      weeklyQuest: 250,
      seasonQuest: 500,
      worldBossWeekly: 250,
      allianceWeekly: 250,
    });
  });
});

describe('бюджеты сезона совпадают со спекой', () => {
  const TARGET = {
    gold: { free: 350000, gold: 900000, diamond: 1800000 },
    wood: { free: 75000, gold: 220000, diamond: 500000 },
    stone: { free: 60000, gold: 180000, diamond: 420000 },
    iron: { free: 45000, gold: 130000, diamond: 320000 },
    heroDust: { free: 150, gold: 600, diamond: 1200 },
    bloodRubies: { free: 75, gold: 250, diamond: 650 },
    summonCards: { free: 10, gold: 32, diamond: 55 },
    crystals: { free: 75, gold: 250, diamond: 750 },
  };

  const totals = cumulative();
  for (const [res, expected] of Object.entries(TARGET)) {
    it(`${res}: ${expected.free} / ${expected.gold} / ${expected.diamond}`, () => {
      assert.deepEqual(totals[res], expected, 'таблица наград разошлась с балансом пакета');
    });
  }

  it('каждая дорожка перекрывает предыдущую по всем ресурсам', () => {
    // Иначе покупатель дорогой дорожки получал бы меньше дешёвой — этим уже
    // ловились прошлые версии пропуска.
    for (const [res, t] of Object.entries(totals)) {
      assert.ok(t.gold >= t.free, `${res}: gold не должен проигрывать free`);
      assert.ok(t.diamond >= t.gold, `${res}: diamond не должен проигрывать gold`);
    }
  });
});

describe('вехи и мягкие ресурсы', () => {
  it('вехи 10/20/30/40 отдают экипировку, сундуки и героев', () => {
    assert.deepEqual(L.rewardForLevel(10, 'free'), { gear: 'rare' });
    assert.deepEqual(L.rewardForLevel(20, 'gold'), { gearChoice: 'epic' });
    assert.deepEqual(L.rewardForLevel(20, 'diamond'), { gearChoice: 'legendary' });
    assert.deepEqual(L.rewardForLevel(30, 'diamond'), { cosmetic: 'hero_skin_exclusive' });
    assert.deepEqual(L.rewardForLevel(40, 'free'), { heroChoice: 'rare' });
  });

  it('финал Diamond — ОДИН легендарный герой и рамка', () => {
    // Спека: «Diamond не должен выдавать второго гарантированного легендарного».
    const finale = L.rewardForLevel(40, 'diamond');
    assert.equal(finale.heroChoice, 'legendary');
    assert.equal(finale.cosmetic, 'season_frame');
    const legendaryHeroes = L.SEASON_PASS_LEVELS
      .filter((r) => r.diamond?.heroChoice === 'legendary' || r.diamond?.hero === 'legendary').length;
    assert.equal(legendaryHeroes, 1, 'легендарный герой на дорожке diamond ровно один');
  });

  it('мягкие ресурсы выдаются в основном до 30 уровня', () => {
    // Они сбрасываются в конце сезона: давать их под занавес — обман игрока.
    const soft = (from, to, track) => L.SEASON_PASS_LEVELS
      .filter((r) => r.level >= from && r.level <= to)
      .reduce((s, r) => s + (r[track].gold || 0) + (r[track].wood || 0) + (r[track].stone || 0) + (r[track].iron || 0), 0);
    for (const track of L.TRACKS) {
      const early = soft(1, 30, track);
      const late = soft(31, 40, track);
      assert.ok(early > late * 4, `${track}: слишком много мягких ресурсов после 30 уровня`);
    }
  });

  it('ни один уровень не остаётся пустым ни на одной дорожке', () => {
    for (const row of L.SEASON_PASS_LEVELS) {
      for (const track of L.TRACKS) {
        assert.ok(Object.keys(row[track] || {}).length > 0, `уровень ${row.level}, дорожка ${track} — пусто`);
      }
    }
  });
});

describe('переезд с дневной модели и купленные пропуска', () => {
  const sp = require('../season-pass');

  it('прогресс старой модели превращается в XP по забранным дням', () => {
    // Игрок текущего сезона со старой структурой: шесть забранных дней должны
    // стать шестью уровнями, иначе после обновления он начал бы с нуля.
    const info = sp.seasonPassInfo();
    const user = {
      id: 'u_mig',
      seasonPass: {
        seasonId: info.seasonPassId,
        tier: 'gold',
        claimed: { free: [1, 2, 3, 4, 5, 6], gold: [1, 2, 3], diamond: [] },
      },
    };
    sp.ensureSeasonPassUser(user);
    assert.equal(user.seasonPass.xp, 6 * L.XP_PER_LEVEL);
    assert.equal(sp.seasonPassLevel(user), 6);
  });

  it('купленная дорожка переживает смену сезона (решение владельца)', () => {
    // «Кто купил пассы — у тех новый пасс будет доступен»: деньги, уплаченные
    // за Gold/Diamond, не должны сгорать вместе с сезоном.
    const user = {
      id: 'u_paid',
      seasonPass: { seasonId: 'sp_old_season', tier: 'diamond', xp: 9000, claimed: { free: [], gold: [], diamond: [] } },
    };
    sp.ensureSeasonPassUser(user);
    assert.equal(user.seasonPass.tier, 'diamond', 'дорожка осталась купленной');
    assert.equal(user.seasonPass.purchasedTier, 'diamond');
    assert.equal(user.seasonPass.xp, 0, 'а вот прогресс нового сезона — с нуля');
    assert.deepEqual(user.seasonPass.claimed, { free: [], gold: [], diamond: [] });
  });

  it('бесплатный игрок в новом сезоне остаётся на free', () => {
    const user = {
      id: 'u_free',
      seasonPass: { seasonId: 'sp_old_season', tier: 'free', xp: 5000, claimed: { free: [1], gold: [], diamond: [] } },
    };
    sp.ensureSeasonPassUser(user);
    assert.equal(user.seasonPass.tier, 'free');
    assert.equal(user.seasonPass.purchasedTier, undefined, 'бесплатному покупку не приписываем');
  });

  it('магазин помечает покупку, чтобы она пережила сезон', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const src = fs.readFileSync(path.join(__dirname, '..', 'shop-fulfillment.js'), 'utf8');
    const idx = src.indexOf('if (reward.seasonPassTier) {');
    const block = src.slice(idx, idx + 900);
    assert.match(block, /purchasedTier/, 'фулфилл обязан запоминать купленную дорожку');
  });
});

describe('начисление XP', () => {
  const sp = require('../season-pass');

  it('ежедневное задание даёт 50 XP, «5 из 7» — разовые 150 за день', () => {
    const user = { id: 'u_xp' };
    assert.equal(sp.addSeasonPassXp(user, 'dailyQuest'), 50);
    assert.equal(sp.addSeasonPassXp(user, 'dailyQuest'), 50, 'каждое задание считается отдельно');
    assert.equal(sp.addSeasonPassXp(user, 'dailyFive'), 150);
    assert.equal(sp.addSeasonPassXp(user, 'dailyFive'), 0, 'бонус за пятое задание — раз в день');
    assert.equal(user.seasonPass.xp, 250);
  });

  it('недельные цели босса и альянса дают по 250 XP раз в неделю', () => {
    const user = { id: 'u_week' };
    assert.equal(sp.addSeasonPassXp(user, 'worldBossWeekly'), 250);
    assert.equal(sp.addSeasonPassXp(user, 'worldBossWeekly'), 0);
    assert.equal(sp.addSeasonPassXp(user, 'allianceWeekly'), 250);
    assert.equal(sp.addSeasonPassXp(user, 'allianceWeekly'), 0);
    assert.equal(user.seasonPass.xp, 500);
  });

  it('журнал разовых источников не растёт бесконечно', () => {
    const user = { id: 'u_log' };
    for (let i = 0; i < 200; i += 1) sp.addSeasonPassXp(user, 'dailyFive', { now: Date.now() + i * 86400000 });
    assert.ok(user.seasonPass.xpLog.length <= 80, 'хвост журнала обрезается');
  });

  it('XP начисляется из игровых событий, а не только из тестов', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const quests = fs.readFileSync(path.join(__dirname, '..', 'routes', 'quests.js'), 'utf8');
    assert.match(quests, /addSeasonPassXp\(user, 'dailyQuest'\)/, 'ежедневки должны давать XP');
    assert.match(quests, /addSeasonPassXp\(user, 'dailyFive'\)/);
    const boss = fs.readFileSync(path.join(__dirname, '..', 'routes', 'world-boss.js'), 'utf8');
    assert.match(boss, /addSeasonPassXp\(user, 'worldBossWeekly'\)/, 'мировой босс должен давать XP');
    const alliance = fs.readFileSync(path.join(__dirname, '..', 'alliance.js'), 'utf8');
    assert.match(alliance, /addSeasonPassXp\(user, 'allianceWeekly'/, 'альянс должен давать XP');
  });
});

describe('бонусный сундук после финала', () => {
  const sp = require('../season-pass');

  it('выдаётся не чаще одного раза в сутки', () => {
    const user = { id: 'u_bonus' };
    sp.ensureSeasonPassUser(user);
    user.seasonPass.xp = L.XP_TOTAL + L.BONUS_XP_STEP * 3; // заработано три
    const now = Date.now();
    assert.equal(sp.claimBonusChest(user, now).ok, true);
    assert.equal(sp.claimBonusChest(user, now).ok, false, 'второй сундук в тот же день — нет');
    assert.equal(sp.claimBonusChest(user, now + 86400000).ok, true, 'на следующий день — можно');
  });

  it('нельзя забрать незаработанный сундук', () => {
    const user = { id: 'u_bonus2' };
    sp.ensureSeasonPassUser(user);
    user.seasonPass.xp = L.XP_TOTAL; // ровно финал, бонусов ещё нет
    assert.equal(sp.claimBonusChest(user).ok, false);
  });
});

describe('незабранное после сезона уходит письмом', () => {
  const sp = require('../season-pass');
  const gameSeason = require('../game-season');

  const paidUser = () => ({
    id: 'u_mail',
    resources: { gold: 1000, wood: 0, stone: 0, iron: 0 },
    mailbox: [],
    seasonPass: {
      seasonId: sp.seasonPassInfo().seasonPassId,
      tier: 'diamond',
      xp: 8000,
      xpLog: [],
      claimed: { free: [], gold: [], diamond: [] },
    },
  });

  it('письмо содержит только то, что переживает сезонный сброс', () => {
    // Требование пакета: «незабранные награды после сезона автоматически
    // отправлять в почту». Но мягкие ресурсы сезон обнуляет, и письмо с ними
    // было бы обходом сброса — поэтому в конверте только долгоживущее.
    const user = paidUser();
    gameSeason.rolloverUserSeason(user, Date.now());
    const mail = (user.mailbox || []).find((m) => m.source === 'season_pass_leftovers');
    assert.ok(mail, 'письмо с остатками пропуска должно прийти');
    for (const soft of ['gold', 'wood', 'stone', 'iron']) {
      assert.ok(!(soft in mail.rewards), `${soft} не должен уезжать письмом — он всё равно обнуляется`);
    }
    assert.ok(mail.rewards.crystals > 0 && mail.rewards.bloodRubies > 0, 'алмазы и рубины сохраняются');
  });

  it('письмо переживает чистку ящика при смене сезона', () => {
    // Наградные письма прошлого сезона удаляются — наше должно добавляться
    // ПОСЛЕ фильтра, иначе оно исчезало бы вместе с ними.
    const user = paidUser();
    user.mailbox = [{ id: 'old', rewards: { gold: 5000 }, createdAt: 1 }];
    gameSeason.rolloverUserSeason(user, Date.now());
    assert.ok(!user.mailbox.some((m) => m.id === 'old'), 'старое наградное письмо удалено');
    assert.ok(user.mailbox.some((m) => m.source === 'season_pass_leftovers'), 'а новое — на месте');
  });

  it('игроку без незабранного письмо не приходит', () => {
    // Именно free с нулём XP: у Diamond даже при нулевом опыте есть восемь
    // уровней форы, и награды на них — законный остаток.
    const user = paidUser();
    user.seasonPass.tier = 'free';
    user.seasonPass.xp = 0;
    gameSeason.rolloverUserSeason(user, Date.now());
    assert.ok(!(user.mailbox || []).some((m) => m.source === 'season_pass_leftovers'));
  });

  it('почта умеет выдавать рубины (иначе 650 за сезон терялись бы)', () => {
    const { REWARD_LIMITS } = require('../mail-system');
    assert.ok(REWARD_LIMITS.bloodRubies > 0, 'рубины должны быть в списке наград письма');
    const fs = require('node:fs');
    const path = require('node:path');
    const src = fs.readFileSync(path.join(__dirname, '..', 'mail-system.js'), 'utf8');
    assert.match(src, /addBloodRubies\(user, bloodRubies, 'mail_reward'\)/, 'рубины идут мимо ресурсного леджера');
  });
});
