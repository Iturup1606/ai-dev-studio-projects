/**
 * Враги Башни (1.9.13) — вынесены из server.js, чтобы кривую сложности можно
 * было измерять и тестировать напрямую, как у подземелья (pve-monsters,
 * pve-bosses). Модуль чистый: шаблоны героев и масштаб статов приходят снаружи.
 *
 * ЖАЛОБА ИГРОКА, из-за которой правился модуль: «на 49 этаже у врагов 6К мощи,
 * а на 50 — уже 13К». Причины было две, обе здесь:
 *
 *  1. Босс этажа брался ТОЛЬКО из верхней редкости пула (легендарные) и сверх
 *     того получал ×1.4 к статам. Легендарная база сама по себе в 1.5–2 раза
 *     выше эпической — босс выходил втрое сильнее рядового врага.
 *  2. Состав обычных этажей — лотерея: сид выбирал шаблоны, и соседние этажи
 *     могли отличаться на 30–40% в любую сторону (три эпика против двух
 *     легендарных). Игрок видел «качели», а на боссовом этаже — стену.
 *
 * Теперь бонус босса — надбавка к силе ЭТАЖА (TOWER_BOSS_MULT), а разброс
 * шаблонов гасится нормализацией: статы врага считаются от СРЕДНЕЙ базы своей
 * редкости, а конкретный шаблон задаёт только внешность и небольшой характер
 * (±TOWER_TEMPLATE_SPREAD). Кривая стала монотонной, боссовый этаж — заметная,
 * но проходимая ступень.
 *
 * ПЕРЕУСТРОЙСТВО 2.1.x (живая башня была непроходима): коридорные тесты меряли
 * «мёртвый» путь buildSuperMonsterTeam, который в игре не вызывался, а живой
 * путь (этот модуль через buildPveEnemies) давал референс-отряду 10 уровня
 * F10 = 0% и качели F4–F9 37.5/24/95.5/96/17/20%. После смены длины боя
 * (BATTLE_HP_MULT 0.3) кривая переехала на новые рельсы:
 *  1. Состав — ПОЛОСА из 10 этажей (towerBand): внутри полосы враги постоянны,
 *     растёт только сила; лотерея наборов навыков ушла с соседних этажей на
 *     границы полос (там ей и место — «новая зона», как ротация фонов).
 *  2. Сила — доводка каждого врага до ЦЕЛЕВОЙ МОЩИ этажа (towerTargetPower):
 *     смертоносный набор навыков получает статы ниже, пустой выше. Ось
 *     калибровки — винрейт референс-отряда (коридоры владельца), мощь — ручка.
 *  3. Архетипы: не больше одного лекаря в отряде (таймаут-гринды), босс —
 *     не лекарь (нескончаемое лечение этажа).
 *  4. Коридорные тесты переведены на этот же билдер (server.js buildPveEnemies
 *     зовёт buildTowerFloorTeam) — тест меряет то, что видит игрок.
 */

// Надбавка боссового этажа к силе врагов. Было 1.4 сверх принудительной
// легендарной базы (суммарно ~×3 к рядовому врагу) — отсюда «стена» на 50-м.
const TOWER_BOSS_MULT = 1.22;

// 2.1.x: профиль статов соло-босса — БРУИЗЕР (и HP, и урон). После
// перераспределения статов по роли полярный босс не держит ступень: у F10 босс
// упирается в потолок мощи этажа (jump→3), поэтому усилить его можно только
// живучестью/уроном на единицу мощи, а не самой мощью. Бруизер-раскладка базы
// (сумма сохраняется, дальше та же калибровка к целевой мощи) даёт это без роста
// числа мощи. F20/F30 добираются подъёмом целей полос (TB2/TB3) — там запас есть.
const BOSS_BASE_SHARE = { str: 0.34, int: 0.08, sta: 0.36, agi: 0.10, acc: 0.12 };
// Профиль соло-босса по полосе (перекрывает BOSS_BASE_SHARE). Полоса 3 (F21–30)
// — ТАНК: бруизер-босс F30 при целевой мощи, которая держит «к 100 этажу враги
// вдвое сильнее 30-го» (≤ ~728), проходился в 60–76% боёв при коридоре 40–55.
// Роль решает скачком (inferRole по наибольшему стату): ассассин 69–78%,
// кавалерия сходится только впритык к ×2.00, танк держит строй — живого танка
// не обходят, — и даёт коридор с запасом по мощи. Замер (400 боёв, отряд 10 ур.,
// нейтральная неделя): цель 655→51.3% 660→54% 665→48% 670→38%, F100/F30 ×2.18.
// Глубокие полосы не трогаем: F100 (frost-неделя ≥80%) калиброван на бруизере.
const BOSS_BASE_SHARE_BY_BAND = {
  3: { str: 0.25, int: 0.08, sta: 0.45, agi: 0.10, acc: 0.12 },
};
// Насколько шаблон может отклоняться от средней базы своей редкости.
// Полный разброс баз (±40%) превращал соседние этажи в качели.
const TOWER_TEMPLATE_SPREAD = 0.08;

