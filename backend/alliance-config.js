/** Alliance (guild v2) — constants & progression tables */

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

const BUILDINGS = {
  council_hall: {
    id: 'council_hall',
    name: 'Зал Совета',
    icon: '/images/alliance/ui/building-council.webp',
    desc: 'Лимит участников и скорость Очков Славы',
    maxLevel: 10,
    baseCost: { glory: 800, gold: 5000 },
    costScale: 1.45,
  },
  barracks: {
    id: 'barracks',
    name: 'Казармы Альянса',
    icon: '/images/alliance/ui/building-barracks.webp',
    desc: 'Бонус к силе всех членов в боях',
    maxLevel: 10,
    baseCost: { glory: 600, gold: 4000 },
    costScale: 1.4,
  },
  treasury: {
    id: 'treasury',
    name: 'Сокровищница',
    icon: '/images/alliance/ui/building-treasury.webp',
    desc: 'Вместимость общего склада ресурсов',
    maxLevel: 10,
    baseCost: { glory: 500, gold: 6000 },
    costScale: 1.38,
  },
  academy: {
    id: 'academy',
    name: 'Академия',
    icon: '/images/alliance/ui/building-academy.webp',
    desc: 'Открывает технологии альянса',
    maxLevel: 10,
    baseCost: { glory: 700, gold: 4500 },
    costScale: 1.42,
  },
};

const TECH_TREE = [
  { id: 'war_drill', name: 'Боевой Устав', icon: '/images/alliance/ui/tech-war-drill.webp', maxLevel: 5, effect: 'combatPct', perLevel: 2, baseCost: 400, costScale: 1.5, requiresAcademy: 1, desc: 'Сила всех членов альянса в боях', unit: '%' },
  { id: 'harvest_rite', name: 'Ритуал Урожая', icon: '/images/alliance/ui/tech-harvest-rite.webp', maxLevel: 5, effect: 'incomePct', perLevel: 3, baseCost: 350, costScale: 1.45, requiresAcademy: 2, desc: 'Добыча ресурсов всех членов', unit: '%' },
  { id: 'forge_pact', name: 'Клятва Кузни', icon: '/images/alliance/ui/tech-forge-pact.webp', maxLevel: 5, effect: 'buildDiscountPct', perLevel: 2, baseCost: 380, costScale: 1.48, requiresAcademy: 3, desc: 'Скидка на улучшение зданий', unit: '%' },
  { id: 'glory_banner', name: 'Знамя Славы', icon: '/images/alliance/ui/tech-glory-banner.webp', maxLevel: 5, effect: 'gloryGainPct', perLevel: 5, baseCost: 420, costScale: 1.5, requiresAcademy: 4, desc: 'Прирост Очков Славы альянса', unit: '%' },
  { id: 'war_horn', name: 'Рог Войны', icon: '/images/alliance/ui/tech-war-horn.webp', maxLevel: 3, effect: 'warPointsPct', perLevel: 8, baseCost: 600, costScale: 1.6, requiresAcademy: 5, desc: 'Очки в Войне Альянсов', unit: '%' },
];

const FORTRESS_TEMPLATES = [
  {
    id: 'frost_spire', name: 'Ледяной Шпиль', territory: 'Морозный Хребет', biome: 'Лёд и горы',
    icon: '❄️', tier: 'fortified', baseHp: 90000, defenseSlots: 4, damageCapPct: 0.07,
    capital: true, battleTheme: 'siege-frost', position: { x: 31, y: 24 }, bonus: { iron: 70, combatPct: 1 },
  },
  {
    id: 'ash_bastion', name: 'Пепельный Оплот', territory: 'Пепельные Пустоши', biome: 'Лава и пепел',
    icon: '🔥', tier: 'fortified', baseHp: 90000, defenseSlots: 4, damageCapPct: 0.07,
    capital: true, battleTheme: 'siege-ash', position: { x: 72, y: 24 }, bonus: { stone: 90, combatPct: 1 },
  },
  {
    id: 'violet_pagoda', name: 'Фиолетовая Пагода', territory: 'Сумрачная Роща', biome: 'Тёмный лес',
    icon: '🌙', tier: 'fortified', baseHp: 90000, defenseSlots: 4, damageCapPct: 0.07,
    capital: true, battleTheme: 'siege-grove', position: { x: 25, y: 66 }, bonus: { wood: 110, combatPct: 1 },
  },
  {
    id: 'harbor_citadel', name: 'Гаванная Цитадель', territory: 'Корона Прилива', biome: 'Порт и каменный город',
    icon: '⚓', tier: 'fortified', baseHp: 90000, defenseSlots: 4, damageCapPct: 0.07,
    capital: true, battleTheme: 'siege-harbor', position: { x: 73, y: 66 }, bonus: { gold: 120, combatPct: 1 },
  },
  {
    id: 'blood_crossroads', name: 'Кровавый Перекрёсток', territory: 'Золотой Тракт', biome: 'Укреплённый перекрёсток',
    icon: '⚔️', tier: 'outpost', baseHp: 55000, defenseSlots: 3, damageCapPct: 0.09,
    capital: false, battleTheme: 'siege-crossroads', position: { x: 49, y: 73 }, bonus: { gold: 70, wood: 45 },
  },
  {
    id: 'crimson_throne', name: 'Багровый Трон', territory: 'Сердце Континента', biome: 'Готическая цитадель',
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
// Лимит владения: 1 обычный замок + трон (трон считается отдельно).
const MAX_CASTLES_PER_ALLIANCE = 1;
const ALLIANCE_WAR_DURATION_MS = 48 * 60 * 60 * 1000;
const HELP_CLICK_SEC = 60 * 5;
const HELP_DAILY_MAX = 20;
const ALLIANCE_CHEST_TTL_MS = 24 * 60 * 60 * 1000;

const GLORY_SOURCES = {
  pve_win: 12,
  pvp_win: 18,
  tower_floor: 15,
  daily_quest: 8,
  boss_hit: 6,
};

function allianceXpForLevel(level) {
  return Math.floor(400 * Math.pow(1.32, Math.max(0, level - 1)));
}

function maxMembersForAlliance(alliance) {
  const base = 20;
  const council = alliance.buildings?.council_hall || 1;
  const levelBonus = Math.floor((alliance.level || 1) / 2);
  return Math.min(50, base + (council - 1) * 2 + levelBonus);
}

function buildingUpgradeCost(buildingId, nextLevel) {
  const b = BUILDINGS[buildingId];
  if (!b) return null;
  const scale = Math.pow(b.costScale, nextLevel - 1);
  return {
    glory: Math.round(b.baseCost.glory * scale),
    gold: Math.round(b.baseCost.gold * scale),
  };
}

function techUpgradeCost(techId, nextLevel) {
  const t = TECH_TREE.find((x) => x.id === techId);
  if (!t) return null;
  return Math.round(t.baseCost * Math.pow(t.costScale, nextLevel - 1));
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
  ALLIANCE_WAR_DURATION_MS,
  HELP_CLICK_SEC,
  HELP_DAILY_MAX,
  ALLIANCE_CHEST_TTL_MS,
  GLORY_SOURCES,
  allianceXpForLevel,
  maxMembersForAlliance,
  buildingUpgradeCost,
  techUpgradeCost,
};
