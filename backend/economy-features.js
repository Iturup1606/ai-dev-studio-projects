/**
 * Extended economy features — material sinks, treasury overflow, dust, investment.
 */
const { parseBoundedInt } = require('./validation');
const {
  MATERIALS,
  MATERIAL_KEYS,
  MATERIALS_BY_RARITY,
  EPIC_REFORGE_TARGETS,
  MATERIAL_CRAFT_RECIPES,
} = require('./craft-config');
const {
  treasuryWeekKey,
  donateTreasuryPoints,
  ensureCastleTreasury,
  ECON_SCALE,
  resourceProductionIncome,
} = require('./economy');
const { territoryRate, territoryCollectBonus } = require('./territory');
const { PASSIVE_OFFLINE_CAP_SECONDS } = require('./economy-limits');

const RESOURCE_MATERIAL_CONVERTERS = {
  wood: { materialId: 'wood_mat', resourceCost: 90 * ECON_SCALE, materialGain: 5, feePct: 0.10 },
  stone: { materialId: 'stone_dust', resourceCost: 70 * ECON_SCALE, materialGain: 4, feePct: 0.10 },
  iron: { materialId: 'iron_ore', resourceCost: 50 * ECON_SCALE, materialGain: 3, feePct: 0.10 },
  gold: { materialId: 'beast_leather', resourceCost: 800 * ECON_SCALE, materialGain: 2, feePct: 0.15 },
};

/** Базовая цена продажи за 1 шт. в золоте (игрок получает × MATERIAL_SELL_RATIO). ×ECON_SCALE. */
const MATERIAL_SELL_GOLD = Object.fromEntries(
  Object.entries({
    iron_ore: 15,
    wood_mat: 12,
    stone_dust: 12,
    beast_leather: 18,
    silver_shard: 55,
    blood_crystal: 60,
    rune_shard: 58,
    magic_essence: 65,
    boss_heart: 140,
    ancient_seal: 155,
    dragon_shard: 165,
    dark_relic: 175,
  }).map(([k, v]) => [k, v * ECON_SCALE]),
);
const MATERIAL_SELL_RATIO = 0.4;

const REFORGE_COMMON_COST = 5;
const REFORGE_EPIC_COST = 8;
const DUST_EXCHANGE_COST = 1800;
const DUST_EXCHANGE_REWARD = { gold: 3500 * ECON_SCALE, crystals: 25, summonCards: 1 };
const CASTLE_INVEST_GOLD = 500 * ECON_SCALE;
const CASTLE_INVEST_DURATION_MS = 24 * 60 * 60 * 1000;
const CASTLE_INVEST_INCOME_BONUS = 0.10;
const TREASURY_OVERFLOW_RATE = 0.55;

const REFERRAL_MILESTONES = [
  { count: 3, reward: { summonCards: 1 } },
  { count: 10, reward: { gold: 2000 * ECON_SCALE, crystals: 30 } },
  { count: 25, reward: { gold: 5000 * ECON_SCALE, crystals: 60, summonCards: 2 } },
  { count: 50, reward: { gold: 10000 * ECON_SCALE, crystals: 120, summonCards: 3 } },
];

/**
 * Packs that must NEVER be discounted. Summon cards are a deliberate 200 000 gold
 * sink: discounting them cheapens the free path and undercuts the paid card packs.
 */
const NEVER_DISCOUNTED_PACKS = new Set(['hero_shards']);

function migrateMaterialKeys(user) {
  if (!user.materials) return;
  if (user.materials.wood != null) {
    user.materials.wood_mat = (user.materials.wood_mat || 0) + user.materials.wood;
    delete user.materials.wood;
  }
}

/**
 * Пыль за ручное разрушение дубликата.
 *
 * Значение лежит в shared/heroes-config.json (поле dustPerCard) — том самом
 * файле, из которого шаблоны героев строят и сервер, и клиент. Так кнопка
 * «Разрушить» в интерфейсе показывает РОВНО то, что начислит сервер: до 2.0.8
 * там стояло жёсткое «+15», хотя герои третьего тира и выше дают 20-40, и
 * подпись врала большинству карт.
 *
 * Лестница ниже — фолбэк для шаблонов без поля (тесты, старые фикстуры).
 */
