/** Alliance (guild v2) — constants & progression tables */

const { ECON_SCALE } = require('./economy');

const ALLIANCE_ROLES = {
  MAGISTER: 'magister',
  OFFICER: 'officer',
  VETERAN: 'veteran',
  RECRUIT: 'recruit',
};

const ROLE_LABELS = {
  magister: '👑 Магистр',
  officer: '⚔️ Офицер',
  veteran: '🛡️ Ветеран',
  recruit: '🗡️ Рекрут',
};

const CREATE_COST_CRYSTALS = 500;
const CREATE_FREE_LORD_LEVEL = 15;
const MAX_OFFICERS = 4;
const VETERAN_DAYS = 14;
const MAX_ALLIANCE_LEVEL = 30;

const SHIELD_SHAPES = ['kite', 'heater', 'round', 'wing'];
const EMBLEM_SYMBOLS = ['🐉', '⚔️', '🛡️', '👑', '🔥', '⚡', '💀', '🦅', '🌙', '🗡️', '🐺', '☠️'];
const EMBLEM_COLORS = ['#8b1a1a', '#1a3a6b', '#1a5c3a', '#5c3a1a', '#3a1a5c', '#8b6914', '#2a2a2a', '#6b1a4a'];

const JOIN_MODES = { OPEN: 'open', APPLICATION: 'application' };

// Язык альянса — только локали игры (frontend/src/i18n: en/ru/zh).
const GUILD_LANGUAGES = ['en', 'ru', 'zh'];

const BUILDINGS = {
  // 1.9.32: старой «славы прокачки» больше нет — улучшения оплачиваются ТОЛЬКО
  // казной: четыре ресурса, а с пятого уровня ещё и алмазы (решение владельца
  // «все улучшения за ресурсы и некоторые алмазы»).
  //
  // crystalCost: { from, perLevel } — алмазы включаются с уровня `from` и растут
  // линейно, а не по costScale: экспонента на премиум-валюте к 20-му уровню
  // требовала бы десятки тысяч алмазов и убивала бы саму возможность качать.
  //
  // 1.9.35 (решение владельца: «очень дешёвые улучшения, увеличь ещё — некоторые
  // получают по 300к ресурсов в час»): базовые цены подняты в 2800 раз против
  // 1.9.34. Первое улучшение — около 20 млн золота, а к десятому уровню за
  // сотни миллионов. Считаем на альянс: 20 игроков по ~300к/ч дают ~6 млн/ч
  // золота на всех, из них в казну реально уходит доля — так одно здание
  // остаётся целью на дни, а не на десять минут.
  council_hall: {
    id: 'council_hall',
    name: 'Зал Совета',
    // nameKey — ключ i18n (frontend: nameKey ? t(nameKey) : name); name — русский фолбэк.
    nameKey: 'alliance.buildings.councilHall',
    icon: '/images/alliance/ui/building-council.webp',
    desc: 'Лимит участников альянса',
    descKey: 'alliance.buildingDesc.councilHall',
    maxLevel: 10,
    baseCost: { gold: 14000000, wood: 7000000, stone: 5600000, iron: 2240000 },
    crystalCost: { from: 5, perLevel: 40 },
    costScale: 1.45,
  },
  barracks: {
    id: 'barracks',
    name: 'Казармы Альянса',
    nameKey: 'alliance.buildings.barracks',
    icon: '/images/alliance/ui/building-barracks.webp',
    desc: 'Бонус к силе всех членов в боях',
    descKey: 'alliance.buildingDesc.barracks',
    maxLevel: 10,
    baseCost: { gold: 11200000, wood: 5600000, stone: 4200000, iron: 3360000 },
    crystalCost: { from: 5, perLevel: 30 },
    costScale: 1.4,
  },
  treasury: {
    id: 'treasury',
    name: 'Сокровищница',
    nameKey: 'alliance.buildings.treasury',
    icon: '/images/alliance/ui/building-treasury.webp',
    desc: 'Вместимость общего склада ресурсов',
    descKey: 'alliance.buildingDesc.treasury',
    maxLevel: 10,
    // 1.9.35 (решение владельца): вместимость качается ТОЛЬКО за алмазы —
    // 1 500 за первый уровень и дальше по нарастающей.
    baseCost: {},
    crystalCost: { from: 2, perLevel: 1500 },
    costScale: 1.38,
  },
  academy: {
    id: 'academy',
    name: 'Академия',
    nameKey: 'alliance.buildings.academy',
    icon: '/images/alliance/ui/building-academy.webp',
    desc: 'Открывает технологии альянса',
    descKey: 'alliance.buildingDesc.academy',
    maxLevel: 10,
    baseCost: { gold: 12600000, wood: 6160000, stone: 5040000, iron: 2520000 },
    crystalCost: { from: 6, perLevel: 45 },
    costScale: 1.42,
  },
};

