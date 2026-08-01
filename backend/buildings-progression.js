/**
 * Прогрессия зданий сезона: 10 зданий (все с карты, кроме алтаря) качаются
 * с 1 до 20 уровня. Каждое улучшение даёт очки процветания — суммарно по всем
 * зданиям ровно PROSPERITY_TOTAL. Очки распределены НЕравномерно: замок даёт
 * больше всех, но и стоит дороже, поэтому игрок сам решает, что качать первым.
 *
 * Цены — в двух ресурсах из трёх (дерево / камень / железо). Золото в
 * улучшениях зданий не участвует: оно осталось валютой героев.
 *
 * Первые уровни дешёвые, дальше цена растёт ступенчато — выкачать все 190
 * улучшений за 30-дневный сезон на одном пассивном доходе невозможно.
 */

const MAX_BUILDING_LEVEL = 20;
const PROSPERITY_TOTAL = 184000;

// Единый рост цены на каждый уровень — предсказуемая кривая без ступеней.
// 1.5 (был 1.45): активный F2P должен брать ~80% зданий за сезон, а не ~94%.
// С 1.5.8 итоговую доступность застройки держит связка COST_GROWTH_RATE ×
// COST_SCALE (см. ниже) — базовый доход вырос ×15 по ресурсам зданий.
const COST_GROWTH_RATE = 1.50;

// COST_SCALE ходит В ПАРЕ с кривой дохода (RESOURCE_GROWTH_BANDS в economy.js).
// 1.9.38: кривая добычи стала затухающей (рост 1→15 упал со ×182 до ×46), и при
// прежнем COST_SCALE=7 активный F2P брал лишь 62% улучшений вместо ~80%.
// Пересчитан симулятором: 3.3 возвращает коридор почти в прежние значения —
// активный 78.9% (было 79.2), платящий 78.4% (было 78.9), — но подтягивает
// отстающих: новичок 51.6% (было 34.5), обычный 69.5% (было 61.1). Именно этого
// и добивались: разрыв между «вложился в шахты первым» и остальными сузился.
// Проверять только через `node scripts/simulate-season-economy.js`.
const COST_SCALE = 3.3;

/**
 * weight — доля очков процветания. costBase — суммарная стоимость первого
 * улучшения (1→2) в двух ресурсах, делится между ними как 60/40.
 */
const BUILDINGS = {
  // labelKey — ключ i18n (townBuilding.name.*); label — русский фолбэк.
  castle:    { weight: 2.40, costBase: 15000, res: ['stone', 'iron'], label: 'Замок', labelKey: 'townBuilding.name.castle' },
  institute: { weight: 1.30, costBase: 8000, res: ['stone', 'wood'], label: 'Институт', labelKey: 'townBuilding.name.institute' },
  arena:     { weight: 1.20, costBase: 7500, res: ['stone', 'iron'], label: 'Арена', labelKey: 'townBuilding.name.arena' },
  market:    { weight: 1.10, costBase: 7000, res: ['wood', 'stone'], label: 'Рынок', labelKey: 'townBuilding.name.market' },
  forge:     { weight: 1.00, costBase: 6500, res: ['iron', 'wood'], label: 'Кузница', labelKey: 'townBuilding.name.forge' },
  shop:      { weight: 0.90, costBase: 6000, res: ['wood', 'iron'], label: 'Магазин', labelKey: 'townBuilding.name.shop' },
  gold_mine: { weight: 0.85, costBase: 5800, res: ['wood', 'stone'], label: 'Золотой прииск', labelKey: 'townBuilding.name.gold_mine' },
  sawmill:   { weight: 0.80, costBase: 5500, res: ['stone', 'iron'], label: 'Лесопилка', labelKey: 'townBuilding.name.sawmill' },
  quarry:    { weight: 0.80, costBase: 5500, res: ['wood', 'iron'], label: 'Каменоломня', labelKey: 'townBuilding.name.quarry' },
  iron_mine: { weight: 0.65, costBase: 5000, res: ['wood', 'stone'], label: 'Железный рудник', labelKey: 'townBuilding.name.iron_mine' },
};

// Ключ в user.buildings. Часть зданий исторически называется иначе, а замок
// живёт в отдельном поле castleLevel.
const STORAGE_KEY = {
  castle: null,          // user.castleLevel
  institute: 'akademiya',
  forge: 'kuznitsa',
  arena: 'arena',
  shop: 'shop',
  market: 'market',
  sawmill: 'sawmill',
  quarry: 'quarry',
  iron_mine: 'iron_mine',
  gold_mine: 'gold_mine',
};

