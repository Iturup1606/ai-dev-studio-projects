/**
 * Territory mines — capture, manual collect, passive auto-collect.
 */
// Тот же оффлайн-кап, что и у пассивного дохода зданий (12ч / 24ч новичкам).
const { capOfflineSeconds } = require('./economy-limits');

// Ставка добычи зависит не от ресурса, а от УРОВНЯ шахты: на карте у каждого
// ресурса две площадки — простая (ур. 1) и улучшенная (ур. 2). За полный цикл
// в TERRITORY_CAP_HOURS часов шахта отдаёт TERRITORY_TIER_YIELD[tier].
const TERRITORY_CAP_HOURS = 4;
// 1.4.2: добыча снижена ÷6 ([240000, 480000] → [40000, 80000]). Старые ставки
// (60–120К/час на слот) доминировали над всей экономикой и позволяли выкачать
// все здания за 17–26 дней сезона вместо дизайн-цели ~38% прогресса.
// Соотношение тир2 = 2 × тир1 сохранено (инвариант тестов).
const TERRITORY_TIER_YIELD = [40000, 80000];

const TERRITORY_TYPES = {
  gold: { guardBaseHp: 1600, resIcon: '🪙' },
  wood: { guardBaseHp: 1400, resIcon: '🪵' },
  stone: { guardBaseHp: 1300, resIcon: '🪨' },
  iron: { guardBaseHp: 1420, resIcon: '⚙️' },
};

/** Уровень шахты по индексу слота: 0 → ур.1, всё остальное → ур.2. */
function territoryTier(slotIndex) {
  return Math.min(1, Math.max(0, Number(slotIndex) || 0));
}

/** Добыча шахты в час (без множителей игрока). */
function territoryRate(slotIndex) {
  return TERRITORY_TIER_YIELD[territoryTier(slotIndex)] / TERRITORY_CAP_HOURS;
}