/**
 * Полоса башни (2.1.x): 10 этажей с одним составом врагов. Совпадает с
 * ротацией фонов арены (DUNGEON_BG_ROTATION) и с боссовым этажом-капстоуном:
 * F1–10 — первая полоса (босс F10), F11–20 — вторая и т.д.
 *
 * Зачем: состав раньше перетасовывался КАЖДЫЙ этаж (сид от номера этажа), и
 * соседние этажи качало на 30–80 п.п. винрейта — не от статов (они
 * нормализованы), а от наборов навыков: эпический AoE/стан-кит в коротком бою
 * (BATTLE_HP_MULT 0.3) вдвое смертоноснее «пустого» при равной мощи. Лотерея
 * составов делала кривую немонотонной принципиально — её нельзя откалибровать
 * никакими числами. Теперь внутри полосы состав постоянен, растёт только
 * мощь; ступень сложности — на границе полосы, где она и задумана («новая
 * зона»). Замер качелей F4–F9 до правки: 37.5/24/95.5/96/17/20% — после:
 * внутри полосы разброс соседних этажей единицы процентов (только мощь).
 */
function towerBand(floor) {
  return Math.max(1, Math.ceil((Number(floor) || 1) / 10));
}

/** Допустимые редкости вражеских героев Башни по этажу (до легендарных, без мификов). */
function towerHeroRarities(floor) {
  const band = towerBand(floor);
  // Ребейз под новый ростер: редкости uncommon в каталоге нет (common 2,
  // rare 9, epic 16, legendary 19). Расписание — по полосам, чтобы смена пула
  // совпадала с границей полосы и не перетасовывала состав внутри неё: каждая
  // граница пула — ступень, а внутри полосы состав постоянен. Пулы широкие
  // (от 11 героев) — отряд из троих собирается всегда.
  if (band <= 1) return ['common', 'rare'];
  if (band === 2) return ['rare', 'epic'];
  return ['epic', 'legendary'];
}

const STAT_KEYS = ['str', 'int', 'sta', 'agi', 'acc'];
const DEFAULT_BASE = { str: 10, int: 6, sta: 12, agi: 9, acc: 10 };

/**
 * Опорная величина базы врага по этажу (1.9.39).
 *
 * Раньше опорой была средняя база редкостей пула — и на каждой смене пула
 * (этажи 5, 10, 15, 22, 30) кривая делала ступень: 12–14%, а на 30-м все 27%.
 * Тест этого не ловил только потому, что боссовые этажи он пропускает. Когда
 * полосы редкостей развели по мощи (легендарки перестали быть «эпиками с
 * плюсом»), ступень на 15-м этаже выросла до 21% и вылезла наружу.
 *
 * Теперь сила врага зависит ТОЛЬКО от этажа, а редкость задаёт внешность,
 * навыки и характер статов. Кривая ниже повторяет прежние опорные значения
 * (9.3 на первом этаже → 18.1 к тридцатому), но идёт гладко, без ступеней.
 * Выше 30-го этажа опора не растёт — дальше силу добирают уровень и powerMult,
 * как и было.
 */
const TOWER_ANCHOR_BASE = 9.28;
const TOWER_ANCHOR_GROWTH = 0.0326;
const TOWER_ANCHOR_CAP_FLOOR = 30;
// Веса опоры — те же, что у замеров мощи (hero-rarity-order/tower-floor-curve).
// Опора раньше нормализовала СРЕДНЕЕ пяти статов, и на смене пула взвешенная
// мощь прыгала (редкий пул стат-тяжелее коммон+редкого): 14→15 давало ×1.20.
// Нормализация к взвешенной опоре делает гладкой именно мощь, а не среднее.
const TOWER_ANCHOR_WEIGHTS = { str: 2.2, int: 1.4, sta: 1.0, agi: 0.9, acc: 1.0 };