const TECH_TREE = [
  // resCost — стоимость в ресурсах казны (масштабируется costScale). У КАЖДОГО
  // узла заданы все четыре ресурса (1.9.34, замечание владельца: раньше в
  // стоимости показывалось только два — потому что только два и были в данных).
  // crystalCost — алмазы за уровень у сильных узлов (плоско, без экспоненты).
  // nameKey/descKey — ключи i18n (alliance.techNames.*/alliance.techDesc.*); name/desc — русский фолбэк.
  // category — раздел дерева на экране «Технологии» (пакет alliance-internal-v2
  // требует четыре категории: бой, экономика, поддержка, босс и осада). На
  // числа не влияет: это только группировка и иконка.
  { id: 'war_drill', category: 'combat', name: 'Боевой Устав', nameKey: 'alliance.techNames.war_drill', icon: '/images/alliance/ui/tech-war-drill.webp', maxLevel: 5, effect: 'combatPct', perLevel: 2, crystalCost: 0, costScale: 1.5, requiresAcademy: 1, desc: 'Сила всех членов альянса в боях', descKey: 'alliance.techDesc.war_drill', unit: '%', resCost: { gold: 8000000, wood: 4000000, stone: 3000000, iron: 3000000 } },
  { id: 'harvest_rite', category: 'economy', name: 'Ритуал Урожая', nameKey: 'alliance.techNames.harvest_rite', icon: '/images/alliance/ui/tech-harvest-rite.webp', maxLevel: 5, effect: 'incomePct', perLevel: 3, crystalCost: 0, costScale: 1.45, requiresAcademy: 2, desc: 'Добыча ресурсов всех членов', descKey: 'alliance.techDesc.harvest_rite', unit: '%', resCost: { gold: 7000000, wood: 3600000, stone: 2400000, iron: 2000000 } },
  { id: 'forge_pact', category: 'economy', name: 'Клятва Кузни', nameKey: 'alliance.techNames.forge_pact', icon: '/images/alliance/ui/tech-forge-pact.webp', maxLevel: 5, effect: 'buildDiscountPct', perLevel: 2, crystalCost: 30, costScale: 1.48, requiresAcademy: 3, desc: 'Скидка на улучшение зданий', descKey: 'alliance.techDesc.forge_pact', unit: '%', resCost: { gold: 8400000, wood: 3000000, stone: 3000000, iron: 3600000 } },
  { id: 'glory_banner', category: 'support', name: 'Знамя Похода', nameKey: 'alliance.techNames.glory_banner', icon: '/images/alliance/ui/tech-glory-banner.webp', maxLevel: 5, effect: 'allianceXpPct', perLevel: 5, crystalCost: 40, costScale: 1.5, requiresAcademy: 4, desc: 'Прирост опыта альянса', descKey: 'alliance.techDesc.glory_banner', unit: '%', resCost: { gold: 9000000, wood: 3200000, stone: 3200000, iron: 2400000 } },
  { id: 'war_horn', category: 'boss', name: 'Рог Войны', nameKey: 'alliance.techNames.war_horn', icon: '/images/alliance/ui/tech-war-horn.webp', maxLevel: 3, effect: 'warPointsPct', perLevel: 8, crystalCost: 60, costScale: 1.6, requiresAcademy: 5, desc: 'Урон в Войне Альянсов', descKey: 'alliance.techDesc.war_horn', unit: '%', resCost: { gold: 12000000, wood: 6000000, stone: 5000000, iron: 5000000 } },
];