function dustPerCard(template) {
  if (!template) return 15;
  if (Number.isFinite(template.dustPerCard)) return Math.max(0, template.dustPerCard);
  if (template.maxStars > 5) return 0;
  if (template.tier >= 6) return 40;
  if (template.tier >= 5) return 30;
  if (template.tier >= 4) return 25;
  if (template.tier >= 3) return 20;
  return 15;
}

/**
 * Пыль за дубликат героя, потерянный из-за полного рюкзака. В отличие от
 * dustPerCard (ручное разрушение: эпик+ с maxStars>5 даёт 0), потерянный
 * дубликат компенсируем всегда по tier-таблице — иначе эпик/лега при
 * переполнении исчезал бы с нулевой компенсацией.
 */
function duplicateOverflowDust(template) {
  const dust = dustPerCard(template);
  if (dust > 0) return dust;
  if (!template) return 15;
  if (template.tier >= 6) return 40;
  if (template.tier >= 5) return 30;
  return 25;
}

function ensureEconomyExtras(user) {
  migrateMaterialKeys(user);
  if (!user.referralMilestonesClaimed) user.referralMilestonesClaimed = [];
  if (!user.materialShopLastAt) user.materialShopLastAt = 0;
  if (!user.dustExchangeWeek) user.dustExchangeWeek = '';
  if (!user.castleInvestment) user.castleInvestment = null;
  if (user.constructionQueue2 === undefined) user.constructionQueue2 = null;
  if (!user.territorySlots) user.territorySlots = { gold: 2, wood: 2, stone: 2, iron: 2 };
  if (user.territorySlots.iron == null) user.territorySlots.iron = 2;
}

/**
 * @param {object} price
 * @param {number} discount
 * @param {string} [packId] — when given, packs in NEVER_DISCOUNTED_PACKS are
 *   returned at full price regardless of any deal (defence in depth).
 */
function applyPriceDiscount(price, discount, packId = null) {
  if (packId && NEVER_DISCOUNTED_PACKS.has(packId)) return { ...(price || {}) };
  const out = {};
  for (const [k, v] of Object.entries(price || {})) {
    out[k] = Math.max(1, Math.round(v * (1 - discount)));
  }
  return out;
}

function convertResourceToMaterial(user, resourceType, batches = 1) {
  const cfg = RESOURCE_MATERIAL_CONVERTERS[resourceType];
  if (!cfg) return { ok: false, error: 'unknown converter' };
  const n = parseBoundedInt(batches, { min: 1, max: 1000 });
  if (n == null) return { ok: false, error: 'Некорректное количество' };
  const totalRes = Math.round(cfg.resourceCost * n);
  const gain = Math.max(1, Math.round(cfg.materialGain * n * (1 - cfg.feePct)));
  return { ok: true, cfg, totalRes, gain, materialId: cfg.materialId };
}

function reforgeCommonMaterials(user, materialId, times = 1) {
  const n = parseBoundedInt(times, { min: 1, max: 1000 });
  if (n == null) return { ok: false, error: 'Некорректное количество перековок' };
  const costEach = REFORGE_COMMON_COST;
  const totalCost = costEach * n;
  const have = user.materials?.[materialId] || 0;
  if (!MATERIALS_BY_RARITY.common.includes(materialId)) {
    return { ok: false, error: 'Только обычные материалы' };
  }
  if (have < totalCost) {
    return { ok: false, error: `Нужно ${totalCost} ${materialId}, есть ${have}` };
  }
  const results = [];
  for (let i = 0; i < n; i++) {
    const rarePool = MATERIALS_BY_RARITY.rare;
    const picked = rarePool[Math.floor(Math.random() * rarePool.length)];
    results.push(picked);
    user.materials[materialId] -= costEach;
    user.materials[picked] = (user.materials[picked] || 0) + 1;
  }
  return { ok: true, results };
}