/** Уровень здания по id карты. */
function levelOf(user, buildingId) {
  if (buildingId === 'castle') return Math.max(1, user?.castleLevel || 1);
  const key = STORAGE_KEY[buildingId];
  return Math.max(1, user?.buildings?.[key]?.level || 1);
}

const BUILDING_IDS = Object.keys(BUILDINGS);
const WEIGHT_SUM = BUILDING_IDS.reduce((s, id) => s + BUILDINGS[id].weight, 0);

// Внутри здания очки растут с уровнем: последние уровни ощутимо ценнее первых.
const LEVEL_CURVE = 1.5;

function levelWeights() {
  const w = [];
  for (let lv = 2; lv <= MAX_BUILDING_LEVEL; lv += 1) w.push(Math.pow(lv, LEVEL_CURVE));
  return w;
}

/** Таблица очков: PROSPERITY[id][level] — сколько даёт переход НА level. */
function buildProsperityTable() {
  const table = {};
  const lw = levelWeights();
  const lwSum = lw.reduce((a, b) => a + b, 0);

  for (const id of BUILDING_IDS) {
    const total = Math.round((PROSPERITY_TOTAL * BUILDINGS[id].weight) / WEIGHT_SUM);
    const rows = {};
    let acc = 0;
    for (let i = 0; i < lw.length; i += 1) {
      const lv = i + 2;
      if (i === lw.length - 1) {
        rows[lv] = total - acc;           // остаток на последний уровень — сумма точная
      } else {
        const pts = Math.round((total * lw[i]) / lwSum / 5) * 5;
        rows[lv] = pts;
        acc += pts;
      }
    }
    table[id] = rows;
  }
  return table;
}

const PROSPERITY = buildProsperityTable();

/** Очки за конкретное улучшение (переход с level-1 на level). */
function prosperityForLevel(buildingId, level) {
  return PROSPERITY[buildingId]?.[level] || 0;
}

/** Накопленные очки здания на текущем уровне. */
function prosperityOfBuilding(buildingId, level) {
  const rows = PROSPERITY[buildingId];
  if (!rows) return 0;
  let sum = 0;
  for (let lv = 2; lv <= Math.min(level, MAX_BUILDING_LEVEL); lv += 1) sum += rows[lv] || 0;
  return sum;
}

/** Множитель цены для перехода на уровень level. */
function costMultiplier(level) {
  return Math.pow(COST_GROWTH_RATE, Math.max(0, level - 2));
}

function roundNice(value) {
  if (value < 1000) return Math.round(value / 10) * 10;
  if (value < 100000) return Math.round(value / 100) * 100;
  return Math.round(value / 1000) * 1000;
}

/** Цена улучшения НА уровень level: { wood?, stone?, iron? }. */
function upgradeCostFor(buildingId, level) {
  const def = BUILDINGS[buildingId];
  if (!def || level < 2 || level > MAX_BUILDING_LEVEL) return null;
  const total = def.costBase * COST_SCALE * costMultiplier(level);
  const [a, b] = def.res;
  return { [a]: roundNice(total * 0.6), [b]: roundNice(total * 0.4) };
}

/** Суммарные очки игрока по всем зданиям — считаются ИЗ уровней. */
function calcProsperity(user) {
  let sum = 0;
  for (const id of BUILDING_IDS) {
    sum += prosperityOfBuilding(id, levelOf(user, id));
  }
  return sum;
}

/** Публичная таблица для интерфейса: цена и очки следующего уровня. */
function publicBuildingInfo(user, buildingId) {
  const def = BUILDINGS[buildingId];
  if (!def) return null;
  const level = levelOf(user, buildingId);
  const next = level + 1;
  return {
    id: buildingId,
    label: def.label,
    labelKey: def.labelKey || null,
    level,
    maxLevel: MAX_BUILDING_LEVEL,
    prosperity: prosperityOfBuilding(buildingId, level),
    nextCost: next <= MAX_BUILDING_LEVEL ? upgradeCostFor(buildingId, next) : null,
    nextProsperity: next <= MAX_BUILDING_LEVEL ? prosperityForLevel(buildingId, next) : 0,
  };
}

module.exports = {
  MAX_BUILDING_LEVEL,
  STORAGE_KEY,
  levelOf,
  PROSPERITY_TOTAL,
  BUILDINGS,
  BUILDING_IDS,
  PROSPERITY,
  prosperityForLevel,
  prosperityOfBuilding,
  upgradeCostFor,
  calcProsperity,
  publicBuildingInfo,
};
