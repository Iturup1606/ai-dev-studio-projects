/**
 * Сезонный пропуск на УРОВНЯХ (1.9.28, пакет season-pass-ui-pack-v1).
 *
 * Было: 30 дней, награда открывалась просто по календарю — играешь или нет,
 * прогресс шёл сам. Стало: 40 уровней по 400 XP, а XP даётся за игру
 * (задания, мировой босс, альянс). Это и есть смысл пропуска из спеки: «прогресс
 * должен начисляться за разные режимы игры».
 *
 * СПЕКА (SEASON_PASS_BALANCE.md пакета):
 *  • 30 дней сезона, 40 уровней, 400 XP за уровень — 16 000 XP до финала;
 *  • после 40-го — бонусный сундук за каждые 800 XP, не больше одного в сутки
 *    и десяти за сезон;
 *  • Diamond даёт 8 уровней сразу и включает в себя Free и Gold;
 *  • покупка РЕТРОАКТИВНА: открывает все уже достигнутые уровни;
 *  • незабранное после сезона уходит письмом (см. season-pass-mail в server.js).
 *
 * Суммарные бюджеты сезона (тоже из спеки) проверяются тестом, чтобы правка
 * таблицы не увела экономику: Free 350K золота, Gold 900K, Diamond 1.8M и так
 * далее по каждому ресурсу.
 */

const LEVELS = 40;
const XP_PER_LEVEL = 400;
const XP_TOTAL = LEVELS * XP_PER_LEVEL;

/** Бонусные сундуки после финала: 800 XP за штуку, ≤1 в сутки, ≤10 за сезон. */
const BONUS_XP_STEP = 800;
const BONUS_MAX_PER_DAY = 1;
const BONUS_MAX_PER_SEASON = 10;

/** Diamond стартует с восьми уровней — прямое требование спеки. */
const DIAMOND_HEAD_START = 8;

/** XP за источники прогресса. */
const XP_SOURCES = {
  dailyQuest: 50,        // каждое ежедневное задание
  dailyFive: 150,        // выполнить 5 из 7 заданий за день
  weeklyQuest: 250,      // недельное задание
  seasonQuest: 500,      // сезонное задание
  worldBossWeekly: 250,  // недельная цель мирового босса
  allianceWeekly: 250,   // недельная цель альянса
};

const TRACKS = ['free', 'gold', 'diamond'];

/**
 * Целевые бюджеты сезона из SEASON_PASS_BALANCE.md.
 *
 * В спеке колонки НАКОПИТЕЛЬНЫЕ («Gold Pass, включая Free»), а таблица наград
 * хранит собственную линию каждой дорожки — поэтому здесь разности. Итоги
 * сверяет тест: сумма линий должна дать ровно цифры спеки.
 */
const TRACK_BUDGET = {
  free: { gold: 350000, wood: 75000, stone: 60000, iron: 45000, heroDust: 150, bloodRubies: 75, summonCards: 10, crystals: 75 },
  gold: { gold: 550000, wood: 145000, stone: 120000, iron: 85000, heroDust: 450, bloodRubies: 175, summonCards: 22, crystals: 175 },
  // У Diamond 60 рубинов выдаёт веха 10-го уровня — вычитаем их из линии,
  // иначе сезонный итог перевалил бы за 650 из спеки.
  diamond: { gold: 900000, wood: 280000, stone: 240000, iron: 190000, heroDust: 600, bloodRubies: 340, summonCards: 23, crystals: 500 },
};

/** Уровни-вехи: там особые награды (экипировка, сундуки, герои), не ресурсы. */
const MILESTONES = [10, 20, 30, 40];

/**
 * Разложить бюджет по уровням с заданными весами.
 *
 * Остаток от округления добираем на последнем уровне выборки: иначе сумма
 * таблицы уезжала бы от спеки на десятки тысяч золота, и «350K» в описании
 * пропуска было бы неправдой.
 */
function distribute(total, levels, weightOf) {
  const weights = levels.map(weightOf);
  const sum = weights.reduce((a, b) => a + b, 0) || 1;
  const out = {};
  let spent = 0;
  levels.forEach((lvl, i) => {
    const share = i === levels.length - 1 ? total - spent : Math.round((total * weights[i]) / sum);
    out[lvl] = share;
    spent += share;
  });
  return out;
}

/**
 * Таблица наград по уровням.
 *
 * Мягкие ресурсы идут в основном до 30-го уровня: по спеке они сбрасываются в
 * конце сезона, и выдавать их под занавес — обман игрока (вес после 30-го
 * втрое меньше). Долгоживущее — рубины, алмазы, карты, пыль — распределено
 * ровнее и ближе к финалу.
 */
