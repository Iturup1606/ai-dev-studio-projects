/**
 * Таблица наград сезонного пропуска (1.9.30).
 *
 * Механика ДНЕВНАЯ: 30 дней сезона, каждый день открывает строку в каждой
 * купленной дорожке.
 *
 * Раскладка наград — по заданию владельца: в каждый обычный день ОДИН тип
 * награды, и типы чередуются (алмазы → золото → рубины → дерево → …). Алмазы
 * и рубины лежат в ячейке как 50 / 100 / 150 по дорожкам, карты призыва — как
 * 1 / 1 / 2. Каждая ячейка выдаёт ровно то, что показывает, а дорожки
 * складываются: владелец Diamond забирает все три. Вехи: день 1 — герой (рарный / эпик / лега по дорожкам),
 * день 15 — снаряжение (рарное / эпик / эпик), день 30 — финальные герои и
 * остаток алмазов.
 *
 * Суммарные бюджеты проверяются тестом, чтобы правка таблицы не увела
 * экономику: Free 350K золота, Gold 900K (вместе с Free), Diamond 1.8M и так
 * далее по каждому из восьми ресурсов.
 *
 * Diamond включает Free и Gold, покупка ретроактивна (открывает все уже
 * прошедшие дни), незабранное после сезона уходит письмом.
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
  free: { gold: 350000, wood: 75000, stone: 60000, iron: 45000, heroDust: 150, bloodRubies: 250, summonCards: 4, crystals: 350 },
  gold: { gold: 550000, wood: 145000, stone: 120000, iron: 85000, heroDust: 450, bloodRubies: 500, summonCards: 4, crystals: 700 },
  diamond: { gold: 900000, wood: 280000, stone: 240000, iron: 190000, heroDust: 600, bloodRubies: 750, summonCards: 8, crystals: 1050 },
};

/**
 * Алмазы и рубины в «свой» день: 50 / 100 / 150 по дорожкам (правка владельца).
 *
 * Каждая ячейка выдаёт РОВНО то, что в ней написано, поэтому платная дорожка
 * обязана выигрывать у бесплатной в самой ячейке. До правки в таблице лежали
 * добавки (у free рубинов было 100, у Gold — 50), и колонка бесплатной дорожки
 * читалась богаче платной. Это и был баг.
 */
const PER_DAY = {
  crystals: { free: 50, gold: 100, diamond: 150 },
  bloodRubies: { free: 50, gold: 100, diamond: 150 },
};

/**
 * Карты призыва: пять «карточных» дней, и в каждый — ровно одна карта на
 * бесплатной дорожке, ещё одна на Gold и две на Diamond (задание владельца:
 * «бесплатный — карта золотого призыва, за 10 долларов 1 карта красная, за 30
 * — 2»). Итог за сезон: 5 / 10 / 20 карт.
 *
 * Валюта карт в игре ОДНА (user.resources.summonCards): «золотая» карта — та
 * же карта, просто добываемая через золотой алтарь. Отдельного билета золотого
 * алтаря в игре нет, поэтому дорожки различаются количеством, а на экране —
 * рисунком карты (жёлтая у free, красная у платных).
 */
const SUMMON_CARDS_PER_DAY = { free: 1, gold: 1, diamond: 2 };

/**
 * Алмазы финального дня. Ротация раздаёт ровно по 50 в день (требование
 * владельца), поэтому остаток сезонного бюджета доезжает 30-м днём — там же,
 * где выдаются финальные герои: «на 30 день алмазы опять, герои рарный, эпик и
 * лега по пассам».
 */
const FINALE_CRYSTALS = { free: 100, gold: 200, diamond: 300 };

/** Дни-вехи: там особые награды (герои и экипировка), ресурсов нет. */
const MILESTONES = [1, 15, 30];

/**
 * Ротация типов наград по обычным дням.
 *
 * Владелец просил «в один день 50 алмазов, на следующий золото, потом кровавые
 * рубины, потом дерево, золото, алмазы и так далее»: у каждого дня ОДИН тип
 * награды, и типы чередуются. Длина массива равна числу обычных дней (27 из
 * 30 минус три вехи) — тест ловит расхождение.
 */
