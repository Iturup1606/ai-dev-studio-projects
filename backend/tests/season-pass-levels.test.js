// Таблица наград сезонного пропуска (1.9.29).
//
// Механика дневная: 30 дней сезона, строка открывается календарём (решение
// владельца «верни систему старого пасса на 30 дней с новыми наградами»).
// Здесь закреплены числа из SEASON_PASS_BALANCE.md пакета — если правка
// таблицы уведёт экономику, тест это поймает.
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
  it('30 дней сезона, по строке на день', () => {
    assert.equal(L.LEVELS, 30);
    assert.equal(L.SEASON_PASS_LEVELS.length, 30);
    assert.deepEqual(L.SEASON_PASS_LEVELS.map((r) => r.level), Array.from({ length: 30 }, (_, i) => i + 1));
  });

  it('уровневой механики и XP в пропуске нет', () => {
    // Их убрали вместе с возвратом к календарю: остались только дни.
    assert.equal(L.XP_SOURCES, undefined);
    assert.equal(L.levelFromXp, undefined);
    assert.equal(L.bonusChestsEarned, undefined);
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
  it('вехи 1/10/20/30 отдают экипировку, сундуки и героев', () => {
    assert.deepEqual(L.rewardForLevel(1, 'free'), { gear: 'rare' });
    assert.deepEqual(L.rewardForLevel(10, 'free'), { chest: 'rare' });
    assert.deepEqual(L.rewardForLevel(20, 'gold'), { heroChoice: 'epic' });
    assert.deepEqual(L.rewardForLevel(20, 'diamond'), { gearChoice: 'legendary' });
    assert.deepEqual(L.rewardForLevel(30, 'free'), { heroChoice: 'rare' });
  });

  it('финал Diamond — ОДИН легендарный герой и рамка', () => {
    // Спека: «Diamond не должен выдавать второго гарантированного легендарного».
    const finale = L.rewardForLevel(30, 'diamond');
    assert.equal(finale.heroChoice, 'legendary');
    assert.equal(finale.cosmetic, 'season_frame');
    const legendaryHeroes = L.SEASON_PASS_LEVELS
      .filter((r) => r.diamond?.heroChoice === 'legendary' || r.diamond?.hero === 'legendary').length;
    assert.equal(legendaryHeroes, 1, 'легендарный герой на дорожке diamond ровно один');
  });

  it('мягкие ресурсы идут в основном в первые три четверти сезона', () => {
    // Они сбрасываются в конце сезона: давать их под занавес — обман игрока.
    const soft = (from, to, track) => L.SEASON_PASS_LEVELS
      .filter((r) => r.level >= from && r.level <= to)
      .reduce((s, r) => s + (r[track].gold || 0) + (r[track].wood || 0) + (r[track].stone || 0) + (r[track].iron || 0), 0);
    for (const track of L.TRACKS) {
      assert.ok(soft(1, 22, track) > soft(23, 30, track), `${track}: хвост сезона перевешивает начало`);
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

  it('купленная дорожка переживает смену сезона (решение владельца)', () => {
    // «Кто купил пассы — у тех новый пасс будет доступен»: деньги, уплаченные
    // за Gold/Diamond, не должны сгорать вместе с сезоном.
    const user = {
      id: 'u_paid',
      seasonPass: { seasonId: 'sp_old_season', tier: 'diamond', claimed: { free: [1, 2], gold: [1], diamond: [] } },
    };
    sp.ensureSeasonPassUser(user);
    assert.equal(user.seasonPass.tier, 'diamond', 'дорожка осталась купленной');
    assert.equal(user.seasonPass.purchasedTier, 'diamond');
    assert.deepEqual(user.seasonPass.claimed, { free: [], gold: [], diamond: [] });
  });

  it('бесплатный игрок в новом сезоне остаётся на free', () => {
    const user = {
      id: 'u_free',
      seasonPass: { seasonId: 'sp_old_season', tier: 'free', claimed: { free: [1], gold: [], diamond: [] } },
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
    // Дни открываются календарём, поэтому «нечего забирать» — это игрок,
    // забравший всё прошедшее, а не игрок с нулевым прогрессом.
    const user = paidUser();
    user.seasonPass.tier = 'free';
    const today = sp.seasonPassInfo().currentDay;
    user.seasonPass.claimed.free = Array.from({ length: today }, (_, i) => i + 1);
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
