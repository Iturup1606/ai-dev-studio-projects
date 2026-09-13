import { uiAsset, buildingAsset } from '../utils/imageAssets';
import { fmt, normalizeAppError } from '../utils/gameFormat';
import { TAB_ICONS } from '../constants/tabIcons';
import { HEROES_CATALOG, normalizeHeroRarity } from '../data/heroesCatalog';
import VISUAL_CATALOG from '../data/visual-catalog.json';

export const CASTLE_ROOMS = [
  { key: 'upgrades', label: 'Улучшения', labelKey: 'ui.room.upgrades', img: TAB_ICONS.upgrades, bg: uiAsset('/images/backgrounds/upgrades-war-room-bg.png') },
  { key: 'display', label: 'Витрина', labelKey: 'ui.room.display', img: TAB_ICONS.display, bg: uiAsset('/images/backgrounds/display-throne-room-bg.png'), unlockCastleLevel: 2 },
  { key: 'institute', label: 'Институт', labelKey: 'ui.room.institute', img: TAB_ICONS.institute, bg: uiAsset('/images/backgrounds/institute-library-bg.png'), unlockCastleLevel: 3 },
  // Строители (2.0.9): слоты стройки были в коде, но открыть третий было негде.
  // Фон общий с «Улучшениями» до появления своего арта.
  { key: 'builders', label: 'Строители', labelKey: 'ui.room.builders', img: TAB_ICONS.upgrades, bg: uiAsset('/images/backgrounds/upgrades-war-room-bg.png') },
  { key: 'altar', label: 'Алтарь', labelKey: 'ui.room.altar', img: TAB_ICONS.altar, bg: uiAsset('/images/backgrounds/altar-summoning-bg.png') },
  { key: 'forge', label: 'Кузница', labelKey: 'ui.room.forge', img: TAB_ICONS.forge, bg: uiAsset('/images/backgrounds/forge-room-bg-v2.png') },
  { key: 'shop', label: 'Магазин', labelKey: 'ui.room.shop', img: TAB_ICONS.shop, navigate: 'shop' },
  { key: 'market', label: 'Рынок', labelKey: 'ui.room.market', img: TAB_ICONS.display, navigate: 'market' },
];
export const RARITY_STYLES = {
  mythic:    { key: 'mythic',    color: '#b8f0ff', glow: 'rgba(180,240,255,0.9)' },
  legendary: { key: 'legendary', color: '#c0392b', glow: 'rgba(192,57,43,0.85)' },
  epic:      { key: 'epic',      color: '#f6cd5f', glow: 'rgba(246,205,95,0.75)' },
  rare:      { key: 'rare',      color: '#b27cff', glow: 'rgba(178,124,255,0.65)' },
  uncommon:  { key: 'uncommon',  color: '#5aa7e0', glow: 'rgba(90,167,224,0.5)' },
  common:    { key: 'common',    color: '#8a939c', glow: 'rgba(138,147,156,0.45)' },
};
export const CATALOG_RARITY_TO_KEY = {
  common: 'common', blue: 'common',
  uncommon: 'uncommon', purple: 'uncommon',
  rare: 'rare',
  epic: 'epic', gold: 'epic',
  legendary: 'legendary',
  mythic: 'mythic', diamond: 'mythic',
};
const RES_ICON_PATHS = {
  gold: uiAsset('/images/ui/res/res-gold.png'),
  wood: uiAsset('/images/ui/res/res-wood.png'),
  stone: uiAsset('/images/ui/res/res-stone.png'),
  food: uiAsset('/images/ui/res/res-food.png'),
  iron: uiAsset('/images/ui/res/res-iron.png'),
  crystals: uiAsset('/images/ui/res/res-crystal.png'),
  summonCards: uiAsset('/images/ui/res/res-summon-card.png'),
  // Золотой алтарь показывает ту же карту, но в золоте — чтобы два алтаря
  // не путались между собой.
  summonCardsGold: uiAsset('/images/ui/res/res-summon-card-gold.png'),
  heroDust: uiAsset('/images/ui/res/res-hero-dust.webp'),
  bloodRubies: uiAsset('/images/ui/res/res-blood-ruby.webp'),
};
for (const [id, entry] of Object.entries(VISUAL_CATALOG.resources || {})) {
  if (entry.iconPath) RES_ICON_PATHS[id] = uiAsset(entry.iconPath);
}
export { RES_ICON_PATHS };

export const UI_ICON_PATHS = {
  resourceBox: uiAsset('/images/ui/misc/icon-resource-box.webp'),
  materialPack: uiAsset('/images/ui/misc/icon-material-pack.webp'),
  xpScroll: uiAsset('/images/ui/misc/icon-xp-scroll.webp'),
  crown: uiAsset('/images/ui/misc/icon-crown.webp'),
  power: uiAsset('/images/ui/misc/icon-power.webp'),
  vip: uiAsset('/images/ui/misc/icon-vip.webp'),
  gears: uiAsset('/images/ui/misc/icon-gears.webp'),
  pickaxe: uiAsset('/images/ui/misc/icon-pickaxe.webp'),
  locked: uiAsset('/images/ui/misc/icon-locked.webp'),
  sword: uiAsset('/images/ui/misc/icon-sword.webp'),
};

export const HOME_LEFT_NAV = [
  { key: 'castle', label: 'Замок', labelKey: 'ui.homeNav.castle', img: TAB_ICONS.castle },
];

export const HOME_FLOAT_ACTIONS = [
  { key: 'mines', img: uiAsset('/images/ui/hub/hub-map.png'), label: 'Территории', labelKey: 'ui.homeNav.mines' },
  { key: 'events', img: uiAsset('/images/ui/hub/hub-events.png'), label: 'События', labelKey: 'ui.homeNav.events' },
  { key: 'mail', img: uiAsset('/images/ui/hub/hub-mail.png'), label: 'Почта', labelKey: 'ui.homeNav.mail' },
];