function sellMaterials(user, materialId, amount) {
  const n = parseBoundedInt(amount, { min: 1, max: 100000 });
  if (n == null) return { ok: false, error: 'Некорректное количество' };
  const price = MATERIAL_SELL_GOLD[materialId];
  if (!price) return { ok: false, error: 'Нельзя продать этот материал' };
  const have = user.materials?.[materialId] || 0;
  if (have < n) return { ok: false, error: 'Недостаточно материала' };
  user.materials[materialId] = have - n;
  const gold = Math.round(price * n * MATERIAL_SELL_RATIO);
  // 2.0.21 (аудит): начисление вынесено в роут, к ресурсному леджеру. Прямая
  // запись сюда не попадала в журнал экономики — источник золота был невидим и
  // для отчётов, и для анти-чита. Функция считает и списывает материал; выдачу
  // делает тот, у кого есть леджер.
  return { ok: true, gold, grant: { gold } };
}

function tryAutoTreasuryOverflow(user, caps, income, sec) {
  ensureCastleTreasury(user);
  const donated = { wood: 0, stone: 0, points: 0 };
  const tryRes = (key, cap) => {
    const cur = user.resources[key] || 0;
    // Баланс выше капа (награды, сбор с территорий) не сжигаем и не конвертируем —
    // в очки идёт только переполнение от пассивной добычи этого тика.
    if (cur >= cap) return;
    const total = cur + Math.max(0, (income[key] || 0) * sec);
    const overflow = Math.max(0, total - cap);
    user.resources[key] = Math.min(cap, total);
    const donateAmt = Math.floor(overflow * TREASURY_OVERFLOW_RATE);
    if (donateAmt < 1) return;
    const pts = donateTreasuryPoints(key, donateAmt);
    user.castleTreasury.points += pts;
    donated[key] = donateAmt;
    donated.points += pts;
  };
  tryRes('wood', caps.wood);
  tryRes('stone', caps.stone);
  return donated;
}

function canDustExchange(user) {
  const wk = treasuryWeekKey();
  return (user.dustExchangeWeek !== wk);
}

function dustExchange(user) {
  const wk = treasuryWeekKey();
  if (user.dustExchangeWeek === wk) {
    return { ok: false, error: 'Обмен пыли уже использован на этой неделе' };
  }
  if ((user.heroDust || 0) < DUST_EXCHANGE_COST) {
    return { ok: false, error: `Нужно ${DUST_EXCHANGE_COST} пыли` };
  }
  user.heroDust -= DUST_EXCHANGE_COST;
  user.dustExchangeWeek = wk;
  // Начисление — в роуте через леджер (2.0.21, аудит): здесь только списание
  // пыли и отметка недели, иначе недельный обмен не виден в журнале экономики.
  return { ok: true, reward: { ...DUST_EXCHANGE_REWARD }, grant: { ...DUST_EXCHANGE_REWARD } };
}

function castleInvestmentCost(user) {
  // 2.0.21 (аудит): цена считается от КАПНУТОГО интервала пассивки (12ч),
  // а не от суток. Оффлайн-кап начислений — PASSIVE_OFFLINE_CAP_HOURS (12ч),
  // поэтому от 24ч цена выходила выше того, что бонус успевает отбить, —
  // инвестиция не окупалась никогда и была мёртвой фичей.
  const cappedGold = (resourceProductionIncome(user?.buildings || {}).gold || 0) * PASSIVE_OFFLINE_CAP_SECONDS;
  return Math.max(CASTLE_INVEST_GOLD, Math.min(40000 * ECON_SCALE, Math.round((cappedGold * 0.08) / 100) * 100));
}