const FORTRESS_TEMPLATES = [
  // nameKey/territoryKey/biomeKey — ключи i18n (alliance.fortNames/fortTerritory/fortBiome);
  // name/territory/biome — русский фолбэк.
  {
    id: 'frost_spire', name: 'Ледяной Шпиль', nameKey: 'alliance.fortNames.frost_spire', territory: 'Морозный Хребет', territoryKey: 'alliance.fortTerritory.frost_spire', biome: 'Лёд и горы', biomeKey: 'alliance.fortBiome.frost_spire',
    icon: '❄️', tier: 'fortified', baseHp: 90000, defenseSlots: 4, damageCapPct: 0.07,
    capital: true, battleTheme: 'siege-frost', position: { x: 31, y: 24 }, bonus: { iron: 70, combatPct: 1 },
  },
  {
    id: 'ash_bastion', name: 'Пепельный Оплот', nameKey: 'alliance.fortNames.ash_bastion', territory: 'Пепельные Пустоши', territoryKey: 'alliance.fortTerritory.ash_bastion', biome: 'Лава и пепел', biomeKey: 'alliance.fortBiome.ash_bastion',
    icon: '🔥', tier: 'fortified', baseHp: 90000, defenseSlots: 4, damageCapPct: 0.07,
    capital: true, battleTheme: 'siege-ash', position: { x: 72, y: 24 }, bonus: { stone: 90, combatPct: 1 },
  },
  {
    id: 'violet_pagoda', name: 'Фиолетовая Пагода', nameKey: 'alliance.fortNames.violet_pagoda', territory: 'Сумрачная Роща', territoryKey: 'alliance.fortTerritory.violet_pagoda', biome: 'Тёмный лес', biomeKey: 'alliance.fortBiome.violet_pagoda',
    icon: '🌙', tier: 'fortified', baseHp: 90000, defenseSlots: 4, damageCapPct: 0.07,
    capital: true, battleTheme: 'siege-grove', position: { x: 25, y: 66 }, bonus: { wood: 110, combatPct: 1 },
  },
  {
    id: 'harbor_citadel', name: 'Гаванная Цитадель', nameKey: 'alliance.fortNames.harbor_citadel', territory: 'Корона Прилива', territoryKey: 'alliance.fortTerritory.harbor_citadel', biome: 'Порт и каменный город', biomeKey: 'alliance.fortBiome.harbor_citadel',
    icon: '⚓', tier: 'fortified', baseHp: 90000, defenseSlots: 4, damageCapPct: 0.07,
    capital: true, battleTheme: 'siege-harbor', position: { x: 73, y: 66 }, bonus: { gold: 120, combatPct: 1 },
  },
  {
    id: 'blood_crossroads', name: 'Кровавый Перекрёсток', nameKey: 'alliance.fortNames.blood_crossroads', territory: 'Золотой Тракт', territoryKey: 'alliance.fortTerritory.blood_crossroads', biome: 'Укреплённый перекрёсток', biomeKey: 'alliance.fortBiome.blood_crossroads',
    icon: '⚔️', tier: 'outpost', baseHp: 55000, defenseSlots: 3, damageCapPct: 0.09,
    capital: false, battleTheme: 'siege-crossroads', position: { x: 49, y: 73 }, bonus: { gold: 70, wood: 45 },
  },
  {
    id: 'crimson_throne', name: 'Багровый Трон', nameKey: 'alliance.fortNames.crimson_throne', territory: 'Сердце Континента', territoryKey: 'alliance.fortTerritory.crimson_throne', biome: 'Готическая цитадель', biomeKey: 'alliance.fortBiome.crimson_throne',
    icon: '👑', tier: 'citadel', baseHp: 160000, defenseSlots: 5, damageCapPct: 0.05,
    capital: false, throne: true, battleTheme: 'siege-throne', position: { x: 50, y: 44 }, bonus: { gold: 180, combatPct: 3 },
  },
];

const FORT_SHIELD_MS = 12 * 60 * 60 * 1000;
const THRONE_CAPITALS_REQUIRED = 2;

