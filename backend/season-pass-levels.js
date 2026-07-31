/**
 * Таблица наград сезонного пропуска (1.9.29).
 *
 * Механика — прежняя, ДНЕВНАЯ: 30 дней сезона, каждый день открывает строку в
 * каждой купленной дорожке (решение владельца: «верни систему старого пасса на
 * 30 дней с новыми наградами»). От уровневой версии осталось главное — новые
 * награды и бюджеты сезона из SEASON_PASS_BALANCE.md пакета.
 *
 * Суммарные бюджеты проверяются тестом, чтобы правка таблицы не увела
 * экономику: Free 350K золота, Gold 900K (вместе с Free), Diamond 1.8M и так
 * далее по каждому из восьми ресурсов.
 *
 * Diamond по-прежнему включает Free и Gold, покупка ретроактивна (открывает
 * все уже прошедшие дни), незабранное после сезона уходит письмом.
 */

// Дней в сезоне. Имена LEVELS/level сохранены как внутренние: строка таблицы —
// это день, и переименование задело бы весь код пропуска без пользы.
const LEVELS = 30;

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
  // У Diamond рубины дают ДВЕ вехи (день 1 и день 10, по 60) — вычитаем обе,
  // иначе сезонный итог уходит за 650 из спеки (первый прогон дал 710).
  diamond: { gold: 900000, wood: 280000, stone: 240000, iron: 190000, heroDust: 600, bloodRubies: 280, summonCards: 23, crystals: 500 },
};

/** Дни-вехи: там особые награды (экипировка, сундуки, герои), не ресурсы.
 *  На 30 днях финал — последний день, поэтому веха 40 ушла вместе с ним. */
const MILESTONES = [1, 10, 20, 30];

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
    if (lvl === 1) {
      // Первый день сразу даёт снаряжение: пропуск должен окупаться с порога.
      row.free = { gear: 'rare' };
      row.gold = { gearChoice: 'epic' };
      row.diamond = { gearChoice: 'epic', bloodRubies: 60 };
    } else if (lvl === 10) {
      row.free = { chest: 'rare' };
      row.gold = { gearChoice: 'epic' };
      row.diamond = { materials: { rare: 4 }, bloodRubies: 60 };
    } else if (lvl === 20) {
      row.free = { chest: 'epic' };
      row.gold = { heroChoice: 'epic' };
      row.diamond = { gearChoice: 'legendary' };
    } else if (lvl === LEVELS) {
      // Финал сезона. У Diamond один легендарный герой на выбор и рамка:
      // второго гарантированного легендарного спека запрещает.
      row.free = { heroChoice: 'rare' };
      row.gold = { heroChoice: 'epic' };
      row.diamond = { heroChoice: 'legendary', cosmetic: 'season_frame' };
    }
    rows.push(row);
  }
  return rows;
}

const SEASON_PASS_LEVELS = buildSeasonPassLevels();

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
  TRACKS,
  SEASON_PASS_LEVELS,
  buildSeasonPassLevels,
  rewardForLevel,
  trackTotals,
};
