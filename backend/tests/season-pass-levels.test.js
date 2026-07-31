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
