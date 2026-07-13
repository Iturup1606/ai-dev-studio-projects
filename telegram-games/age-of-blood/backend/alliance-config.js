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
  { id: 'war_drill', name: 'Боевой Устав', icon: '/images/alliance/ui/tech-war-drill.webp', maxLevel: 5, effect: 'combatPct', perLevel: 2, baseCost: 400, costScale: 1.5, requiresAcademy: 1 },
  { id: 'harvest_rite', name: 'Ритуал Урожая', icon: '/images/alliance/ui/tech-harvest-rite.webp', maxLevel: 5, effect: 'incomePct', perLevel: 3, baseCost: 350, costScale: 1.45, requiresAcademy: 2 },
  { id: 'forge_pact', name: 'Клятва Кузни', icon: '/images/alliance/ui/tech-forge-pact.webp', maxLevel: 5, effect: 'buildDiscountPct', perLevel: 2, baseCost: 380, costScale: 1.48, requiresAcademy: 3 },
  { id: 'glory_banner', name: 'Знамя Славы', icon: '/images/alliance/ui/tech-glory-banner.webp', maxLevel: 5, effect: 'gloryGainPct', perLevel: 5, baseCost: 420, costScale: 1.5, requiresAcademy: 4 },
  { id: 'war_horn', name: 'Рог Войны', icon: '/images/alliance/ui/tech-war-horn.webp', maxLevel: 3, effect: 'warPointsPct', perLevel: 8, baseCost: 600, costScale: 1.6, requiresAcademy: 5 },
];

const FORTRESS_TEMPLATES = [
  { id: 'fort_north_watch', name: 'Северный Дозор', icon: '🏰', bonus: { gold: 120 } },
  { id: 'fort_iron_gate', name: 'Железные Врата', icon: '⛩️', bonus: { iron: 80 } },
  { id: 'fort_ember_keep', name: 'Пепельный Замок', icon: '🔥', bonus: { wood: 100 } },
  { id: 'fort_stone_crown', name: 'Каменная Корона', icon: '🪨', bonus: { stone: 100 } },
  { id: 'fort_mist_harbor', name: 'Туманная Гавань', icon: '🌫️', bonus: { gold: 90, wood: 40 } },
  { id: 'fort_blood_cross', name: 'Крест Крови', icon: '✝️', bonus: { combatPct: 1 } },
  { id: 'fort_ashen_peak', name: 'Пепельный Пик', icon: '⛰️', bonus: { stone: 80, iron: 50 } },
  { id: 'fort_void_spire', name: 'Шпиль Пустоты', icon: '🗼', bonus: { crystals: 3 } },
  { id: 'fort_wolf_den', name: 'Логово Волков', icon: '🐺', bonus: { gold: 100 } },
  { id: 'fort_sun_bastion', name: 'Солнечный Бастион', icon: '☀️', bonus: { incomePct: 2 } },
  { id: 'fort_frost_wall', name: 'Ледяная Стена', icon: '❄️', bonus: { iron: 70 } },
  { id: 'fort_dragon_rest', name: 'Приют Дракона', icon: '🐉', bonus: { combatPct: 2, gold: 60 } },
];

const FORT_ATTACK_DURATION_MS = 24 * 60 * 60 * 1000;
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
  FORT_ATTACK_DURATION_MS,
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