function reforgeRareToEpic(user, materialId, targetMaterialId, times = 1) {
  const n = parseBoundedInt(times, { min: 1, max: 1000 });
  if (n == null) return { ok: false, error: 'Некорректное количество перековок' };
  const totalCost = REFORGE_EPIC_COST * n;
  if (!MATERIALS_BY_RARITY.rare.includes(materialId)) {
    return { ok: false, error: 'Для перековки нужен редкий материал' };
  }
  // Цели — из EPIC_REFORGE_TARGETS, а НЕ из MATERIALS_BY_RARITY.epic: второй —
  // пул дропа сундуков, откуда Сердце босса убрано в 2.0.22, и тот список как
  // whitelist молча ломал обмен «осколки → Сердце босса».
  if (!EPIC_REFORGE_TARGETS.includes(targetMaterialId)) {
    return { ok: false, error: 'Выберите эпический материал назначения' };
  }
  const have = user.materials?.[materialId] || 0;
  if (have < totalCost) {
    return { ok: false, error: `Нужно ${totalCost} ${materialId}, есть ${have}` };
  }
  user.materials[materialId] -= totalCost;
  user.materials[targetMaterialId] = (user.materials[targetMaterialId] || 0) + n;
  return { ok: true, materialId: targetMaterialId, gained: n, spent: totalCost };
}

function startCastleInvestment(user) {
  if (user.castleInvestment?.activeUntil > Date.now()) {
    return { ok: false, error: 'Инвестиция уже активна' };
  }
  const costGold = castleInvestmentCost(user);
  if ((user.resources.gold || 0) < costGold) {
    return { ok: false, error: `Нужно ${costGold} золота` };
  }
  user.resources.gold -= costGold;
  user.castleInvestment = {
    activeUntil: Date.now() + CASTLE_INVEST_DURATION_MS,
    bonus: CASTLE_INVEST_INCOME_BONUS,
    costGold,
  };
  return { ok: true, until: user.castleInvestment.activeUntil };
}

function castleInvestmentBonus(user) {
  if (!user.castleInvestment || user.castleInvestment.activeUntil <= Date.now()) return 0;
  return user.castleInvestment.bonus || 0;
}

function publicCastleInvestment(user) {
  const inv = user.castleInvestment;
  if (!inv || inv.activeUntil <= Date.now()) {
    return { active: false, bonus: 0, msRemaining: 0, costGold: castleInvestmentCost(user) };
  }
  return {
    active: true,
    bonus: inv.bonus,
    msRemaining: Math.max(0, inv.activeUntil - Date.now()),
    costGold: inv.costGold || castleInvestmentCost(user),
  };
}

function checkReferralMilestones(user, applyReward) {
  const count = user.referralCount || 0;
  const claimed = user.referralMilestonesClaimed || [];
  const unlocked = [];
  for (const m of REFERRAL_MILESTONES) {
    if (count >= m.count && !claimed.includes(m.count)) {
      claimed.push(m.count);
      applyReward(m.reward, m.count);
      unlocked.push({ count: m.count, reward: m.reward });
    }
  }
  user.referralMilestonesClaimed = claimed;
  return unlocked;
}

/**
 * Сколько строек идёт параллельно.
 *
 * 1.9.38: появился ТРЕТИЙ слот — покупается за алмазы и живёт до конца сезона.
 * После того как время стало главным лимитом застройки (build-time.js), у
 * платящего не было способа обогнать активного F2P: ресурсы он докупал, а
 * очередь оставалась той же. Третий строитель — ровно тот рычаг, который в
 * референсах и продаётся за премиум-валюту.
 */
/**
 * 2.0.9: цена третьего слота 2500 → 3000 (решение владельца; сперва ставили
 * 5000, снизили до 3000). Заодно у слотов наконец появился экран — вкладка
 * «Строители» в замке: роут /api/building/buy-slot существовал с 1.9.38, но
 * купить слот было НЕГДЕ, и жалоба «строителей мало» шла ровно отсюда —
 * игроки видели два слота и не знали про третий.
 */
const THIRD_SLOT_CRYSTALS = 3000;

/** Уровень замка, с которого открывается второй строитель. */
const SECOND_SLOT_CASTLE_LEVEL = 5;

/**
 * КАКИЕ слоты открыты, а не сколько их (2.0.9, баг «купил третьего строителя,
 * но не даёт строить»).
 *
 * Раньше считалось количество: 1 + (замок ≥ 5) + (куплен третий). У игрока с
 * замком ниже пятого купленный слот молча подменял собой ВТОРОЙ — он платил за
 * третьего строителя и получал два слота вместо трёх, а панель продолжала
 * показывать третьего некупленным.
 *
 * Слоты независимы: первый есть всегда, второй открывает уровень замка, третий
 * — покупка. Купленный работает сразу, даже если второй ещё закрыт.
 */