function towerAnchorBase(floor) {
  const f = Math.max(1, Math.min(TOWER_ANCHOR_CAP_FLOOR, Number(floor) || 1));
  return TOWER_ANCHOR_BASE * (1 + (f - 1) * TOWER_ANCHOR_GROWTH);
}

/**
 * Опорная база этажа: форма статов берётся у редкостей пула (танковые пулы
 * остаются танковыми), а МАСШТАБ приводится к опоре этажа.
 */
function averageBaseFor(templates, rarities, floor = null) {
  const pool = templates.filter((t) => rarities.includes(t.rarity));
  const src = pool.length ? pool : templates;
  const avg = {};
  for (const key of STAT_KEYS) {
    avg[key] = src.reduce((s, t) => s + Number(t.base?.[key] ?? DEFAULT_BASE[key]), 0) / src.length;
  }
  if (floor == null) return avg;
  const weighted = STAT_KEYS.reduce((s, k) => s + avg[k] * TOWER_ANCHOR_WEIGHTS[k], 0);
  if (!(weighted > 0)) return avg;
  // Опора задана в «среднем стате» (9.28 на 1 этаже). Перевод во взвешенную
  // мощь — через отношение взвешенной мощи к среднему стату у ЭПИЧЕСКОГО пула:
  // этажи 22–29 исторически и есть откалиброванный игроками участок, на нём
  // кривая остаётся прежней один в один, остальные пулы подтягиваются гладко.
  const ratioPool = templates.filter((t) => t.rarity === 'epic');
  const ratioSrc = ratioPool.length ? ratioPool : templates;
  const ratioAvg = {};
  for (const key of STAT_KEYS) ratioAvg[key] = ratioSrc.reduce((s, t) => s + Number(t.base?.[key] ?? DEFAULT_BASE[key]), 0) / ratioSrc.length;
  const ratioMean = STAT_KEYS.reduce((s, k) => s + ratioAvg[k], 0) / STAT_KEYS.length;
  const ratioWeighted = STAT_KEYS.reduce((s, k) => s + ratioAvg[k] * TOWER_ANCHOR_WEIGHTS[k], 0);
  const weightedRatio = ratioMean > 0 ? ratioWeighted / ratioMean : 1;
  const k = (towerAnchorBase(floor) * weightedRatio) / weighted;
  for (const key of STAT_KEYS) avg[key] *= k;
  return avg;
}

/**
 * База конкретного врага: средняя по редкости + характер шаблона в пределах
 * TOWER_TEMPLATE_SPREAD. Танковый шаблон остаётся танковым, но перестаёт быть
 * вдвое сильнее соседа по этажу.
 */
function normalizedBase(tpl, avgBase) {
  const own = tpl.base || DEFAULT_BASE;
  const out = {};
  for (const key of STAT_KEYS) {
    const mean = avgBase[key] || DEFAULT_BASE[key];
    const ratio = mean > 0 ? (Number(own[key] ?? mean) / mean) : 1;
    const clamped = Math.max(1 - TOWER_TEMPLATE_SPREAD, Math.min(1 + TOWER_TEMPLATE_SPREAD, ratio));
    out[key] = mean * clamped;
  }
  return out;
}