function buildSeasonPassLevels() {
  const all = Array.from({ length: LEVELS }, (_, i) => i + 1);
  const plain = all.filter((l) => !MILESTONES.includes(l));
  // Вехи исключаем из всех выборок: их строки перезаписываются особыми
  // наградами целиком, и попавшие туда доли валют просто исчезали бы из
  // сезона (первый прогон: рубинов 431 вместо 650 по спеке).
  const every5 = all.filter((l) => l % 5 === 0 && !MILESTONES.includes(l));
  const every4 = all.filter((l) => l % 4 === 0 && !MILESTONES.includes(l));
  // Мягкие ресурсы после 30-го уровня почти не дают: сезон их обнулит.
  const softWeight = (l) => (l <= 30 ? 1 : 0.34);

  const plan = {};
  for (const track of TRACKS) {
    const b = TRACK_BUDGET[track];
    plan[track] = {
      gold: distribute(b.gold, plain, softWeight),
      wood: distribute(b.wood, plain.filter((l) => l % 3 !== 2), softWeight),
      stone: distribute(b.stone, plain.filter((l) => l % 3 === 2), softWeight),
      iron: distribute(b.iron, plain.filter((l) => l % 2 === 0), softWeight),
      heroDust: distribute(b.heroDust, plain, () => 1),
      bloodRubies: distribute(b.bloodRubies, every5, () => 1),
      crystals: distribute(b.crystals, every5, () => 1),
      summonCards: distribute(b.summonCards, every4, () => 1),
    };
  }

  const rows = [];
  for (const lvl of all) {
    const row = { level: lvl };
    for (const track of TRACKS) {
      const reward = {};
      for (const [key, byLevel] of Object.entries(plan[track])) {
        const value = byLevel[lvl];
        if (value) reward[key] = value;
      }
      row[track] = reward;
    }

    // Вехи спеки: 10 — экипировка, 20 — сундук/экипировка, 30 — герой/образ,
    // 40 — финальный герой. Ресурсы на этих уровнях не выдаются (см. plain).
    if (lvl === 10) {
      row.free = { gear: 'rare' };
      row.gold = { gearChoice: 'epic' };
      row.diamond = { materials: { rare: 4 }, bloodRubies: 60 };
    } else if (lvl === 20) {
      row.free = { chest: 'rare' };
      row.gold = { gearChoice: 'epic' };
      row.diamond = { gearChoice: 'legendary' };
    } else if (lvl === 30) {
      row.free = { chest: 'epic' };
      row.gold = { heroChoice: 'epic' };
      row.diamond = { cosmetic: 'hero_skin_exclusive' };
    } else if (lvl === LEVELS) {
      // У Diamond один легендарный герой на выбор и рамка: второго
      // гарантированного легендарного спека запрещает.
      row.free = { heroChoice: 'rare' };
      row.gold = { heroChoice: 'epic' };
      row.diamond = { heroChoice: 'legendary', cosmetic: 'season_frame' };
    }
    rows.push(row);
  }
  return rows;
}

const SEASON_PASS_LEVELS = buildSeasonPassLevels();

/** Уровень по количеству XP (с учётом форы Diamond). */
function levelFromXp(xp, { diamond = false } = {}) {
  const base = Math.floor(Math.max(0, Number(xp) || 0) / XP_PER_LEVEL);
  const bonus = diamond ? DIAMOND_HEAD_START : 0;
  return Math.max(0, Math.min(LEVELS, base + bonus));
}

/** Прогресс внутри текущего уровня — для шкалы «280 / 400 XP». */
function levelProgress(xp) {
  const value = Math.max(0, Number(xp) || 0);
  return { inLevel: value % XP_PER_LEVEL, perLevel: XP_PER_LEVEL };
}

/** Сколько бонусных сундуков заработано сверх финала (без учёта суточного лимита). */
function bonusChestsEarned(xp) {
  const over = Math.max(0, (Number(xp) || 0) - XP_TOTAL);
  return Math.min(BONUS_MAX_PER_SEASON, Math.floor(over / BONUS_XP_STEP));
}

function rewardForLevel(level, track) {
  const row = SEASON_PASS_LEVELS.find((r) => r.level === Number(level));
  return row ? (row[track] || null) : null;
}

/** Сумма наград дорожки за сезон — для проверки бюджетов спеки. */
function trackTotals(track) {
  const out = {};
  for (const row of SEASON_PASS_LEVELS) {
    const reward = row[track];
    if (!reward) continue;
    for (const [key, value] of Object.entries(reward)) {
      if (typeof value === 'number') out[key] = (out[key] || 0) + value;
    }
  }
  return out;
}

module.exports = {
  LEVELS,
  TRACK_BUDGET,
  MILESTONES,
  XP_PER_LEVEL,
  XP_TOTAL,
  BONUS_XP_STEP,
  BONUS_MAX_PER_DAY,
  BONUS_MAX_PER_SEASON,
  DIAMOND_HEAD_START,
  XP_SOURCES,
  TRACKS,
  SEASON_PASS_LEVELS,
  buildSeasonPassLevels,
  levelFromXp,
  levelProgress,
  bonusChestsEarned,
  rewardForLevel,
  trackTotals,
};