function openConstructionSlots(user) {
  const slots = ['constructionQueue'];
  if ((user.castleLevel || 1) >= SECOND_SLOT_CASTLE_LEVEL) slots.push('constructionQueue2');
  if (user.thirdBuildSlot) slots.push('constructionQueue3');
  return slots;
}

function maxConstructionSlots(user) {
  return openConstructionSlots(user).length;
}

function activeConstructionQueues(user) {
  const q = [];
  if (user.constructionQueue) q.push({ slot: 1, ...user.constructionQueue });
  if (user.constructionQueue2) q.push({ slot: 2, ...user.constructionQueue2 });
  if (user.constructionQueue3) q.push({ slot: 3, ...user.constructionQueue3 });
  return q;
}

function freeConstructionSlot(user) {
  return openConstructionSlots(user).find((key) => !user[key]) || null;
}

function territoryIncomeComparison(buildings, territorySlots) {
  const passive = resourceProductionIncome(buildings);
  const slots = territorySlots || {};
  const mines = {};
  for (const k of ['gold', 'wood', 'stone', 'iron']) {
    const n = slots[k] || 2;
    // Ставка зависит от уровня шахты, а не от ресурса: слот 0 — ур.1 (60k/ч),
    // остальные — ур.2 (120k/ч). Ручной сбор полного цикла отдаёт 100%.
    let perHour = 0;
    for (let i = 0; i < n; i += 1) perHour += territoryRate(i);
    mines[k] = { perHour, slots: n, passivePerHour: Math.round(passive[k] * 3600) };
  }
  return { passivePerHour: Object.fromEntries(
    Object.entries(passive).map(([k, v]) => [k, Math.round(v * 3600)]),
  ), mines };
}

/** Simple F2P balance simulation for tests. */
function simulateEconomyDays(days = 7, profile = {}) {
  const buildings = profile.buildings || {
    kazarma: { level: 2 }, kuznitsa: { level: 2 },
    sokrovischnitsa: { level: 2 }, akademiya: { level: 1 },
  };
  const passivePerSec = resourceProductionIncome(buildings);
  const hours = days * (profile.activeHoursPerDay || 1);
  const pveWins = Math.floor(hours * 3);
  return {
    days,
    passiveGold: Math.round(passivePerSec.gold * 3600 * 24 * days * 0.6),
    passiveIron: Math.round(passivePerSec.iron * 3600 * 24 * days * 0.6),
    pveGold: pveWins * 120,
    bottlenecks: ['crystals'],
  };
}

module.exports = {
  RESOURCE_MATERIAL_CONVERTERS,
  MATERIAL_SELL_GOLD,
  MATERIAL_SELL_RATIO,
  REFORGE_COMMON_COST,
  REFORGE_EPIC_COST,
  DUST_EXCHANGE_COST,
  DUST_EXCHANGE_REWARD,
  CASTLE_INVEST_GOLD,
  TREASURY_OVERFLOW_RATE,
  REFERRAL_MILESTONES,
  migrateMaterialKeys,
  dustPerCard,
  duplicateOverflowDust,
  ensureEconomyExtras,
  applyPriceDiscount,
  NEVER_DISCOUNTED_PACKS,
  convertResourceToMaterial,
  reforgeCommonMaterials,
  reforgeRareToEpic,
  sellMaterials,
  tryAutoTreasuryOverflow,
  canDustExchange,
  dustExchange,
  startCastleInvestment,
  castleInvestmentCost,
  castleInvestmentBonus,
  publicCastleInvestment,
  checkReferralMilestones,
  maxConstructionSlots,
  openConstructionSlots,
  activeConstructionQueues,
  freeConstructionSlot,
  THIRD_SLOT_CRYSTALS,
  SECOND_SLOT_CASTLE_LEVEL,
  territoryCollectBonus,
  territoryIncomeComparison,
  simulateEconomyDays,
};