/**
 * Целевая МОЩЬ одного врага этажа (2.1.x) — ось калибровки живой башни.
 *
 * Почему мощь, а не статы: estimateBattlerPower включает набор навыков, а в
 * коротком бою (BATTLE_HP_MULT 0.3) именно набор решает — замер живого пути:
 * полоса с DoT-/AoE-китами при статах 0.6× от референса давала 0% побед, а
 * полоса с «пустыми» китами при тех же статах — 100%. Доводка каждого врага
 * к целевой мощи (сильные наборы получают статы ниже, слабые — выше)
 * выравнивает полосы между собой: винрейт становится гладкой функцией мощи.
 *
 * Ограничение метода: мощь оценивает наборы неточно (лечение переоценено для
 * исхода боя, AoE/контроль недооценены), поэтому смертоносность состава
 * полосы в пересчёте на мощь гуляет ±30%. Это поглощается калибровкой
 * КАЖДОЙ полосы в терминах винрейта (таблица ниже) — мощь полос от этого
 * не монотонна (боссовый этаж полосы 2 сильнее рядовых полосы 3), и это
 * осознанно: контракт владельца задан в винрейтах референс-отряда, а не в
 * мощи. Ось сложности — винрейт, мощь — ручка.
 *
 * Замеры (живой путь buildTowerFloorTeam, референс-отряд 10 уровня ~465
 * мощи/юнит, 200–400 боёв на точку, seeded; финальные значения — после
 * перебора составов солью сида, см. комментарий у хеша в buildTowerHeroTeam):
 *   F10 босс:  T860→83%  T870→86%  T880→73%        → цель 75–90%:  T=865
 *   F20 босс:  T570→73%  T580→62–69% T590→57%      → цель 60–70%:  T=580
 *   F30 босс:  T440→52%  T445→42%  T450→34%        → цель 40–55%:  T=448
 *   рядовые:   полоса 1 T400→100% (16р), полоса 2 T500→100% (15р),
 *              полоса 3 T500→83–95% (40р)
 * Итог с тестовыми сидами basic.test.js: F10 83%, F20 68.8%, F30 51%,
 * F200 0%, F100 (развитый отряд, frost-неделя) 95.5% — все в коридорах.
 * Внутри полосы — рост +0.5%/этаж (ощутимость прогресса без обрыва винрейта).
 * Дальше 3-й полосы — рост ×1.22 на полосу: «до сотни легко, потом растёт»
 * (решение владельца); замеры глубины — в basic.test.js (F200, F100 frost).
 *
 * Перекалибровка под бой 2.1.x (командир + RARITY_SKILL_MULT у обеих сторон):
 * референс-отряд при прежних целях стал выносить полосы в 97–100% (ступень
 * босс-этажа исчезла — 0 п.п.). Замеры на живом пути, 150–200 боёв на точку,
 * сиды basic.test.js, нейтральная неделя:
 *   F10: T1000→96%  T1050→89%  T1080→87%  T1150→54%  → T=1070 (~88%)
 *   F20: T580→100%  T700→75%   T720→63%   T740→42%   → T=720 (63%)
 *   F30: T448→99%   T510→81%   T530→68%   T545→43% (400 боёв, сид теста) → T=545
 */
// Внутри полосы — рост +0.5%/этаж: на боссовом (10-м) этаже он даёт ×1.045,
// поэтому табличные значения ниже подобраны с этой поправкой (замеры выше
// сняты при нулевом внутриполосном росте).
// Полоса 1 поднята 400 → 460 вместе с боссовой: игрок стал вдвое живучее и на
// РЯДОВЫХ этажах тоже. Заодно это чинит второе ограничение — скачок мощи с 9-го
// этажа на 10-й обязан быть меньше ×3: подъём одной только боссовой планки
// разгонял его до ×3.22.
const TOWER_BAND_TARGET_PLAIN = { 1: 460, 2: 500, 3: 500 };
// 2.1.x: удвоение здоровья героев (HP_PER_STA 40 → 80) сделало игрока вдвое
// живучее, а врагов — нет, и рубежи ушли на 98–100% при коридоре 75–90%.
// Сложность возвращена СИЛОЙ врага, а не его запасом здоровья — как и принято
// в этом проекте. Замер (40 боёв на этаж, множитель к таблице ниже):
// Цели тестов: F10 75-90%, F20 60-70%, F30 ≥40%. Замер тем же вызовом, что и
// тесты (400 боёв, отряд 10 уровня, нейтральная неделя босса):
//   1177/792/599  F10 92.5%  F20 79.0%  F30 75.5%   ← мало
//  >1200/815/628  F10 85.8%  F20 66.3%  F30 45.8%   ← все три в цель
//   1215/830/645  F10 82.8%  F20 51.0%  F30 23.5%   ← F20/F30 провалены
//   1235/850/665  F10 78.5%  F20 44.3%  F30 13.5%
// Кривая крутейшая: +15 очков мощи роняют F30 вдвое. Подбирать только замером.
/**
 * 2.1.x — перекалибровка под общий слот поддержки.
 *
 * Второй навык у всех героев стал утилитарным (лечение, щит, снятие дебаффов —
 * заказ владельца «три навыка на урон слишком много»). Этажи башни собираются
 * из ТЕХ ЖЕ шаблонов героев, поэтому враги тоже отдали один ударный навык, и
 * все три рубежа стали бесплатными: F10 90.5%, F20 91.5%, F30 99% при
 * коридорах 75-90 / 60-70 / 40-55.
 *
 * Целевая мощь боссовых полос поднята ровно настолько, чтобы вернуть профиль.
 * Замер в условиях теста (референс 10 уровня, 400 боёв, нейтральная неделя):
 * F10 80.8%, F20 67.5%, F30 49.5% — все три в середине коридоров. Полосы
 * правились по отдельности: просели они по-разному.
 */