// ── Siege v2: пул попыток, HP из ростера, персональный HP защитника ──
// Каждый атакующий: 5 попыток осады, восполнение +5/час (1 попытка каждые 12 мин).
const SIEGE_ATTEMPTS_MAX = 5;
const SIEGE_ATTEMPT_REGEN_MS = 12 * 60 * 1000;
// Защитника выбивают на 5 минут (затем авто-возврат в строй с полным HP).
const DEFENDER_KO_MS = 5 * 60 * 1000;
// HP замка = базаТира + Σ(мощь всех членов владельца) × K. У нейтрального — база тира.
const CASTLE_HP_PER_POWER = 8;
// Персональный HP защитника = мощь игрока × K (чтобы не снять с одного боя).
const DEFENDER_HP_PER_POWER = 3;
const DEFENDER_HP_FLOOR = 6000;
// Бонус защиты: за каждого активного защитника, кап.
const DEFENSE_BONUS_PER_DEFENDER = 0.05;
const DEFENSE_BONUS_CAP = 0.40;
// Лимит владения: 2 обычных замка + трон (трон считается отдельно).
// Кап 1 делал Трон недостижимым: для его штурма нужно удерживать
// THRONE_CAPITALS_REQUIRED=2 столицы одновременно.
const MAX_CASTLES_PER_ALLIANCE = 2;
// КД смены гарнизона форта: владелец может менять защиту всегда (не только
// под щитом), но не чаще раза в час — иначе гарнизон «перетасовывался»
// под каждый вражеский штурм.
const DEFENSE_CHANGE_CD_MS = 60 * 60 * 1000;
// ── Войны Альянсов v2 (1.8.0): фазовая модель, победа по урону ──
// Фазы: preparing (6ч, рейды запрещены) → active (24ч боёв) → resolved
// (ленивый резолв при чтении, resolveWarIfEnded в alliance-war.js).
const WAR_PREP_MS = 6 * 60 * 60 * 1000;
const WAR_ACTIVE_MS = 24 * 60 * 60 * 1000;
// Объявление: оба клана ≥5 членов, стоимость из казны инициатора
// (возвращается в казну победителя, если победил инициатор).
const WAR_MIN_MEMBERS = 5;
const WAR_DECLARE_COST_GOLD = 10000;
// Лимит боёв: 10/час на игрока, скользящее окно { windowStart, count }.
const WAR_BATTLES_PER_HOUR = 10;
const WAR_BATTLE_WINDOW_MS = 60 * 60 * 1000;
// Групповой бонус: каждый уникальный атакующий стороны за последние 10 минут
// (включая текущего) даёт +5% к урону войны, кап +25%.
// Хранится в war.recentAttackers[allianceId] = { userId: lastAt }.
const WAR_GROUP_WINDOW_MS = 10 * 60 * 1000;
const WAR_GROUP_BONUS_PER_ATTACKER = 0.05;
const WAR_GROUP_BONUS_CAP = 0.25;
// Союзники: до 3 игроков из ДРУГИХ кланов на каждую сторону войны.
const WAR_ALLIES_PER_SIDE = 3;
// Масштаб наград войны от суммарного урона стороны: +10% к ресурсам сундука
// за каждые полные WAR_REWARD_DAMAGE_STEP урона, максимум +100% (×2 при 500К+).
// Алмазы/карты не масштабируются (проходят дневной кап при клейме).
const WAR_REWARD_DAMAGE_STEP = 50000;
const HELP_CLICK_SEC = 60 * 5;
const HELP_DAILY_MAX = 20;
const ALLIANCE_CHEST_TTL_MS = 24 * 60 * 60 * 1000;
// 1.6.0: help-заявки живут сутки — без TTL список разрастался мёртвыми записями.
const HELP_REQUEST_TTL_MS = 24 * 60 * 60 * 1000;
// Дневной лимит ударов по рейд-боссу (единый источник — был захардкожен в UI-поле).
const GUILD_BOSS_DAILY_MAX = 5;

// ── Звёзды активности (1.6.0, RAID-style недельный сундук альянса) ──
// 1 звезда/день за бой (PvE/PvP/башня), 1 за удар по боссу или осаду,
// 1 за донат/помощь — максимум 3 в день. Недельная цель — общая на альянс.
const ACTIVITY_STARS_DAILY_MAX = 3;
const ACTIVITY_WEEK_TARGET = 90;
const ACTIVITY_CHEST_REWARDS = {
  gold: 1500 * ECON_SCALE,
  wood: 600 * ECON_SCALE,
  stone: 600 * ECON_SCALE,
  iron: 300 * ECON_SCALE,
  crystals: 5,
  summonCards: 1,
};

/**
 * Три сундука недельной шкалы (1.9.22, пакет alliance-ui-pack-v1).
 *
 * Раньше сундук был ОДИН и только на полной цели: альянс, добравшийся до двух
 * третей шкалы, не получал ничего — плохая мотивация для середняков. Пороги
 * привязаны к той же цели (треть / две трети / полная), поэтому экономика не
 * ломается: сумма трёх сундуков ≈ прежний одиночный ×1.6, а старый набор
 * остался наградой финального порога.
 *
 * Забирает офицер или Магистр — сундук падает в общий список сундуков альянса,
 * откуда его берёт каждый участник сам (та же схема, что была).
 */