const CHEST_ICON_PATHS = {
  wood: uiAsset('/images/ui/chest/chest-wood.png'),
  iron: uiAsset('/images/ui/chest/chest-iron.png'),
  gold: uiAsset('/images/ui/chest/chest-gold.png'),
  woodOpen: uiAsset('/images/ui/chest/chest-wood-open.png'),
  ironOpen: uiAsset('/images/ui/chest/chest-iron-open.png'),
  goldOpen: uiAsset('/images/ui/chest/chest-gold-open.png'),
  boss_common_chest: uiAsset('/images/ui/chest/boss_common_chest.webp'),
  boss_rare_chest: uiAsset('/images/ui/chest/boss_rare_chest.webp'),
  boss_epic_chest: uiAsset('/images/ui/chest/boss_epic_chest.webp'),
};
export const RESOURCE_DISPLAY_ORDER = [
  'gold', 'wood', 'stone', 'iron', 'crystals', 'summonCards', 'heroDust', 'bloodRubies', 'food',
];

export const RES_META = {
  gold: { color: '#f6cd5f', emoji: '🪙', label: 'Золото', labelKey: 'resources.gold', icon: RES_ICON_PATHS.gold },
  wood: { color: '#8b5e3c', emoji: '🪵', label: 'Дерево', labelKey: 'resources.wood', icon: RES_ICON_PATHS.wood },
  stone: { color: '#9aa8b8', emoji: '🪨', label: 'Камень', labelKey: 'resources.stone', icon: RES_ICON_PATHS.stone },
  food: { color: '#6fcf97', emoji: '🌾', label: 'Еда (≈дерево)', icon: RES_ICON_PATHS.food },
  iron: { color: '#7a8a9a', emoji: '⛏️', label: 'Руда', labelKey: 'resources.iron', icon: RES_ICON_PATHS.iron },
  crystals: { color: '#b57cff', emoji: '💎', label: 'Кристаллы', labelKey: 'resources.crystals', icon: RES_ICON_PATHS.crystals },
  summonCards: { color: '#e8b94d', emoji: '🃏', label: 'Карта призыва', labelKey: 'resources.summonCards', icon: RES_ICON_PATHS.summonCards },
  heroDust: { color: '#b57cff', emoji: '🧪', label: 'Пыль героев', labelKey: 'resources.heroDust', icon: RES_ICON_PATHS.heroDust },
  bloodRubies: { color: '#c0392b', emoji: '♦️', label: 'Кровавые рубины', labelKey: 'resources.bloodRubies', icon: RES_ICON_PATHS.bloodRubies },
};