// 2.1.x: band-2 872 → 950. Бруизер-босс (BOSS_BASE_SHARE) вернул ступень на F10
// и F30, но band-2 босс слаб для эталона L10 (F20 держался на 98%). Небольшой
// подъём его цели (запас по jump был: 1.81) даёт F20 ~80% — ступень есть, стеной
// по мощи этаж не становится (jump ~1.96 < 3). band-1/3 оставлены — их ступень
// держит бруизер-профиль.
// 2.1.x (статы по ролям, перекалибровка): после раскладки статов по ролям все три
// рубежа вышли за коридоры — F10 91%, F20 76.8%, F30 93% (коридоры 75–90 /
// 60–70 / 40–55). Подбор тем же вызовом, что тесты (400 боёв, отряд 10 ур.,
// нейтральная неделя): F10 1280→86% 1290→84.5% 1300→79.5%; F20 960→75%
// 970→66.5% 990→56%. F10 — 1280, а не 1290: у 1290 прыжок мощи к F9 упирается в
// потолок «не стена» (×3.00 при пороге < 3). F30 — на танк-профиле
// (BOSS_BASE_SHARE_BY_BAND[3]): 665 → 48%. Кривая крутая: ±10 очков — ±5–15 п.п.,
// подбирать только замером.
const TOWER_BAND_TARGET_BOSS = { 1: 1280, 2: 970, 3: 665 };
// Глубокие полосы (4+) растут от ЯКОРЯ 448, а не от table[3]: полосы 1–3
// перекалиброваны под бой 2.1.x (замеры выше), а глубокая кривая «до сотни
// легко, потом растёт» (решение владельца) сохранена бит-в-бит — замер
// F100 frost-неделя: якорь 448 → 81.5%, якорь 545 → 50% (коридор ≥80%).
const TOWER_BAND_DEEP_BASE = 448;
const TOWER_BAND_TARGET_GROWTH = 1.22;   // рост целевой мощи на полосу после 3-й
const TOWER_BAND_INTRA_SLOPE = 0.005;    // рост внутри полосы, доля за этаж

function towerTargetPower(floor, isBossFloor = false) {
  const f = Math.max(1, Number(floor) || 1);
  const band = towerBand(f);
  const table = isBossFloor ? TOWER_BAND_TARGET_BOSS : TOWER_BAND_TARGET_PLAIN;
  const base = band <= 3
    ? table[band]
    : TOWER_BAND_DEEP_BASE * Math.pow(TOWER_BAND_TARGET_GROWTH, band - 3);
  return base * (1 + TOWER_BAND_INTRA_SLOPE * ((f - 1) % 10));
}

/**
 * Уровень вражеского героя по этажу (2.1.x: 0.55 → 0.10 за этаж). Уровень
 * больше не несёт силу (её задаёт towerTargetPower) — он задаёт ТЕМП
 * раскрытия наборов: skillLvl = lvl/2, поэтому слот-2 открывается к F20,
 * слот-3 (AoE-нюки, unlock 5) — к F80, пассивки (unlock 10) — к F180.
 * Прежний наклон 0.55 открывал нюки уже на F15 и давал обрыв винрейта
 * посреди полосы (F14 93% → F15 0% при том же составе).
 */
const TOWER_LEVEL_SLOPE = 0.10;