const ROTATION = [
  'crystals', 'gold', 'bloodRubies', 'wood', 'crystals', 'summonCards', 'gold', 'crystals', 'stone',
  'heroDust', 'bloodRubies', 'gold', 'summonCards', 'crystals', 'bloodRubies', 'wood', 'crystals',
  'iron', 'summonCards', 'gold', 'crystals', 'stone', 'bloodRubies', 'crystals', 'summonCards',
  'heroDust', 'bloodRubies',
];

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
 * Таблица наград по дням.
 *
 * Каждый обычный день берёт свой тип из ROTATION и делит бюджет дорожки поровну
 * между «своими» днями: алмазный день всегда даёт 50 алмазов, золотой — одну и
 * ту же кучу золота. Ровные числа читаются лучше плавающих долей, и именно так
 * просил владелец.
 */
function buildSeasonPassLevels() {
  const all = Array.from({ length: LEVELS }, (_, i) => i + 1);
  const plain = all.filter((l) => !MILESTONES.includes(l));
  if (plain.length !== ROTATION.length) {
    throw new Error(`ротация наград на ${ROTATION.length} дней, а обычных дней ${plain.length}`);
  }
  // День → его единственный тип награды.
  const typeOfDay = new Map(plain.map((lvl, i) => [lvl, ROTATION[i]]));
  const daysOf = (type) => plain.filter((l) => typeOfDay.get(l) === type);

  const plan = {};
  for (const track of TRACKS) {
    const b = TRACK_BUDGET[track];
    plan[track] = {};
    for (const [key, total] of Object.entries(b)) {
      // Веса равные: игрок получает один и тот же приз в каждый «свой» день —
      // алмазы всегда по 50, рубины всегда одинаково. Так понятнее, чем
      // плавающие доли, и ровно этого просил владелец.
      plan[track][key] = distribute(total, daysOf(key), () => 1);
    }
    // Карты, алмазы и рубины задаются штуками в день, поэтому бюджет обязан
    // делиться нацело: «полторы карты» игроку не выдать, а «53 алмаза» ломают
    // обещанные 50 / 100 / 150 в ячейке.
    const fixed = { summonCards: SUMMON_CARDS_PER_DAY[track], crystals: PER_DAY.crystals[track], bloodRubies: PER_DAY.bloodRubies[track] };
    for (const [key, perDay] of Object.entries(fixed)) {
      const days = daysOf(key).length;
      if (b[key] !== days * perDay) {
        throw new Error(`${key} дорожки ${track}: бюджет ${b[key]} не бьётся с ${days}×${perDay}`);
      }
    }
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

    // Вехи (решение владельца): день 1 — герой, день 15 — снаряжение,
    // день 30 — финальные герои и остаток алмазов.
    if (lvl === 1) {
      // Первый день сразу даёт героя: пропуск должен окупаться с порога.
      row.free = { heroChoice: 'rare' };
      row.gold = { heroChoice: 'epic' };
      row.diamond = { heroChoice: 'legendary' };
    } else if (lvl === 15) {
      row.free = { gear: 'rare' };
      row.gold = { gearChoice: 'epic' };
      // 1.9.36 (решение владельца): в алмазном пропуске на 15-й день —
      // легендарная вещь, а не эпическая: иначе алмазный трек ничем не
      // отличался от золотого на главном подарке середины сезона.
      row.diamond = { gearChoice: 'legendary' };
    } else if (lvl === LEVELS) {
      row.free = { heroChoice: 'rare', crystals: FINALE_CRYSTALS.free };
      row.gold = { heroChoice: 'epic', crystals: FINALE_CRYSTALS.gold };
      // Рамка — существующий id из cosmetics.js: под 'season_frame' не было
      // ни одной рамки, и награда была бы пустышкой.
      row.diamond = { heroChoice: 'legendary', crystals: FINALE_CRYSTALS.diamond, cosmetic: 'season_elite_frame' };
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
  FINALE_CRYSTALS,
  SUMMON_CARDS_PER_DAY,
  PER_DAY,
  MILESTONES,
  ROTATION,
  TRACKS,
  SEASON_PASS_LEVELS,
  buildSeasonPassLevels,
  rewardForLevel,
  trackTotals,
};