export function sortedResourceEntries(reward) {
  if (!reward || typeof reward !== 'object') return [];
  return Object.entries(reward)
    // Only real resource keys — excludes metadata like `awaySeconds` (offline modal)
    // and any zero/negative amounts.
    .filter(([type, amount]) => RES_META[type] && Number(amount) > 0)
    .sort(([a], [b]) => {
      const ia = RESOURCE_DISPLAY_ORDER.indexOf(a);
      const ib = RESOURCE_DISPLAY_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
}

// 1.5.2: награда за удар по гильд-боссу — не личные ресурсы, а вливание в
// альянс ({ treasuryGold, glory, toAlliance }). RES_META таких ключей не знает,
// поэтому ResourceRewardLine молча отдавал пустую строку (регрессия 1.5.0).
// Возвращает { gold, glory } для строки «+X 🪙 в казну · +Y славы» или null.
export function allianceHitReward(reward) {
  if (!reward || !reward.toAlliance) return null;
  const gold = Number(reward.treasuryGold) || 0;
  const glory = Number(reward.glory) || 0;
  if (gold <= 0 && glory <= 0) return null;
  return { gold, glory };
}

export function resourceIconPath(type) {
  return RES_ICON_PATHS[type] || UI_ICON_PATHS[type] || RES_META[type]?.icon || null;
}
// SPECIAL_LABELS и formatEquipSpecial удалены (дедуп WAVE 4): живой вариант —
// formatEquipSpecial + EQUIP_SPECIAL_LABELS в utils/backpackItems.js, эта копия
// нигде не использовалась.

export const EQUIP_META = {
  weapon: { icon: '⚔️', img: uiAsset('/images/ui/misc/icon-sword.webp'), name: 'Оружие', nameKey: 'equip.weapon', stat: 'str' },
  armor: { icon: '🛡️', img: uiAsset('/images/ui/misc/icon-shield.webp'), name: 'Броня', nameKey: 'equip.armor', stat: 'sta' },
  helm: { icon: '⛑️', img: uiAsset('/images/ui/misc/icon-helm.webp'), name: 'Шлем', nameKey: 'equip.helm', stat: 'sta' },
  boots: { icon: '👢', img: uiAsset('/images/ui/misc/icon-boots.webp'), name: 'Сапоги', nameKey: 'equip.boots', stat: 'agi' },
  ring: { icon: '💍', img: uiAsset('/images/ui/misc/icon-ring.webp'), name: 'Кольцо', nameKey: 'equip.ring', stat: 'int' },
  amulet: { icon: '📿', img: uiAsset('/images/ui/misc/icon-amulet.webp'), name: 'Амулет', nameKey: 'equip.amulet', stat: 'acc' },
};
export const RARITY_LABEL = { mythic: 'Мифик', legendary: 'Легенд.', epic: 'Эпик', rare: 'Редкий', uncommon: 'Необычн.', common: 'Обычный', gold: 'Золотой', purple: 'Фиолет.', blue: 'Синий', diamond: 'Мифик' };
export const RARITY_STARS = { mythic: 5, legendary: 5, epic: 4, rare: 3, uncommon: 3, common: 2, gold: 5, purple: 4, blue: 3 };
export const CDX_STAT_MAX = { str: 180, int: 180, sta: 180, agi: 180, acc: 180 };
export const CDX_STAT_CLR = { str: '#e05555', int: '#7b7bff', sta: '#55b855', agi: '#e0b040', acc: '#40c0e0' };
export const CDX_STAT_ICON = { str: '💪', int: '🧠', sta: '❤️', agi: '🦵', acc: '🎯' };
export const CDX_STAT_NAME = { str: 'СИЛ', int: 'ИНТ', sta: 'ВЫН', agi: 'ЛВК', acc: 'ТЧН' };
// 2.0.27: цена алмазного призыва 100 → 300 за попытку (×10 = 9×single = 2700,
// скидка 10%). Зеркало серверной SUMMON_COST (server.js) — держим в синхроне.
export const SUMMON_COST = {
  single: { cards: 1, crystals: 300 },
  multi: { cards: 10, crystals: 2700 },
};
// Цена золотого призыва и pityMax НЕ зеркалятся: сервер отдаёт их готовыми
// (user.goldSummonCost / user.goldSummonPityMax из publicState), а без
// серверных данных UI показывает загрузку, а не угадывает число.
// @deprecated 1.8.2: кнопка покупки карты скрыта (избыточна при цене призыва
// 200К🪙); backend-роут /api/summon/buy-card-gold оставлен для совместимости.
export const GOLD_CARD_COST = 200000;
export const GOLD_CARD_COOLDOWN_MS = 2 * 24 * 60 * 60 * 1000;

export const RES_COST_LABELS = {
  gold: 'золота',
  wood: 'дерева',
  stone: 'камня',
  iron: 'руды',
  crystals: 'кристаллов',
};
// Зеркало backend summon-odds.SUMMON_PITY_MAX. 1.9.40: 30 → 100 («30 слишком
// дёшево»), 1.9.46: 100 → 50 — до сотни невезучий игрок шёл неделями и
// переставал считать её страховкой. Совпадение с сервером проверяет
// backend/tests/summon-pity-mirror.test.js.
export const SUMMON_PITY_MAX = 50;
export const ALTAR_CRYSTAL_PORTRAIT = uiAsset('/images/ui/altar-crystal-three-heroes.webp');
export const ALTAR_GOLD_PORTRAIT = uiAsset('/images/ui/altar-summon-heroes.webp');
export const EQUIP_SLOTS = ['weapon','armor','helm','boots','ring'];
export const MAP_W = 900;  // ширина виртуальной карты
export const MAP_H = 680;  // высота виртуальной карты

// Здания на карте: позиции, размеры, действия
export const CASTLE_BUILDINGS = [
  {
    id: 'castle_main',
    name: 'Замок',
    nameKey: 'building.name.castle_main',
    sub: 'Твоя крепость',
    icon: '🏰',
    img: buildingAsset('castle'),
    x: 330, y: 160, w: 200, h: 180,
    action: null,   // нет отдельного экрана — просто инфо
    glow: 'rgba(246,205,95,0.5)',
    badge: null,
  },
  {
    id: 'altar',
    name: 'Алтарь',
    nameKey: 'building.name.altar',
    sub: 'Призыв героев',
    icon: '⚜️',
    img: buildingAsset('altar'),
    x: 80, y: 140, w: 150, h: 135,
    action: 'altar',
    glow: 'rgba(178,124,255,0.6)',
    badge: '🔮',
  },
  {
    id: 'market',
    name: 'Рынок',
    nameKey: 'building.name.market',
    sub: 'Торговля ресурсами',
    icon: '🏪',
    img: buildingAsset('market'),
    x: 560, y: 130, w: 160, h: 145,
    action: 'shop',
    glow: 'rgba(246,205,95,0.45)',
    badge: '📦',
  },
  {
    id: 'forge',
    name: 'Кузница',
    nameKey: 'building.name.forge',
    sub: 'Крафт снаряжения',
    icon: '⚒️',
    img: buildingAsset('forge'),
    x: 100, y: 360, w: 155, h: 140,
    action: 'forge',
    glow: 'rgba(255,130,50,0.5)',
    badge: '🔥',
  },
  {
    id: 'academy',
    name: 'Академия',
    nameKey: 'building.name.academy',
    sub: 'Ежедневные задания',
    icon: '📜',
    img: buildingAsset('academy'),
    x: 570, y: 330, w: 150, h: 135,
    action: 'events',
    glow: 'rgba(90,167,224,0.5)',
    badge: '📜',
  },
  {
    id: 'barracks',
    name: 'Казарма',
    nameKey: 'building.name.barracks',
    sub: 'Тренировка войск',
    icon: '⚔️',
    img: buildingAsset('barracks'),
    x: 340, y: 380, w: 155, h: 140,
    action: 'battle',
    glow: 'rgba(192,57,43,0.5)',
    badge: '⚔️',
  },
  {
    id: 'beacon',
    name: 'Маяк',
    nameKey: 'building.name.beacon',
    sub: 'Поход героев',
    icon: '🔥',
    img: buildingAsset('beacon'),
    x: 730, y: 220, w: 100, h: 100,
    action: 'beacon',
    glow: 'rgba(255,170,50,0.55)',
    badge: null,
  },
];

// Деревья (декорация по периметру)
export const TREE_POSITIONS = [
  {x:10,y:50},{x:50,y:20},{x:120,y:10},{x:220,y:5},{x:380,y:0},{x:520,y:8},{x:650,y:15},{x:760,y:10},{x:840,y:30},{x:880,y:80},
  {x:870,y:160},{x:860,y:280},{x:855,y:430},{x:840,y:530},{x:800,y:610},{x:700,y:640},{x:570,y:650},{x:420,y:655},{x:280,y:648},{x:150,y:638},
  {x:40,y:610},{x:10,y:520},{x:5,y:400},{x:8,y:280},{x:12,y:170},
  {x:60,y:80},{x:770,y:60},{x:820,y:350},{x:30,y:460},
];
export const CASTLE_UPGRADES = [
  {
    id: 'kazarma', icon: '⚔️', img: uiAsset('/images/ui/upgrades/upgrade-barracks.webp'), name: 'Казарма',
    nameKey: 'ui.upgradeName.kazarma', descKey: 'ui.upgradeDesc.kazarma', bonusKey: 'ui.upgradeBonus.kazarma',
    desc: 'HP и атака героев в бою',
    resource: 'gold',
    color: '#c0392b',
  },
  {
    id: 'kuznitsa', icon: '⚒️', img: uiAsset('/images/ui/upgrades/upgrade-forge.webp'), name: 'Кузница',
    nameKey: 'ui.upgradeName.kuznitsa', descKey: 'ui.upgradeDesc.kuznitsa', bonusKey: 'ui.upgradeBonus.kuznitsa',
    desc: 'Снижает стоимость крафта снаряжения',
    resource: 'wood',
    color: '#e67e22',
  },
  {
    id: 'akademiya', icon: '📜', img: uiAsset('/images/ui/upgrades/upgrade-academy.webp'), name: 'Академия',
    nameKey: 'ui.upgradeName.akademiya', descKey: 'ui.upgradeDesc.akademiya', bonusKey: 'ui.upgradeBonus.akademiya',
    desc: 'Ускоряет получение опыта',
    resource: 'gold',
    color: '#2980b9',
  },
  {
    id: 'sokrovischnitsa', icon: '💰', img: uiAsset('/images/ui/upgrades/upgrade-treasury.webp'), name: 'Сокровищница',
    nameKey: 'ui.upgradeName.sokrovischnitsa', descKey: 'ui.upgradeDesc.sokrovischnitsa', bonusKey: 'ui.upgradeBonus.sokrovischnitsa',
    desc: 'Усиливает добычу золотого прииска',
    resource: 'stone',
    color: '#f39c12',
  },
  {
    id: 'gold_mine', icon: '⛏️', img: uiAsset('/images/ui/upgrades/upgrade-gold-mine.webp'), name: 'Золотой прииск',
    nameKey: 'ui.upgradeName.gold_mine', descKey: 'ui.upgradeDesc.gold_mine', bonusKey: 'ui.upgradeBonus.gold_mine',
    desc: 'Пассивно добывает золото',
    resource: 'wood',
    color: '#e8b94d',
  },
  {
    id: 'sawmill', icon: '🌲', img: uiAsset('/images/ui/upgrades/upgrade-sawmill.webp'), name: 'Лесопилка',
    nameKey: 'ui.upgradeName.sawmill', descKey: 'ui.upgradeDesc.sawmill', bonusKey: 'ui.upgradeBonus.sawmill',
    desc: 'Пассивно производит древесину',
    resource: 'gold',
    color: '#4a9a58',
  },
  {
    id: 'quarry', icon: '🪨', img: uiAsset('/images/ui/upgrades/upgrade-quarry.webp'), name: 'Каменоломня',
    nameKey: 'ui.upgradeName.quarry', descKey: 'ui.upgradeDesc.quarry', bonusKey: 'ui.upgradeBonus.quarry',
    desc: 'Пассивно добывает камень',
    resource: 'wood',
    color: '#929aa4',
  },
  {
    id: 'iron_mine', icon: '⚙️', img: uiAsset('/images/ui/upgrades/upgrade-iron-mine.webp'), name: 'Железный рудник',
    nameKey: 'ui.upgradeName.iron_mine', descKey: 'ui.upgradeDesc.iron_mine', bonusKey: 'ui.upgradeBonus.iron_mine',
    desc: 'Пассивно добывает железную руду',
    resource: 'stone',
    color: '#74879a',
  },
  {
    id: 'laboratoriya', icon: '🧪', img: uiAsset('/images/ui/upgrades/upgrade-laboratory.webp'), name: 'Лаборатория',
    nameKey: 'ui.upgradeName.laboratoriya', descKey: 'ui.upgradeDesc.laboratoriya', bonusKey: 'ui.upgradeBonus.laboratoriya',
    desc: 'Ускоряет прокачку навыков героев',
    resource: 'crystals',
    color: '#8e44ad',
  },
  {
    id: 'arena', icon: '🏟️', img: uiAsset('/images/ui/upgrades/upgrade-arena.webp'), name: 'Арена',
    nameKey: 'ui.upgradeName.arena', descKey: 'ui.upgradeDesc.arena', bonusKey: 'ui.upgradeBonus.arena',
    desc: 'Бонус в PvP боях',
    resource: 'gold',
    color: '#c0392b',
  },
];

/**
 * Параметры строки бонуса здания — из СЕРВЕРНЫХ чисел (user.castleBonuses,
 * backend building-bonuses.js publicCastleBonuses).
 *
 * Раньше каждая запись CASTLE_UPGRADES держала СВОЮ копию формулы
 * (bonus/bonusParams), и копии отстали от игры: шахты считались плоским
 * 1.45^(ур−1) при затухающих полосах на сервере (на 13 уровне панель обещала
 * в 2,6 раза больше правды), кузница и лаборатория — «−4% за уровень до 60%»
 * при серверном buildingDiscount с потолком 25%. Второй реализации формулы
 * быть не должно: без castleBonuses показываем загрузку, а не выдуманное число.
 *
 * Возвращает params для i18n-ключа ui.upgradeBonus.<id> или null, если данных
 * с сервера ещё нет.
 */
export function castleUpgradeBonusParams(castleBonuses, upgradeId) {
  const b = castleBonuses?.[upgradeId];
  if (!b) return null;
  switch (upgradeId) {
    case 'kazarma': return { hp: b.hp, atk: b.dmg };
    case 'akademiya': return { xp: b.xp };
    case 'gold_mine':
    case 'sawmill':
    case 'quarry':
    case 'iron_mine': return { rate: b.rate };
    // Кузница: скидка и бонус к шансу ковки (с 16 уровня) — оба с сервера.
    case 'kuznitsa': return b.pct != null ? { pct: b.pct, chance: b.chance ?? 0 } : null;
    // sokrovischnitsa, laboratoriya, arena — процент готовым числом.
    default: return b.pct != null ? { pct: b.pct } : null;
  }
}

// Слоты витрины: тип → какой стат героя усиливает буст
// Порядок = приоритет открытия по уровню замка (синхронно с backend
// DISPLAY_SLOT_DEFS): ранние слоты утилитарные, поздние (замок 10/13) — ценнее.
export const DISPLAY_SLOTS = [
  { id: 'slot_prod', icon: '⚙️', img: uiAsset('/images/ui/misc/icon-gears.webp'),  name: 'Меткость',       nameKey: 'ui.slot.slot_prod.name', boost: 'acc', desc: 'Меткости всему боевому отряду', descKey: 'ui.slot.slot_prod.desc', color: '#40c0e0' },
  { id: 'slot_int',  icon: '🧠', img: uiAsset('/images/ui/misc/icon-brain.webp'),  name: 'Мудрость магов', nameKey: 'ui.slot.slot_int.name',  boost: 'int', desc: 'Интеллекта всему боевому отряду', descKey: 'ui.slot.slot_int.desc',  color: '#7b7bff' },
  { id: 'slot_agi',  icon: '🦵', img: uiAsset('/images/ui/misc/icon-boots.webp'),  name: 'Скорость',       nameKey: 'ui.slot.slot_agi.name',  boost: 'agi', desc: 'Ловкости всему боевому отряду', descKey: 'ui.slot.slot_agi.desc',  color: '#e0b040' },
  { id: 'slot_sta',  icon: '❤️', img: uiAsset('/images/ui/misc/icon-heart.webp'),  name: 'Железная воля', nameKey: 'ui.slot.slot_sta.name',  boost: 'sta', desc: 'Выносливости всему боевому отряду', descKey: 'ui.slot.slot_sta.desc',  color: '#55b855' },
  { id: 'slot_def',  icon: '🛡️', img: uiAsset('/images/ui/misc/icon-shield.webp'), name: 'Страж',          nameKey: 'ui.slot.slot_def.name',  boost: 'sta', desc: 'Выносливости всему боевому отряду', descKey: 'ui.slot.slot_def.desc',  color: '#9aa3ad' },
  { id: 'slot_str',  icon: '💪', img: uiAsset('/images/ui/misc/icon-muscle.webp'), name: 'Сила воинов',   nameKey: 'ui.slot.slot_str.name',  boost: 'str', desc: 'Силы всему боевому отряду', descKey: 'ui.slot.slot_str.desc',  color: '#e05555' },
];
/**
 * Фильтры героев. group (1.9.44) — ряд, в котором фильтр показывается.
 *
 * Раньше все 17 кнопок стояли одной лентой: редкости, классы и стихии вперемешку,
 * и чтобы дойти до нужной, приходилось листать половину ряда. Теперь три ряда —
 * редкость, класс, стихия — каждый ищется на своём месте.
 */
export const CODEX_FILTERS = [
  { key:'all', label:'Все', labelKey:'codex.filter.all', group:'rarity' },
  { group:'rarity', key:'mythic', label:'💎 Мифик', labelKey:'codex.filter.mythic' },
  { group:'rarity', key:'legendary', label:'🔴 Легенд.', labelKey:'codex.filter.legendary' },
  { group:'rarity', key:'epic', label:'🟡 Эпик', labelKey:'codex.filter.epic' },
  { group:'rarity', key:'rare', label:'🟣 Редкие', labelKey:'codex.filter.rare' },
  { group:'rarity', key:'uncommon', label:'🔵 Необычн.', labelKey:'codex.filter.uncommon' },
  { group:'rarity', key:'common', label:'⚪ Обычн.', labelKey:'codex.filter.common' },
  /**
   * Фильтры по классам (2.1.x — починка).
   *
   * Было семь кнопок из словаря battle-arena: Танк / Боец / AoE / Контроль /
   * Ассасин / Саппорт / Лекарь. Они искали по полю hero.classes, которого нет
   * НИ У ОДНОГО из 54 героев, а запасной путь сравнивал hero.class с
   * английским ключом («танк» ≠ «tank») — каждая кнопка давала пустой список.
   * Проверено на всех семи: ноль героев.
   *
   * Теперь кнопки — ровно те четыре класса, что игрок видит на карточке героя
   * (heroes-config, поле class): атакер, танк, маг, саппорт. Совпадение ищем по
   * боевой роли, а она латинская и стабильная, — «кавалерия», «ассасин» и
   * «лучник» показываются атакерами, как и в самой карточке.
   */
  { group:'class', key:'class:tank', label:'🛡 Танк' },
  { group:'class', key:'class:attacker', label:'⚔️ Атакер' },
  { group:'class', key:'class:mage', label:'💥 Маг' },
  { group:'class', key:'class:support', label:'✨ Саппорт' },
];

/**
 * Боевая роль → класс, КОТОРЫЙ ВИДИТ ИГРОК.
 *
 * Внутри движка ролей шесть (tank/cavalry/assassin/archer/mage/support), на
 * карточке классов четыре. Одно место на всю игру: по нему работают и фильтры
 * кодекса, и строка про роль в отряде в пассивке.
 */
export const VISIBLE_CLASS_BY_ROLE = {
  tank: 'tank',
  mage: 'mage',
  support: 'support',
  attacker: 'attacker',
  cavalry: 'attacker',
  assassin: 'attacker',
  archer: 'attacker',
};
export function visibleHeroClass(hero) {
  const role = String(hero?.combatRole || hero?.role || '').toLowerCase();
  return VISIBLE_CLASS_BY_ROLE[role] || null;
}

/** Метки классов (для тега на карточке героя). */
export const ROLE_LABEL = {
  tank: 'Танк', attacker: 'Атакер', mage: 'Маг', support: 'Саппорт',
  // Старые ключи battle-arena оставлены: на них ссылаются снимки каталога и
  // чужие данные, а пустая подпись на карточке хуже устаревшей.
  dps: 'Атакер', aoe: 'Маг', control: 'Маг', assassin: 'Атакер', healer: 'Саппорт',
};

/**
 * Командир отряда — зеркало backend/commander.js: командиром может быть только
 * атакующая роль (маг/кавалерия/ассасин/лучник), и это ближайший к первому слоту
 * такой герой. Танки и саппорты командовать не могут. Держим синхронно с сервером.
 */
export const COMMANDER_ROLES = new Set(['mage', 'cavalry', 'assassin', 'archer']);
export function heroCanCommand(role) {
  return COMMANDER_ROLES.has(String(role || '').toLowerCase());
}
/**
 * Место командира — средний слот (зеркало backend/commander.js COMMANDER_SLOT).
 * Командир — только маг или атакер НА ЭТОМ МЕСТЕ; танк или саппорт там
 * усиливает себя и командира, а командира в отряде тогда нет. Раньше здесь
 * брался первый маг/атакер в любом слоте, и корона стояла не у того героя.
 */
export const COMMANDER_SLOT = 1;
export function commanderUidOfSquad(slots, roleByUid) {
  const uid = (slots || [])[COMMANDER_SLOT];
  return uid && heroCanCommand(roleByUid(uid)) ? uid : null;
}
/**
 * Место «ОПОРА» — третий слот (зеркало backend/commander.js SUPPORT_SLOT).
 * Бонус «себе и командиру» даёт только танк или саппорт на этом месте; атакер
 * здесь его не даёт, а танк на другом месте — тоже.
 */
export const SUPPORT_SLOT = 2;
export function pillarUidOfSquad(slots, roleByUid) {
  const uid = (slots || [])[SUPPORT_SLOT];
  return uid && !heroCanCommand(roleByUid(uid)) ? uid : null;
}

/** Порядок рядов фильтров и их подписи. */
export const CODEX_FILTER_GROUPS = [
  { group: 'rarity', labelKey: 'codex.filterGroup.rarity' },
  { group: 'class', labelKey: 'codex.filterGroup.class' },
];

export function heroMatchesCodexFilter(hero, filter) {
  if (!hero || !filter || filter === 'all') return true;
  if (filter.startsWith('class:')) {
    const want = filter.slice(6);
    if (Array.isArray(hero.classes) && hero.classes.length) return hero.classes.includes(want);
    // Ищем по боевой роли: она латинская и стабильная. Сравнение с hero.class
    // не работало вовсе — там русское слово («танк» ≠ «tank»).
    return visibleHeroClass(hero) === want;
  }
  return normalizeHeroRarity(hero.rarity) === filter;
}
export const STAT_MAX = { str: 130, int: 130, sta: 120, agi: 120, acc: 120 };
export const STAT_COLOR = { str: '#e05555', int: '#7b7bff', sta: '#55b855', agi: '#e0b040', acc: '#40c0e0' };
export const CHEST_TAB_TYPES = [
  { id: 'wood', icon: '🪵', img: CHEST_ICON_PATHS.wood, imgOpen: CHEST_ICON_PATHS.woodOpen, desc: 'За победы на этажах и волны монстров' },
  { id: 'iron', icon: '⚙️', img: CHEST_ICON_PATHS.iron, imgOpen: CHEST_ICON_PATHS.ironOpen, desc: 'За первое прохождение каждого 5-го этажа' },
  { id: 'gold', icon: '👑', img: CHEST_ICON_PATHS.gold, imgOpen: CHEST_ICON_PATHS.goldOpen, desc: 'За победу над боссом (каждый 10-й этаж)' },
];

export const CHEST_REWARD_META = [
  { key: 'gold', icon: '🪙', label: 'Золото', img: RES_ICON_PATHS.gold },
  { key: 'wood', icon: '🪵', label: 'Дерево', img: RES_ICON_PATHS.wood },
  { key: 'stone', icon: '🪨', label: 'Камень', img: RES_ICON_PATHS.stone },
  { key: 'iron', icon: '⚙️', label: 'Железо', img: RES_ICON_PATHS.iron },
  { key: 'crystals', icon: '💎', label: 'Алмазы', img: RES_ICON_PATHS.crystals },
  { key: 'heroDust', icon: '🧪', label: 'Пыль героев', img: RES_ICON_PATHS.heroDust },
  { key: 'summonCards', icon: '🎴', label: 'Карты призыва', img: RES_ICON_PATHS.summonCards },
];

export const PVE_FLOOR_VISIBLE = 24;
export const BOSS_FLOOR_IMAGES = {
  10: '/images/monsters/boss-floor-10.webp',
  20: '/images/monsters/boss-floor-20.webp',
  30: '/images/monsters/boss-floor-30.webp',
};
export { WORLDS, HOME_BACKGROUNDS } from '../constants/worlds';

// Позиции ступенек на пути (снизу вверх, зигзагом, как в референсе)
export const PATH_POSITIONS = [
  { left: '50%', bottom: '8%' },
  { left: '28%', bottom: '17%' },
  { left: '68%', bottom: '26%' },
  { left: '38%', bottom: '35%' },
  { left: '62%', bottom: '43%' },
  { left: '30%', bottom: '51%' },
  { left: '58%', bottom: '59%' },
  { left: '34%', bottom: '67%' },
  { left: '64%', bottom: '74%' },
  { left: '50%', bottom: '83%' },
];
export const TOWER_VISIBLE_RANGE = 15; // сколько этажей показываем за раз в ленте
// fmt переехал в utils/gameFormat (локально-зависимые суффиксы К/М ↔ K/M) — реэкспорт для обратной совместимости.
export { fmt };


/** WebP-first CSS background-image value with PNG fallback (for inline styles). */
export function layeredSceneBgImage(url) {
  if (!url || typeof url !== 'string') return undefined;
  if (!url.endsWith('.png')) return `url('${url}')`;
  const webp = url.replace(/\.png$/, '.webp');
  return `url('${webp}'), url('${url}')`;
}

/** Inline style object for full-bleed scene backgrounds (castle rooms, etc.). */
export function layeredSceneBgStyle(url) {
  const backgroundImage = layeredSceneBgImage(url);
  if (!backgroundImage) return undefined;
  return {
    backgroundColor: '#120c08',
    backgroundImage: `linear-gradient(180deg, rgba(24, 14, 6, 0.32) 0%, rgba(12, 8, 4, 0.45) 100%), ${backgroundImage}`,
    backgroundSize: 'cover',
    backgroundPosition: 'center',
    backgroundRepeat: 'no-repeat',
  };
}

// normalizeAppError переехал в utils/gameFormat (канон, дедуп WAVE 4): там
// объединены строковая locale-версия и эта i18n-версия (e, t). Реэкспорт для
// обратной совместимости — новый код импортирует из utils/gameFormat.
export { normalizeAppError };

// ECON_SCALE=10 — держим в синхроне с backend/economy.js (мягкие валюты ×10).
export const ECON_SCALE = 10;

/**
 * Цена ускорения стройки — ЗЕРКАЛО backend economy.speedupCost (1.9.40),
 * ЕДИНСТВЕННАЯ клиентская копия (2.0.28: вынесена сюда из CastleTab).
 *
 * Копия на клиенте неизбежна: цена пересчитывается каждую секунду по остатку
 * таймера, запросом её не покрыть. Но копия должна быть ОДНА — раньше свои
 * формулы жили в CastleTab (уже исправленная) и IsoTownMap (линейная
 * ~6💎/мин из 1.5.8 и вторая inline-копия), и они расходились с сервером в
 * разы. Совпадение с сервером стережёт backend/tests/speedup-cost-mirror.test.js.
 */
export function speedupCostFor(secondsRemaining) {
  // 2.0.9: кривая насыщается к мягкому потолку — самое долгое улучшение в игре
  // стоит 4 999💎 вместо прежних 15 583. Константа обязана совпадать с
  // SPEEDUP_SOFT_CAP в backend/economy.js (паритет стережёт тест).
  const SOFT_CAP = 6100;
  const hours = Math.max(0, Number(secondsRemaining) || 0) / 3600;
  const raw = 120 * Math.pow(hours, 0.75);
  return Math.max(10, Math.round(SOFT_CAP * (1 - Math.exp(-raw / SOFT_CAP))));
}

// Цен улучшений здесь НЕТ и быть не должно: castleUpgradeCostDisplay и
// buildingUpgradeCostDisplay удалены (2.0.28). Их копии отстали от сервера:
// замок считался «100К × 2.5^(ур−1) золотом», а сервер берёт камень+руду по
// buildings-progression; лаборатория — «250 × 1.6^L» при серверных 1.22;
// добывающие здания — по кривой 1.75, удалённой на бэке ещё в 1.4.2.
// Готовые цены приходят с сервера: user.buildingUpgrades (publicBuildingUpgrades)
// и user.townBuildings[].nextCost (buildings-progression); без них — загрузка.

export const SPENDABLE_RESOURCE_LABELS = {
  gold: 'золота', wood: 'дерева', stone: 'камня', crystals: 'кристаллов', iron: 'руды',
};
export function findMissingSpendableResource(resources, cost) {
  for (const [k, need] of Object.entries(cost || {})) {
    const have = resources?.[k] || 0;
    if (have < need) return { key: k, need, have };
  }
  return null;
}
export function insufficientResourcesMessage(resources, cost, t) {
  const miss = findMissingSpendableResource(resources, cost);
  if (!miss) return t ? t('forge.insufficientGeneric') : 'Недостаточно ресурсов';
  const label = (t && SPENDABLE_RESOURCE_LABELS[miss.key]) ? t(`resCost.${miss.key}`) : (SPENDABLE_RESOURCE_LABELS[miss.key] || miss.key);
  if (t) return t('forge.insufficient', { label, need: miss.need, have: Math.floor(miss.have) });
  return `Недостаточно ${label} (нужно ${miss.need}, есть ${Math.floor(miss.have)})`;
}

// Пороговый гейт зданий по замку (синхронно с backend): 1–5 свободно, 6–10 нужен
// замок 5, 11+ нужен замок 10 (после чего без ограничений).
export function requiredCastleLevelForBuilding(buildingLevel) {
  const target = (buildingLevel || 1) + 1;
  if (target <= 5) return 1;
  if (target <= 10) return 5;
  return 10;
}
// Расписание слотов витрины: 2 с замка 1, 3-й с 4, 4-й с 7, 5-й с 10, 6-й с 13.
export function requiredCastleLevelForDisplaySlot(slotIndex) {
  if (slotIndex <= 1) return 1;
  if (slotIndex === 2) return 4;
  if (slotIndex === 3) return 7;
  if (slotIndex === 4) return 10;
  return 13;
}

export function rarityOf(hero) {
  const catalogHero = HEROES_CATALOG.find(c => c.templateId === hero.templateId);
  const key = catalogHero
    ? (CATALOG_RARITY_TO_KEY[catalogHero.rarity] || 'common')
    : (hero.maxStars > 5 ? 'epic' : 'common');
  return RARITY_STYLES[key];
}
export function fmtIncPerSec(n) {
  const v = Number(n) || 0;
  if (v >= 1000000) return `+${(v / 1000000).toFixed(1)}M`;
  if (v >= 1000) return `+${(v / 1000).toFixed(1)}k`;
  if (v >= 100) return `+${Math.round(v)}`;
  if (v <= 0) return '';
  return `+${v.toFixed(1)}`;
}

/** Доход в час (из значения /сек) — округлённо, для верхней панели ресурсов. */
export function fmtIncPerHour(n) {
  const v = (Number(n) || 0) * 3600;
  if (v <= 0) return '';
  if (v >= 1000000) return `+${(v / 1000000).toFixed(1)}M`;
  if (v >= 1000) return `+${(v / 1000).toFixed(1)}K`;
  return `+${Math.round(v)}`;
}

export function buildResourceRows(resources, income = {}, variant = 'panel') {
  const res = resources || {};
  const inc = income || {};
  const iron = Math.floor(res.iron || 0);
  const crystals = res.crystals || 0;
  const rows = [
    { id: 'gold', icon: RES_ICON_PATHS.gold, ...RES_META.gold, value: res.gold, inc: inc.gold, max: res.goldCap || 0 },
    { id: 'wood', icon: RES_ICON_PATHS.wood, ...RES_META.wood, value: res.wood, inc: inc.wood },
    { id: 'stone', icon: RES_ICON_PATHS.stone, ...RES_META.stone, value: res.stone, inc: inc.stone },
    { id: 'iron', icon: RES_ICON_PATHS.iron, ...RES_META.iron, value: iron, inc: inc.iron || 0 },
    { id: 'crystals', icon: RES_ICON_PATHS.crystals, ...RES_META.crystals, value: crystals, inc: inc.crystals || 0 },
  ];
  return rows;
}

export function resolveEquipmentFromUser(user, catalog) {
  const byId = Object.fromEntries((catalog || []).map(r => [r.id, r]));
  const rolls = user?.equipmentRolls || {};
  const formatBonus = (bonus) => {
    if (!bonus) return '';
    return ['hp', 'atk', 'def', 'spd', 'crit', 'int']
      .filter((k) => Number(bonus[k]) > 0)
      .map((k) => `+${bonus[k]}${k === 'crit' ? '%' : ''} ${k.toUpperCase()}`)
      .join(' · ');
  };
  const equipped = {};
  Object.entries(user?.equipped || {}).forEach(([slot, id]) => {
    if (!byId[id]) return;
    const rolled = rolls[id]?.bonus;
    equipped[slot] = rolled
      ? { ...byId[id], bonus: rolled, bonusText: formatBonus(rolled), rolled: true }
      : byId[id];
  });
  // 1.9.71: ключ инвентаря — itemUid экземпляра; рецепт берём из ролла, а сам
  // uid оставляем в itemUid, иначе два одинаковых меча склеятся в один.
  const inventory = (user?.equipmentInventory || []).map((itemUid) => {
    const roll = rolls[itemUid];
    const base = byId[roll?.recipeId || itemUid];
    if (!base) return null;
    const rolled = roll?.bonus;
    return rolled
      ? {
        ...base, itemUid, bonus: rolled, bonusText: formatBonus(rolled), rolled: true,
      }
      : { ...base, itemUid };
  }).filter(Boolean);
  return { equipped, inventory };
}

export function calcEquipBonus(equippedMap) {
  const total = { hp: 0, atk: 0, def: 0, spd: 0, crit: 0, int: 0 };
  Object.values(equippedMap || {}).forEach(item => {
    if (!item?.bonus) return;
    Object.entries(item.bonus).forEach(([k, v]) => {
      if (total[k] !== undefined) total[k] += Number(v) || 0;
      // legacy str/sta/agi/acc → combat
      if (k === 'str') total.atk += Number(v) || 0;
      if (k === 'sta') { total.hp += (Number(v) || 0) * 35; total.def += Math.round((Number(v) || 0) * 0.35); }
      if (k === 'agi') total.spd += Number(v) || 0;
      if (k === 'acc') { total.crit += Math.round((Number(v) || 0) * 0.2); total.def += Math.round((Number(v) || 0) * 0.25); }
    });
  });
  return total;
}

export function calcEquipSpecials(equippedMap) {
  const out = { critDamage: 0, attackSpeed: 0, finalDamage: 0, damageAbsorb: 0 };
  Object.values(equippedMap || {}).forEach(item => {
    if (!item?.special?.type || out[item.special.type] === undefined) return;
    out[item.special.type] += item.special.value || 0;
  });
  return out;
}

// ── Профиль ──────────────────────────────────────────────────
export function bossImageForFloor(floor) {
  const key = floor <= 30 ? floor : (((Math.floor(floor / 10) - 1) % 3) + 1) * 10;
  return BOSS_FLOOR_IMAGES[key] || BOSS_FLOOR_IMAGES[10];
}

// Превью этажа — герои пула подземелья battle-arena (2.1.x: рядовых монстров
// в игре не осталось). Order is floor-visible: floor N shows pool[(N-1) % length].
const FLOOR_MONSTER_POOL = [
  'ba_inferno', 'ba_arachnid', 'ba_timewarden', 'ba_shadowpaw',
  'ba_duskblade', 'ba_celestial', 'ba_magma', 'ba_lich',
];

export function floorPreviewImage(floor) {
  if (floor % 10 === 0) return bossImageForFloor(floor);
  const n = FLOOR_MONSTER_POOL.length;
  const id = FLOOR_MONSTER_POOL[((floor - 1) % n + n) % n];
  return `/images/battle-arena/heroes/${id}/portrait.webp`;
}

export function isLockedFloor(floor, maxUnlocked) {
  return floor > maxUnlocked;
}

export function squadFromBattleTeam(battleTeam) {
  const squad = [...(Array.isArray(battleTeam) ? battleTeam : [])].filter(Boolean).slice(0, 3);
  while (squad.length < 3) squad.push(null);
  return squad;
}

export function battleTeamFromSquad(activeSquad) {
  return (Array.isArray(activeSquad) ? activeSquad : []).filter(Boolean).slice(0, 3);
}

export function ownedHeroForCodex(owned) {
  if (!owned) return owned;
  const catalog = HEROES_CATALOG.find((c) => c.templateId === owned.templateId);
  if (!catalog) return owned;
  return {
    ...catalog,
    level: owned.level,
    stars: owned.stars,
    maxStars: owned.maxStars,
    uid: owned.uid,
    stats: owned.stats,
    maxHp: owned.maxHp,
    combatProfile: owned.combatProfile || catalog.combatProfile,
  };
}

export { CODEX_FILTERS as HERO_CODEX_FILTERS };