const ACTIVITY_CHEST_TIERS = [
  {
    id: 'bronze',
    share: 1 / 3,
    icon: 'weekly-chest-1',
    rewards: { gold: 600 * ECON_SCALE, wood: 300 * ECON_SCALE, stone: 300 * ECON_SCALE },
  },
  {
    id: 'silver',
    share: 2 / 3,
    icon: 'weekly-chest-2',
    rewards: { gold: 1000 * ECON_SCALE, wood: 500 * ECON_SCALE, stone: 500 * ECON_SCALE, iron: 200 * ECON_SCALE, crystals: 3 },
  },
  {
    id: 'gold',
    share: 1,
    icon: 'weekly-chest-3',
    // Финальный порог — ровно прежняя награда недельного сундука.
    rewards: { ...ACTIVITY_CHEST_REWARDS },
  },
];

// ── Награды Войны Альянсов (1.6.0) ──
const WAR_WIN_GLORY = 300;
const WAR_WIN_CHEST = {
  gold: 2000 * ECON_SCALE,
  wood: 800 * ECON_SCALE,
  stone: 800 * ECON_SCALE,
  iron: 400 * ECON_SCALE,
  crystals: 5,
};
const WAR_LOSE_CHEST = {
  gold: 600 * ECON_SCALE,
  wood: 300 * ECON_SCALE,
  stone: 300 * ECON_SCALE,
};

// ── Бонусы уровня альянса (1.6.0): уровень реально усиливает членов ──
// Кривая согласована со старыми формулами: maxMembers заменяет прежний
// levelBonus floor(level/2) (base 20 + совет + кап 50 сохраняются), combatPct
// добавляется к бонусу казарм/техов, incomePct — к пассивному доходу.
// Уровни выше 20 (MAX_ALLIANCE_LEVEL=30) клампятся на 20-ю строку.
const ALLIANCE_LEVEL_BENEFITS = Array.from({ length: 20 }, (_, i) => {
  const level = i + 1;
  return {
    level,
    maxMembers: 20 + (level - 1),
    combatPct: level - 1,
    incomePct: (level - 1) * 2,
  };
});

function levelBenefitsFor(level) {
  const idx = Math.min(Math.max(1, level || 1), ALLIANCE_LEVEL_BENEFITS.length) - 1;
  return ALLIANCE_LEVEL_BENEFITS[idx];
}

/**
 * Опыт альянса за вклад ресурсами (1.9.32). Старая «слава прокачки» убрана:
 * уровень альянса теперь двигают пожертвования в казну и сами улучшения.
 * Алмаз ценнее мягкого ресурса, поэтому у него отдельный курс.
 */
const XP_PER_SOFT_RESOURCE = 1 / 2000; // 2000 золота/дерева/камня/железа = 1 XP
const XP_PER_CRYSTAL = 2;
/** Доля стоимости улучшения, которая возвращается опытом альянса. */
const XP_FROM_UPGRADE_PCT = 0.1;

function allianceXpForLevel(level) {
  return Math.floor(400 * Math.pow(1.32, Math.max(0, level - 1)));
}

function maxMembersForAlliance(alliance) {
  const council = alliance.buildings?.council_hall || 1;
  // 1.6.0: бонус уровня берётся из ALLIANCE_LEVEL_BENEFITS (было floor(level/2)).
  const base = levelBenefitsFor(alliance.level).maxMembers;
  return Math.min(50, base + (council - 1) * 2);
}

/** Алмазы за уровень здания: включаются с `from`, растут линейно. */
function buildingCrystalCost(building, nextLevel) {
  const c = building?.crystalCost;
  if (!c?.perLevel || nextLevel < c.from) return 0;
  return c.perLevel * (nextLevel - c.from + 1);
}

/** Полная стоимость улучшения здания: казна + алмазы (1.9.32). */
function buildingUpgradeCost(buildingId, nextLevel) {
  const b = BUILDINGS[buildingId];
  if (!b) return null;
  const scale = Math.pow(b.costScale, nextLevel - 1);
  const cost = Object.fromEntries(
    Object.entries(b.baseCost).map(([key, val]) => [key, Math.round(val * scale)]),
  );
  const crystals = buildingCrystalCost(b, nextLevel);
  if (crystals) cost.crystals = crystals;
  return cost;
}