/** Индекс слота из ключа вида `${resType}_${index}`. */
function slotIndexFromKey(slotKey) {
  const n = parseInt(String(slotKey).split('_').pop(), 10);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Монстры внутри шахты. Ур.1 — средние по силе, ур.2 — сильные: чтобы сесть
 * на жирную шахту, нужен по-настоящему прокачанный отряд.
 */
const TERRITORY_GUARD_TIERS = [
  { label: 'medium', count: 2, hpMult: 1.0, statMult: 1.0, levelBase: 12 },
  { label: 'strong', count: 3, hpMult: 2.6, statMult: 1.75, levelBase: 24 },
];

function territoryGuardTier(slotIndex) {
  return TERRITORY_GUARD_TIERS[territoryTier(slotIndex)];
}

/**
 * Штраф за досрочный отзыв отряда. Цикл — 4 часа; чем раньше снимаешь отряд,
 * тем больше добытого пропадает. Полный цикл отработан — штрафа нет.
 * До 2 ч — теряется 50%, на 3-м часу — 35%, на последнем — 25%.
 */
const TERRITORY_RECALL_PENALTY = [
  { beforeHours: 2, pct: 0.50 },
  { beforeHours: 3, pct: 0.35 },
  { beforeHours: TERRITORY_CAP_HOURS, pct: 0.25 },
];

/** Доля добытого, которая сгорит при отзыве отряда прямо сейчас. */
function recallPenaltyPct(slot, now = Date.now()) {
  if (!slot?.claimed || !slot.claimedAt) return 0;
  const hours = (now - slot.claimedAt) / 3600000;
  for (const step of TERRITORY_RECALL_PENALTY) {
    if (hours < step.beforeHours) return step.pct;
  }
  return 0;
}

const TERRITORY_MAX_SLOTS = 6;
// Ручной сбор больше не даёт надбавку: цифры 240К/480К за цикл — это ровно то,
// что игрок забирает с шахты, без «скрытых» +15%.
const TERRITORY_MANUAL_COLLECT_BONUS = 1;

const TERRITORY_GUARD_NAMES = [
  'Полевой Страж', 'Горный Страж', 'Рудничный Голем',
  'Теневой Хранитель', 'Лесной Дух', 'Каменный Титан',
];

// Боевые спрайты стражей — герои battle-arena (2.1.x: рядовых монстров в игре
// не осталось). Страж рендерится как герой по templateId — тот же путь, что у
// врагов Башни; без него страж был чёрным квадратом.
const TERRITORY_GUARD_HEROES = [
  'ba_cinderhorn',  // Полевой Страж
  'ba_stormstone',  // Горный Страж
  'ba_brassram',    // Рудничный Голем
  'ba_shadowpaw',   // Теневой Хранитель
  'ba_duskthorn',   // Лесной Дух
  'ba_magma',       // Каменный Титан
];

/** Castle level → share of territory rate that drips passively. */
const AUTO_COLLECT_CASTLE_TIERS = [
  { minCastle: 2, pct: 0.22 },
  { minCastle: 3, pct: 0.32 },
  { minCastle: 5, pct: 0.45 },
  { minCastle: 7, pct: 0.58 },
  { minCastle: 9, pct: 0.70 },
];

function territoryCollectBonus(user, caps) {
  const woodPct = caps.wood > 0 ? (user.resources.wood || 0) / caps.wood : 1;
  const stonePct = caps.stone > 0 ? (user.resources.stone || 0) / caps.stone : 1;
  const avg = (woodPct + stonePct) / 2;
  return avg < 0.5 ? 1.1 : 1;
}

function territoryMultiplier(user, caps, getResearchEffect) {
  const excavationBonus = getResearchEffect ? getResearchEffect(user, 'excavation') : 0;
  const collectMult = territoryCollectBonus(user, caps);
  return (1 + excavationBonus) * collectMult;
}

function territoryAutoCollectPct(user, { getVipTier, getResearchEffect } = {}) {
  const castleLevel = user.castleLevel || 1;
  let pct = 0;
  for (const tier of AUTO_COLLECT_CASTLE_TIERS) {
    if (castleLevel >= tier.minCastle) pct = tier.pct;
  }
  const excavationTier = (user.research && user.research.excavation) || 0;
  pct += excavationTier * 0.06;
  const vipBonus = getVipTier ? (getVipTier(user).bonusIncome || 0) : 0;
  pct += vipBonus * 0.5;
  return Math.min(0.8, pct);
}

function calcTerritoryPassivePerSec(user, helpers) {
  const autoPct = territoryAutoCollectPct(user, helpers);
  const out = { gold: 0, wood: 0, stone: 0, iron: 0 };
  if (autoPct <= 0) return out;

  const caps = {
    wood: helpers.woodCapFor(user),
    stone: helpers.stoneCapFor(user),
  };
  // Альянс-бонус (harvest_rite + уровень альянса) — тот же множитель, что в
  // calcIncome; у helpers без getAllianceIncomeMult (фикстуры тестов) — 1.0.
  const mult = territoryMultiplier(user, caps, helpers.getResearchEffect)
    * (helpers.getAllianceIncomeMult?.(user) || 1);

  for (const [slotKey, slot] of Object.entries(user.territory || {})) {
    if (!slot?.claimed) continue;
    const resType = helpers.normalizeResourceKey(slot.resType);
    if (!TERRITORY_TYPES[resType]) continue;
    out[resType] += (territoryRate(slotIndexFromKey(slotKey)) / 3600) * mult * autoPct;
  }
  return out;
}

/**
 * Ленивый досчёт шахт — единая точка учёта вместо пересчёта от claimedAt
 * в каждом читателе. Схема слота:
 *   claimedAt     — старт цикла (от него штраф досрочного release);
 *   lastAccrueAt  — момент последнего досчёта;
 *   accruedManual — накопленное для ручного сбора, потолок = 4ч добычи;
 *   lostAmount    — сгоревшее сверх капа (накопительно; считается и
 *                   показывается, но НЕ доначисляется — вариант (а)).
 * Идемпотентен: досчёт строго от lastAccrueAt, повтор без хода времени — no-op.
 */
function settleTerritory(user, now = Date.now(), helpers = {}) {
  const out = { autoCollected: {}, autoTotal: 0, lost: 0 };
  const autoPct = territoryAutoCollectPct(user, helpers);
  const caps = {
    wood: helpers.woodCapFor(user),
    stone: helpers.stoneCapFor(user),
  };
  // Альянс-бонус (harvest_rite + уровень альянса) — тот же множитель, что в
  // calcIncome; у helpers без getAllianceIncomeMult (фикстуры тестов) — 1.0.
  const mult = territoryMultiplier(user, caps, helpers.getResearchEffect)
    * (helpers.getAllianceIncomeMult?.(user) || 1);

  for (const [slotKey, slot] of Object.entries(user.territory || {})) {
    if (!slot?.claimed || !slot.claimedAt) continue;
    const resType = helpers.normalizeResourceKey(slot.resType);
    if (!TERRITORY_TYPES[resType]) continue;
    // Гидрация старой схемы (AGENTS.md §17): слот вида {claimed, claimedAt} —
    // наследие учёта от claimedAt. Чужую схему не «угадываем»: точка досчёта —
    // claimedAt, накопленное и сгоревшее — с нуля, дальше settle досчитает окно.
    if (!Number.isFinite(slot.lastAccrueAt)) {
      slot.lastAccrueAt = slot.claimedAt;
      slot.accruedManual = 0;
      slot.lostAmount = 0;
    }
    const rawSec = (now - slot.lastAccrueAt) / 1000;
    // Окно обрезаем тем же capOfflineSeconds, что и пассивный доход зданий.
    const sec = capOfflineSeconds(user, rawSec, now);
    // lastAccrueAt двигаем на фактический «сейчас», а не на учтённые секунды:
    // хвост за оффлайн-капом не производит ничего (как у зданий), иначе
    // следующий settle досчитал бы отброшенный хвост повторно.
    slot.lastAccrueAt = now;
    if (sec <= 0) continue;
    const rate = territoryRate(slotIndexFromKey(slotKey));
    const gross = (sec / 3600) * rate * mult;
    // Автосбор капает в ресурсы всегда и не сгорает — в этом его смысл.
    const autoAmount = Math.floor(gross * autoPct);
    const manualPart = gross - autoAmount;
    // Кап пула прежний — 4 часа добычи. Всё сверх — сгоревшее.
    const capAmount = TERRITORY_CAP_HOURS * rate * mult;
    const nextAccrued = (slot.accruedManual || 0) + manualPart;
    if (nextAccrued > capAmount) {
      const burned = nextAccrued - capAmount;
      slot.accruedManual = capAmount;
      slot.lostAmount = (slot.lostAmount || 0) + burned;
      out.lost += burned;
    } else {
      slot.accruedManual = nextAccrued;
    }
    if (autoAmount > 0) {
      helpers.normalizeUserResources(user);
      user.resources[resType] = (user.resources[resType] || 0) + autoAmount;
      out.autoCollected[resType] = (out.autoCollected[resType] || 0) + autoAmount;
      out.autoTotal += autoAmount;
    }
  }
  return out;
}

function publicTerritoryState(user, helpers) {
  const autoPct = territoryAutoCollectPct(user, helpers);
  const perSec = calcTerritoryPassivePerSec(user, helpers);
  const caps = {
    wood: helpers.woodCapFor(user),
    stone: helpers.stoneCapFor(user),
  };
  // Альянс-бонус (harvest_rite + уровень альянса) — тот же множитель, что в
  // calcIncome; у helpers без getAllianceIncomeMult (фикстуры тестов) — 1.0.
  const mult = territoryMultiplier(user, caps, helpers.getResearchEffect)
    * (helpers.getAllianceIncomeMult?.(user) || 1);

  let pendingManual = 0;
  let fullSlots = 0;
  let lostTotal = 0;
  const owned = Object.values(user.territory || {}).filter((s) => s?.claimed).length;
  const byType = { gold: 0, wood: 0, stone: 0, iron: 0 };
  const lostByType = { gold: 0, wood: 0, stone: 0, iron: 0 };

  for (const [slotKey, slot] of Object.entries(user.territory || {})) {
    if (!slot?.claimed) continue;
    const resType = helpers.normalizeResourceKey(slot.resType);
    if (!TERRITORY_TYPES[resType]) continue;
    // Читаем поля settleTerritory (досчёт — на входе в роут/applyPassiveIncome),
    // а не пересчитываем от claimedAt: единый источник истины.
    const manualAmt = Math.floor((slot.accruedManual || 0) * TERRITORY_MANUAL_COLLECT_BONUS);
    pendingManual += manualAmt;
    byType[resType] = (byType[resType] || 0) + manualAmt;
    const lost = Math.floor(slot.lostAmount || 0);
    lostTotal += lost;
    lostByType[resType] = (lostByType[resType] || 0) + lost;
    const capAmount = TERRITORY_CAP_HOURS * territoryRate(slotIndexFromKey(slotKey)) * mult;
    if ((slot.accruedManual || 0) >= capAmount) fullSlots += 1;
  }

  const grossHourly = Object.entries(user.territory || {}).reduce((sum, [slotKey, slot]) => {
    if (!slot?.claimed) return sum;
    if (!TERRITORY_TYPES[helpers.normalizeResourceKey(slot.resType)]) return sum;
    return sum + territoryRate(slotIndexFromKey(slotKey));
  }, 0);

  const castleLevel = user.castleLevel || 1;
  const nextTier = AUTO_COLLECT_CASTLE_TIERS.find((t) => castleLevel < t.minCastle);

  return {
    autoCollectPct: Math.round(autoPct * 100),
    manualBonusPct: Math.round((TERRITORY_MANUAL_COLLECT_BONUS - 1) * 100),
    passivePerHour: Object.fromEntries(
      Object.entries(perSec).map(([k, v]) => [k, Math.round(v * 3600)]),
    ),
    grossPerHour: grossHourly,
    pendingManual,
    pendingByType: byType,
    // Сгоревшее сверх капа 4ч (вариант (а)): показываем, но не доначисляем.
    lostTotal,
    lostByType,
    ownedSlots: owned,
    fullSlots,
    capHours: TERRITORY_CAP_HOURS,
    nextAutoUnlock: nextTier
      ? { castleLevel: nextTier.minCastle, pct: Math.round(nextTier.pct * 100) }
      : null,
    autoUnlocked: autoPct > 0,
  };
}

function mergeIncomeWithTerritory(buildingIncome, territoryPerSec) {
  return {
    gold: buildingIncome.gold + (territoryPerSec.gold || 0),
    wood: buildingIncome.wood + (territoryPerSec.wood || 0),
    stone: buildingIncome.stone + (territoryPerSec.stone || 0),
    iron: (buildingIncome.iron || 0) + (territoryPerSec.iron || 0),
    crystals: buildingIncome.crystals || 0,
    territory: territoryPerSec,
  };
}

module.exports = {
  TERRITORY_TYPES,
  TERRITORY_TIER_YIELD,
  territoryTier,
  territoryRate,
  territoryCollectBonus,
  TERRITORY_GUARD_TIERS,
  territoryGuardTier,
  TERRITORY_RECALL_PENALTY,
  recallPenaltyPct,
  slotIndexFromKey,
  TERRITORY_MAX_SLOTS,
  TERRITORY_CAP_HOURS,
  TERRITORY_MANUAL_COLLECT_BONUS,
  TERRITORY_GUARD_NAMES,
  TERRITORY_GUARD_HEROES,
  AUTO_COLLECT_CASTLE_TIERS,
  territoryAutoCollectPct,
  territoryMultiplier,
  calcTerritoryPassivePerSec,
  settleTerritory,
  publicTerritoryState,
  mergeIncomeWithTerritory,
};