/**
 * Команда вражеских ГЕРОЕВ для Башни — редкость растёт с этажом.
 * @param {object} ctx { floor, isBoss, forceCount, difficulty }
 * @param {object} deps { templates, scaleHeroStats, heroStatScale, inferRole, enemyCount, estimateBattlerPower }
 */
function buildTowerHeroTeam(ctx = {}, deps = {}) {
  const {
    templates = [], scaleHeroStats = (s) => s, heroStatScale = 1,
    inferRole = () => 'attacker', enemyCount = 3,
  } = deps;

  const floor = Number(ctx.floor) || 1;
  const difficulty = ctx.difficulty ?? floor;
  const count = ctx.forceCount ?? enemyCount;
  const rarities = towerHeroRarities(floor);
  const bossRarity = rarities[rarities.length - 1];
  let pool = templates.filter((t) => t.rarity !== 'mythic' && rarities.includes(t.rarity));
  if (!pool.length) pool = templates.filter((t) => t.rarity !== 'mythic');

  const level = Math.max(1, Math.floor(2 + difficulty * TOWER_LEVEL_SLOPE));
  const powerMult = 1 + difficulty * 0.042;
  const bossMult = ctx.isBoss ? TOWER_BOSS_MULT : 1;
  // Целевая мощь берётся по таблице боссового этажа и для его МИНЬОНОВ
  // (buildTowerFloorTeam зовёт их с isBoss:false + bossFloor:true): калибровка
  // меряла боссовый этаж целиком — миньоны на нём сильнее рядовой полосы.
  const isBossFloor = !!ctx.isBoss || !!ctx.bossFloor;
  // Опорная база — по редкостям ЭТАЖА, а не по редкости конкретного шаблона:
  // иначе легендарный босс снова оказался бы в другой весовой категории.
  const avgBase = averageBaseFor(templates, rarities, floor);

  /**
   * Лекарь ли шаблон: роль support ИЛИ набор с ощутимым лечением (teamHeal,
   * healPct). Роли одной недостаточно — Reeftide/Stormstone числятся
   * танками, но их teamHeal держит отряд так же, как лекарь.
   */
  /**
   * ЛЕКАРЬ — это РОЛЬ, а не «у него есть лечащий навык» (2.1.x).
   *
   * С переносом поддержки во второй слот лечение появилось у ВСЕХ 54 героев
   * (заказ владельца: «три навыка на урон много, один пусть будет на лечение,
   * снятие дебафов и защиту»). Прежнее правило считало лекарем каждого, у кого
   * есть healPct: было 19 из 54, стало 54 из 54 — и ограничение «не больше
   * одного лекаря в отряде» перестало отбирать хоть что-то. Замер: этажи
   * набирались сплошными лекарями, вход в башню падал с лёгкой зоны до 0%.
   *
   * Считаем лекарем того, чьё лечение выходит ЗА рамки общего второго слота:
   * роль support или лечение в другом слоте. По этому правилу лекарей 11 и до
   * правки, и после — то есть состав этажей остаётся тем, под который башня
   * калибровалась.
   */
  const SUPPORT_SLOT = 2;
  const isHealer = (t) => (t.role || t.combatRole) === 'support'
    || (t.skills || []).some((s) => !s.passive && s.slot !== SUPPORT_SLOT
      && ((s.healPct || 0) > 0 || s.behavior?.teamHeal));

  const used = new Set();
  const chosen = [];
  let supports = Number(ctx.initialSupports) || 0;
  for (let i = 0; i < count; i += 1) {
    let candidatePool = pool;
    if (i === 0 && ctx.isBoss) {
      // Босс — боец, а не лекарь: босс-саппорт с надбавкой мощи превращает
      // этаж в нескончаемое лечение (замер F10: лекарь ×1.22 — 0% побед
      // и все 42 раунда гринда).
      const bossPool = templates.filter((t) => t.rarity === bossRarity && !used.has(t.id) && !isHealer(t));
      if (bossPool.length) candidatePool = bossPool;
    }
    let src = candidatePool.filter((t) => !used.has(t.id));
    /**
     * Не больше ОДНОГО лекаря в отряде (2.1.x). Два источника teamHeal/щитов
     * превращают бой в гринд на все 44 раунда, решённый процентом HP, — ту
     * самую таймаут-мету, ради удаления которой менялась длина боя: ни одна
     * сторона не пробивает чужое лечение. Замер: полоса «2 лекаря + брут»
     * давала 66–76% боёв в страховку, после правила — 0% и p50 15 раундов
     * при том же винрейте.
     * ctx.initialSupports — сколько лекарей уже стоит в отряде (боссовый
     * этаж собирается двумя вызовами: босс + миньоны, см. buildTowerFloorTeam).
     */
    if (supports >= 1) {
      const noSupport = src.filter((t) => !isHealer(t));
      if (noSupport.length) src = noSupport;
    }
    const finalSrc = src.length ? src : pool.filter((t) => !used.has(t.id));
    if (!finalSrc.length) break;
    /**
     * Выбор монстра — по ХЕШУ ШАБЛОНА от пары «шаблон + ПОЛОСА» (2.1.x; ранее
     * «шаблон + этаж», 2.0.10).
     *
     * Rendezvous-хеш (highest random weight) не зависит от длины пула и
     * порядка каталога: новый герой занимает те полосы, где его вес оказался
     * старшим, остальные остаются на своих местах. Сид от полосы, а не этажа —
     * состав постоянен внутри полосы из 10 этажей (см. towerBand): лотерея
     * наборов навыков больше не качает соседние этажи.
     * Множитель 41 — отобранная перебором соль: составы полос при ней
     * обходятся без патологий (сустейн-лок «два лекаря», непробиваемый
     * босс-этаж) и дают чистые бои (замер: таймаутов 0%, p50 15–26 раундов
     * против 44 у соседних солей).
     */
    const seed = Math.abs(towerBand(floor) * 41 + i * 31);
    let tpl = null;
    let best = -1;
    for (const cand of finalSrc) {
      let h = seed >>> 0;
      const id = String(cand.id);
      for (let k = 0; k < id.length; k += 1) {
        h = Math.imul(h ^ id.charCodeAt(k), 2654435761) >>> 0;
      }
      if (h > best) { best = h; tpl = cand; }
    }
    chosen.push(tpl);
    used.add(tpl.id);
    if (isHealer(tpl)) supports += 1;
  }

  return chosen.map((tpl, i) => {
    const lvl = level + i;
    const statMult = (1 + (lvl - 1) * 0.055) * powerMult * bossMult;
    const dmgMult = 1 + difficulty * 0.02;
    const isBossUnit = !!ctx.isBoss && i === 0;
    let b = normalizedBase(tpl, avgBase);
    if (isBossUnit) {
      // Соло-боссу — бруизер-профиль (BOSS_BASE_SHARE): и живучесть, и урон.
      // Сумму базы сохраняем, чтобы калибровка к целевой мощи не сдвинула масштаб
      // (число мощи этажа не растёт, jump-тест не задет).
      const sum = ['str', 'int', 'sta', 'agi', 'acc'].reduce((s, k) => s + (b[k] || 0), 0) || 1;
      const share = BOSS_BASE_SHARE_BY_BAND[towerBand(floor)] || BOSS_BASE_SHARE;
      b = Object.fromEntries(Object.entries(share).map(([k, sh]) => [k, sum * sh]));
    }
    // 1.9.1: вражеские отряды из шаблонов героев идут тем же ×3, что и сами герои.
    const raw = {
      str: b.str * statMult * dmgMult,
      int: b.int * statMult * dmgMult,
      sta: b.sta * statMult,
      agi: b.agi * statMult,
      acc: b.acc * statMult,
    };
    const skillLvl = Math.min(40, Math.max(1, Math.floor(lvl / 2)));
    const skills = (tpl.skills || []).map((s) => ({ ...s, level: s.unlockLevel <= skillLvl ? skillLvl : 0 }));
    // Доводка до целевой мощи этажа (см. towerTargetPower): считаем мощь по
    // АКТИВНЫМ навыкам (закрытые слоты силы не дают) и масштабируем статы.
    // Три итерации — мощь линейна по статам, сходимость почти мгновенная.
    // Клэмп [0.05, 3] — страховка от вырожденных наборов (юнит не должен
    // стать бумажным из-за дорогого кита или титаном из-за пустого).
    let k = 1;
    if (typeof deps.estimateBattlerPower === 'function') {
      // Цель боссового ЭТАЖА выше рядовой полосы (см. таблицы), а сам босс
      // получает сверх неё TOWER_BOSS_MULT — обе надбавки живут в цели, а не
      // в статах, иначе нормализация съела бы их обратно.
      const target = towerTargetPower(floor, isBossFloor) * (isBossUnit ? TOWER_BOSS_MULT : 1);
      const active = skills.filter((s) => (s.level || 0) > 0);
      for (let iter = 0; iter < 3; iter += 1) {
        const probeStats = scaleHeroStats({
          str: Math.round(raw.str * k), int: Math.round(raw.int * k),
          sta: Math.round(raw.sta * k), agi: Math.round(raw.agi * k), acc: Math.round(raw.acc * k),
        });
        const measured = deps.estimateBattlerPower({ stats: probeStats, skills: active, role: inferRole(probeStats) }) || 0;
        if (!(measured > 0)) break;
        const step = Math.max(0.05, Math.min(3, target / measured));
        k *= step;
        if (Math.abs(1 - step) < 0.02) break;
      }
      k = Math.max(0.05, Math.min(3, k));
    }
    const stats = scaleHeroStats({
      str: Math.round(raw.str * k),
      int: Math.round(raw.int * k),
      sta: Math.round(raw.sta * k),
      agi: Math.round(raw.agi * k),
      acc: Math.round(raw.acc * k),
    });
    return {
      templateId: tpl.id,
      unitType: 'hero',
      name: tpl.name,
      element: tpl.element || 'neutral',
      rarity: tpl.rarity,
      level: lvl,
      stats,
      maxHp: Math.round((stats.sta * require('./combat-scale').MONSTER_HP_PER_STA + 600 * heroStatScale)
        * require('./combat-scale').BATTLE_HP_MULT),
      role: inferRole(stats),
      // Роль из каталога (support/tank/...) — для правила «один лекарь в
      // отряде» при сборке боссового этажа двумя вызовами.
      combatRole: tpl.role || tpl.combatRole || null,
      // Лекарь по набору (см. isHealer) — правило «один лекарь в отряде»
      // действует и между вызовами сборки (босс + миньоны).
      healer: isHealer(tpl),
      isBoss: isBossUnit,
      image: tpl.battleSide || tpl.portrait || `/images/heroes/battle-stance/${tpl.id}.webp`,
      skills,
    };
  });
}