/** Полная стоимость узла технологий: ресурсы казны + алмазы у сильных узлов. */
function techUpgradeCost(techId, nextLevel) {
  const t = TECH_TREE.find((x) => x.id === techId);
  if (!t) return null;
  const scale = Math.pow(t.costScale, nextLevel - 1);
  const cost = Object.fromEntries(
    Object.entries(t.resCost || {}).map(([key, val]) => [key, Math.round(val * scale)]),
  );
  const crystals = (t.crystalCost || 0) * nextLevel;
  if (crystals) cost.crystals = crystals;
  return cost;
}

/** Ресурсная часть стоимости теха (без алмазов) — для показа и проверок. */
function techResourceCost(techId, nextLevel) {
  const { crystals, ...res } = techUpgradeCost(techId, nextLevel) || {};
  return res;
}

/**
 * Опыт альянса за вложенное. Мягкие ресурсы дают мало, алмазы — заметно:
 * иначе премиум-вклад ничем не отличался бы от мешка дерева.
 */
function allianceXpForContribution(resources = {}) {
  const soft = ['gold', 'wood', 'stone', 'iron']
    .reduce((sum, key) => sum + Math.max(0, Math.floor(resources[key] || 0)), 0);
  const crystals = Math.max(0, Math.floor(resources.crystals || 0));
  return Math.floor(soft * XP_PER_SOFT_RESOURCE) + crystals * XP_PER_CRYSTAL;
}

module.exports = {
  ALLIANCE_ROLES,
  ROLE_LABELS,
  CREATE_COST_CRYSTALS,
  CREATE_FREE_LORD_LEVEL,
  MAX_OFFICERS,
  VETERAN_DAYS,
  MAX_ALLIANCE_LEVEL,
  SHIELD_SHAPES,
  EMBLEM_SYMBOLS,
  EMBLEM_COLORS,
  JOIN_MODES,
  GUILD_LANGUAGES,
  BUILDINGS,
  TECH_TREE,
  FORTRESS_TEMPLATES,
  FORT_SHIELD_MS,
  THRONE_CAPITALS_REQUIRED,
  SIEGE_ATTEMPTS_MAX,
  SIEGE_ATTEMPT_REGEN_MS,
  DEFENDER_KO_MS,
  CASTLE_HP_PER_POWER,
  DEFENDER_HP_PER_POWER,
  DEFENDER_HP_FLOOR,
  DEFENSE_BONUS_PER_DEFENDER,
  DEFENSE_BONUS_CAP,
  MAX_CASTLES_PER_ALLIANCE,
  DEFENSE_CHANGE_CD_MS,
  WAR_PREP_MS,
  WAR_ACTIVE_MS,
  WAR_MIN_MEMBERS,
  WAR_DECLARE_COST_GOLD,
  WAR_BATTLES_PER_HOUR,
  WAR_BATTLE_WINDOW_MS,
  WAR_GROUP_WINDOW_MS,
  WAR_GROUP_BONUS_PER_ATTACKER,
  WAR_GROUP_BONUS_CAP,
  WAR_ALLIES_PER_SIDE,
  WAR_REWARD_DAMAGE_STEP,
  HELP_CLICK_SEC,
  HELP_DAILY_MAX,
  ALLIANCE_CHEST_TTL_MS,
  HELP_REQUEST_TTL_MS,
  GUILD_BOSS_DAILY_MAX,
  ACTIVITY_STARS_DAILY_MAX,
  ACTIVITY_WEEK_TARGET,
  ACTIVITY_CHEST_REWARDS,
  ACTIVITY_CHEST_TIERS,
  WAR_WIN_GLORY,
  WAR_WIN_CHEST,
  WAR_LOSE_CHEST,
  ALLIANCE_LEVEL_BENEFITS,
  levelBenefitsFor,
  XP_PER_SOFT_RESOURCE,
  XP_PER_CRYSTAL,
  XP_FROM_UPGRADE_PCT,
  allianceXpForLevel,
  maxMembersForAlliance,
  buildingUpgradeCost,
  buildingCrystalCost,
  allianceXpForContribution,
  techUpgradeCost,
  techResourceCost,
};