/** Полный отряд этажа: на боссовом — 1 босс + 2 миньона, иначе просто отряд. */
function buildTowerFloorTeam(ctx = {}, deps = {}) {
  if (!ctx.isBoss) return buildTowerHeroTeam(ctx, deps);
  const boss = buildTowerHeroTeam({ ...ctx, forceCount: 1 }, deps);
  // Миньоны боссового этажа — из редкости босса. Иначе ступень зависела от
  // лотереи пула: эпические миньоны против трёх легендарных врагов предыдущего
  // этажа съедали всю надбавку босса (этаж 50 мерился как ×1.00 к 49-му).
  const bossRarity = towerHeroRarities(ctx.floor).slice(-1);
  const minionTemplates = (deps.templates || []).filter((t) => bossRarity.includes(t.rarity));
  const minions = buildTowerHeroTeam(
    {
      ...ctx, isBoss: false, bossFloor: true, forceCount: 2,
      // Лекарь-босс — уже один саппорт в отряде: миньоны добираются без них.
      initialSupports: boss.filter((b) => b.healer).length,
    },
    { ...deps, templates: minionTemplates.length >= 2 ? minionTemplates : deps.templates },
  );
  return [...boss, ...minions];
}

module.exports = {
  TOWER_BOSS_MULT,
  BOSS_BASE_SHARE,
  TOWER_TEMPLATE_SPREAD,
  TOWER_ANCHOR_BASE,
  TOWER_ANCHOR_GROWTH,
  TOWER_ANCHOR_CAP_FLOOR,
  TOWER_LEVEL_SLOPE,
  TOWER_BAND_TARGET_PLAIN,
  TOWER_BAND_TARGET_BOSS,
  TOWER_BAND_DEEP_BASE,
  TOWER_BAND_TARGET_GROWTH,
  TOWER_BAND_INTRA_SLOPE,
  towerAnchorBase,
  towerTargetPower,
  towerBand,
  towerHeroRarities,
  averageBaseFor,
  normalizedBase,
  buildTowerHeroTeam,
  buildTowerFloorTeam,
};
