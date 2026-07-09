import React, { useState, useEffect, useCallback, useMemo, useRef, lazy, Suspense } from 'react';
import { createPortal } from 'react-dom';
import { getUserId, setCanonicalUserId, getGuestSecret, setGuestSecret, getTelegramProfile, getReferralFromStartParam, getTelegramInitData, openTelegramGroupInviteLink, TELEGRAM_FRIENDS_INVITE_LINK } from './platform';
import { useI18n, LOCALES } from './i18n';
import { api, setSessionToken, setApiInitHandler } from './utils/api.js';
import { computeProgressGoals } from './utils/progressGoals';
import {
  formatHeroHp,
  heroMaxHpDisplay,
  resolveCombatProfile,
  formatCombatStat,
  COMBAT_STAT_ORDER,
  COMBAT_STAT_META,
} from './utils/heroDisplay';
import { skillStatChips, formatSkillStatsLine } from './utils/skillStats';
import {
  EXPERTISE_MAX_PER_STAT,
  EXPERTISE_BONUS_PCT,
  EXPERTISE_STAT_ORDER,
  expertiseCostFor,
  expertiseStatMeta,
  formatExpertiseCost,
  expertiseResetCrystalCost,
} from './utils/expertiseConfig';
import { isMobileClient, userPollIntervalMs } from './utils/clientDevice';
import { sceneBackgroundStyle } from './constants/sceneBackgrounds';
import { resolveBackpackItemDisplay, legacyBackpackFromItems, filterBackpackGearGrid, CHEST_META, CRAFT_MATERIALS, MATERIAL_RARITY_META, MATERIAL_CRAFT_RECIPES, BOSS_CHEST_IDS } from './utils/backpackItems';
import { SHOP_PACKAGES } from './data/shopPackages';
import { assetUrl, toWebp, uiAsset } from './utils/imageAssets';
import { TAB_ICONS } from './constants/tabIcons';

const LEGACY_SQUAD_KEY = 'eradon_squad';
function squadStorageKey(userId) {
  return userId ? `aob_squad_${userId}` : LEGACY_SQUAD_KEY;
}
function loadSquadFromStorage(userId) {
  try {
    const key = squadStorageKey(userId);
    let saved = localStorage.getItem(key);
    if (!saved && userId) {
      const legacy = localStorage.getItem(LEGACY_SQUAD_KEY);
      if (legacy) {
        localStorage.setItem(key, legacy);
        saved = legacy;
      }
    }
    const parsed = JSON.parse(saved);
    if (Array.isArray(parsed) && parsed.length === 3) return parsed;
  } catch { /* ignore */ }
  return [null, null, null];
}
function saveSquadToStorage(userId, squad) {
  try {
    localStorage.setItem(squadStorageKey(userId), JSON.stringify(squad));
  } catch { /* ignore */ }
}

import EQUIPMENT_CATALOG_LOCAL from './data/equipment.json';
import {
  HEROES_CATALOG, HERO_LOCAL, heroThumbSrc, heroCodexPortraitSrc, heroCardThumbSrc, heroMissingAssetWarning, heroCodexPortraitStyle, heroCodexFrameClass,
  catalogCodexFrameClass, normalizeHeroRarity, rarityFrameClass, CLASS_SYNERGY, resolveLordAvatar, resolveLordAvatarTemplateId, DEFAULT_LORD_AVATAR_TEMPLATE_ID,
} from './data/heroesCatalog';
import NavIcon from './components/NavIcon';
import HubProfileCard from './components/HubProfileCard';
import SkillIcon from './components/SkillIcon';
import EquipSprite from './components/EquipSprite';
const BattleScene = lazy(() => import('./components/BattleScene'));
import DisabledCtaHint, {
  pveFightDisabledReason,
  wavesDisabledReason,
  pvpFightDisabledReason,
  towerFightDisabledReason,
  altarSummonDisabledReason,
} from './components/DisabledCtaHint';
import PvpSeasonPanel from './components/PvpSeasonPanel';
import WalletConnectChip from './components/WalletConnectChip';
const LazyWeb3TokenPanel = lazy(() => import('./components/Web3TokenPanel'));
const LazyHomeHubAtmosphere = lazy(() => import('./components/HomeHubAtmosphere'));
const LazyOnboardingGuide = lazy(() => import('./components/OnboardingGuide'));
const LazyWalletTab = lazy(() => import('./tabs/WalletTab'));
const LazyExpertiseTab = lazy(() => import('./tabs/ExpertiseTab'));
import ProgressGoalsPanel from './components/ProgressGoalsPanel';
import TorchFlames from './components/TorchFlames';
import { HelpButton, InfoTip, useInfo } from './components/InfoTooltip';
import GameButton, { useBodyScrollLock } from './components/GameButton';
import BattleTeamPowerPanel from './components/BattleTeamPowerPanel';
import LazyImg from './components/LazyImg';
import { ONBOARDING_STORAGE_KEY } from './constants/onboarding';

const LazyShopTab = lazy(() => import('./tabs/ShopTab'));
const LazyRatingTab = lazy(() => import('./tabs/RatingTab'));
const LazyEventsTab = lazy(() => import('./tabs/EventsTab'));

function TabLoadingFallback() {
  return <div className="tab-content"><p className="empty-text">Загрузка…</p></div>;
}

// ============================================================
//  AGE OF BLOOD — monolithic App (merged from split modules)
// ============================================================

const IS_DEV = import.meta.env.DEV || (typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('dev'));

// ── app/constants.js ──
const TELEGRAM_BOT_USERNAME = 'your_bot_username';

const CASTLE_ROOMS = [
  { key: 'upgrades', label: 'Улучшения', img: TAB_ICONS.upgrades, bg: uiAsset('/images/backgrounds/upgrades-war-room-bg.png') },
  { key: 'display', label: 'Витрина', img: TAB_ICONS.display, bg: uiAsset('/images/backgrounds/display-throne-room-bg.png') },
  { key: 'institute', label: 'Институт', img: TAB_ICONS.institute, bg: uiAsset('/images/backgrounds/institute-library-bg.png') },
  { key: 'altar', label: 'Алтарь', img: TAB_ICONS.altar, bg: uiAsset('/images/backgrounds/altar-summoning-bg.png') },
  { key: 'forge', label: 'Кузница', img: TAB_ICONS.forge, bg: uiAsset('/images/backgrounds/forge-room-bg-v2.png') },
  { key: 'shop', label: 'Магазин', img: TAB_ICONS.shop, navigate: 'shop' },
];

const SCENE_META = {
  home:    { variant: 'dust',  count: 12 },
  castle:  { variant: 'dust',  count: 14 },
  altar:   { variant: 'mote',  count: 18 },
  heroes:  { variant: 'dust',  count: 0 },
  battle:  { variant: 'ember', count: 16 },
  profile: { variant: 'mote',  count: 12 },
  wallet:  { variant: 'mote',  count: 12 },
  expertise: { variant: 'mote', count: 12 },
  rating:  { variant: 'mote',  count: 14 },
  events:  { variant: 'dust',  count: 4 },
  shop:    { variant: 'mote',  count: 12 },
  equipment: { variant: 'ember', count: 14 },
  forge:   { variant: 'ember', count: 14 },
  upgrades: { variant: 'dust', count: 12 },
  display: { variant: 'mote',  count: 12 },
  institute: { variant: 'mote', count: 14 },
  'battle-lobby': { variant: 'ember', count: 12 },
  map:     { variant: 'dust',  count: 12 },
  tower:   { variant: 'mote',  count: 14 },
  mines:   { variant: 'dust',  count: 12 },
  guild:   { variant: 'mote',  count: 14 },
  backpack: { variant: 'ember', count: 10 },
  chest:   { variant: 'mote',  count: 12 },
};
const RARITY_STYLES = {
  mythic:    { key: 'mythic',    color: '#b8f0ff', glow: 'rgba(180,240,255,0.9)' },
  legendary: { key: 'legendary', color: '#c0392b', glow: 'rgba(192,57,43,0.85)' },
  epic:      { key: 'epic',      color: '#f6cd5f', glow: 'rgba(246,205,95,0.75)' },
  rare:      { key: 'rare',      color: '#b27cff', glow: 'rgba(178,124,255,0.65)' },
  uncommon:  { key: 'uncommon',  color: '#5aa7e0', glow: 'rgba(90,167,224,0.5)' },
  common:    { key: 'common',    color: '#8a939c', glow: 'rgba(138,147,156,0.45)' },
};
const CATALOG_RARITY_TO_KEY = {
  common: 'common', blue: 'common',
  uncommon: 'uncommon', purple: 'uncommon',
  rare: 'rare',
  epic: 'epic', gold: 'epic',
  legendary: 'legendary',
  mythic: 'mythic', diamond: 'mythic',
};
// Фоны экрана Rewards — положи картинки в public/images/rewards-bg/
const REWARDS_BACKGROUNDS = [
  '/images/rewards-bg/hall.jpg',
  '/images/rewards-bg/throne.jpg',
];
const RES_ICON_PATHS = {
  gold: uiAsset('/images/ui/res/res-gold.png'),
  wood: uiAsset('/images/ui/res/res-wood.png'),
  stone: uiAsset('/images/ui/res/res-stone.png'),
  food: uiAsset('/images/ui/res/res-food.png'),
  iron: uiAsset('/images/ui/res/res-iron.png'),
  crystals: uiAsset('/images/ui/res/res-crystal.png'),
  summonCards: uiAsset('/images/ui/res/res-summon-card.png'),
};

const CHEST_ICON_PATHS = {
  wood: uiAsset('/images/ui/chest/chest-wood.png'),
  iron: uiAsset('/images/ui/chest/chest-iron.png'),
  gold: uiAsset('/images/ui/chest/chest-gold.png'),
  woodOpen: uiAsset('/images/ui/chest/chest-wood-open.png'),
  ironOpen: uiAsset('/images/ui/chest/chest-iron-open.png'),
  goldOpen: uiAsset('/images/ui/chest/chest-gold-open.png'),
};

const LORD_EMBLEM = TAB_ICONS.castle;

const RES_META = {
  gold: { color: '#f6cd5f', emoji: '🪙', label: 'Золото' },
  wood: { color: '#8b5e3c', emoji: '🪵', label: 'Дерево' },
  stone: { color: '#9aa8b8', emoji: '🪨', label: 'Камень' },
  food: { color: '#6fcf97', emoji: '🌾', label: 'Еда (≈дерево)' },
  iron: { color: '#7a8a9a', emoji: '⛏️', label: 'Руда' },
  crystals: { color: '#b57cff', emoji: '💎', label: 'Кристаллы' },
  summonCards: { color: '#e8b94d', emoji: '🃏', label: 'Карта призыва' },
};

const SUMMON_COST = {
  single: { cards: 1, crystals: 100 },
  multi: { cards: 10, crystals: 900 },
};

const RES_COST_LABELS = {
  gold: 'золота',
  wood: 'дерева',
  stone: 'камня',
  iron: 'руды',
  crystals: 'кристаллов',
};
const SUMMON_PITY_MAX = 30;
const ALTAR_PORTRAIT = uiAsset('/images/ui/altar-summon-heroes.jpg');
const EQUIP_SLOTS = ['weapon','armor','helm','boots','ring'];
const EQUIP_META  = {
  weapon:  { icon:'⚔️',  name:'Оружие',    stat:'str' },
  armor:   { icon:'🛡️',  name:'Броня',     stat:'sta' },
  helm:    { icon:'⛑️',  name:'Шлем',      stat:'sta' },
  boots:   { icon:'👢',  name:'Сапоги',    stat:'agi' },
  ring:    { icon:'💍',  name:'Кольцо',    stat:'int' },
  amulet:  { icon:'📿',  name:'Амулет',    stat:'acc' },
};
const RARITY_CRAFT = {
  common:    { label:'Обычное',    color:'#9aa3ad' },
  rare:      { label:'Редкое',     color:'#5aa7e0' },
  epic:      { label:'Эпическое',  color:'#f6cd5f' },
  legendary: { label:'Легендарное',color:'#c0392b' },
};

const SPECIAL_LABELS = {
  critDamage: 'Крит. урон',
  attackSpeed: 'Скорость атаки',
  finalDamage: 'Финальный урон',
  damageAbsorb: 'Поглощение урона',
};

const HOME_BACKGROUNDS = {
  forest: { src: '/images/battle-bg/blood-arena.webp', icon: '🩸', label: 'Арена' },
  desert: { src: '/images/battle-bg/blood-arena.webp', icon: '🩸', label: 'Арена' },
  winter: { src: '/images/battle-bg/blood-arena.webp', icon: '🩸', label: 'Арена' },
};

const HOME_LEFT_NAV = [
  { key: 'castle', label: 'Замок', img: TAB_ICONS.castle },
  { key: 'battle', label: 'Арена', img: TAB_ICONS.battle },
];

const HOME_FLOAT_ACTIONS = [
  { key: 'mines', img: uiAsset('/images/ui/hub/hub-map.png'), label: 'Территории' },
  { key: 'events', img: uiAsset('/images/ui/hub/hub-events.png'), label: 'События' },
  { key: 'mail', img: uiAsset('/images/ui/hub/hub-mail.png'), label: 'Почта' },
];

const HERO_STATUS_IN_SQUAD = 'В отряде';
const HERO_STATUS_CASTLE = 'В замке';
const NAV_TABS = [
  { key: 'chest', label: 'Сундук', img: TAB_ICONS.shop },
  { key: 'heroes', label: 'Герои', img: TAB_ICONS.heroes },
  { key: 'guild', label: 'Альянс', img: TAB_ICONS.guild },
  { key: 'backpack', label: 'Рюкзак', img: uiAsset('/images/ui/nav/nav-backpack.png') },
  { key: 'rating', label: 'Рейтинг', img: TAB_ICONS.rating },
];

const CASTLE_INFO = {
  kuznitsa: { name: 'Кузница', icon: '🔨', text: 'Скоро здесь появится экипировка героев.' },
  laboratoriya: { name: 'Лаборатория', icon: '🧪', text: 'Исследовательский центр. Скоро здесь будут улучшаться скиллы.' },
  sokrovischnitsa: { name: 'Сокровищница', icon: '💰', text: 'Ваш резервный фонд. Хранилище ресурсов.' },
};

// ============================================================
//  ИНТЕРАКТИВНАЯ КАРТА ЗАМКА
// ============================================================
const MAP_W = 900;  // ширина виртуальной карты
const MAP_H = 680;  // высота виртуальной карты

// Здания на карте: позиции, размеры, действия
const CASTLE_BUILDINGS = [
  {
    id: 'castle_main',
    name: 'Замок',
    sub: 'Твоя крепость',
    icon: '🏰',
    img: '/images/buildings/castle.png',
    x: 330, y: 160, w: 200, h: 180,
    action: null,   // нет отдельного экрана — просто инфо
    glow: 'rgba(246,205,95,0.5)',
    badge: null,
  },
  {
    id: 'altar',
    name: 'Алтарь',
    sub: 'Призыв героев',
    icon: '⚜️',
    img: '/images/buildings/altar.png',
    x: 80, y: 140, w: 150, h: 135,
    action: 'altar',
    glow: 'rgba(178,124,255,0.6)',
    badge: '🔮',
  },
  {
    id: 'market',
    name: 'Рынок',
    sub: 'Торговля ресурсами',
    icon: '🏪',
    img: '/images/buildings/market.png',
    x: 560, y: 130, w: 160, h: 145,
    action: 'shop',
    glow: 'rgba(246,205,95,0.45)',
    badge: '📦',
  },
  {
    id: 'forge',
    name: 'Кузница',
    sub: 'Крафт снаряжения',
    icon: '⚒️',
    img: '/images/buildings/forge.png',
    x: 100, y: 360, w: 155, h: 140,
    action: 'forge',
    glow: 'rgba(255,130,50,0.5)',
    badge: '🔥',
  },
  {
    id: 'academy',
    name: 'Академия',
    sub: 'Ежедневные задания',
    icon: '📜',
    img: '/images/buildings/academy.png',
    x: 570, y: 330, w: 150, h: 135,
    action: 'events',
    glow: 'rgba(90,167,224,0.5)',
    badge: '📜',
  },
  {
    id: 'barracks',
    name: 'Казарма',
    sub: 'Тренировка войск',
    icon: '⚔️',
    img: '/images/buildings/barracks.png',
    x: 340, y: 380, w: 155, h: 140,
    action: 'battle',
    glow: 'rgba(192,57,43,0.5)',
    badge: '⚔️',
  },
  {
    id: 'beacon',
    name: 'Маяк',
    sub: 'Поход героев',
    icon: '🔥',
    img: '/images/buildings/beacon.png',
    x: 730, y: 220, w: 100, h: 100,
    action: 'beacon',
    glow: 'rgba(255,170,50,0.55)',
    badge: null,
  },
];

// Деревья (декорация по периметру)
const TREE_POSITIONS = [
  {x:10,y:50},{x:50,y:20},{x:120,y:10},{x:220,y:5},{x:380,y:0},{x:520,y:8},{x:650,y:15},{x:760,y:10},{x:840,y:30},{x:880,y:80},
  {x:870,y:160},{x:860,y:280},{x:855,y:430},{x:840,y:530},{x:800,y:610},{x:700,y:640},{x:570,y:650},{x:420,y:655},{x:280,y:648},{x:150,y:638},
  {x:40,y:610},{x:10,y:520},{x:5,y:400},{x:8,y:280},{x:12,y:170},
  {x:60,y:80},{x:770,y:60},{x:820,y:350},{x:30,y:460},
];
const CASTLE_UPGRADES = [
  {
    id: 'kazarma', icon: '⚔️', name: 'Казарма',
    desc: 'HP и атака героев в бою',
    bonus: (lvl) => `+${lvl * 5}% HP, +${lvl * 3}% ATK`,
    resource: 'gold',
    color: '#c0392b',
  },
  {
    id: 'kuznitsa', icon: '⚒️', name: 'Кузница',
    desc: 'Снижает стоимость крафта снаряжения',
    bonus: (lvl) => `-${Math.min(lvl * 4, 60)}% стоимость крафта`,
    resource: 'wood',
    color: '#e67e22',
  },
  {
    id: 'akademiya', icon: '📜', name: 'Академия',
    desc: 'Ускоряет получение опыта',
    bonus: (lvl) => `+${lvl * 6}% опыт Лорда`,
    resource: 'gold',
    color: '#2980b9',
  },
  {
    id: 'sokrovischnitsa', icon: '💰', name: 'Сокровищница',
    desc: 'Увеличивает лимит золота и доход',
    bonus: (lvl) => `Лимит +${lvl * 500}🪙, доход +${lvl * 0.3}/с`,
    resource: 'stone',
    color: '#f39c12',
  },
  {
    id: 'laboratoriya', icon: '🧪', name: 'Лаборатория',
    desc: 'Ускоряет прокачку навыков героев',
    bonus: (lvl) => `-${Math.min(lvl * 4, 60)}% стоимость навыков`,
    resource: 'crystals',
    color: '#8e44ad',
  },
  {
    id: 'arena', icon: '🏟️', name: 'Арена',
    desc: 'Бонус в PvP боях',
    bonus: (lvl) => `+${lvl * 4}% урон в PvP`,
    resource: 'gold',
    color: '#c0392b',
  },
];

// Слоты витрины: тип → какой стат героя усиливает буст
const DISPLAY_SLOTS = [
  { id: 'slot_str',  icon: '💪', name: 'Сила воинов',   boost: 'str', desc: 'Увеличивает ATK отряда',      color: '#e05555' },
  { id: 'slot_int',  icon: '🧠', name: 'Мудрость магов', boost: 'int', desc: 'Увеличивает магический урон', color: '#7b7bff' },
  { id: 'slot_sta',  icon: '❤️', name: 'Железная воля', boost: 'sta', desc: 'Увеличивает HP отряда',        color: '#55b855' },
  { id: 'slot_agi',  icon: '🦵', name: 'Скорость',       boost: 'agi', desc: 'Ускоряет экспедиции',         color: '#e0b040' },
  { id: 'slot_prod', icon: '⚙️', name: 'Производство',   boost: 'acc', desc: 'Бонус к добыче ресурсов',     color: '#40c0e0' },
  { id: 'slot_def',  icon: '🛡️', name: 'Страж',          boost: 'sta', desc: 'Снижает урон в бою на %',     color: '#9aa3ad' },
];

const RARITY_LABEL   = { mythic:'Мифик', legendary:'Легенд.', epic:'Эпик', rare:'Редкий', uncommon:'Необычн.', common:'Обычный', gold:'Золотой', purple:'Фиолет.', blue:'Синий', diamond:'Мифик' };
const RARITY_STARS   = { mythic:5, legendary:5, epic:4, rare:3, uncommon:3, common:2, gold:5, purple:4, blue:3 };
const STAT_GROWTH    = { str:2.7, int:3.6, sta:2.43, agi:1.5, acc:1.8 };
const CDX_STAT_MAX   = { str:180, int:180, sta:180, agi:180, acc:180 };
const CDX_STAT_CLR   = { str:'#e05555', int:'#7b7bff', sta:'#55b855', agi:'#e0b040', acc:'#40c0e0' };
const CDX_STAT_ICON  = { str:'💪', int:'🧠', sta:'❤️', agi:'🦵', acc:'🎯' };
const CDX_STAT_NAME  = { str:'СИЛ', int:'ИНТ', sta:'ВЫН', agi:'ЛВК', acc:'ТЧН' };
const CODEX_FILTERS = [
  { key:'all', label:'Все' },
  { key:'mythic', label:'💎 Мифик' },
  { key:'legendary', label:'🔴 Легенд.' },
  { key:'epic', label:'🟡 Эпик' },
  { key:'rare', label:'🟣 Редкие' },
  { key:'uncommon', label:'🔵 Необычн.' },
  { key:'common', label:'⚪ Обычн.' },
  { key:'race:human', label:'⚔️ Люди' },
  { key:'race:mage', label:'🔮 Маги' },
];

function heroMatchesCodexFilter(hero, filter) {
  if (!hero || !filter || filter === 'all') return true;
  if (filter.startsWith('race:')) return hero.race === filter.slice(5);
  return normalizeHeroRarity(hero.rarity) === filter;
}
const STAT_MAX = { str: 130, int: 130, sta: 120, agi: 120, acc: 120 };
const STAT_COLOR = { str: '#e05555', int: '#7b7bff', sta: '#55b855', agi: '#e0b040', acc: '#40c0e0' };
const CHEST_TAB_TYPES = [
  { id: 'wood', icon: '🪵', img: CHEST_ICON_PATHS.wood, imgOpen: CHEST_ICON_PATHS.woodOpen, desc: 'За победы на этажах и волны монстров' },
  { id: 'iron', icon: '⚙️', img: CHEST_ICON_PATHS.iron, imgOpen: CHEST_ICON_PATHS.ironOpen, desc: 'За первое прохождение каждого 5-го этажа' },
  { id: 'gold', icon: '👑', img: CHEST_ICON_PATHS.gold, imgOpen: CHEST_ICON_PATHS.goldOpen, desc: 'За победу над боссом (каждый 10-й этаж)' },
];

const CHEST_REWARD_META = [
  { key: 'gold', icon: '🪙', label: 'Золото' },
  { key: 'wood', icon: '🪵', label: 'Дерево' },
  { key: 'stone', icon: '🪨', label: 'Камень' },
  { key: 'crystals', icon: '💎', label: 'Алмазы' },
  { key: 'heroDust', icon: '🧪', label: 'Пыль героев' },
  { key: 'summonCards', icon: '🎴', label: 'Карты призыва' },
];

const PVE_FLOOR_VISIBLE = 24;
const BOSS_FLOOR_IMAGES = {
  10: '/images/monsters/boss-floor-10.png',
  20: '/images/monsters/boss-floor-20.png',
  30: '/images/monsters/boss-floor-30.png',
};
const WORLDS = [
  {
    id: 'forest', name: 'Зачарованный Лес', subtitle: 'Этажи 1–10',
    bg: '/images/battle-bg/blood-arena.webp', icon: '🌲', color: '#3a8c4a', glow: 'rgba(45,150,60,0.7)',
    bossName: 'Лесной Страж', bossIcon: '🐉',
    stageNames: ['Лесная тропа','Дубовая роща','Грибная топь','Логово волков','Руины храма','Туманный перевал','Гнездо гарпий','Логово троллей','Чёрный бурелом','👹 Лесной Страж'],
  },
  {
    id: 'desert', name: 'Пески Эрадона', subtitle: 'Этажи 11–20',
    bg: '/images/battle-bg/blood-arena.webp', icon: '🏜️', color: '#c4872a', glow: 'rgba(196,135,42,0.7)',
    bossName: 'Владыка Песков', bossIcon: '🦂',
    stageNames: ['Пустынный тракт','Дюны скорпионов','Оазис теней','Пирамиды смерти','Гробница фараона','Песчаный шторм','Лагерь мародёров','Арена Пустоши','Башня проклятых','🦂 Владыка Песков'],
  },
  {
    id: 'winter', name: 'Ледяная Пещера', subtitle: 'Этажи 21–30',
    bg: '/images/battle-bg/blood-arena.webp', icon: '❄️', color: '#4ab0d4', glow: 'rgba(74,176,212,0.7)',
    bossName: 'Ледяной Тиран', bossIcon: '🧊',
    stageNames: ['Снежный перевал','Ледяные пещеры','Логово снежных волков','Замёрзшее озеро','Цитадель холода','Ледяная тюрьма','Дворец бурь','Гора Вечной Ночи','Трон Льда','🧊 Ледяной Тиран'],
  },
];

// Позиции ступенек на пути (снизу вверх, зигзагом, как в референсе)
const PATH_POSITIONS = [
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
const TOWER_VISIBLE_RANGE = 15; // сколько этажей показываем за раз в ленте

const TERRITORY_TYPES_UI = [
  { id: 'gold',  name: 'Золотые прииски', short: 'Прииск', icon: '⛏️', resIcon: '🪙', color: '#e8b94d', rate: 90, guardBaseHp: 1600 },
  { id: 'wood',  name: 'Лесопилки',       short: 'Лес',    icon: '🪵', resIcon: '🪵', color: '#4a8c4a', rate: 70, guardBaseHp: 1400 },
  { id: 'stone', name: 'Каменоломни',     short: 'Камень', icon: '🪨', resIcon: '🪨', color: '#9aa3ad', rate: 55, guardBaseHp: 1300 },
  { id: 'iron',  name: 'Железные рудники', short: 'Руда',  icon: '⚙️', resIcon: '⚙️', color: '#7a8a9a', rate: 62, guardBaseHp: 1420 },
];
const TERRITORY_MAX_SLOTS_UI = 6;
const TERRITORY_CAP_HOURS_UI = 8;
const TERRITORY_MANUAL_BONUS_UI = 1.15;
const TERRITORY_EXPAND_BASE_UI = 10000;
const TERRITORY_EXPAND_GROWTH_UI = 2.5;

const TERRITORY_GUARDS = [
  'Полевой Страж', 'Горный Страж', 'Рудничный Голем', 'Теневой Хранитель', 'Лесной Дух', 'Каменный Титан',
];

function territoryExpandCostDisplay(currentSlots) {
  return Math.round(TERRITORY_EXPAND_BASE_UI * Math.pow(TERRITORY_EXPAND_GROWTH_UI, currentSlots - 2) / 1000) * 1000;
}

function territoryGuardHp(type, slotIndex, lordLevel = 1) {
  const guardTier = slotIndex + 1;
  const lordScale = 1 + (lordLevel || 1) * 0.02;
  return Math.round((type.guardBaseHp + guardTier * 500) * lordScale);
}

function territoryPendingAmount(slot, rate, bonusMult = 1) {
  if (!slot?.claimed || !slot.claimedAt) return 0;
  const hours = Math.min(TERRITORY_CAP_HOURS_UI, (Date.now() - slot.claimedAt) / 3600000);
  return Math.floor(hours * rate * bonusMult * TERRITORY_MANUAL_BONUS_UI);
}

function territoryFillPct(slot) {
  if (!slot?.claimed || !slot.claimedAt) return 0;
  const hours = Math.min(TERRITORY_CAP_HOURS_UI, (Date.now() - slot.claimedAt) / 3600000);
  return Math.round((hours / TERRITORY_CAP_HOURS_UI) * 100);
}

function territoryBonusMultClient(user) {
  if (!user) return 1;
  const buildings = user.buildings || {};
  const resources = user.resources || {};
  const woodCap = 8000 + (buildings.kuznitsa?.level || 1) * 15000;
  const stoneCap = 6000 + (buildings.sokrovischnitsa?.level || 1) * 12000;
  const woodPct = woodCap > 0 ? (resources.wood || 0) / woodCap : 1;
  const stonePct = stoneCap > 0 ? (resources.stone || 0) / stoneCap : 1;
  const collectMult = (woodPct + stonePct) / 2 < 0.5 ? 1.1 : 1;
  const excavationTier = user.research?.excavation || 0;
  return collectMult * (1 + excavationTier * 0.07);
}
const GUILD_EMBLEMS = ['🛡️','⚔️','🐉','🦅','🔥','⚡','💀','👑','🌙','🗡️'];
const TUTORIAL_STEPS = [
  { title: 'Призови героя', hint: 'Нажми «Призвать» на Алтаре — так ты получишь нового бойца.', target: 'summon' },
  { title: 'Собери отряд', hint: 'На арене выбери героя в первый слот отряда.', target: 'squad-slot' },
  { title: 'Сразись с монстрами', hint: 'Начни бой на текущем этаже подземелья.', target: 'pve-fight' },
  { title: 'Прокачай героя', hint: 'Повысь уровень любого героя во вкладке «Герои».', target: 'hero-levelup' },
  { title: 'Забери награду', hint: 'Выполни задание и нажми «Забрать».', target: 'quest-claim' },
];

const LOADING_PHRASES = [
  'Пробуждаем древних героев…',
  'Куём мечи в горниле войны…',
  'Собираем армии Эрадона…',
  'Открываем врата Алтаря…',
  'Считаем золото в сокровищнице…',
  'Вызываем духов павших воинов…',
  'Точим клинки перед битвой…',
  'Читаем пророчество о Лорде…',
];

const LORE_LINES = [
  'Эрадон пал во тьму.',
  'Тысячи воинов погибли.',
  'Но пророчество говорит об одном Лорде…',
  'Том, кто объединит героев.',
  'Том, кто вернёт Свет.',
  'Это — ты.',
  '⚔️ Собирай героев и веди их в бой.',
  '🏰 Отстраивай Замок и открывай новые силы.',
  '🗺️ Захватывай территории и покоряй Башню.',
  'Твой путь начинается здесь.',
];

const DAILY_REWARDS_UI = [
  { day:1, icon:'🪙', text:'100 🪙' },
  { day:2, icon:'🪵', text:'150🪙+100🪵' },
  { day:3, icon:'💎', text:'200🪙+5💎' },
  { day:4, icon:'🪨', text:'250🪙+150🪵+100🪨' },
  { day:5, icon:'💎', text:'300🪙+10💎' },
  { day:6, icon:'💎', text:'400🪙+10💎' },
  { day:7, icon:'👑', text:'600🪙+40💎' },
];

const EXPEDITION_DURATION_MS = 4 * 60 * 60 * 1000; // 4 часа


// ── app/gameUtils.js ──
function fmt(n) {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'М';
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'К';
  return Math.floor(n).toString();
}


/** WebP-first CSS background-image value with PNG fallback (for inline styles). */
function layeredSceneBgImage(url) {
  if (!url || typeof url !== 'string') return undefined;
  if (!url.endsWith('.png')) return `url('${url}')`;
  const webp = url.replace(/\.png$/, '.webp');
  return `url('${webp}'), url('${url}')`;
}

/** Inline style object for full-bleed scene backgrounds (castle rooms, etc.). */
function layeredSceneBgStyle(url) {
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

function normalizeAppError(e) {
  const meta = e?.meta;
  if (meta?.action === 'castle_upgrade' || meta?.needCastleLevel) {
    return { message: e.message, action: 'castle_upgrade', needCastleLevel: meta.needCastleLevel };
  }
  return e?.message || 'Ошибка';
}

const CASTLE_UPGRADE_BASE = 10000;
const CASTLE_UPGRADE_GROWTH = 2.5;
function castleUpgradeCostDisplay(level) {
  return Math.round(CASTLE_UPGRADE_BASE * Math.pow(CASTLE_UPGRADE_GROWTH, (level || 1) - 1) / 1000) * 1000;
}

const BUILDING_UPGRADE_BASE = 2500;
const BUILDING_UPGRADE_GROWTH = 2;
function buildingUpgradeCostDisplay(level) {
  return Math.round(BUILDING_UPGRADE_BASE * Math.pow(BUILDING_UPGRADE_GROWTH, level || 1) / 500) * 500;
}

const SPENDABLE_RESOURCE_LABELS = {
  gold: 'золота', wood: 'дерева', stone: 'камня', crystals: 'кристаллов', iron: 'руды',
};
function findMissingSpendableResource(resources, cost) {
  for (const [k, need] of Object.entries(cost || {})) {
    const have = resources?.[k] || 0;
    if (have < need) return { key: k, need, have };
  }
  return null;
}
function insufficientResourcesMessage(resources, cost) {
  const miss = findMissingSpendableResource(resources, cost);
  if (!miss) return 'Недостаточно ресурсов';
  const label = SPENDABLE_RESOURCE_LABELS[miss.key] || miss.key;
  return `Недостаточно ${label} (нужно ${miss.need}, есть ${Math.floor(miss.have)})`;
}

function requiredCastleLevelForBuilding(buildingLevel) {
  return Math.ceil((buildingLevel + 1) / 4);
}
function requiredCastleLevelForDisplaySlot(slotIndex) {
  return Math.ceil((slotIndex + 1) / 2);
}

const EQUIP_IMG_VER = '5'; // bump when equipment icons are regenerated

function equipImageSrc(recipe) {
  const base = recipe.image || `/images/equipment/${recipe.id}.png`;
  return `${base}?v=${EQUIP_IMG_VER}`;
}
function rarityOf(hero) {
  const catalogHero = HEROES_CATALOG.find(c => c.templateId === hero.templateId);
  const key = catalogHero
    ? (CATALOG_RARITY_TO_KEY[catalogHero.rarity] || 'common')
    : (hero.maxStars > 5 ? 'epic' : 'common');
  return RARITY_STYLES[key];
}
function fmtIncPerSec(n) {
  const v = Number(n) || 0;
  if (v >= 1000000) return `+${(v / 1000000).toFixed(1)}M`;
  if (v >= 1000) return `+${(v / 1000).toFixed(1)}k`;
  if (v >= 100) return `+${Math.round(v)}`;
  if (v <= 0) return '';
  return `+${v.toFixed(1)}`;
}

function buildResourceRows(resources, income = {}, variant = 'panel') {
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
  if (variant === 'hub') {
    return rows.filter((r) => ['gold', 'wood', 'stone', 'crystals'].includes(r.id));
  }
  return rows;
}
function formatEquipSpecial(special) {
  if (!special?.type) return null;
  const pct = Math.round((special.value || 0) * 100);
  return `+${pct}% ${SPECIAL_LABELS[special.type] || special.type}`;
}

function resolveEquipmentFromUser(user, catalog) {
  const byId = Object.fromEntries((catalog || []).map(r => [r.id, r]));
  const equipped = {};
  Object.entries(user?.equipped || {}).forEach(([slot, id]) => {
    if (byId[id]) equipped[slot] = byId[id];
  });
  const inventory = (user?.equipmentInventory || []).map(id => byId[id]).filter(Boolean);
  return { equipped, inventory };
}

function calcEquipBonus(equippedMap) {
  const total = { str: 0, int: 0, sta: 0, agi: 0, acc: 0 };
  Object.values(equippedMap || {}).forEach(item => {
    if (!item?.bonus) return;
    Object.entries(item.bonus).forEach(([k, v]) => { if (total[k] !== undefined) total[k] += v; });
  });
  return total;
}

function calcEquipSpecials(equippedMap) {
  const out = { critDamage: 0, attackSpeed: 0, finalDamage: 0, damageAbsorb: 0 };
  Object.values(equippedMap || {}).forEach(item => {
    if (!item?.special?.type || out[item.special.type] === undefined) return;
    out[item.special.type] += item.special.value || 0;
  });
  return out;
}

// ── Профиль ──────────────────────────────────────────────────
function bossImageForFloor(floor) {
  const key = floor <= 30 ? floor : (((Math.floor(floor / 10) - 1) % 3) + 1) * 10;
  return BOSS_FLOOR_IMAGES[key] || BOSS_FLOOR_IMAGES[10];
}

function floorPreviewImage(floor) {
  if (floor % 10 === 0) return bossImageForFloor(floor);
  return TAB_ICONS.monsters;
}

function isLockedFloor(floor, maxUnlocked) {
  return floor > maxUnlocked;
}

function squadFromBattleTeam(battleTeam) {
  const squad = [...(Array.isArray(battleTeam) ? battleTeam : [])].filter(Boolean).slice(0, 3);
  while (squad.length < 3) squad.push(null);
  return squad;
}

function battleTeamFromSquad(activeSquad) {
  return (Array.isArray(activeSquad) ? activeSquad : []).filter(Boolean).slice(0, 3);
}

function formatDailyQuestReward(reward) {
  if (!reward) return '';
  return Object.entries(reward).map(([k, v]) => {
    const meta = RES_META[k];
    return `${fmt(v)} ${meta?.emoji || (k === 'crystals' ? '💎' : k)}`;
  }).join(' · ');
}
function canShowDailyLogin(user) {
  if (!user || user.dailyClaimedToday) return false;
  if ((user.loginStreak || 0) < 2) return false;
  return true;
}


// ── components/shared/Embers.jsx ──
function Embers({ variant = 'dust', count = 14 }) {
  const particles = useMemo(() => Array.from({ length: count }, (_, i) => ({
    id: i,
    left: Math.random() * 100,
    delay: Math.random() * 8,
    duration: 6 + Math.random() * 7,
    size: 2 + Math.random() * 3,
    drift: Math.round(Math.random() * 50 - 25),
  })), [count]);

  return (
    <div className={`embers embers-${variant}`} aria-hidden="true">
      {particles.map(p => (
        <span
          key={p.id}
          className="ember-particle"
          style={{
            left: `${p.left}%`,
            width: `${p.size}px`,
            height: `${p.size}px`,
            animationDelay: `${p.delay}s`,
            animationDuration: `${p.duration}s`,
            '--drift': `${p.drift}px`,
          }}
        />
      ))}
    </div>
  );
}


// ── components/shared/StarRow.jsx ──
function StarRow({ stars, maxStars }) {
  const progress = Math.max(0, (stars || 1) - 1); // 1★ = 0 заполнений (базовый ранг)
  const goldFilled = Math.min(progress, 5);
  const blueFilled = Math.min(Math.max(0, progress - 5), 5);
  const hasBlueTier = (maxStars || 5) > 5;
  return (
    <div className="star-row-wrap">
      <div className="star-row">
        {[1, 2, 3, 4, 5].map((i) => {
          if (i <= goldFilled) {
            return <span key={i} className="star star-filled">★</span>;
          }
          return <span key={i} className="star star-empty">★</span>;
        })}
      </div>
      {hasBlueTier && (
        <div className="star-row star-row-blue">
          {[1, 2, 3, 4, 5].map((i) => (
            <span key={i} className={`star star-blue ${i <= blueFilled ? 'star-filled' : 'star-empty'}`}>★</span>
          ))}
        </div>
      )}
    </div>
  );
}


// ── components/shared/ResourceFloatLayer.jsx ──
function ResourceFloatLayer({ floats }) {
  if (!floats.length) return null;
  return (
    <div className="resource-float-layer" aria-hidden>
      {floats.map((f) => (
        <span
          key={f.id}
          className="resource-float"
          style={{ left: `${f.x}%`, top: `${f.y}%`, '--float-color': RES_META[f.key]?.color || '#6fcf97' }}
        >
          +{fmt(Math.floor(f.amount))}
        </span>
      ))}
    </div>
  );
}


// ── components/shared/TabTransition.jsx ──
function TabTransition({ tabKey, children }) {
  return (
    <div key={tabKey} className="tab-transition">
      {children}
    </div>
  );
}


// ── components/shared/TabBackBar.jsx ──
function TabBackBar({ onBack, label }) {
  const { t } = useI18n();
  const text = label ?? t('common.backHome');
  return (
    <div className="tab-back-bar">
      <GameButton type="button" className="tab-back-btn" onClick={onBack}>
        <span className="tab-back-btn__chevron" aria-hidden>‹</span>
        <span className="tab-back-btn__text">{text}</span>
      </GameButton>
    </div>
  );
}


// ── components/shared/TabTitleRow.jsx ──
function TabTitleRow({ icon, titleImg, title, helpId, helpTitle, children }) {
  return (
    <div className="tab-title-row">
      <h2 className="tab-title" style={{ margin: 0 }}>
        {titleImg ? (
          <span className="tab-title__icon-wrap">
            <NavIcon src={titleImg} alt="" className="tab-title__icon" />
          </span>
        ) : icon ? (
          <span className="tab-title__emoji">{icon}</span>
        ) : null}
        <span className="tab-title__text">{title}</span>
      </h2>
      {helpId ? (
        <HelpButton helpId={helpId} title={helpTitle || title}>{children}</HelpButton>
      ) : null}
    </div>
  );
}


// ── components/shared/SoonModal.jsx ──
function SoonModal({ title, onClose }) {
  useBodyScrollLock(true);
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet sheet--soon" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <h3 className="soon-modal-title">{title}</h3>
        <p className="soon-modal-text">Скоро</p>
        <GameButton type="button" className="btn btn-gold" onClick={onClose}>Понятно</GameButton>
      </div>
    </div>
  );
}


// ── components/shared/ModalSheet.jsx ──
function ModalSheet({ title, icon, onClose, children }) {
  useBodyScrollLock(true);
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet" onClick={e => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-header">
          {icon && <span className="sheet-icon">{icon}</span>}
          <h3>{title}</h3>
        </div>
        {children}
        <GameButton type="button" className="btn btn-ghost" onClick={onClose}>Закрыть</GameButton>
      </div>
    </div>
  );
}


// ── components/shared/MailModal.jsx ──
function MailModal({ onClose }) {
  useBodyScrollLock(true);
  const messages = [
    { id: 1, title: 'Добро пожаловать в Эрадон!', text: 'Собери отряд из трёх героев и отправляйся в бой.', time: 'Сегодня' },
    { id: 2, title: 'Ежедневная награда', text: 'Заходи каждый день — награды растут с серией входов.', time: 'Вчера' },
    { id: 3, title: 'Система', text: 'Новые территории и альянсы появятся в следующих обновлениях.', time: '2 дня назад' },
  ];
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <h3 style={{ fontFamily: 'Cinzel', color: 'var(--gold-bright)', margin: '0 0 12px', display: 'flex', alignItems: 'center', gap: 8 }}>
          📬 Почта
          <InfoTip helpId="tabs.mail" title="Почта" />
        </h3>
        <div className="mail-list">
          {messages.map((m) => (
            <div key={m.id} className="mail-item">
              <p className="mail-item-title">{m.title}</p>
              <p className="mail-item-text">{m.text}</p>
              <span className="mail-item-time">{m.time}</span>
            </div>
          ))}
        </div>
        <GameButton type="button" className="btn btn-gold" style={{ width: '100%', marginTop: 12 }} onClick={onClose}>Закрыть</GameButton>
      </div>
    </div>
  );
}


// ── components/shared/ResourceBar.jsx ──
function ResourceBar({ resources, income, variant = 'panel' }) {
  const { openInfo } = useInfo();
  const rows = buildResourceRows(resources, income, variant);
  return (
    <div className={`game-res-bar game-res-bar--${variant}`}>
      {rows.map((r) => (
        <button
          key={r.id}
          type="button"
          className="game-res-chip game-res-chip--info"
          onClick={() => openInfo({ helpId: `resources.${r.id}` })}
        >
          <span className="game-res-chip__dot" style={{ '--res-color': r.color }} aria-hidden />
          {r.icon ? (
            <span className="game-res-chip__icon-wrap">
              <NavIcon src={r.icon} alt="" className="game-res-chip__icon-img" />
            </span>
          ) : (
            <span className="game-res-chip__emoji">{r.emoji}</span>
          )}
          <div className="game-res-chip__body">
            <div className="game-res-chip__amount">
              {fmt(Math.floor(r.value))}
              {r.max > 0 && (
                <span className="game-res-chip__max">/ {fmt(r.max)}</span>
              )}
            </div>
            {fmtIncPerSec(r.inc) && (
              <div className="game-res-chip__inc">{fmtIncPerSec(r.inc)}/сек</div>
            )}
          </div>
        </button>
      ))}
    </div>
  );
}


// ── components/shared/LordStrip.jsx ──
function LordStrip({ lord, lordNick, xpPercent, onAvatarClick, compact = false, avatarSrc }) {
  const src = avatarSrc || heroCodexPortraitSrc(DEFAULT_LORD_AVATAR_TEMPLATE_ID);
  return (
    <div className={`lord-strip ${compact ? 'lord-strip--compact' : ''}`}>
      <button type="button" className="lord-strip__avatar" onClick={onAvatarClick} aria-label="Профиль лорда">
        <span className="lord-strip__avatar-ring" />
        {src ? (
          <img className="lord-strip__avatar-img" src={src} alt="" onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling && (e.target.nextSibling.style.display = 'flex'); }} />
        ) : null}
        <span className="lord-strip__avatar-icon" style={{ display: src ? 'none' : 'flex' }}>👑</span>
        <span className="lord-strip__avatar-lvl">{lord.level}</span>
      </button>
      <div className="lord-strip__info">
        <span className="lord-strip__name">{lordNick || 'Лорд'}</span>
        <span className="lord-strip__level">
          Уровень {lord.level}
          <InfoTip helpId="account.xp" title="Опыт лорда" />
        </span>
        <div className="lord-strip__xp-track">
          <div className="lord-strip__xp-fill" style={{ width: `${xpPercent}%` }} />
        </div>
        {!compact && (
          <span className="lord-strip__xp-text">{lord.xp} / {lord.xpToNext} опыта</span>
        )}
      </div>
    </div>
  );
}


// ── components/shared/BottomNav.jsx ──
function BottomNav({ active, onChange, onSoon, hidden = false }) {
  const { t } = useI18n();
  return (
    <nav className={`bottom-nav ${hidden ? 'bottom-nav--hidden' : ''}`} aria-label="Main menu">
      {NAV_TABS.map((tab) => (
        <GameButton
          key={tab.key}
          type="button"
          className={`nav-btn ${active === tab.key ? 'nav-btn-active' : ''}`}
          data-testid={`nav-${tab.key}`}
          onClick={() => (tab.soon ? onSoon(t(`nav.${tab.key}`)) : onChange(tab.key))}
          aria-current={active === tab.key ? 'page' : undefined}
        >
          <span className="nav-btn__icon-wrap">
            <NavIcon src={tab.img} alt="" />
          </span>
          <span className="nav-label">{t(`nav.${tab.key}`)}</span>
        </GameButton>
      ))}
    </nav>
  );
}


// ── components/shared/TopPanel.jsx ──
function TopPanel({
  resources,
  income,
  lord,
  lordNick,
  expedition,
  onClaimExpedition,
  expeditionTimeLeft,
  lordAvatarSrc,
  onProfile,
}) {
  const xpPercent = Math.min(100, Math.round((lord.xp / lord.xpToNext) * 100));
  return (
    <div className="top-panel">
      <div className="top-panel__main-row">
        <div className="top-panel__profile-col">
          <LordStrip
            lord={lord}
            lordNick={lordNick}
            xpPercent={xpPercent}
            onAvatarClick={onProfile}
            compact
            avatarSrc={lordAvatarSrc}
          />
        </div>

        <div className="top-panel__resources">
          <ResourceBar resources={resources} income={income} variant="hub" />
        </div>
      </div>

      {expedition.active && (
        <div className={`expedition-strip ${expedition.ready ? 'expedition-ready' : ''}`}>
          <span>🚩 Поход героев</span>
          {expedition.ready ? (
            <button className="btn-tiny" onClick={onClaimExpedition}>Забрать награду</button>
          ) : (
            <span className="expedition-timer">{expeditionTimeLeft}</span>
          )}
        </div>
      )}
    </div>
  );
}


// ── components/shared/HeroCard.jsx ──
function HeroCard({ hero, onClick, selected, compact, codex, picker, disabled }) {
  const local = HERO_LOCAL[hero.templateId] || {};
  const portrait = heroCodexPortraitSrc(hero);
  const rarity = rarityFrameClass(local.rarity || (hero.maxStars > 5 ? 'epic' : 'common'));
  const maxHp = heroMaxHpDisplay(hero);

  return (
    <div
      className={[
        'hero-card',
        `hero-card-${rarity}`,
        compact ? 'hero-card--compact' : '',
        picker ? 'hero-card--picker' : '',
        codex ? 'hero-card--codex' : '',
        selected ? 'hero-card-selected' : '',
        disabled ? 'hero-card--disabled' : '',
      ].filter(Boolean).join(' ')}
      onClick={() => !disabled && onClick && onClick(hero)}
    >
      <div className="hero-card-img">
        {portrait ? (
          <img src={portrait} alt={hero.name} />
        ) : (
          <img src="/images/heroes/placeholder.png" alt={hero.name} />
        )}
        {local.element && (
          <span className="hero-card-element" title={local.elementLabel}>{local.element}</span>
        )}
        <span className="hero-level-badge">Ур.{hero.level}</span>
        {!picker && !codex && (
          <span className="hero-hp-badge" title="Здоровье">❤️ {formatHeroHp(maxHp)}</span>
        )}
      </div>

      <div className="hero-card-name">{hero.name}</div>

      {!picker && <StarRow stars={hero.stars} maxStars={hero.maxStars} />}
    </div>
  );
}


// ── tabs/castle/summon.jsx ──
function SummonCard({ hero, revealed, onClick }) {
  const rarity = rarityOf(hero);
  const portrait = heroCodexPortraitSrc(hero);
  return (
    <button
      className={`summon-card summon-card-${rarity.key} ${revealed ? 'summon-card-revealed' : ''}`}
      onClick={() => revealed && onClick(hero)}
    >
      <div className="summon-card-inner" style={{ '--rarity-color': rarity.color, '--rarity-glow': rarity.glow }}>
        <div className="summon-card-face summon-card-back">
          <span className="summon-card-emblem">⚜️</span>
        </div>
        <div className="summon-card-face summon-card-front">
          <div className="summon-card-img">
            <img src={portrait} alt={hero.name} onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }} />
          </div>
          <p className="summon-card-name">{hero.name}</p>
        </div>
      </div>
    </button>
  );
}

function RewardsSplash({ hero, index, total, onNext, onSkipAll }) {
  const rarity = rarityOf(hero);
  const isHighRarity = rarity.key === 'epic' || rarity.key === 'legendary' || rarity.key === 'mythic';
  const portrait = heroCodexPortraitSrc(hero);
  const [bg] = useState(() => REWARDS_BACKGROUNDS[Math.floor(Math.random() * REWARDS_BACKGROUNDS.length)]);
  return (
    <div
      className={`rewards-splash ${isHighRarity ? 'rewards-splash-shake' : ''}`}
      style={{ '--rarity-color': rarity.color, '--rarity-glow': rarity.glow }}
      onClick={onNext}
    >
      <img className="rewards-splash-bg" src={bg} alt=""
        onError={(e) => { e.target.style.display = 'none'; }} />
      <div className="rewards-splash-counter">{index + 1} из {total}</div>
      {onSkipAll && (
        <button className="rewards-skip-btn" onClick={(e) => { e.stopPropagation(); onSkipAll(); }}>
          Пропустить ›
        </button>
      )}
      <div className="rewards-splash-art">
        <img src={portrait} alt={hero.name} onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }} />
      </div>
      <div className="rewards-splash-info">
        <h2 className="rewards-title">✦ Rewards ✦</h2>
        <p className="rewards-hero-name">{hero.name}</p>
        <StarRow stars={hero.stars} maxStars={hero.maxStars} />
        {hero.isDuplicate && hero.wentToBackpack && (
          <p className="rewards-dust-badge">🎒 Дубликат! Карта отправлена в рюкзак</p>
        )}
        {hero.isDuplicate && !hero.wentToBackpack && (
          <p className="rewards-dust-badge">🧪 Рюкзак полон! +{hero.dustGained} Пыли Героев</p>
        )}
      </div>
      <p className="rewards-tap-hint">Нажмите в любом месте, чтобы продолжить</p>
    </div>
  );
}

function SummonReveal({ pulls, title, onDone, onAgain }) {
  const [phase, setPhase] = useState('showcase'); // 'showcase' | 'grid'
  const [showcase, setShowcase] = useState(0);

  useEffect(() => {
    setPhase('showcase');
    setShowcase(0);
  }, [pulls]);

  function nextShowcase() {
    setShowcase(prev => {
      const next = prev + 1;
      if (next >= pulls.length) { setPhase('grid'); return prev; }
      return next;
    });
  }

  function skipToGrid() { setPhase('grid'); }

  // Ромбовидное расположение карт (как в референсе) — схема рядов по количеству карт
  const DIAMOND_LAYOUTS = { 10: [2,3,3,2], 5: [1,2,2], 3: [1,1,1], 1: [1] };
  const layout = DIAMOND_LAYOUTS[pulls.length] || [pulls.length];
  const rows = [];
  let cursor = 0;
  for (const count of layout) {
    rows.push(pulls.slice(cursor, cursor + count));
    cursor += count;
  }

  return (
    <div className="summon-reveal">
      {phase === 'showcase' && pulls[showcase] && (
        <RewardsSplash
          hero={pulls[showcase]}
          index={showcase}
          total={pulls.length}
          onNext={nextShowcase}
          onSkipAll={skipToGrid}
        />
      )}

      {phase === 'grid' && (
        <>
          <div className="summon-reveal-header">
            {title && <h3>{title}</h3>}
          </div>
          <div className="summon-diamond">
            {rows.map((row, ri) => (
              <div key={ri} className="summon-diamond-row">
                {row.map((hero, i) => (
                  <SummonCard key={`${ri}-${i}-${hero.name}`} hero={hero} revealed={true} onClick={() => {}} />
                ))}
              </div>
            ))}
          </div>
          <div className="summon-actions">
            <button className="btn btn-ghost" onClick={onDone}>‹ Назад в Алтарь</button>
            {onAgain && <button className="btn btn-gold" onClick={onAgain}>🔮 Ещё раз</button>}
          </div>
        </>
      )}
    </div>
  );
}


// ── modals/IntroScreen.jsx ──
function IntroScreen({ onEnter }) {
  const [phase, setPhase]       = useState('lore');    // lore | form | loading | done
  const [loreIdx, setLoreIdx]   = useState(0);
  const [nick, setNick]         = useState('');
  const [nickErr, setNickErr]   = useState('');
  const [gender, setGender]     = useState('male');
  const [loadMsg, setLoadMsg]   = useState(LOADING_PHRASES[0]);
  const [loadPct, setLoadPct]   = useState(0);
  const [msgIdx, setMsgIdx]     = useState(0);

  // Лоровые фразы — листаются автоматически
  useEffect(() => {
    if (phase !== 'lore') return;
    if (loreIdx >= LORE_LINES.length) { setPhase('form'); return; }
    const t = setTimeout(() => setLoreIdx(i => i + 1), loreIdx === 0 ? 600 : 1200);
    return () => clearTimeout(t);
  }, [loreIdx, phase]);

  // Прогресс-бар и сообщения при загрузке
  useEffect(() => {
    if (phase !== 'loading') return;
    const msgTimer = setInterval(() => {
      setMsgIdx(i => {
        const next = (i + 1) % LOADING_PHRASES.length;
        setLoadMsg(LOADING_PHRASES[next]);
        return next;
      });
    }, 700);
    const pctTimer = setInterval(() => {
      setLoadPct(p => {
        if (p >= 100) { clearInterval(pctTimer); return 100; }
        return p + Math.random() * 18;
      });
    }, 400);
    return () => { clearInterval(msgTimer); clearInterval(pctTimer); };
  }, [phase]);

  // Когда бар дошёл до 100 — вызываем onEnter
  useEffect(() => {
    if (loadPct >= 100 && phase === 'loading') {
      setTimeout(() => { setPhase('done'); onEnter(nick.trim(), gender); }, 400);
    }
  }, [loadPct, phase, nick, onEnter]);

  function handleSubmit() {
    const n = nick.trim();
    if (!n) { setNickErr('Введи имя Лорда!'); return; }
    if (n.length < 2) { setNickErr('Слишком короткое имя'); return; }
    if (n.length > 18) { setNickErr('Не более 18 символов'); return; }
    setNickErr('');
    if (navigator.vibrate) navigator.vibrate([60, 30, 60]);
    setPhase('loading');
    setLoadPct(0);
  }

  return (
    <div className="intro-screen">
      {/* Фоновая фотография (положи файл в public/images/ui/loading-background.jpg) */}
      <img
        className="intro-bg-photo"
        src="/images/ui/loading-background.webp"
        alt=""
        onError={e => { e.target.style.display = 'none'; }}
      />

      {/* Фоновые частицы */}
      <div className="intro-embers">
        {Array.from({ length: 20 }, (_, i) => (
          <span key={i} className="intro-ember"
            style={{ left:`${Math.random()*100}%`, animationDelay:`${i*0.4}s`, animationDuration:`${5+Math.random()*5}s` }} />
        ))}
      </div>

      {/* Логотип */}
      <div className={`intro-logo ${phase !== 'lore' ? 'intro-logo-small' : ''}`}>
        <h1 className="intro-game-title">Age of<br/>Blood</h1>
        <p className="intro-game-sub">⚔ Battle for Eradon ⚔</p>
      </div>

      {/* Лоровые фразы */}
      {phase === 'lore' && (
        <div className="intro-lore">
          {LORE_LINES.slice(0, loreIdx).map((line, i) => (
            <p key={i} className={`intro-lore-line ${i === loreIdx - 1 ? 'intro-lore-new' : 'intro-lore-old'}`}>
              {line}
            </p>
          ))}
          <button className="intro-skip-btn" onClick={() => { setLoreIdx(LORE_LINES.length); }}>
            Пропустить ›
          </button>
        </div>
      )}

      {/* Форма ввода ника */}
      {phase === 'form' && (
        <div className="intro-form">
          <div className="intro-scroll-wrap">
            <div className="intro-scroll">
              <p className="intro-scroll-title">⚜ Пророчество исполняется ⚜</p>
              <p className="intro-scroll-desc">
                Великий воин, назови себя.<br/>
                Имя твоё будет высечено в камне Эрадона.
              </p>

              <div className="intro-input-wrap">
                <span className="intro-input-crown">👑</span>
                <input
                  className={`intro-input ${nickErr ? 'intro-input-error' : ''}`}
                  type="text"
                  placeholder="Имя Лорда…"
                  maxLength={18}
                  value={nick}
                  onChange={e => { setNick(e.target.value); setNickErr(''); }}
                  onKeyDown={e => e.key === 'Enter' && handleSubmit()}
                  autoFocus
                />
              </div>
              {nickErr && <p className="intro-nick-err">{nickErr}</p>}
              <p className="intro-input-hint">{nick.length}/18</p>

              <div className="intro-gender-row">
                <button type="button"
                  className={`intro-gender-btn ${gender==='male'?'intro-gender-active':''}`}
                  onClick={() => setGender('male')}>♂ Мужской</button>
                <button type="button"
                  className={`intro-gender-btn ${gender==='female'?'intro-gender-active':''}`}
                  onClick={() => setGender('female')}>♀ Женский</button>
              </div>

              <button className="intro-enter-btn" onClick={handleSubmit}>
                <span>Войти в Эрадон</span>
                <span className="intro-enter-arrow">⚔</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Загрузка */}
      {phase === 'loading' && (
        <div className="intro-loading">
          <div className="intro-loading-sword">⚔️</div>
          <p className="intro-loading-msg">{loadMsg}</p>
          <div className="intro-bar-wrap">
            <div className="intro-bar-fill" style={{ width: `${Math.min(100, loadPct)}%` }} />
          </div>
          <p className="intro-loading-pct">{Math.min(100, Math.floor(loadPct))}%</p>
          <p className="intro-loading-lord">Лорд {nick} входит в Эрадон…</p>
        </div>
      )}
    </div>
  );
}


// ── modals/DailyLoginModal.jsx ──
function DailyLoginModal({ streak, onClaim, onClose, claiming = false }) {
  useBodyScrollLock(true);
  const canClaim = streak >= 2;
  return (
    <div className="sheet-overlay daily-login-overlay" onClick={onClose}>
      <div className="sheet daily-modal" onClick={e => e.stopPropagation()}>
        <div className="sheet-handle" />
        <h3 className="daily-title daily-title--with-tip">
          <span>🎁 Ежедневный вход</span>
        </h3>
        <p className="sheet-desc" style={{textAlign:'center'}}>
          {canClaim
            ? 'Заходи каждый день — награда растёт всю неделю!'
            : 'Сегодня первый день — награда откроется завтра.'}
        </p>
        <div className="daily-grid">
          {DAILY_REWARDS_UI.map(d => {
            const isToday = d.day === streak;
            const past    = d.day < streak;
            return (
              <div key={d.day} className={`daily-cell ${past?'daily-cell-past':''} ${isToday?'daily-cell-today':''}`}>
                <span className="daily-cell-icon">{d.icon}</span>
                <span className="daily-cell-day">День {d.day}</span>
                <span className="daily-cell-reward">{d.text}</span>
                {past && <span className="daily-cell-check">✓</span>}
              </div>
            );
          })}
        </div>
        {canClaim ? (
          <GameButton
            type="button"
            className="btn btn-gold"
            loading={claiming}
            debounceMs={800}
            onClick={onClaim}
          >
            Забрать награду за день {streak}
          </GameButton>
        ) : (
          <GameButton type="button" className="btn btn-gold" onClick={onClose}>Понятно</GameButton>
        )}
      </div>
    </div>
  );
}


// ── modals/OfflineIncomeModal.jsx ──
function OfflineIncomeModal({ offline, onClose }) {
  useBodyScrollLock(true);
  const hrs = Math.floor(offline.awaySeconds / 3600);
  const mins = Math.floor((offline.awaySeconds % 3600) / 60);
  const timeLabel = hrs > 0 ? `${hrs} ч ${mins} мин` : `${mins} мин`;

  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet" onClick={e => e.stopPropagation()}>
        <div className="sheet-handle" />
        <h3 className="daily-title">💤 Пока тебя не было…</h3>
        <p className="sheet-desc" style={{textAlign:'center'}}>Ты отсутствовал {timeLabel}. Твои владения продолжали работать:</p>
        <div className="offline-rewards">
          {offline.gold > 0     && <div className="offline-reward-row"><span>🪙</span><b>+{fmt(offline.gold)}</b></div>}
          {offline.wood > 0     && <div className="offline-reward-row"><span>🪵</span><b>+{fmt(offline.wood)}</b></div>}
          {offline.stone > 0    && <div className="offline-reward-row"><span>🪨</span><b>+{fmt(offline.stone)}</b></div>}
          {offline.iron > 0     && <div className="offline-reward-row"><span>⚙️</span><b>+{fmt(offline.iron)}</b></div>}
          {offline.crystals > 0 && <div className="offline-reward-row"><span>💎</span><b>+{fmt(offline.crystals)}</b></div>}
        </div>
        <GameButton type="button" className="btn btn-gold" onClick={onClose}>Забрать</GameButton>
      </div>
    </div>
  );
}


// ── modals/WelcomeTicketsModal.jsx ──
function WelcomeTicketsModal({ pulls, onDone }) {
  const [opened, setOpened] = useState([false, false, false]);
  const allOpened = opened.every(Boolean);

  function openTicket(i) {
    if (opened[i]) return;
    setOpened(prev => { const next = [...prev]; next[i] = true; return next; });
    if (navigator.vibrate) navigator.vibrate(40);
  }

  return (
    <div className="help-modal-overlay">
      <div className="welcome-tickets-sheet">
        <h2 className="welcome-tickets-title">🎁 Дары Алтаря</h2>
        <p className="sheet-desc">Тебе даровано три билета — открой каждый, чтобы узнать, кто откликнется на твой зов</p>

        <div className="welcome-tickets-row">
          {pulls.map((hero, i) => {
            const rarity = rarityOf(hero);
            const portrait = heroCodexPortraitSrc(hero);
            return (
              <button
                key={i}
                className={`welcome-ticket ${opened[i] ? 'welcome-ticket-opened' : ''}`}
                style={{ '--rarity-color': rarity.color, '--rarity-glow': rarity.glow }}
                onClick={() => openTicket(i)}
                disabled={opened[i]}
              >
                {!opened[i] ? (
                  <>
                    <span className="welcome-ticket-icon">⚜️</span>
                    <span className="welcome-ticket-label">Открыть</span>
                  </>
                ) : (
                  <>
                    <div className="welcome-ticket-portrait">
                      <img src={portrait} alt={hero.name} onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }} />
                    </div>
                    <p className="welcome-ticket-name">{hero.name}</p>
                  </>
                )}
              </button>
            );
          })}
        </div>

        {allOpened && (
          <button className="btn btn-gold" style={{marginTop:16}} onClick={onDone}>Начать путь ⚔️</button>
        )}
      </div>
    </div>
  );
}


// ── modals/ChestRewardModal.jsx ──
function BossChestOpenModal({ result, onClose }) {
  const drops = result?.drops || [];
  return (
    <div className="sheet-overlay sheet-overlay--chest sheet-overlay--boss-chest" onClick={onClose}>
      <div className="sheet chest-reward-sheet boss-chest-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="chest-reward-burst boss-chest-burst" aria-hidden>
          <span className="boss-chest-burst__glow" />
          <span className="boss-chest-burst__flash" />
          <span className="boss-chest-burst__icon">🎁</span>
        </div>
        <h3 className="chest-reward-title">Сундук открыт</h3>
        <p className="boss-chest-subtitle">{result?.chestName}</p>
        <div className="boss-chest-drops">
          {drops.map((d, i) => {
            const meta = CRAFT_MATERIALS[d.materialId] || { name: d.materialId, icon: '🧪', rarity: 'common' };
            const rarityMeta = MATERIAL_RARITY_META[meta.rarity] || MATERIAL_RARITY_META.common;
            return (
              <div
                key={`${d.materialId}-${i}`}
                className={`boss-chest-drop-card boss-chest-drop-card--${meta.rarity}`}
                style={{ '--drop-rarity-color': rarityMeta.color, '--drop-rarity-glow': rarityMeta.glow, '--reveal-delay': `${i * 0.1}s` }}
              >
                <span className="boss-chest-drop-card__icon">{meta.icon}</span>
                <div className="boss-chest-drop-card__info">
                  <span className="boss-chest-drop-card__name">{meta.name}</span>
                  <span className="boss-chest-drop-card__rarity">{rarityMeta.label}</span>
                </div>
                <b className="boss-chest-drop-card__count">+{d.count}</b>
              </div>
            );
          })}
        </div>
        <button type="button" className="btn btn-gold" style={{ width: '100%', marginTop: 12 }} onClick={onClose}>
          Забрать
        </button>
      </div>
    </div>
  );
}

function ChestRewardModal({ result, onClose, chestImg }) {
  const rewards = CHEST_REWARD_META.filter((m) => (result.rewards[m.key] || 0) > 0);
  return (
    <div className="sheet-overlay sheet-overlay--chest" onClick={onClose}>
      <div className="sheet chest-reward-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="chest-reward-burst" aria-hidden>
          {chestImg ? (
            <img src={chestImg} alt="" className="chest-reward-burst__img" />
          ) : (
            '🎁'
          )}
        </div>
        <h3 className="chest-reward-title">
          {result.chestName}{result.opened > 1 ? ` ×${result.opened}` : ''}
        </h3>
        <div className="chest-reward-list">
          {rewards.map((m, i) => (
            <div key={m.key} className="chest-reward-row" style={{ '--reveal-delay': `${i * 0.12}s` }}>
              <span className="chest-reward-row__icon">{m.icon}</span>
              <span className="chest-reward-row__label">{m.label}</span>
              <b className="chest-reward-row__val">+{fmt(result.rewards[m.key])}</b>
            </div>
          ))}
        </div>
        <button type="button" className="btn btn-gold" style={{ width: '100%', marginTop: 12 }} onClick={onClose}>
          Забрать
        </button>
      </div>
    </div>
  );
}


// ── modals/BackpackModal.jsx ──
function BackpackModal({ backpack, onClose, onDestroy }) {
  useBodyScrollLock(true);
  const entries = Object.entries(backpack || {}).filter(([, count]) => count > 0);
  const slotsUsed = entries.length;

  return (
    <div className="help-modal-overlay" onClick={onClose}>
      <div className="help-modal" style={{maxWidth:380, maxHeight:'80vh', overflowY:'auto'}} onClick={e=>e.stopPropagation()}>
        <GameButton type="button" variant="close" className="help-modal-close game-btn--icon-hit" onClick={onClose} aria-label="Закрыть">
          ✕
        </GameButton>
        <h3 className="help-modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          🃏 Карты героев
          <InfoTip helpId="hero.cards" title="Карты героев" />
        </h3>
        <p className="amulet-slots-count">Дубликаты для слияния: {slotsUsed}</p>

        {entries.length === 0 && <p className="empty-text">Нет карт — дубликаты героев появятся после призыва</p>}

        <div className="backpack-list">
          {entries.map(([tid, count]) => {
            const catalogHero = HEROES_CATALOG.find(c => c.templateId === tid);
            const local = HERO_LOCAL[tid] || {};
            const canDestroy = catalogHero && !['epic', 'legendary', 'mythic', 'gold'].includes(normalizeHeroRarity(catalogHero.rarity));
            return (
              <div key={tid} className="backpack-row">
                <div className="backpack-row-img">
                  {local.portrait ? <img src={local.portrait} alt="" /> : <span>⚔️</span>}
                </div>
                <div className="backpack-row-info">
                  <p className="backpack-row-name">{catalogHero?.name || tid}</p>
                  <p className="backpack-row-count">×{count} карт</p>
                </div>
                {canDestroy ? (
                  <button className="btn-tiny" onClick={() => onDestroy(tid, 1)}>Разрушить (+15🧪)</button>
                ) : (
                  <span className="backpack-locked-tag">только слияние</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}


// ── tabs/castle/index.jsx ──
function HubSquadCard({ hero, status, onClick }) {
  const img = hero ? heroThumbSrc(hero.templateId) : null;
  return (
    <button
      type="button"
      className={`hub-squad-card ${hero ? 'hub-squad-card--filled' : ''}`}
      onClick={onClick}
    >
      <div className="hub-squad-card__frame">
        {hero ? (
          <img
            className="hub-squad-card__avatar"
            src={img}
            alt=""
            onError={(e) => {
              e.target.src = '/images/heroes/placeholder.png';
            }}
          />
        ) : (
          <span className="hub-squad-card__empty">＋</span>
        )}
      </div>
      {hero ? (
        <>
          <span className="hub-squad-card__lvl">Ур. {hero.level}</span>
          <span className="hub-squad-card__status">
            <span className="hub-squad-card__status-icon">📍</span>
            {status}
          </span>
        </>
      ) : (
        <span className="hub-squad-card__placeholder">Пусто</span>
      )}
    </button>
  );
}

function CastleHubScreen({
  onNavigate,
  onNavigateTo,
  progressGoals,
  onDailyClaimOpen,
  onQuestClaim,
  claimingQuestId,
  lordLevel,
  lordNick,
  lord,
  lordAvatarSrc,
  resources,
  income,
  heroes,
  activeSquad,
  onOpenMail,
  userId,
  solana,
  onUserUpdate,
  power = 0,
  vip,
  vipNotify = false,
}) {
  const { t } = useI18n();
  const squadHeroes = activeSquad.map((uid) => heroes.find((h) => h.uid === uid) || null);

  function heroStatus(hero) {
    if (activeSquad.includes(hero.uid)) return t('hub.heroInSquad');
    return t('hub.heroInCastle');
  }

  return (
    <div className="castle-hub">
      <div className="castle-hub__bg" aria-hidden>
        <img
          className="castle-hub__bg-img"
          src="/images/backgrounds/home-hub-bg.webp"
          alt=""
          draggable={false}
          decoding="async"
        />
      </div>
      <Suspense fallback={null}>
        <LazyHomeHubAtmosphere />
      </Suspense>
      <div className="castle-hub__bg-city" aria-hidden />
      <div className="castle-hub__vignette" aria-hidden />

      <header className="castle-hub__top">
        <div className="castle-hub__profile-col">
          <HubProfileCard
            lord={lord}
            lordNick={lordNick}
            lordAvatarSrc={lordAvatarSrc}
            power={power}
            vip={vip}
            vipNotify={vipNotify}
            onProfileClick={() => onNavigate('profile')}
          />
        </div>

        <div className="castle-hub__resources-wrap">
          <ResourceBar resources={resources} income={income} variant="hub" />
        </div>

        <div className="castle-hub__wallet">
          <WalletConnectChip
            userId={userId}
            solana={solana}
            onUserUpdate={onUserUpdate}
            onOpenWallet={() => onNavigate('wallet')}
          />
        </div>

        {progressGoals && (
          <div className="castle-hub__progress-panel">
            <ProgressGoalsPanel
              primary={progressGoals.primary}
              stats={progressGoals.stats}
              onNavigate={(tab, subView) => onNavigateTo(tab, subView)}
              onDailyClaim={onDailyClaimOpen}
              onQuestClaim={onQuestClaim}
              claimingQuestId={claimingQuestId}
              collapsible
              compact
              narrow
            />
          </div>
        )}
      </header>

      <aside className="castle-hub__squad-panel" data-testid="hub-squad-panel">
        <p className="castle-hub__squad-title">{t('hub.squad')}</p>
        <div className="castle-hub__squad-slots">
          {[0, 1, 2].map((i) => {
            const hero = squadHeroes[i];
            return (
              <HubSquadCard
                key={i}
                hero={hero}
                status={hero ? heroStatus(hero) : null}
                onClick={() => onNavigate('heroes')}
              />
            );
          })}
        </div>
      </aside>

      <nav className="castle-hub__side-left">
        {HOME_LEFT_NAV.map((b) => (
          <button
            key={b.key}
            type="button"
            className="castle-hub__side-btn"
            data-testid={b.key === 'battle' ? 'hub-arena-btn' : undefined}
            onClick={() => onNavigate(b.key)}
          >
            <span className="castle-hub__side-icon-wrap">
              <NavIcon src={b.img} alt="" />
            </span>
            <span className="castle-hub__side-label">{t(`hub.${b.key}`)}</span>
          </button>
        ))}
      </nav>

      <button type="button" className="castle-hub__title-block" onClick={() => onNavigate('castle')}>
        <h1 className="castle-hub__title">{t('hub.title')}</h1>
        <p className="castle-hub__subtitle">{t('hub.subtitle')}</p>
        <span className="castle-hub__title-hint">{t('hub.titleHint')}</span>
      </button>

      <div className="castle-hub__float-actions">
        {HOME_FLOAT_ACTIONS.map((action) => (
          <div key={action.key} className="castle-hub__float-wrap">
            <button
              type="button"
              className="castle-hub__float-btn"
              onClick={() => (action.key === 'mail' ? onOpenMail() : onNavigate(action.key))}
              title={action.label}
              aria-label={action.label}
            >
              <span className="castle-hub__float-icon">
                {action.img ? <NavIcon src={action.img} alt="" /> : action.icon}
              </span>
            </button>
            <span className="castle-hub__float-caption">{t(`hub.${action.key}`)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
function CastleMapBuilding({ building, onClick, expeditionReady }) {
  const [pressed, setPressed] = useState(false);
  const isBeacon = building.id === 'beacon';

  return (
    <button
      className={`map-building ${pressed ? 'map-building-pressed' : ''} ${isBeacon && expeditionReady ? 'map-building-ready' : ''}`}
      style={{
        left: building.x, top: building.y,
        width: building.w, height: building.h,
        '--bld-glow': building.glow,
      }}
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => { setPressed(false); onClick(building); }}
      onPointerLeave={() => setPressed(false)}
    >
      {/* Тень под зданием */}
      <div className="map-bld-shadow" />

      {/* Изображение здания */}
      <div className="map-bld-img">
        <img
          src={building.img}
          alt={building.name}
          onError={e => { e.target.style.display = 'none'; e.target.nextSibling.style.display = 'flex'; }}
        />
        {/* Fallback если нет картинки */}
        <div className="map-bld-fallback" style={{ display: 'none' }}>
          <span>{building.icon}</span>
        </div>
      </div>

      {/* Бейдж действия */}
      {building.badge && (
        <div className="map-bld-badge">{building.badge}</div>
      )}

      {/* Надпись */}
      <div className="map-bld-label">
        <span className="map-bld-name">{building.name}</span>
      </div>

      {/* Пульс если экспедиция готова */}
      {isBeacon && expeditionReady && (
        <div className="map-bld-pulse" />
      )}
    </button>
  );
}

// ============================================================
//  ЗАМОК — Улучшения зданий + Витрина существ
// ============================================================

function QueueTimer({ finishAt, label, onSpeedup, resources }) {
  const [secLeft, setSecLeft] = useState(Math.max(0, Math.round((finishAt - Date.now())/1000)));

  useEffect(() => {
    const t = setInterval(() => {
      setSecLeft(Math.max(0, Math.round((finishAt - Date.now())/1000)));
    }, 1000);
    return () => clearInterval(t);
  }, [finishAt]);

  const h = Math.floor(secLeft / 3600);
  const m = Math.floor((secLeft % 3600) / 60);
  const s = secLeft % 60;
  const timeLabel = h > 0 ? `${h}ч ${m}м` : m > 0 ? `${m}м ${s}с` : `${s}с`;
  const speedupCost = Math.max(5, Math.ceil(secLeft / 60) * 2);

  return (
    <div className="queue-timer">
      <div className="queue-timer-info">
        <span className="queue-timer-label">⏳ {label}</span>
        <span className="queue-timer-time">{secLeft > 0 ? timeLabel : 'Готово!'}</span>
      </div>
      {secLeft > 0 && (
        <button className="queue-speedup-btn" disabled={(resources.crystals||0) < speedupCost} onClick={onSpeedup}>
          ⚡ Ускорить за {speedupCost} 💎
        </button>
      )}
    </div>
  );
}

function CastleUpgradesSection({ buildings, resources, onUpgrade, castleLevel, constructionDiscount, constructionQueue, onSpeedupConstruction, onGoCastleUpgrade }) {
  const castleCap = (castleLevel || 1) * 4;

  return (
    <div className="cu-list">
      {constructionQueue?.type === 'building' && (
        <QueueTimer
          finishAt={constructionQueue.finishAt}
          label={`Стройка: ${CASTLE_UPGRADES.find(u=>u.id===constructionQueue.key)?.name || constructionQueue.key}`}
          onSpeedup={onSpeedupConstruction}
          resources={resources}
        />
      )}
      {constructionQueue?.type === 'castle' && (
        <p className="cds-hint">🏰 Замок сейчас прокачивается — стройка зданий недоступна</p>
      )}
      {CASTLE_UPGRADES.map(upg => {
        const lvl  = buildings[upg.id]?.level || 1;
        const rawCost = buildingUpgradeCostDisplay(lvl);
        const cost = Math.round(rawCost * (1 - (constructionDiscount || 0)));
        const maxed = lvl >= 20;
        const gated = lvl >= castleCap;
        const busy  = !!constructionQueue;
        const canAfford = !gated && !busy && (resources[upg.resource] || 0) >= cost;

        return (
          <div key={upg.id} className="cu-card" style={{ '--cu-color': upg.color }}>
            <div className="cu-card-left">
              <div className="cu-icon-wrap">
                <span className="cu-icon">{upg.icon}</span>
                <span className="cu-lvl-badge">Ур.{lvl}</span>
              </div>
              <div className="cu-info">
                <p className="cu-name">{upg.name}</p>
                <p className="cu-desc">{upg.desc}</p>
                <p className="cu-bonus">{upg.bonus(lvl)}</p>
              </div>
            </div>
            <div className="cu-right">
              {/* Прогресс-бар уровня */}
              <div className="cu-progress">
                <div className="cu-progress-fill" style={{ width:`${(lvl/20)*100}%`, background: upg.color }} />
              </div>
              {maxed ? (
                <span className="cu-maxed">МАКС</span>
              ) : gated ? (
                <button
                  type="button"
                  className="cu-gated cu-gated-btn"
                  onClick={() => onGoCastleUpgrade?.(requiredCastleLevelForBuilding(lvl))}
                >
                  🔒 Замок {requiredCastleLevelForBuilding(lvl)} ур. →
                </button>
              ) : (
                <button
                  className={`cu-btn ${canAfford ? 'cu-btn-active' : 'cu-btn-locked'}`}
                  onClick={() => canAfford && onUpgrade(upg.id)}
                  disabled={!canAfford}
                >
                  <NavIcon src={RES_ICON_PATHS[upg.resource]} alt="" className="cu-btn__res-icon" />
                  {fmt(cost)}
                  {constructionDiscount > 0 && rawCost !== cost && (
                    <s className="cu-cost-orig"> {fmt(rawCost)}</s>
                  )}
                </button>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CastleDisplaySection({ heroes, displaySlots, onAssign, castleLevel }) {
  const [pickingSlot, setPickingSlot] = useState(null);
  const unlockedCount = Math.min(DISPLAY_SLOTS.length, 2 + (castleLevel - 1) * 2); // 2 слота за уровень замка

  function getBoostValue(slotDef, heroUid) {
    if (!heroUid) return 0;
    const hero = heroes.find(h => h.uid === heroUid);
    if (!hero) return 0;
    const stat = (hero.stats || {})[slotDef.boost] || 0;
    return Math.floor(stat / 3); // усилено — раньше было /8, слоты теперь ощутимо мощнее
  }

  return (
    <div className="cds-wrap">
      <p className="cds-hint">Поставь героев в слоты — они дадут постоянные бонусы всему замку</p>

      <div className="cds-grid">
        {DISPLAY_SLOTS.map((slot, idx) => {
          const isLocked     = idx >= unlockedCount;
          const assignedUid  = displaySlots[slot.id] || null;
          const assignedHero = heroes.find(h => h.uid === assignedUid);
          const boostVal     = getBoostValue(slot, assignedUid);
          const local        = assignedHero ? (HERO_LOCAL[assignedHero.templateId] || {}) : null;
          const portrait     = local?.portrait || null;

          if (isLocked) {
            return (
              <div key={slot.id} className="cds-slot cds-slot-locked">
                <span className="cds-slot-lock-icon">🔒</span>
                <p className="cds-slot-name">Замок {requiredCastleLevelForDisplaySlot(idx)} ур.</p>
              </div>
            );
          }

          return (
            <button
              key={slot.id}
              className={`cds-slot ${assignedHero ? 'cds-slot-filled' : 'cds-slot-empty'}`}
              style={{ '--slot-color': slot.color }}
              onClick={() => setPickingSlot(slot.id)}
            >
              {/* Иконка типа буста */}
              <div className="cds-slot-type">
                <span>{slot.icon}</span>
              </div>

              {/* Портрет или пустое */}
              <div className="cds-slot-portrait">
                {assignedHero ? (
                  portrait
                    ? <img src={portrait} alt={assignedHero.name} />
                    : <span className="cds-slot-emoji">{local?.element || '⚔️'}</span>
                ) : (
                  <span className="cds-slot-plus">＋</span>
                )}
              </div>

              {/* Инфо */}
              <p className="cds-slot-name">
                {assignedHero ? assignedHero.name.split(' ')[0] : slot.name}
              </p>
              <p className="cds-slot-desc">
                {assignedHero
                  ? <span style={{color: slot.color}}>+{boostVal}% {slot.desc}</span>
                  : <span style={{opacity:0.5}}>{slot.desc}</span>
                }
              </p>
            </button>
          );
        })}
      </div>

      {/* Итоговые бонусы */}
      {Object.values(displaySlots).some(Boolean) && (
        <div className="cds-total">
          <p className="cds-total-title">⚡ Активные бонусы замка</p>
          {DISPLAY_SLOTS.map(slot => {
            const val = getBoostValue(slot, displaySlots[slot.id]);
            if (!val) return null;
            return (
              <div key={slot.id} className="cds-total-row">
                <span>{slot.icon} {slot.name}</span>
                <span style={{color:slot.color}}>+{val}% {slot.desc}</span>
              </div>
            );
          })}
        </div>
      )}

      {/* Пикер героя */}
      {pickingSlot !== null && (
        <div className="sheet-overlay" onClick={() => setPickingSlot(null)}>
          <div className="sheet" onClick={e => e.stopPropagation()}>
            <div className="sheet-handle" />
            <h3 style={{fontFamily:'Cinzel',color:'var(--gold-bright)',margin:'0 0 6px'}}>
              {DISPLAY_SLOTS.find(s=>s.id===pickingSlot)?.icon} Выбери героя для витрины
            </h3>
            <p style={{fontSize:11,color:'var(--text-dim)',margin:'0 0 12px'}}>
              {DISPLAY_SLOTS.find(s=>s.id===pickingSlot)?.desc}
            </p>
            <div className="heroes-grid" style={{maxHeight:'55vh',overflowY:'auto'}}>
              <button className="hero-card" style={{justifyContent:'center',alignItems:'center',minHeight:70}}
                onClick={() => { onAssign(pickingSlot, null); setPickingSlot(null); }}>
                <span style={{fontSize:20}}>✕ Убрать</span>
              </button>
              {[...heroes].sort((a,b) => {
                const slot = DISPLAY_SLOTS.find(s=>s.id===pickingSlot);
                return (b.stats?.[slot?.boost]||0) - (a.stats?.[slot?.boost]||0);
              }).map(h => {
                const slot  = DISPLAY_SLOTS.find(s=>s.id===pickingSlot);
                const boost = Math.floor(((h.stats?.[slot?.boost]||0)/8));
                return (
                  <HeroCard key={h.uid} hero={h}
                    selected={Object.values(displaySlots).includes(h.uid)}
                    onClick={() => { onAssign(pickingSlot, h.uid); setPickingSlot(null); }}
                  />
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================
//  ИССЛЕДОВАТЕЛЬСКИЙ ИНСТИТУТ
// ============================================================
function AmuletsSection({ userId, resources, onUserUpdate, lordLevel }) {
  const [data, setData] = useState(null);
  const [msg, setMsg]   = useState('');

  const load = useCallback(async () => {
    try {
      const d = await api(`/api/amulets/list/${userId}`);
      setData(d);
    } catch (e) { setMsg(e.message); }
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  async function handleUpgrade(amuletId) {
    try {
      const res = await api('/api/amulets/upgrade', { userId, amuletId, lordLevel });
      onUserUpdate(res.user);
      setMsg('✅ Амулет усилен!');
      setTimeout(() => setMsg(''), 1500);
      load();
    } catch (e) { setMsg(e.message); setTimeout(() => setMsg(''), 2500); }
  }

  if (!data) return <p className="empty-text">Загрузка…</p>;

  const RES_ICON = { gold:'🪙', wood:'🪵', stone:'🪨', crystals:'💎' };

  return (
    <div className="relics-wrap">
      <p className="cds-hint">Амулеты не дают статы — только боевые способности. Занимают общий пул из {data.maxSlots} мест.</p>
      <p className="amulet-slots-count">Занято мест: {data.slotsUsed} / {data.maxSlots}</p>
      {msg && <p className="forge-msg">{msg}</p>}
      <div className="relics-list">
        {data.amulets.map(a => {
          const locked = a.level === 0 && lordLevel < a.unlockLordLevel;
          const noSlots = a.level === 0 && (data.slotsUsed + a.slots > data.maxSlots);
          return (
            <div key={a.id} className={`relic-card ${locked || noSlots ? 'relic-card-locked' : ''}`}>
              <span className="relic-icon">{a.icon}</span>
              <div className="relic-info">
                <p className="relic-name">
                  {a.name} <span className="institute-tier">Ур.{a.level}/{a.maxLevel}</span>
                  <span className="relic-slot-tag"> · {a.slots} {a.slots===1?'место':'места'}</span>
                </p>
                <p className="relic-desc">{a.level > 0 ? a.desc : 'Ещё не куплен'}</p>
                {a.level >= a.maxLevel && <p className="relic-bonus100">{a.bonusAtMax}</p>}
                {locked && <p className="relic-locked-msg">🔒 Нужен Лорд {a.unlockLordLevel} уровня</p>}
                {!locked && noSlots && <p className="relic-locked-msg">🔒 Не хватает мест ({a.slots} нужно)</p>}
              </div>
              {a.maxed ? (
                <span className="cu-maxed">МАКС</span>
              ) : (
                <button className="btn-tiny" disabled={locked || noSlots || (resources[a.costRes]||0) < a.nextCost}
                  onClick={() => handleUpgrade(a.id)}>
                  {RES_ICON[a.costRes]} {fmt(a.nextCost)}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function InstituteSection({ userId, resources, onUserUpdate, researchQueue, onSpeedupResearch, onGoCastleUpgrade }) {
  const [data, setData] = useState(null);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    try {
      const d = await api(`/api/research/list/${userId}`);
      setData(d);
    } catch (e) { setMsg(e.message); }
  }, [userId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!researchQueue) load(); }, [researchQueue]); // после завершения — обновить список

  async function handleUpgrade(nodeId) {
    try {
      const res = await api('/api/research/upgrade', { userId, nodeId });
      onUserUpdate(res.user);
      setMsg('✅ Исследование начато!');
      setTimeout(() => setMsg(''), 1500);
      load();
    } catch (e) { setMsg(e.message); setTimeout(() => setMsg(''), 2000); }
  }

  if (!data) return <p className="empty-text">Загрузка…</p>;

  if (!data.unlocked) {
    return (
      <div className="institute-locked">
        <span className="institute-locked-icon">🔬</span>
        <p>Институт откроется на {data.unlockCastleLevel} уровне Замка</p>
        <p className="cds-hint">Улучшайте Замок на главном экране раздела «Замок»</p>
        {onGoCastleUpgrade && (
          <button type="button" className="btn btn-gold institute-locked-btn" onClick={onGoCastleUpgrade}>
            🏰 Улучшить Замок
          </button>
        )}
      </div>
    );
  }

  const RES_ICON = { gold:'🪙', wood:'🪵', stone:'🪨' };

  return (
    <div className="institute-wrap">
      <p className="cds-hint">Постоянные улучшения на всю игру — качаются один раз, работают всегда</p>
      {msg && <p className="forge-msg">{msg}</p>}
      {researchQueue && (
        <QueueTimer
          finishAt={researchQueue.finishAt}
          label={`Исследование: ${data.nodes.find(n=>n.id===researchQueue.nodeId)?.name || researchQueue.nodeId}`}
          onSpeedup={onSpeedupResearch}
          resources={resources}
        />
      )}
      {(data.categories || []).map(cat => {
        const nodesInCat = data.nodes.filter(n => n.category === cat.id);
        if (!nodesInCat.length) return null;
        return (
          <div key={cat.id} className="institute-category">
            <h4 className="institute-category-title">{cat.icon} {cat.name}</h4>
            <div className="institute-list">
              {nodesInCat.map(node => (
                <div key={node.id} className="institute-card">
                  <span className="institute-icon">{node.icon}</span>
                  <div className="institute-info">
                    <p className="institute-name">{node.name} <span className="institute-tier">{node.tier}/{node.maxTier}</span></p>
                    <p className="institute-desc">{node.desc}</p>
                    <p className="institute-effect">Сейчас: +{Math.round(node.currentEffect*100)}%</p>
                  </div>
                  {node.maxed ? (
                    <span className="cu-maxed">МАКС</span>
                  ) : (
                    <button
                      className="btn-tiny"
                      disabled={!!researchQueue || (resources[node.costRes]||0) < node.nextCost}
                      onClick={() => handleUpgrade(node.id)}
                    >
                      {RES_ICON[node.costRes]} {fmt(node.nextCost)}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function CastleRoomShell({ titleImg, title, bg, roomKey, onBack, helpId, helpTitle, helpChildren, children }) {
  return (
    <div className={`castle-room${roomKey ? ` castle-room--${roomKey}` : ''}`}>
      <div className="castle-room__bg" style={layeredSceneBgStyle(bg)} aria-hidden />
      {roomKey && <TorchFlames preset={roomKey} className="torch-flames--room" />}
      <div className="castle-room__overlay" aria-hidden />
      <div className="castle-room__content">
        <button type="button" className="castle-room__back" onClick={onBack}>‹ Назад в замок</button>
        {title && (
          <TabTitleRow titleImg={titleImg} title={title} helpId={helpId} helpTitle={helpTitle || title}>
            {helpChildren}
          </TabTitleRow>
        )}
        <div className="castle-room__panel">{children}</div>
      </div>
    </div>
  );
}

function CastleTreasuryPanel({ treasury, resources, userId, onUserUpdate, onError, castleInvestment }) {
  const [busy, setBusy] = useState(false);
  const [batch, setBatch] = useState(2000);

  if (!treasury) return null;

  async function donate(resType) {
    if (busy) return;
    const amount = Math.floor(batch);
    const have = resources?.[resType] || 0;
    if (amount < treasury.minBatch || have < amount) return;
    setBusy(true);
    try {
      const data = await api('/api/castle/donate', { userId, resType, amount });
      onUserUpdate(data.user);
    } catch (e) {
      onError?.(e);
    }
    setBusy(false);
  }

  async function claimMilestone(milestoneId) {
    if (busy) return;
    setBusy(true);
    try {
      const data = await api('/api/castle/treasury/claim', { userId, milestoneId });
      onUserUpdate(data.user);
    } catch (e) {
      onError?.(e);
    }
    setBusy(false);
  }

  return (
    <div className="castle-treasury-card">
      <div className="castle-treasury-card__head">
        <h3 className="castle-treasury-card__title">🏛️ Казна альянса</h3>
        <span className="castle-treasury-card__pts">{treasury.points} очк. / нед.</span>
      </div>
      <p className="castle-treasury-card__hint">
        Пожертвуй излишки дерева и камня — очки казны, опыт лорда и недельные награды. При переполнении склада часть пассивного дохода автоматически уходит в казну. Лимит {fmt(treasury.dailyCap)} в день на ресурс.
      </p>
      <div className="castle-treasury-card__batch">
        <label className="castle-treasury-card__batch-label">Партия</label>
        <input
          type="range"
          min={treasury.minBatch}
          max={10000}
          step={500}
          value={Math.min(batch, 10000)}
          onChange={(e) => setBatch(Number(e.target.value))}
        />
        <span>{fmt(batch)}</span>
      </div>
      <div className="castle-treasury-card__actions">
        <button type="button" className="btn-tiny" disabled={busy || (resources?.wood || 0) < batch} onClick={() => donate('wood')}>
          🪵 {fmt(batch)}
        </button>
        <button type="button" className="btn-tiny" disabled={busy || (resources?.stone || 0) < batch} onClick={() => donate('stone')}>
          🪨 {fmt(batch)}
        </button>
      </div>
      {castleInvestment && (
        <div className="castle-treasury-card__invest">
          {castleInvestment.active ? (
            <span>📈 Инвестиция: +{Math.round((castleInvestment.bonus || 0) * 1000) / 10}% дохода · {Math.ceil((castleInvestment.msRemaining || 0) / 3600000)}ч</span>
          ) : (
            <button type="button" className="btn-tiny" disabled={busy || (resources?.gold || 0) < (castleInvestment.costGold || 4000)}
              onClick={async () => {
                setBusy(true);
                try {
                  const data = await api('/api/castle/invest', { userId });
                  onUserUpdate(data.user);
                } catch (e) { onError?.(e); }
                setBusy(false);
              }}>
              Инвестировать {fmt(castleInvestment.costGold || 4000)}🪙 → +{Math.round((castleInvestment.bonus || 0.0125) * 1000) / 10}% дохода на 24ч
            </button>
          )}
        </div>
      )}
      <div className="castle-treasury-card__milestones">
        {treasury.milestones?.map((m) => (
          <div key={m.id} className={`castle-treasury-milestone ${m.claimed ? 'castle-treasury-milestone--claimed' : ''}`}>
            <span className="castle-treasury-milestone__pts">{m.points} очк.</span>
            <span className="castle-treasury-milestone__reward">
              {m.reward.gold ? `${fmt(m.reward.gold)}🪙 ` : ''}
              {m.reward.crystals ? `${m.reward.crystals}💎 ` : ''}
              {m.reward.iron ? `${m.reward.iron}⚙️ ` : ''}
              {m.reward.heroDust ? `${m.reward.heroDust} пыли` : ''}
            </span>
            {m.claimable && (
              <button type="button" className="btn-tiny castle-treasury-milestone__claim" disabled={busy} onClick={() => claimMilestone(m.id)}>
                Забрать
              </button>
            )}
            {m.claimed && <span className="castle-treasury-milestone__done">✓</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

function CastleHubTab({
  onOpenRoom,
  onNavigate,
  onStartExpedition,
  onClaimExpedition,
  expedition,
  expeditionTimeLeft,
  castleLevel,
  resources,
  onCastleUpgrade,
  constructionQueue,
}) {
  const castleUpgradeCost = castleUpgradeCostDisplay(castleLevel);
  const castleMaxed = (castleLevel || 1) >= 5;

  function openRoom(room) {
    if (room.navigate) {
      onNavigate(room.navigate);
      return;
    }
    onOpenRoom(room.key);
  }

  return (
    <div className="castle-hub-tab">
      <div className="castle-hub-tab__bg" aria-hidden />
      <Suspense fallback={null}>
        <LazyHomeHubAtmosphere className="home-hub-atmosphere--tab" />
      </Suspense>
      <div className="castle-hub-tab__overlay" aria-hidden />
      <div className="castle-hub-tab__content">
        <TabTitleRow titleImg={TAB_ICONS.castle} title="Замок" helpId="tabs.castle" />

        <div className="castle-level-card">
          <div className="castle-level-left">
            <span className="castle-level-icon-wrap">
              <NavIcon src={TAB_ICONS.castle} alt="" className="castle-level-icon-img" />
            </span>
            <div>
              <p className="castle-level-title">Замок {castleLevel || 1} уровня</p>
              <p className="castle-level-sub">Открывает новые улучшения зданий и Витрины</p>
            </div>
          </div>
          {castleMaxed ? (
            <span className="cu-maxed">МАКС</span>
          ) : constructionQueue?.type === 'castle' ? null : (
            <button
              className="btn-tiny castle-level-upgrade-btn"
              disabled={!!constructionQueue || (resources.gold || 0) < castleUpgradeCost}
              onClick={onCastleUpgrade}
            >
              Улучшить · 🪙 {fmt(castleUpgradeCost)}
            </button>
          )}
        </div>

        {expedition.active ? (
          <div className={`castle-expedition-bar ${expedition.ready ? 'ced-ready' : ''}`}>
            <span>🚩 Поход героев</span>
            {expedition.ready
              ? <button className="btn-tiny" type="button" onClick={onClaimExpedition}>Забрать награду</button>
              : <span className="ced-timer">⏱ {expeditionTimeLeft}</span>}
          </div>
        ) : (
          <button type="button" className="castle-expedition-start" onClick={onStartExpedition}>
            🚩 Отправить героев в поход
          </button>
        )}

        <div className="castle-rooms-grid">
          {CASTLE_ROOMS.map((room) => (
            <button key={room.key} type="button" className="castle-room-card" onClick={() => openRoom(room)}>
              <span className="castle-room-card__icon-wrap">
                <NavIcon src={room.img} alt="" className="castle-room-card__icon" />
              </span>
              <span className="castle-room-card__label">{room.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

function AltarSummonButton({ count, resources, onSummon, busy }) {
  const costs = count === 10 ? SUMMON_COST.multi : SUMMON_COST.single;
  const cards = resources?.summonCards || 0;
  const crystals = resources?.crystals || 0;
  const useCards = cards >= costs.cards;
  const canAfford = useCards ? true : crystals >= costs.crystals;
  const label = count === 10 ? 'Призвать ×10' : 'Призвать';
  const disabled = busy || !canAfford;
  const hint = disabled ? altarSummonDisabledReason({ busy, canAfford, count }) : null;

  return (
    <div className="altar-summon-btn-wrap">
      <GameButton
        type="button"
        className={`altar-summon-btn ${count === 10 ? 'altar-summon-btn--multi' : ''} ${!canAfford ? 'altar-summon-btn--disabled' : ''}`}
        disabled={disabled}
        loading={busy}
        debounceMs={600}
        onClick={() => onSummon(count)}
      >
        <span className="altar-summon-btn__label">{label}</span>
        <span className="altar-summon-btn__cost">
          {useCards ? (
            <>
              <img src={RES_ICON_PATHS.summonCards} alt="" className="altar-summon-btn__icon" />
              <span>{cards}/{costs.cards}</span>
            </>
          ) : (
            <>
              <span className="altar-summon-btn__gem">💎</span>
              <span>{crystals}/{costs.crystals}</span>
            </>
          )}
        </span>
      </GameButton>
      <DisabledCtaHint reason={hint} />
    </div>
  );
}

function AltarPanel({ onSummon, onBack, lastPulls, onDismissPulls, resources, summonPity = 0, heroes = [] }) {
  const [altarTab, setAltarTab] = useState('summon');
  const [busy, setBusy] = useState(false);
  const ownedTemplateIds = useMemo(() => new Set((heroes || []).map((h) => h.templateId)), [heroes]);
  const pityLeft = Math.max(0, SUMMON_PITY_MAX - (summonPity % SUMMON_PITY_MAX));
  const pityPct = Math.min(100, Math.round(((summonPity % SUMMON_PITY_MAX) / SUMMON_PITY_MAX) * 100));

  async function handleSummon(count) {
    setBusy(true);
    try {
      await onSummon(count);
    } finally {
      setBusy(false);
    }
  }

  if (lastPulls && lastPulls.length > 0) {
    return (
      <div className="altar-screen altar-screen--reveal" data-testid="altar-panel">
        <SummonReveal pulls={lastPulls} title="Результат призыва" onDone={onDismissPulls}
          onAgain={() => handleSummon(lastPulls.length)} />
      </div>
    );
  }

  return (
    <div className="altar-screen" data-testid="altar-panel">
      <div className="altar-screen__backdrop" aria-hidden="true">
        <TorchFlames preset="altar" />
      </div>

      <div className="altar-screen__content">
        <div className="altar-screen__header">
          <button type="button" className="altar-screen__back" onClick={onBack}>‹</button>
          <h2 className="altar-screen__title">Призыв</h2>
          <div className="altar-screen__wallet">
            <div className="altar-wallet-chip" title="Карты призыва">
              <img src={RES_ICON_PATHS.summonCards} alt="" />
              <span>{resources?.summonCards || 0}</span>
            </div>
            <div className="altar-wallet-chip" title="Алмазы">
              <img src={RES_ICON_PATHS.crystals} alt="" onError={(e) => { e.target.outerHTML = '💎'; }} />
              <span>{resources?.crystals || 0}</span>
            </div>
          </div>
          <HelpButton helpId="tabs.altar" title="Алтарь — призыв героев" className="help-btn--on-dark" />
        </div>

        <div className="altar-tabs altar-tabs--compact">
          <button type="button" className={`altar-tab-btn altar-tab-btn--img ${altarTab === 'summon' ? 'altar-tab-active' : ''}`}
            onClick={() => setAltarTab('summon')}>
            <NavIcon src={TAB_ICONS.altar} alt="" className="altar-tab-btn__icon" />
            <span>Призыв</span>
          </button>
          <button type="button" className={`altar-tab-btn altar-tab-btn--img ${altarTab === 'codex' ? 'altar-tab-active' : ''}`}
            onClick={() => setAltarTab('codex')}>
            <NavIcon src={uiAsset('/images/ui/heroes-codex-book.png')} alt="" className="altar-tab-btn__icon" />
            <span>Сборник</span>
          </button>
        </div>

        {altarTab === 'summon' ? (
          <>
            <div className="altar-portrait">
              <div className="altar-portrait__frame">
                <img src={ALTAR_PORTRAIT} alt="" className="altar-portrait__img" draggable={false} />
                <div className="altar-portrait__shine" aria-hidden="true" />
              </div>
            </div>

            <div className="altar-pity">
              <div className="altar-pity__bar">
                <div className="altar-pity__fill" style={{ width: `${Math.max(pityPct, pityPct > 0 ? 3 : 0)}%` }} />
                <span className="altar-pity__chest">🎁</span>
              </div>
              <span className="altar-pity__label">{summonPity % SUMMON_PITY_MAX}/{SUMMON_PITY_MAX}</span>
            </div>

            <div className="altar-guarantee">
              <p className="altar-guarantee__main">
                {pityLeft <= 1
                  ? 'Следующий призыв — гарантированный легендарный герой!'
                  : <>Накоплено <b>{SUMMON_PITY_MAX}</b> призывов — гарантированный легендарный герой</>}
              </p>
              {pityLeft > 1 && (
                <p className="altar-guarantee__sub">
                  Ещё {pityLeft} {pityLeft < 5 ? 'призыва' : 'призывов'} до гарантии
                </p>
              )}
            </div>

            <div className="altar-summon-row">
              <AltarSummonButton count={1} resources={resources} onSummon={handleSummon} busy={busy} />
              <AltarSummonButton count={10} resources={resources} onSummon={handleSummon} busy={busy} />
            </div>
          </>
        ) : (
          <div className="altar-codex-wrap">
            <HeroCodex ownedTemplateIds={ownedTemplateIds} />
          </div>
        )}
      </div>
    </div>
  );
}


// ── tabs/battle/index.jsx ──
function BattleAnimationView(props) {
  return (
    <Suspense fallback={
      <div className="battle-scene battle-scene--loading" aria-busy="true">
        <p className="battle-scene__loading-msg">⚔️ Подготовка арены…</p>
      </div>
    }>
      <BattleScene
        {...props}
        heroesCatalog={HEROES_CATALOG}
        heroAssets={HERO_LOCAL}
        fmt={fmt}
      />
    </Suspense>
  );
}

function WavesResultView({ result, onDone }) {
  return (
    <div className="battle-result battle-result--immersive">
      <div className="waves-result-sheet">
        <h2 className="waves-result-title">🌊 Волны боя</h2>
        <p className="waves-result-count">Пройдено волн: <b>{result.wavesWon}</b> / {result.maxWaves}</p>

        <div className="waves-result-list">
          {result.waves.map(w => (
            <div key={w.waveNum} className={`waves-result-row ${w.winner==='A' ? 'waves-row-win' : 'waves-row-lose'}`}>
              <span>Волна {w.waveNum}</span>
              <span>{w.winner==='A' ? '✅ Пройдена' : '❌ Провалена'}</span>
            </div>
          ))}
        </div>

        <div className="waves-result-reward">
          <p className="waves-result-reward-title">Награда:</p>
          <p>🪙 {fmt(result.reward.gold)} 🪵 {fmt(result.reward.wood)} 🪨 {fmt(result.reward.stone)}
            {result.reward.crystals > 0 && <> 💎 {fmt(result.reward.crystals)}</>}
          </p>
          {result.chestDrop && (
            <p className="battle-chest-drop">
              🎁 {result.chestDrop.name}{result.chestDrop.count > 1 ? ` ×${result.chestDrop.count}` : ''} — открой во вкладке «Сундук»
            </p>
          )}
        </div>

        <button className="btn btn-ghost waves-result-back" style={{width:'100%',marginTop:10}} onClick={onDone}>🏟 Вернуться на арену</button>
      </div>
    </div>
  );
}

function ownedHeroForCodex(owned) {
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

function BattleTeamPanel({ heroes, battleTeam }) {
  const teamHeroes = (battleTeam || []).map((uid) => heroes.find((h) => h.uid === uid) || null).filter(Boolean);
  const slots = squadFromBattleTeam(battleTeam);

  return (
    <div className="arena-hero-picker battle-team-panel">
      <div className="arena-hero-picker__head">
        <span className="arena-hero-picker__title">Боевой отряд</span>
        <span className="arena-hero-picker__count">{teamHeroes.length}/3</span>
      </div>
      <div className="arena-hero-picker__squad-frame">
        <div className="arena-hero-picker__slots">
          {[0, 1, 2].map((i) => {
            const h = slots[i] ? heroes.find((hero) => hero.uid === slots[i]) : null;
            const local = h ? (HERO_LOCAL[h.templateId] || {}) : {};
            const portrait = h ? heroCodexPortraitSrc(h) : null;
            const portraitStyle = h ? heroCodexPortraitStyle(h.templateId) : undefined;
            const frameClass = h ? heroCodexFrameClass(h) : null;
            return (
              <div
                key={i}
                className={`arena-hero-picker__slot arena-hero-picker__slot--readonly ${h ? `arena-hero-picker__slot--filled arena-hero-picker__slot--${frameClass || 'common'}` : ''}`}
                aria-label={h ? `${h.name}, слот ${i + 1}` : `Слот ${i + 1} пуст`}
              >
                {h ? (
                  <>
                    <div className={`arena-hero-picker__portrait${frameClass ? ` arena-hero-picker__portrait--${frameClass}` : ''}`}>
                      {local.element && (
                        <span className="arena-hero-picker__element">{local.element}</span>
                      )}
                      <img
                        src={portrait}
                        alt={h.name}
                        style={portraitStyle}
                        onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }}
                      />
                    </div>
                    <span className="arena-hero-picker__slot-lvl">Ур.{h.level}</span>
                  </>
                ) : (
                  <span className="arena-hero-picker__slot-empty">—</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {teamHeroes.length === 0 ? (
        <p className="arena-hero-picker__hint">Собери отряд из 3 героев во вкладке «Герои»</p>
      ) : teamHeroes.length < 3 ? (
        <p className="arena-hero-picker__hint">В отряде {teamHeroes.length} из 3 — добавь героев во вкладке «Герои»</p>
      ) : (
        <p className="arena-hero-picker__hint">Отряд готов к бою</p>
      )}
    </div>
  );
}

// ============================================================
//  АРЕНА — этажи монстров + выбор отряда
// ============================================================

function MonstersFloorList({ pveTier, selectedFloor, onSelectFloor, renderFloorDetail }) {
  const listRef = useRef(null);
  const [passedExpanded, setPassedExpanded] = useState(false);
  const passedFloor = pveTier || 0;
  const maxUnlocked = passedFloor + 1;
  const listStart = passedExpanded ? 1 : Math.max(1, maxUnlocked - 8);
  const listEnd = Math.max(listStart + PVE_FLOOR_VISIBLE - 1, maxUnlocked + 12);
  const floors = Array.from({ length: listEnd - listStart + 1 }, (_, i) => listStart + i);
  const hasPassedBlock = passedFloor > 0 && !passedExpanded && listStart > 1;

  useEffect(() => {
    if (selectedFloor) return;
    const root = listRef.current;
    if (!root) return;
    const row = root.querySelector(`[data-floor="${maxUnlocked}"]`);
    row?.scrollIntoView({ block: 'nearest', behavior: 'auto' });
  }, [maxUnlocked, passedExpanded, listStart, selectedFloor]);

  function renderFloorRow(floor) {
    const isDone = floor <= passedFloor;
    const isCurrent = floor === maxUnlocked;
    const isLocked = floor > maxUnlocked;
    const isBoss = floor % 10 === 0;
    const preview = floorPreviewImage(floor);
    return (
      <button
        key={floor}
        type="button"
        data-floor={floor}
        className={[
          'tower-floor-row',
          'monsters-floor-row',
          isDone ? 'tower-floor-done' : '',
          isCurrent ? 'tower-floor-next' : '',
          isLocked ? 'tower-floor-locked' : '',
          isBoss ? 'tower-floor-boss' : '',
          selectedFloor === floor ? 'tower-floor-selected' : '',
        ].filter(Boolean).join(' ')}
        disabled={isLocked}
        onClick={() => onSelectFloor(floor)}
      >
        <span className="monsters-floor-row__left">
          <span className="monsters-floor-row__thumb">
            <img src={preview} alt="" onError={(e) => { e.target.src = TAB_ICONS.monsters; }} />
            {isBoss && <span className="monsters-floor-row__boss-badge">Босс</span>}
          </span>
          <span className="tower-floor-num">
            Этаж {floor}
          </span>
        </span>
        <span className="monsters-floor-row__status">
          {isDone && <span className="tower-floor-tag">✓ пройден</span>}
          {isCurrent && <span className="tower-floor-tag tower-floor-tag-next">▶ текущий</span>}
          {isLocked && <span className="tower-floor-tag">🔒</span>}
        </span>
      </button>
    );
  }

  return (
    <div className={`monsters-floor-panel${selectedFloor ? ' monsters-floor-panel--fight-open' : ''}`}>
      <div className="battle-floor-banner battle-floor-banner--monsters">
        <span className="battle-floor-banner__icon-wrap">
          <NavIcon src={TAB_ICONS.tower} alt="" />
        </span>
        <div className="battle-floor-banner__body">
          <p className="battle-floor-banner__title">Пройдено: этаж {passedFloor}</p>
          <p className="battle-floor-banner__sub">
            Текущий: {maxUnlocked}{maxUnlocked % 10 === 0 ? ' 👹 Босс' : ''}
          </p>
        </div>
      </div>

      <div
        className={`tower-floor-list monsters-floor-list${selectedFloor ? ' tower-floor-list--docked' : ''}`}
        ref={listRef}
      >
        {hasPassedBlock && (
          <button
            type="button"
            className="monsters-floor-collapsed"
            onClick={() => setPassedExpanded(true)}
          >
            <span className="monsters-floor-collapsed__label">Этажи 1–{passedFloor} ✓</span>
            <span className="monsters-floor-collapsed__hint">Показать пройденные</span>
          </button>
        )}
        {passedExpanded && passedFloor > 0 && (
          <button
            type="button"
            className="monsters-floor-collapsed monsters-floor-collapsed--open"
            onClick={() => setPassedExpanded(false)}
          >
            <span className="monsters-floor-collapsed__label">Свернуть этажи 1–{passedFloor}</span>
          </button>
        )}
        {floors.map(renderFloorRow)}
      </div>

      {selectedFloor && typeof document !== 'undefined' && createPortal(
        <div className="floor-fight-dock" role="region" aria-label={`Бой — этаж ${selectedFloor}`}>
          {renderFloorDetail?.(selectedFloor)}
        </div>,
        document.body,
      )}
    </div>
  );
}

function BattleModeSwitcher({ battleMode, onChange, towerFloor = 0, compact = false }) {
  return (
    <div className={`battle-mode-tabs battle-mode-tabs--scroll${compact ? ' battle-mode-tabs--compact' : ''}`}>
      <button type="button" className={`battle-mode-tab ${battleMode === 'monsters' ? 'battle-mode-tab--active' : ''}`} onClick={() => onChange('monsters')}>
        <span className="battle-mode-tab__icon-wrap"><NavIcon src={TAB_ICONS.monsters} alt="" /></span>
        <span className="battle-mode-tab__label">Монстры</span>
      </button>
      <button type="button" className={`battle-mode-tab ${battleMode === 'pvp' ? 'battle-mode-tab--active' : ''}`} onClick={() => onChange('pvp')}>
        <span className="battle-mode-tab__icon-wrap"><NavIcon src={TAB_ICONS.battle} alt="" /></span>
        <span className="battle-mode-tab__label">PvP</span>
      </button>
      <button type="button" className={`battle-mode-tab ${battleMode === 'world' ? 'battle-mode-tab--active' : ''}`} onClick={() => onChange('world')}>
        <span className="battle-mode-tab__icon-wrap"><NavIcon src={TAB_ICONS.map} alt="" /></span>
        <span className="battle-mode-tab__label">Карта</span>
      </button>
      <button type="button" className={`battle-mode-tab ${battleMode === 'tower' ? 'battle-mode-tab--active' : ''}`} onClick={() => onChange('tower')}>
        <span className="battle-mode-tab__icon-wrap"><NavIcon src={TAB_ICONS.tower} alt="" /></span>
        <span className="battle-mode-tab__label">Башня</span>
        {!compact && <span className="battle-mode-tab__sub">Эт. {towerFloor + 1}</span>}
      </button>
    </div>
  );
}

function BattleTab({
  heroes, userId, pveTier, onPve, onPvp, onWaves,
  battleResult, battleMeta, battleChestDrop, battleBossChestDrop, battleReward, battleIsNewFloor, pvpOutcome,
  battleCombatReport, battleTeamSnapshot,
  wavesResult, opponentName,
  onResetResult, onResetWaves,
  arenaEnergy, arenaEnergyMax, msUntilNextArenaEnergy,
  battleTeam, season, onUserUpdate,
  mapProgress, onMapBattle, mapBattleResult, mapBattleMeta, onResetMapBattle,
  towerFloor, onTowerFight, towerResult, onResetTowerResult,
  towerFightError, onClearTowerFightError,
  battleMode, onBattleModeChange,
  fightBusy = false,
}) {
  const selected = battleTeam || [];
  const setBattleMode = onBattleModeChange;
  const [focusTarget, setFocusTarget] = useState(null);
  const [pvePreview, setPvePreview] = useState(null);
  const [pvpPreview, setPvpPreview] = useState(null);
  const passedFloor = pveTier || 0;
  const maxUnlocked = passedFloor + 1;
  const [selectedFloor, setSelectedFloor] = useState(null);

  useEffect(() => {
    if (battleMode !== 'monsters') {
      setSelectedFloor(null);
    }
  }, [battleMode]);

  const handleSelectFloor = useCallback((floor) => {
    setSelectedFloor(floor);
  }, []);

  useEffect(() => {
    if (!userId || battleResult || wavesResult || battleMode !== 'monsters' || !selectedFloor) return;
    api('/api/battle/pve-preview', { userId, floor: selectedFloor })
      .then(setPvePreview)
      .catch(() => setPvePreview(null));
  }, [userId, battleResult, wavesResult, battleMode, selectedFloor]);

  useEffect(() => {
    if (!userId || battleResult || wavesResult || battleMode !== 'pvp') return;
    api(`/api/battle/pvp-preview/${userId}`)
      .then(setPvpPreview)
      .catch(() => setPvpPreview(null));
  }, [userId, battleResult, wavesResult, battleMode]);

  const handleBackToArena = useCallback(() => {
    onResetResult();
    setSelectedFloor(null);
  }, [onResetResult]);

  const handleNextFloor = useCallback(() => {
    const floor = battleMeta?.floor;
    onResetResult();
    if (floor) setSelectedFloor(floor + 1);
  }, [battleMeta, onResetResult]);

  const enemyPreview = pvePreview?.enemies || [];
  const isBossFloor = selectedFloor && selectedFloor % 10 === 0;
  const pveFightDisabled = selected.length === 0 || selectedFloor > maxUnlocked || !pvePreview?.battleId;
  const pveFightHint = pveFightDisabled
    ? pveFightDisabledReason({
      selectedCount: selected.length,
      selectedFloor,
      maxUnlocked,
      battleId: pvePreview?.battleId,
    })
    : null;
  const wavesHint = selected.length === 0 ? wavesDisabledReason({ selectedCount: 0 }) : null;
  const pvpFightDisabled = selected.length === 0 || arenaEnergy === 0 || !pvpPreview?.pvpSessionId;
  const pvpFightHint = pvpFightDisabled
    ? pvpFightDisabledReason({
      selectedCount: selected.length,
      arenaEnergy,
      pvpSessionId: pvpPreview?.pvpSessionId,
    })
    : null;

  if (battleMode === 'world') {
    return (
      <WorldMapTab
        userId={userId}
        mapProgress={mapProgress}
        onBattle={onMapBattle}
        mapBattleResult={mapBattleResult}
        mapBattleMeta={mapBattleMeta}
        onResetMapBattle={onResetMapBattle}
        battleMode={battleMode}
        onBattleModeChange={setBattleMode}
        towerFloor={towerFloor}
      />
    );
  }

  if (battleMode === 'tower') {
    return (
      <TowerTab
        heroes={heroes}
        userId={userId}
        towerFloor={towerFloor}
        battleTeam={battleTeam}
        onFight={onTowerFight}
        towerResult={towerResult}
        onResetResult={onResetTowerResult}
        fightError={towerFightError}
        onClearFightError={onClearTowerFightError}
        battleMode={battleMode}
        onBattleModeChange={setBattleMode}
        fightBusy={fightBusy}
      />
    );
  }

  return (
    <div className="tab-content tab-content--arena">
      <TabTitleRow titleImg={TAB_ICONS.battle} title="Арена" helpId="tabs.arena" />

      {!battleResult && !wavesResult ? (
        <>
          <BattleModeSwitcher battleMode={battleMode} onChange={setBattleMode} towerFloor={towerFloor} />

          <BattleTeamPanel heroes={heroes} battleTeam={selected} />

          <BattleTeamPowerPanel
            userId={userId}
            battleMode={battleMode}
            battleTeam={selected}
            fmt={fmt}
          />

          {battleMode === 'monsters' && (
            <>
              <MonstersFloorList
                pveTier={pveTier}
                selectedFloor={selectedFloor}
                onSelectFloor={handleSelectFloor}
                renderFloorDetail={() => (
                  <div className="monsters-floor-detail monsters-floor-detail--dock" style={{ '--world-color': isBossFloor ? '#c0392b' : '#e8b94d', '--world-glow': 'rgba(232,185,77,0.3)' }}>
                    <button
                      type="button"
                      className="monsters-floor-detail__close"
                      onClick={() => setSelectedFloor(null)}
                      aria-label="Закрыть"
                    >
                      ✕
                    </button>
                    <div className="stage-card-header">
                      <h3 className="stage-card-name">
                        Этаж {selectedFloor}{isBossFloor ? ' 👹 Супер-монстр' : ''}
                      </h3>
                      {isBossFloor && enemyPreview[0]?.image && (
                        <div className="monsters-floor-detail__boss-preview">
                          <img src={enemyPreview[0].image} alt={enemyPreview[0].name} />
                        </div>
                      )}
                      <p className="stage-card-sub">
                        {isLockedFloor(selectedFloor, maxUnlocked)
                          ? 'Сначала пройди предыдущий этаж'
                          : enemyPreview.length > 0
                            ? `Противник: ${enemyPreview.map((e) => e.name).join(', ')}`
                            : 'Выбери отряд и начни бой'}
                      </p>
                      {pvePreview?.floorReward && selectedFloor === maxUnlocked && (
                        <p className="monsters-floor-reward">
                          🎁 За первое прохождение: {pvePreview.floorReward.name}
                        </p>
                      )}
                    </div>

                    {selected.length > 0 && enemyPreview.length > 0 && (
                      <div className="focus-target-row">
                        <span className="focus-target-label">🎯 Фокус-цель:</span>
                        <div className="focus-target-chips">
                          <button className={`focus-chip ${focusTarget===null?'focus-chip-active':''}`} onClick={()=>setFocusTarget(null)}>Без фокуса</button>
                          {enemyPreview.map((e) => (
                            <button key={e.templateId} className={`focus-chip ${focusTarget===e.name?'focus-chip-active':''}`}
                              onClick={()=>setFocusTarget(e.name)}>{e.name}</button>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="summon-buttons">
                      <GameButton
                        type="button"
                        className="btn btn-gold"
                        disabled={pveFightDisabled}
                        loading={fightBusy}
                        debounceMs={800}
                        onClick={() => onPve(focusTarget, selectedFloor, pvePreview.battleId)}
                      >
                        {isBossFloor ? '👹 Бой с боссом' : '⚔️ Бой'} — этаж {selectedFloor}
                      </GameButton>
                      <DisabledCtaHint reason={pveFightHint} />
                    </div>
                    <GameButton
                      type="button"
                      className="btn btn-ghost"
                      style={{marginTop:8}}
                      disabled={selected.length===0 || fightBusy}
                      loading={fightBusy}
                      debounceMs={800}
                      onClick={() => onWaves()}
                    >
                      🌊 Волны монстров — до поражения
                    </GameButton>
                    <DisabledCtaHint reason={wavesHint} />
                  </div>
                )}
              />
            </>
          )}

          {battleMode === 'pvp' && (
            <>
              <PvpSeasonPanel season={season} userId={userId} fmt={fmt} onUserUpdate={onUserUpdate} compact />

              {pvpPreview && (
                <div className="pvp-opponent-card">
                  <div className="pvp-opponent-card__head">
                    <span className="pvp-opponent-card__badge">Соперник</span>
                    <h3 className="pvp-opponent-card__name">{pvpPreview.opponentName}</h3>
                  </div>
                  <div className="pvp-opponent-card__power">
                    <span>⚡</span>
                    <b>{fmt(pvpPreview.power || 0)}</b>
                    <small>мощь</small>
                  </div>
                  <div className="pvp-opponent-card__roster">
                    {(pvpPreview.heroes || []).map((h, i) => (
                      <div key={i} className="pvp-opponent-card__hero">
                        {h.templateId ? (
                          <img src={heroThumbSrc(h.templateId)} alt="" onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }} />
                        ) : (
                          <span className="pvp-opponent-card__hero-ph">⚔️</span>
                        )}
                        <span className="pvp-opponent-card__hero-name">{h.name}</span>
                        <span className="pvp-opponent-card__hero-lvl">Ур.{h.level || '?'}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {arenaEnergy !== undefined && (
                <div className="arena-energy-row">
                  <span className="arena-energy-label">⚡ Энергия арены: {arenaEnergy}/{arenaEnergyMax}</span>
                  <InfoTip helpId="resources.energy" title="Энергия арены" />
                  {arenaEnergy < arenaEnergyMax && msUntilNextArenaEnergy > 0 && (
                    <span className="arena-energy-timer">+1 через {Math.ceil(msUntilNextArenaEnergy/60000)} мин</span>
                  )}
                </div>
              )}
              <div className="summon-buttons">
                <GameButton
                  type="button"
                  className="btn btn-red"
                  disabled={pvpFightDisabled}
                  loading={fightBusy}
                  debounceMs={800}
                  onClick={() => onPvp(pvpPreview.pvpSessionId)}
                >
                  🏆 PvP: Арена {arenaEnergy===0 ? '(нет энергии)' : ''}
                </GameButton>
                <DisabledCtaHint reason={pvpFightHint} />
              </div>
            </>
          )}
        </>
      ) : wavesResult ? (
        <WavesResultView result={wavesResult} onDone={onResetWaves} />
      ) : (
        <BattleAnimationView
          battleResult={battleResult}
          battleMeta={battleMeta}
          opponentName={opponentName}
          onDone={handleBackToArena}
          onBackToArena={handleBackToArena}
          onNext={battleResult?.winner === 'A' && !opponentName ? handleNextFloor : undefined}
          outcomeContext={{
            mode: opponentName ? 'pvp' : 'pve',
            floor: battleMeta?.floor,
            isBoss: battleMeta?.isBoss,
            rewards: battleReward,
            isNewFloor: battleIsNewFloor,
            chestDrop: battleBossChestDrop || battleChestDrop,
            pvpOutcome,
            lordXp: battleResult?.winner === 'A' ? 25 : 0,
            combatReport: battleCombatReport,
            teamSnapshot: battleTeamSnapshot,
          }}
        />
      )}
    </div>
  );
}

// ============================================================
//  КАРТА МИРА
// ============================================================

function WorldDetail({ world, worldIdx, userId, progress, onBattle, onBack, battleResult, battleMeta, onResetBattle }) {
  const [selected, setSelected] = useState(null);
  const [stagePreview, setStagePreview] = useState(null);

  useEffect(() => {
    if (!userId || selected == null || battleResult) {
      setStagePreview(null);
      return;
    }
    api('/api/battle/pve-preview', { userId, worldIdx, stageIdx: selected })
      .then(setStagePreview)
      .catch(() => setStagePreview(null));
  }, [userId, worldIdx, selected, battleResult]);

  const enemyPreview = stagePreview?.enemies || [];

  const unlocked = progress[world.id] ?? (worldIdx === 0 ? 0 : -1);
  // unlocked = индекс последнего ОТКРЫТОГО уровня (-1 = мир закрыт, 0 = только 1й открыт, 9 = все)

  const stageLabel = (i) => {
    if (i === 9) return 'БОСС';
    return `${worldIdx*10 + i + 1}`;
  };

  return createPortal(
    <div
      className="world-screen"
      style={{
        backgroundImage: "url('/images/backgrounds/territory-map-bg.webp'), url('/images/backgrounds/territory-map-bg.png')",
      }}
    >
      <div className="world-overlay" />

      {/* Кнопка назад */}
      <button className="world-back-btn" onClick={onBack}>‹</button>

      {/* Заголовок мира */}
      <div className="world-title-banner">
        <p className="world-title-sub">— Карта мира —</p>
        <h2 className="world-title-name">{world.name}</h2>
        <p className="world-title-sub">{world.subtitle}</p>
      </div>

      {/* Путь со ступеньками */}
      <div className="world-path">
        {PATH_POSITIONS.map((pos, i) => {
          const isOpen   = i <= unlocked;
          const isDone   = i < unlocked;
          const isBoss   = i === 9;
          const isActive = i === unlocked;
          const isSel    = selected === i;

          return (
            <button
              key={i}
              className={[
                'stage-node',
                isBoss   ? 'stage-node-boss'   : '',
                isOpen   ? 'stage-node-open'   : 'stage-node-locked',
                isDone   ? 'stage-node-done'   : '',
                isActive ? 'stage-node-active' : '',
                isSel    ? 'stage-node-sel'    : '',
              ].filter(Boolean).join(' ')}
              style={{ left: pos.left, bottom: pos.bottom }}
              disabled={!isOpen}
              onClick={() => setSelected(isSel ? null : i)}
            >
              {isDone ? '✓' : isBoss ? world.bossIcon : stageLabel(i)}
            </button>
          );
        })}
      </div>

      {/* Карточка выбранного уровня */}
      {selected !== null && !battleResult && (
        <div className="stage-card" style={{ '--world-color': world.color, '--world-glow': world.glow }}>
          <div className="stage-card-header">
            <h3 className="stage-card-name">{world.stageNames[selected]}</h3>
            <p className="stage-card-sub">
              {selected === 9 ? '⚠️ Босс-битва' : `Этаж ${worldIdx*10+selected+1}`}
            </p>
          </div>
          <div className="stage-card-rewards">
            <span>🪙 {120 + worldIdx*80 + selected*40}</span>
            <span>💎 {selected === 9 ? 30 : 5 + worldIdx*3 + selected*2}</span>
            {selected === 9 && <span className="stage-boss-reward">✨ Легендарная награда!</span>}
          </div>
          {enemyPreview.length > 0 && (
            <p className="stage-card-sub">
              Противник: {enemyPreview.map((e) => e.name).join(', ')}
            </p>
          )}
          <button className="stage-fight-btn" onClick={() => onBattle(worldIdx, selected)}>
            ⚔️ Сразиться
          </button>
        </div>
      )}

      {/* Результат боя */}
      {battleResult && (
        <div className="stage-result stage-result--battle">
          <BattleAnimationView
            battleResult={battleResult}
            battleMeta={battleMeta}
            onDone={onResetBattle}
          />
        </div>
      )}
    </div>,
    document.body,
  );
}

// ============================================================
//  БАШНЯ — бесконечные этажи ПвЕ, отдельно от карты мира
// ============================================================

function TowerTab({
  heroes,
  userId,
  towerFloor,
  battleTeam,
  onFight,
  towerResult,
  onResetResult,
  battleMode,
  onBattleModeChange,
  fightBusy = false,
  fightError = null,
  onClearFightError,
}) {
  const [selectedFloor, setSelectedFloor] = useState(null);
  const [focusTarget, setFocusTarget] = useState(null);
  const [floorPreview, setFloorPreview] = useState(null);
  const [towerRetryBusy, setTowerRetryBusy] = useState(false);
  const selectedHeroes = battleTeam || [];

  useEffect(() => {
    if (!userId || !selectedFloor || towerResult) {
      setFloorPreview(null);
      return;
    }
    api('/api/battle/pve-preview', { userId, floor: selectedFloor })
      .then(setFloorPreview)
      .catch(() => setFloorPreview(null));
  }, [userId, selectedFloor, towerResult]);

  const enemyPreview = floorPreview?.enemies || [];

  const maxUnlocked = towerFloor + 1; // следующий доступный этаж
  const floors = Array.from({ length: Math.max(TOWER_VISIBLE_RANGE, maxUnlocked + 5) }, (_, i) => i + 1)
    .slice(Math.max(0, maxUnlocked - 5), Math.max(0, maxUnlocked - 5) + TOWER_VISIBLE_RANGE);

  function openFloor(floor) {
    if (floor > maxUnlocked) return;
    onClearFightError?.();
    setSelectedFloor(floor);
    setFocusTarget(null);
  }

  const isBossFloor = selectedFloor && selectedFloor % 10 === 0;
  const towerFightDisabled = !selectedHeroes.length || !floorPreview?.battleId;
  const towerFightHint = towerFightDisabled
    ? towerFightDisabledReason({
      selectedCount: selectedHeroes.length,
      battleId: floorPreview?.battleId,
    })
    : null;

  async function retryTowerBattle() {
    if (!selectedFloor || !userId) return;
    if (fightBusy || towerRetryBusy) return;
    setTowerRetryBusy(true);
    try {
      const preview = await api('/api/battle/pve-preview', { userId, floor: selectedFloor });
      setFloorPreview(preview);
      onClearFightError?.();
      onFight(selectedFloor, focusTarget, preview.battleId);
    } catch {
      // Оставляем fightError наверху до следующей успешной попытки.
    } finally {
      setTowerRetryBusy(false);
    }
  }

  return (
    <div className="tab-content">
      {!towerResult && onBattleModeChange && (
        <BattleModeSwitcher battleMode={battleMode} onChange={onBattleModeChange} towerFloor={towerFloor} compact />
      )}
      <TabTitleRow titleImg={TAB_ICONS.tower} title="Этажи" helpId="tabs.tower" />

      <div className="battle-floor-banner battle-floor-banner--tower">
        <span className="battle-floor-banner__icon-wrap">
          <NavIcon src={TAB_ICONS.tower} alt="" />
        </span>
        <div className="battle-floor-banner__body">
          <p className="battle-floor-banner__title">Рекорд: этаж {towerFloor}</p>
          <p className="battle-floor-banner__sub">Следующий: {maxUnlocked} {maxUnlocked % 10 === 0 ? '(👹 Босс!)' : ''}</p>
        </div>
      </div>

      {!towerResult ? (
        <div className={`monsters-floor-panel${selectedFloor ? ' monsters-floor-panel--fight-open' : ''}`}>
          <div className={`tower-floor-list${selectedFloor ? ' tower-floor-list--docked' : ''}`}>
            {floors.map(floor => {
              const isDone   = floor <= towerFloor;
              const isNext   = floor === maxUnlocked;
              const isLocked = floor > maxUnlocked;
              const isBoss   = floor % 10 === 0;
              return (
                <button
                  key={floor}
                  type="button"
                  data-floor={floor}
                  className={[
                    'tower-floor-row',
                    isDone ? 'tower-floor-done' : '',
                    isNext ? 'tower-floor-next' : '',
                    isLocked ? 'tower-floor-locked' : '',
                    isBoss ? 'tower-floor-boss' : '',
                    selectedFloor===floor ? 'tower-floor-selected' : '',
                  ].filter(Boolean).join(' ')}
                  disabled={isLocked}
                  onClick={() => openFloor(floor)}
                >
                  <span className="tower-floor-num">
                    <span className="tower-floor-num__icon">
                      <NavIcon className="nav-btn__icon-img--tiny" src={isBoss ? TAB_ICONS.monsters : TAB_ICONS.tower} alt="" />
                    </span>
                    Этаж {floor}
                  </span>
                  {isDone && <span className="tower-floor-tag">✓ пройден</span>}
                  {isNext && <span className="tower-floor-tag tower-floor-tag-next">+💎 новый</span>}
                  {isLocked && <span className="tower-floor-tag">🔒</span>}
                </button>
              );
            })}
          </div>

          {selectedFloor && typeof document !== 'undefined' && createPortal(
            <div className="floor-fight-dock" role="region" aria-label={`Бой — этаж ${selectedFloor}`}>
              <div className="monsters-floor-detail monsters-floor-detail--dock" style={{ '--world-color': isBossFloor?'#c0392b':'#e8b94d', '--world-glow': 'rgba(232,185,77,0.3)' }}>
                <button
                  type="button"
                  className="monsters-floor-detail__close"
                  onClick={() => { onClearFightError?.(); setSelectedFloor(null); }}
                  aria-label="Закрыть"
                >
                  ✕
                </button>
                <div className="stage-card-header">
                  <h3 className="stage-card-name">Этаж {selectedFloor} {isBossFloor ? '👹 Босс' : ''}</h3>
                  <p className="stage-card-sub">Боевой отряд: {selectedHeroes.length}/3</p>
                </div>
                <BattleTeamPanel heroes={heroes} battleTeam={selectedHeroes} />
                {selectedHeroes.length === 0 && (
                  <p className="arena-hero-picker__hint">Собери отряд во вкладке «Герои»</p>
                )}
                {selectedHeroes.length > 0 && enemyPreview.length > 0 && (
                  <div className="focus-target-row">
                    <span className="focus-target-label">🎯 Фокус-цель:</span>
                    <div className="focus-target-chips">
                      <button className={`focus-chip ${focusTarget===null?'focus-chip-active':''}`} onClick={()=>setFocusTarget(null)}>Без фокуса</button>
                      {enemyPreview.map((e) => (
                        <button key={e.templateId} className={`focus-chip ${focusTarget===e.name?'focus-chip-active':''}`}
                          onClick={()=>setFocusTarget(e.name)}>{e.name}</button>
                      ))}
                    </div>
                  </div>
                )}
                {enemyPreview.length > 0 && (
                  <p className="altar-desc" style={{ marginBottom: 8 }}>
                    Противник: {enemyPreview.map(e => e.name).join(', ')}
                  </p>
                )}
                {fightError && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: '10px 12px',
                      borderRadius: 12,
                      border: '1px solid rgba(192,57,43,0.35)',
                      background: 'rgba(192,57,43,0.10)',
                    }}
                    role="status"
                  >
                    <p style={{ margin: 0, color: 'var(--text-bright)' }}>
                      ⚠️ {fightError.message || 'Сессия боя не найдена'}
                    </p>
                    <div style={{ marginTop: 10 }}>
                      <GameButton
                        type="button"
                        className="btn btn-red"
                        disabled={fightBusy || towerRetryBusy}
                        loading={fightBusy || towerRetryBusy}
                        debounceMs={400}
                        onClick={retryTowerBattle}
                      >
                        🔁 Начать бой заново
                      </GameButton>
                    </div>
                  </div>
                )}
                <GameButton
                  type="button"
                  className="stage-fight-btn"
                  disabled={towerFightDisabled || !!fightError}
                  loading={fightBusy}
                  debounceMs={800}
                  onClick={() => onFight(selectedFloor, focusTarget, floorPreview.battleId)}
                >
                  ⚔️ Сразиться
                </GameButton>
                <DisabledCtaHint reason={fightError ? null : towerFightHint} />
              </div>
            </div>,
            document.body,
          )}
        </div>
      ) : (
        <BattleAnimationView
          battleResult={towerResult.result}
          battleMeta={towerResult.battleMeta}
          onDone={() => { onResetResult(); setSelectedFloor(null); }}
          onBackToArena={() => { onResetResult(); setSelectedFloor(null); }}
          onNext={towerResult.result?.winner === 'A' ? () => {
            const f = selectedFloor || (towerFloor + 1);
            onResetResult();
            setSelectedFloor(f + 1);
          } : undefined}
          outcomeContext={{
            mode: 'tower',
            floor: selectedFloor,
            isBoss: towerResult.isBoss,
            rewards: towerResult.result?.winner === 'A' ? towerResult.reward : null,
            isNewFloor: towerResult.isNewFloor,
            chestDrop: towerResult.bossChestDrop || null,
            lordXp: towerResult.result?.winner === 'A' ? 25 : 0,
            combatReport: towerResult.combatReport,
            teamSnapshot: towerResult.teamSnapshot,
          }}
        />
      )}
    </div>
  );
}

function WorldMapTab({ userId, mapProgress, onBattle, mapBattleResult, mapBattleMeta, onResetMapBattle, battleMode, onBattleModeChange, towerFloor }) {
  const [openWorld, setOpenWorld] = useState(null);

  if (openWorld !== null) {
    return (
      <WorldDetail
        world={WORLDS[openWorld]}
        worldIdx={openWorld}
        userId={userId}
        progress={mapProgress}
        onBattle={onBattle}
        onBack={() => setOpenWorld(null)}
        battleResult={mapBattleResult}
        battleMeta={mapBattleMeta}
        onResetBattle={onResetMapBattle}
      />
    );
  }

  return (
    <div className="tab-content">
      {!mapBattleResult && onBattleModeChange && (
        <BattleModeSwitcher battleMode={battleMode} onChange={onBattleModeChange} towerFloor={towerFloor} compact />
      )}
      <TabTitleRow titleImg={TAB_ICONS.map} title="Карта мира" helpId="tabs.map" />
      <p className="altar-desc">Сразись с врагами и открой новые земли Эрадона</p>
      <div className="world-cards">
        {WORLDS.map((w, i) => {
          const unlocked = mapProgress[w.id] ?? (i === 0 ? 0 : -1);
          const isLocked = unlocked < 0;
          const done     = unlocked >= 9;
          const pct      = isLocked ? 0 : Math.round(((unlocked+1)/10)*100);
          return (
            <button key={w.id}
              className={`world-card ${isLocked ? 'world-card-locked' : ''}`}
              style={{ backgroundImage:`url(${w.bg})`, '--world-color': w.color, '--world-glow': w.glow }}
              onClick={() => !isLocked && setOpenWorld(i)}
              disabled={isLocked}
            >
              <div className="world-card-overlay" />
              <div className="world-card-content">
                {isLocked ? (
                  <>
                    <span className="world-lock-icon">🔒</span>
                    <p className="world-card-locked-hint">Пройди предыдущий мир</p>
                  </>
                ) : (
                  <>
                    <span className="world-card-icon">{w.icon}</span>
                    <h3 className="world-card-name">{w.name}</h3>
                    <p className="world-card-sub">{w.subtitle}</p>
                    <div className="world-progress-bar">
                      <div className="world-progress-fill" style={{ width:`${pct}%`, background: w.color }} />
                    </div>
                    <p className="world-progress-label">
                      {done ? '✅ Завершён' : `${unlocked+1}/10 уровней`}
                    </p>
                  </>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}


// ── tabs/heroes/index.jsx ──
function CodexDetail({ hero, onClose, owned = true }) {
  const rarity     = rarityFrameClass(hero.rarity || 'common');
  const starCount  = RARITY_STARS[rarity] || 3;
  const isMythic = rarity === 'mythic';
  const isLegendary = rarity === 'legendary' || isMythic;

  // Фазы анимации для легендарных / мифических:
  // 0=shake  1=flash  2=reveal  3=done
  const [phase, setPhase] = useState(isLegendary ? 0 : 3);

  useEffect(() => {
    if (!isLegendary) return;
    // вибрация устройства
    if (navigator.vibrate) navigator.vibrate(isMythic ? [100, 40, 100, 40, 160] : [80, 40, 80, 40, 120]);

    const t1 = setTimeout(() => setPhase(1), 600);   // shake → flash
    const t2 = setTimeout(() => setPhase(2), 1100);  // flash → reveal
    const t3 = setTimeout(() => setPhase(3), 1650);  // reveal → done
    return () => { clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); };
  }, [isLegendary, isMythic]);

  return (
    <div
      className={`codex-overlay ${isLegendary && phase < 3 ? 'codex-overlay-anim' : ''}`}
      onClick={phase >= 3 ? onClose : undefined}
    >
      {/* ── Легендарная / мифическая анимация: вспышка / частицы ── */}
      {isLegendary && phase === 1 && <div className={`legend-flash${isMythic ? ' legend-flash--mythic' : ''}`} />}
      {isLegendary && phase >= 1 && phase < 3 && (
        <div className={`legend-particles${isMythic ? ' legend-particles--mythic' : ''}`}>
          {Array.from({ length: isMythic ? 24 : 18 }, (_, i) => (
            <span key={i} className="legend-particle"
              style={{ '--angle': `${i * (360 / (isMythic ? 24 : 18))}deg`, '--delay': `${(i % 6) * 0.06}s` }} />
          ))}
        </div>
      )}

      <div
        className={[
          `codex-detail codex-detail-${rarity}`,
          isLegendary && phase === 0 ? 'codex-shake' : '',
          isLegendary && phase === 1 ? 'codex-whitein' : '',
          isLegendary && phase === 2 ? 'codex-emerge' : '',
        ].filter(Boolean).join(' ')}
        onClick={e => e.stopPropagation()}
      >
        <button className="codex-close" onClick={onClose}>✕</button>
        {phase >= 3 && (
          <div className="codex-help-anchor">
            <HelpButton helpId="hero.class_synergy" title={`${hero.name} — сильные стороны`}>
              {(() => {
                const syn = CLASS_SYNERGY[hero.class] || null;
                if (!syn) return <p>Информация о синергии для этого класса пока не заполнена.</p>;
                return (
                  <>
                    <p><b>Класс:</b> {hero.class}{hero.role ? ` (${hero.role})` : ''}</p>
                    <p><b>Сильная сторона:</b> {syn.strength}</p>
                    <p><b>Хорошо в отряде с:</b> {syn.pairsWith.join(', ')}</p>
                    <p><b>Совет:</b> {syn.tip}</p>
                  </>
                );
              })()}
            </HelpButton>
          </div>
        )}

        {/* Полоса редкости */}
        {isLegendary && phase >= 2 && (
          <div className={`legend-tag${isMythic ? ' legend-tag--mythic' : ''}`}>
            <span>{isMythic ? '💎' : '⚡'}</span> {isMythic ? 'МИФИЧЕСКИЙ' : 'ЛЕГЕНДАРНЫЙ'} <span>{isMythic ? '💎' : '⚡'}</span>
          </div>
        )}

        <div className={`codex-dheader ${isLegendary && phase < 3 ? 'opacity-0' : ''}`}>
          <h3 className="codex-dname">{hero.name}</h3>
          {!owned && phase >= 3 && (
            <p className="codex-unowned-hint">Герой не получен — этого героя можно будет получить позже на Алтаре</p>
          )}
          <div className="codex-dstars">
            {[1,2,3,4,5].map(i => (
              <span
                key={i}
                className={i <= starCount ? 'cdx-star cdx-star-on' : 'cdx-star cdx-star-off'}
                style={isLegendary && phase >= 3 ? { animationDelay: `${i * 0.1}s` } : {}}
              >★</span>
            ))}
          </div>
        </div>

        <div className="codex-portrait-row">
          <div className={`codex-portrait codex-portrait-${rarity} ${isLegendary && phase === 2 ? 'portrait-emerge' : ''}`}>
            {(() => {
              const portrait = heroCodexPortraitSrc(hero);
              return portrait
                ? <img src={portrait} alt={hero.name} />
                : <span className="codex-portrait-ph">{hero.element || '⚔️'}</span>;
            })()}
            {isLegendary && <div className="portrait-glow-ring" />}
          </div>
          <div className="codex-badges">
            {hero.element && <span className="cdx-badge cdx-badge-elem">{hero.element} {hero.elementLabel}</span>}
            {hero.class   && <span className="cdx-badge cdx-badge-class">⚔️ {hero.class}</span>}
            {hero.role    && <span className="cdx-badge cdx-badge-role">🛡️ {hero.role}</span>}
            <span className={`cdx-badge cdx-rarity-${rarity}`}>✦ {RARITY_LABEL[rarity]}</span>
          </div>
        </div>

        <div className="codex-stats">
          {(() => {
            const combat = resolveCombatProfile(hero);
            return COMBAT_STAT_ORDER.map((k) => {
              const meta = COMBAT_STAT_META[k];
              const v = combat[k] || 0;
              return (
                <div key={k} className={`cdx-stat-row${k === 'hp' ? ' cdx-stat-row--hp' : ''}`}>
                  <span className="cdx-stat-icon">{meta.icon}</span>
                  <span className="cdx-stat-name">{meta.label}</span>
                  <div className="cdx-stat-track">
                    <div
                      className="cdx-stat-fill"
                      style={{
                        width: `${Math.min(100, Math.round((v / meta.max) * 100))}%`,
                        background: meta.color,
                      }}
                    />
                  </div>
                  <span className="cdx-stat-val" style={{ color: meta.color }}>
                    {formatCombatStat(k, v)}
                  </span>
                </div>
              );
            });
          })()}
        </div>

        <div className="codex-skill-desc">
          <p className="cdx-section">Навыки</p>
          {(hero.skills || []).map((s,i) => (
            <div key={i} className={`cdx-sdesc-row ${s.unlockLevel>1?'cdx-sdesc-locked':''}`}>
              <SkillIcon skill={s} locked={s.unlockLevel > 1} size="md" className="cdx-sdesc-icon-wrap" />
              <div>
                <p className="cdx-sdesc-name">
                  {s.name}
                  {s.unlockLevel>1 && <span className="cdx-unlock"> (ур. {s.unlockLevel})</span>}
                </p>
                <p className="cdx-sdesc-text">{s.desc}</p>
                <div className="skill-stat-chips" aria-label="Параметры навыка">
                  {skillStatChips(s).map((chip) => (
                    <span
                      key={chip.key}
                      className={`skill-stat-chip skill-stat-chip--${chip.key}${chip.dim ? ' skill-stat-chip--dim' : ''}`}
                    >
                      <span aria-hidden>{chip.icon}</span> {chip.label}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          ))}
          {(() => {
            const mythicTrait = hero.mythicTrait
              || HEROES_CATALOG.find((c) => c.templateId === hero.templateId)?.mythicTrait;
            if (!mythicTrait) return null;
            return (
            <div className="cdx-sdesc-row cdx-sdesc-row--mythic-trait">
              <span className="cdx-sdesc-icon-wrap" aria-hidden>💎</span>
              <div>
                <p className="cdx-sdesc-name">Мифическая черта: {mythicTrait.name}</p>
                <p className="cdx-sdesc-text">{mythicTrait.desc}</p>
              </div>
            </div>
            );
          })()}
        </div>
      </div>
    </div>
  );
}

function CodexCard({ hero, onClick, locked = false, selected = false, disabled = false, level }) {
  const rarity    = rarityFrameClass(hero.rarity || 'common');
  const starCount = RARITY_STARS[rarity] || RARITY_STARS[normalizeHeroRarity(hero.rarity)] || 3;
  const portrait  = heroCodexPortraitSrc(hero);
  const portraitStyle = heroCodexPortraitStyle(hero.templateId);
  const isOwned = !locked && level != null;
  return (
    <button
      type="button"
      className={[
        `cdx-card cdx-card-${rarity} cdx-card--${hero.templateId}`,
        locked ? 'cdx-card--locked' : '',
        selected ? 'cdx-card--selected' : '',
        disabled ? 'cdx-card--disabled' : '',
      ].filter(Boolean).join(' ')}
      onClick={() => { if (!disabled) onClick?.(hero); }}
      disabled={disabled}
      aria-label={locked ? `${hero.name} — не открыт` : hero.name}
    >
      <div className="cdx-card-img">
        {portrait ? (
          <LazyImg
            className={locked ? 'cdx-card-img__photo--locked' : ''}
            src={heroCardThumbSrc(hero)}
            alt={hero.name}
            style={portraitStyle}
            rootMargin="320px"
            onError={(e) => {
              const img = e.target;
              if (img.dataset.fallback) return;
              img.dataset.fallback = '1';
              heroMissingAssetWarning(hero.templateId, 'thumb');
              img.src = portrait || '/images/heroes/placeholder.png';
            }}
          />
        ) : (
          <span className="cdx-card-ph">{hero.element || '⚔️'}</span>
        )}
        {locked && <span className="cdx-card-locked-overlay" aria-hidden>🔒</span>}
      </div>
      <div className="cdx-card-foot">
        <p className="cdx-card-name">{hero.name}</p>
        <div className="cdx-card-stars">
          {isOwned ? (
            <StarRow stars={hero.stars} maxStars={hero.maxStars} />
          ) : (
            [1,2,3,4,5].map(i => <span key={i} className={i<=starCount?'cstar cstar-on':'cstar cstar-off'}>★</span>)
          )}
        </div>
        {level != null ? (
          <p className="cdx-card-role">Ур. {level} · ❤️ {formatHeroHp(heroMaxHpDisplay(hero))}</p>
        ) : locked ? (
          <p className="cdx-card-role cdx-card-role--locked">Не открыт</p>
        ) : (() => {
          const combat = resolveCombatProfile(hero);
          return (
            <p className="cdx-card-role">
              ❤️{formatCombatStat('hp', combat.hp)} · ⚔️{combat.atk} · 💥{combat.crit}%
            </p>
          );
        })()}
      </div>
    </button>
  );
}

function HeroCodex({ ownedTemplateIds = new Set() }) {
  const [filter, setFilter]     = useState('all');
  const [selected, setSelected] = useState(null);
  const list = HEROES_CATALOG.filter((h) => heroMatchesCodexFilter(h, filter));
  const ownedCount = HEROES_CATALOG.filter((h) => ownedTemplateIds.has(h.templateId)).length;
  return (
    <div className="codex-wrap">
      <div className="codex-title-row">
        <p className="codex-count" style={{margin:0}}>{ownedCount} / {HEROES_CATALOG.length} героев</p>
        <HelpButton helpId="tabs.codex" title="Сборник героев" />
      </div>
      <div className="codex-filter-row">
        {CODEX_FILTERS.map(f => (
          <button key={f.key} className={`cdx-filter-btn ${filter===f.key?'cdx-filter-active':''}`}
            onClick={() => setFilter(f.key)}>{f.label}</button>
        ))}
      </div>
      <div className="codex-grid">
        {list.map(h => (
          <CodexCard
            key={h.id}
            hero={h}
            locked={!ownedTemplateIds.has(h.templateId)}
            onClick={setSelected}
          />
        ))}
      </div>
      {selected && createPortal(
        <CodexDetail
          hero={selected}
          owned={ownedTemplateIds.has(selected.templateId)}
          onClose={() => setSelected(null)}
        />,
        document.body
      )}
    </div>
  );
}
function StatBar({ label, value, max, color, statKey, showHelp = true, displayValue }) {
  const num = typeof value === 'number' ? value : parseFloat(value) || 0;
  const pct = Math.min(100, Math.round((num / max) * 100));
  return (
    <div className="stat-bar-row">
      <span className="stat-bar-label">{label}</span>
      {showHelp && statKey && <InfoTip helpId={`hero.stat.${statKey}`} title={label} />}
      <div className="stat-bar-track">
        <div className="stat-bar-fill" style={{ width: `${pct}%`, background: color }} />
      </div>
      <span className="stat-bar-value" style={{ color }}>{displayValue != null ? displayValue : value}</span>
    </div>
  );
}

function StarUpSection({ hero, heroDust, onStarUp, backpackCount, onFuse }) {
  const [fusionOpen, setFusionOpen] = useState(false);
  const [selectedCards, setSelectedCards] = useState(0);

  if (hero.stars >= hero.maxStars) {
    return <p className="empty-text" style={{margin:'0 0 14px'}}>⭐ Максимум звёзд достигнут</p>;
  }
  const isCommonOrRare = hero.maxStars <= 5;
  const needCards = hero.stars + 1;
  const haveCards = backpackCount || 0;
  const canFuse   = haveCards >= needCards;
  const canInsertCard = selectedCards < needCards && selectedCards < haveCards;
  const canRemoveCard = selectedCards > 0;
  const canCombine = selectedCards === needCards && canFuse;

  useEffect(() => {
    // При смене героя/звезды/количества карт синхронизируем сессию слияния.
    setFusionOpen(false);
    setSelectedCards(0);
  }, [hero.uid, hero.stars, haveCards, needCards]);

  async function handleCombine() {
    if (!canCombine) return;
    await onFuse(hero.uid);
    setFusionOpen(false);
    setSelectedCards(0);
  }

  return (
    <div className="star-up-wrap">
      {/* Слияние — основной путь для всех героев */}
      <div className="star-up-card">
        <div className="star-up-left">
          <span className="star-up-icon">🧩</span>
          <div>
            <p className="star-up-title">Слияние: {haveCards}/{needCards} карт героя</p>
            <p className="star-up-sub">Следующая звезда: {hero.stars}★ → {hero.stars+1}★</p>
          </div>
        </div>
        <button className="btn-tiny" disabled={!canFuse} onClick={() => setFusionOpen((v) => !v)}>
          {fusionOpen ? 'Скрыть' : '🧩 Слияние'}
        </button>
      </div>
      {fusionOpen && (
        <div className="fusion-panel">
          <div className="fusion-panel__slots" aria-label="Слоты слияния">
            {Array.from({ length: needCards }, (_, idx) => {
              const filled = idx < selectedCards;
              return (
                <button
                  key={idx}
                  type="button"
                  className={`fusion-slot ${filled ? 'fusion-slot--filled' : ''}`}
                  onClick={() => {
                    if (filled && canRemoveCard) setSelectedCards((v) => Math.max(0, v - 1));
                    else if (!filled && canInsertCard) setSelectedCards((v) => Math.min(needCards, v + 1));
                  }}
                  aria-label={filled ? 'Убрать карту' : 'Добавить карту'}
                >
                  {filled ? '🃏' : '＋'}
                </button>
              );
            })}
          </div>
          <div className="fusion-panel__meta">
            <span>Выбрано: {selectedCards}/{needCards}</span>
            <span>Дубликатов: {haveCards}</span>
          </div>
          <button className="btn btn-gold fusion-panel__combine" disabled={!canCombine} onClick={handleCombine}>
            Объединить
          </button>
        </div>
      )}

      {/* Пыль — запасной путь только для обычных/редких героев */}
      {isCommonOrRare && (() => {
        const rarityMult = hero.maxStars >= 5 ? 3 : hero.maxStars >= 4 ? 2 : 1;
        const cost = 200 * hero.stars * rarityMult;
        const canAfford = heroDust >= cost;
        return (
          <div className="star-up-card">
            <div className="star-up-left">
              <span className="star-up-icon">🧪</span>
              <div>
                <p className="star-up-title">Или Пыль Героев: {fmt(heroDust)}</p>
                <p className="star-up-sub">Запасной путь — только для обычных и редких</p>
              </div>
            </div>
            <button className="btn-tiny" disabled={!canAfford} onClick={() => onStarUp(hero.uid)}>
              Улучшить за {cost}
            </button>
          </div>
        );
      })()}
    </div>
  );
}

function HeroSkillsSection({ hero, skills, onSkillUp }) {
  const [expandedSlot, setExpandedSlot] = useState(null);

  return (
    <div className="skills-list">
      {skills.map((s) => {
        const locked = hero.level < s.unlockLevel;
        const expanded = expandedSlot === s.slot;
        const chips = skillStatChips(s);
        const preview = locked
          ? `🔒 Откроется на ${s.unlockLevel} уровне`
          : (s.desc || '').length > 72 && !expanded
            ? `${(s.desc || '').slice(0, 72)}…`
            : (s.desc || '');

        return (
          <div
            key={s.slot}
            className={`skill-card ${locked ? 'skill-card-locked' : ''} ${expanded ? 'skill-card--expanded' : ''}`}
          >
            <button
              type="button"
              className="skill-card__main"
              onClick={() => setExpandedSlot((prev) => (prev === s.slot ? null : s.slot))}
              aria-expanded={expanded}
            >
              <SkillIcon skill={s} locked={locked} size="lg" className="skill-card-icon-wrap" />
              <div className="skill-card-info">
                <p className="skill-name">{s.name}</p>
                <p className={`skill-sub ${expanded ? 'skill-sub--full' : ''}`}>
                  {expanded && !locked ? (s.desc || '') : preview}
                </p>
                {!locked && (
                  <div className="skill-stat-chips skill-stat-chips--compact" aria-label="Параметры навыка">
                    {chips.map((chip) => (
                      <span
                        key={chip.key}
                        className={`skill-stat-chip skill-stat-chip--${chip.key}${chip.dim ? ' skill-stat-chip--dim' : ''}`}
                      >
                        <span aria-hidden>{chip.icon}</span> {chip.label}
                      </span>
                    ))}
                  </div>
                )}
                {!locked && (s.desc || '').length > 72 && (
                  <span className="skill-card__hint">{expanded ? 'Свернуть' : 'Нажми — полное описание'}</span>
                )}
              </div>
            </button>
            {!locked && (
              <button
                type="button"
                className="btn btn-small skill-card__upgrade"
                onClick={(e) => { e.stopPropagation(); onSkillUp(hero.uid, s.slot); }}
              >
                Ур.{s.level ?? 0}+
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}

function ExpertiseSection({ hero, resources, onAllocate, onReset }) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(null);
  const expertise = hero.expertise || { str:0, int:0, sta:0, agi:0, acc:0 };
  const spent = Object.values(expertise).reduce((s, v) => s + v, 0);
  const resetCost = expertiseResetCrystalCost(spent);

  async function handleAllocate(stat) {
    setBusy(stat);
    setMsg('');
    try {
      await onAllocate(hero.uid, stat);
    } catch (e) {
      const missing = e.meta?.missing;
      if (missing) {
        const parts = Object.entries(missing).map(([k, v]) => `${v} ${RES_COST_LABELS[k] || k}`);
        setMsg(`Не хватает: ${parts.join(', ')}`);
      } else {
        setMsg(e.message || 'Не удалось улучшить');
      }
      setTimeout(() => setMsg(''), 2800);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="expertise-wrap">
      <p className="expertise-intro">
        Каждое очко даёт +{EXPERTISE_BONUS_PCT}% к стату. Максимум {EXPERTISE_MAX_PER_STAT} очков на характеристику.
      </p>
      {msg && <p className="expertise-wrap__warn">{msg}</p>}
      <div className="expertise-grid">
        {EXPERTISE_STAT_ORDER.map((key) => {
          const meta = expertiseStatMeta(key);
          const points = expertise[key] || 0;
          const maxed = points >= EXPERTISE_MAX_PER_STAT;
          const cost = maxed ? null : expertiseCostFor(key, points);
          const missing = cost ? findMissingSpendableResource(resources, cost) : null;
          const canAfford = cost && !missing;
          return (
            <div key={key} className={`expertise-row ${maxed ? 'expertise-row--maxed' : ''}`}>
              <span className="expertise-icon">{meta?.icon}</span>
              <div className="expertise-row__body">
                <span className="expertise-label">{meta?.label}</span>
                <span className="expertise-points">
                  {points}/{EXPERTISE_MAX_PER_STAT} · +{points * EXPERTISE_BONUS_PCT}%
                </span>
                {!maxed && cost && (
                  <span className={`expertise-cost ${canAfford ? '' : 'expertise-cost--low'}`}>
                    {formatExpertiseCost(cost)}
                  </span>
                )}
              </div>
              <button
                type="button"
                className="expertise-plus"
                disabled={maxed || !canAfford || busy === key}
                onClick={() => handleAllocate(key)}
              >
                {maxed ? 'MAX' : busy === key ? '…' : '＋'}
              </button>
            </div>
          );
        })}
      </div>
      {spent > 0 && (
        <button type="button" className="btn-tiny expertise-reset" onClick={() => onReset(hero.uid)}>
          Сбросить экспертизу ({resetCost} 💎)
        </button>
      )}
    </div>
  );
}

function CodexHeroSlotLocked({ hero }) {
  const frameClass = catalogCodexFrameClass(hero);
  return (
    <div className={`codex-hero-slot codex-hero-slot--locked codex-hero-slot--${frameClass}`} aria-hidden>
      <div className="codex-hero-slot__frame-wrap">
        <div className="codex-hero-slot__tab codex-hero-slot__tab--top" aria-hidden />
        <div className="codex-hero-slot__portrait codex-hero-slot__portrait--silhouette">
          <span className="codex-hero-slot__unknown">???</span>
        </div>
        <div className="codex-hero-slot__tab codex-hero-slot__tab--bottom" aria-hidden />
      </div>
      <div className="codex-hero-slot__footer">
        <span className="codex-hero-slot__name">Не открыт</span>
      </div>
    </div>
  );
}

function CodexHeroSlot({ hero, onClick, selected, disabled }) {
  const local = HERO_LOCAL[hero.templateId] || {};
  const portrait = heroCodexPortraitSrc(hero);
  const frameClass = heroCodexFrameClass(hero);
  const portraitStyle = heroCodexPortraitStyle(hero.templateId);

  return (
    <button
      type="button"
      className={[
        'codex-hero-slot',
        `codex-hero-slot--${frameClass}`,
        `codex-hero-slot--${hero.templateId}`,
        selected ? 'codex-hero-slot--selected' : '',
        disabled ? 'codex-hero-slot--disabled' : '',
      ].filter(Boolean).join(' ')}
      onClick={disabled ? undefined : onClick}
      disabled={disabled}
    >
      <div className="codex-hero-slot__frame-wrap">
        <div className="codex-hero-slot__tab codex-hero-slot__tab--top" aria-hidden />
        <div className="codex-hero-slot__portrait">
          {local.element && <span className="codex-hero-slot__element">{local.element}</span>}
          <img
            src={portrait}
            alt={hero.name}
            style={portraitStyle}
            onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }}
          />
        </div>
        <div className="codex-hero-slot__tab codex-hero-slot__tab--bottom" aria-hidden />
      </div>
      <div className="codex-hero-slot__footer">
        <span className="codex-hero-slot__lvl">{hero.level}</span>
        <span className="codex-hero-slot__name">{hero.name}</span>
        <StarRow stars={hero.stars} maxStars={hero.maxStars} />
      </div>
    </button>
  );
}

function HeroesTab({
  heroes: heroesProp, onLevelUp, onSkillUp, onAllocateExpertise, onResetExpertise,
  heroDust, onStarUp, backpack, backpackItems, onFuse, onDestroy, resources,
  battleTeam, onTeamToggle,
}) {
  const heroes = heroesProp || [];
  const teamSet = useMemo(() => new Set(battleTeam || []), [battleTeam]);
  const teamFull = (battleTeam || []).length >= 3;
  const [active, setActive] = useState(null);
  const [previewHero, setPreviewHero] = useState(null);
  const [showBackpack, setShowBackpack] = useState(false);
  const [filter, setFilter] = useState('all');
  const ownedByTemplate = useMemo(() => {
    const map = new Map();
    (heroes || []).forEach((h) => map.set(h.templateId, h));
    return map;
  }, [heroes]);
  const cardBackpack = backpack || legacyBackpackFromItems(backpackItems);
  const cardSlotsUsed = Object.values(cardBackpack || {}).filter((c) => c > 0).length;
  const catalogList = HEROES_CATALOG.filter((h) => heroMatchesCodexFilter(h, filter));
  const hero = heroes.find(h => h.uid === active);
  const local = hero ? (HERO_LOCAL[hero.templateId] || {}) : {};
  const portrait = hero ? heroCodexPortraitSrc(hero) : null;
  const skills = local.skills || (hero ? hero.skills : []);
  const starRarity2 = { 5:'legendary', 4:'epic', 3:'rare', 2:'common' };
  const rarity = hero ? (local.rarity || starRarity2[hero.maxStars] || 'common') : 'common';
  const heroHp = hero ? heroMaxHpDisplay(hero) : 0;

  if (hero) {
    return (
      <div className="tab-content tab-content--hero-detail">
        <div className="hero-detail">
          <button className="back-btn" onClick={() => setActive(null)}>‹ К кодексу</button>

          <div className={`hero-detail-banner hero-detail-${rarity}`}>
            <div className="hero-detail-portrait">
              <img
                src={portrait}
                alt={hero.name}
                onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }}
              />
            </div>
            <div className="hero-detail-meta">
              <div className="hero-detail-badges">
                {local.element && (
                  <span className="hero-badge hero-badge-element">{local.element} {local.elementLabel}</span>
                )}
                {local.role && (
                  <span className="hero-badge hero-badge-role">{local.role}</span>
                )}
              </div>
              <h3 className="hero-detail-name">{hero.name}</h3>
              <StarRow stars={hero.stars} maxStars={hero.maxStars} />
              <p className="hero-detail-lvl">Уровень {hero.level} / 50</p>
              <div className="hero-hp-bar-row hero-hp-bar-row--detail">
                <span className="hero-hp-bar-row__label">❤️ HP</span>
                <div className="hp-bar-track">
                  <div className="hp-bar-fill" style={{ width: '100%' }} />
                </div>
                <span className="hero-hp-bar-row__value">{formatHeroHp(heroHp)}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-gold"
            onClick={() => onLevelUp(hero.uid)}
            disabled={hero.level >= 50}
          >
            {hero.level >= 50 ? 'Максимальный уровень' : `Повысить уровень (Ур. ${hero.level} → ${hero.level + 1})`}
          </button>

          <h4 className="section-title">⭐ Звёзды</h4>
          <StarUpSection hero={hero} heroDust={heroDust} onStarUp={onStarUp}
            backpackCount={(cardBackpack && cardBackpack[hero.templateId]) || 0} onFuse={onFuse} />

          <h4 className="section-title">Характеристики</h4>
          <div className="stats-bars">
            {(() => {
              const combat = resolveCombatProfile({
                ...hero,
                combatProfile: hero.combatProfile
                  || HEROES_CATALOG.find((c) => c.templateId === hero.templateId)?.combatProfile,
              });
              return COMBAT_STAT_ORDER.map((k) => {
                const meta = COMBAT_STAT_META[k];
                return (
                  <StatBar
                    key={k}
                    label={meta.label}
                    value={combat[k]}
                    displayValue={formatCombatStat(k, combat[k])}
                    max={meta.max}
                    color={meta.color}
                    showHelp={false}
                  />
                );
              });
            })()}
          </div>

          <h4 className="section-title">Навыки</h4>
          <HeroSkillsSection hero={hero} skills={skills} onSkillUp={onSkillUp} />

          <h4 className="section-title">🎓 Экспертиза</h4>
          <ExpertiseSection
            hero={hero}
            resources={resources}
            onAllocate={onAllocateExpertise}
            onReset={onResetExpertise}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="heroes-codex-screen codex-wrap">
      <div className="codex-title-row">
        <p className="codex-count" style={{ margin: 0 }}>
          {heroes.length} / {HEROES_CATALOG.length} героев · отряд {battleTeam?.length || 0}/3
        </p>
        <div className="heroes-codex-screen__actions">
          <button
            type="button"
            className="heroes-codex-screen__backpack"
            onClick={() => setShowBackpack(true)}
          >
            🃏 {cardSlotsUsed}
          </button>
          <HelpButton helpId="tabs.heroes" title="Прокачка героя" />
        </div>
      </div>
      {showBackpack && (
        <BackpackModal
          backpack={cardBackpack}
          onClose={() => setShowBackpack(false)}
          onDestroy={onDestroy}
        />
      )}
      <div className="codex-filter-row">
        {CODEX_FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            className={`cdx-filter-btn ${filter === f.key ? 'cdx-filter-active' : ''}`}
            onClick={() => setFilter(f.key)}
          >
            {f.label}
          </button>
        ))}
      </div>
      <div className="codex-grid heroes-codex-screen__grid">
        {heroes.length === 0 && (
          <p className="heroes-codex-screen__empty">Призовите героев у Алтаря в Замке</p>
        )}
        {catalogList.map((catalogHero) => {
          const owned = ownedByTemplate.get(catalogHero.templateId);
          const inTeam = owned ? teamSet.has(owned.uid) : false;
          const displayHero = owned ? ownedHeroForCodex(owned) : catalogHero;
          return (
            <div
              key={catalogHero.templateId}
              className={[
                'heroes-codex-card-wrap',
                inTeam ? 'heroes-codex-card-wrap--in-team' : '',
              ].filter(Boolean).join(' ')}
            >
              {inTeam && (
                <span className="heroes-team-badge">В отряде</span>
              )}
              <CodexCard
                hero={displayHero}
                locked={!owned}
                selected={inTeam}
                level={owned?.level}
                onClick={() => {
                  if (owned) setActive(owned.uid);
                  else setPreviewHero(catalogHero);
                }}
              />
              {owned && (
                <GameButton
                  type="button"
                  className={`btn btn-small heroes-team-btn${inTeam ? ' heroes-team-btn--active' : ''}`}
                  disabled={!inTeam && teamFull}
                  debounceMs={400}
                  data-testid={inTeam ? `hero-team-remove-${owned.uid}` : `hero-team-add-${owned.uid}`}
                  onClick={() => onTeamToggle(owned.uid)}
                >
                  {inTeam ? 'Убрать из отряда' : 'В отряд'}
                </GameButton>
              )}
            </div>
          );
        })}
      </div>
      {previewHero && createPortal(
        <CodexDetail hero={previewHero} owned={false} onClose={() => setPreviewHero(null)} />,
        document.body
      )}
    </div>
  );
}


// ── tabs/misc.jsx ──
function RankChestsSection({ userId, power, onClaimed }) {
  const [tiers, setTiers] = useState(null);
  const [msg, setMsg]     = useState('');

  const load = useCallback(async () => {
    try {
      const data = await api(`/api/rank/tiers/${userId}`);
      setTiers(data.tiers);
    } catch {}
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  async function handleClaim(tierId) {
    try {
      const data = await api('/api/rank/claim', { userId, tierId });
      setMsg(`✅ Получен ${data.tier.name}!`);
      setTimeout(() => setMsg(''), 2000);
      onClaimed(data.tier);
      load();
    } catch (e) { setMsg(e.message); setTimeout(() => setMsg(''), 2000); }
  }

  if (!tiers) return null;

  return (
    <div className="rank-chests">
      <h3 className="section-title">🎁 Сундуки за мощь</h3>
      {msg && <p className="forge-msg">{msg}</p>}
      <div className="rank-chest-list">
        {tiers.map(t => (
          <div key={t.id} className={`rank-chest-card ${!t.unlocked ? 'rank-chest-locked' : ''} ${t.claimed ? 'rank-chest-claimed' : ''}`}>
            <span className="rank-chest-icon">{t.icon}</span>
            <div className="rank-chest-info">
              <p className="rank-chest-name">{t.name}</p>
              <p className="rank-chest-req">Мощь {fmt(t.minPower)}+</p>
              <p className="rank-chest-reward">🪙 {fmt(t.gold)} · 💎 {fmt(t.crystals)}</p>
            </div>
            {t.claimed ? (
              <span className="rank-chest-done">✓</span>
            ) : t.unlocked ? (
              <button className="btn-tiny" onClick={() => handleClaim(t.id)}>Забрать</button>
            ) : (
              <span className="rank-chest-lock">🔒</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function InviteFriendSection({ referralCount }) {
  function handleInvite(e) {
    e.preventDefault();
    const opened = openTelegramGroupInviteLink(TELEGRAM_FRIENDS_INVITE_LINK);
    if (!opened) {
      window.alert(`Откройте ссылку вручную: ${TELEGRAM_FRIENDS_INVITE_LINK}`);
    }
  }

  return (
    <div className="invite-card">
      <div className="invite-card-left">
        <span className="invite-icon">👥</span>
        <div>
          <p className="invite-title">Пригласи друга</p>
          <p className="invite-sub">+300 🪙 и +50 💎 за каждого · Приглашено: {referralCount}</p>
        </div>
      </div>
      <a
        href={TELEGRAM_FRIENDS_INVITE_LINK}
        target="_blank"
        rel="noopener noreferrer"
        className="btn-tiny invite-card__invite-btn"
        onClick={handleInvite}
      >
        Пригласить
      </a>
    </div>
  );
}

function formatVipPerks(tier) {
  const perks = [];
  if (tier.bonusIncome > 0) perks.push(`+${Math.round(tier.bonusIncome * 100)}% к доходу зданий`);
  if (tier.bonusCombat > 0) perks.push(`+${Math.round(tier.bonusCombat * 100)}% к урону в бою`);
  if (tier.shopDiscount > 0) perks.push(`−${Math.round(tier.shopDiscount * 100)}% на покупку алмазов за золото`);
  return perks;
}

function VipPrivilegesBody({ levels, vip }) {
  const tiers = (levels || []).filter((t) => t.level > 0);
  return (
    <div className="vip-privileges">
      <p className="vip-privileges__intro">
        VIP повышается от покупок алмазов в магазине. Бонусы действуют постоянно.
      </p>
      {tiers.map((tier) => {
        const active = (vip?.level || 0) >= tier.level;
        return (
          <div key={tier.level} className={`vip-privileges__row ${active ? 'vip-privileges__row--active' : ''}`}>
            <div className="vip-privileges__head">
              <b>VIP {tier.level}</b>
              <span className="vip-privileges__need">{fmt(tier.need)} 💎 потрачено</span>
            </div>
            <ul className="vip-privileges__list">
              {formatVipPerks(tier).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function ProfileTab({ userId, lordNick, lordLevel, lord, power, powerBreakdown, equipBonus, equipSpecials, equipped, inventory, resources, buildings, heroes, lordAvatarTemplateId, onNavigateForge, onNavigateRating, onNavigateGuild, onNavigateExpertise, bloodRubies, wins, losses, referralCount, onLocalReward, onUserUpdate, onAvatarChanged, vip, solana }) {
  const { t, locale, setLocale } = useI18n();
  const { openInfo } = useInfo();
  const heroesPower = powerBreakdown?.heroes ?? power;
  const equipPower = powerBreakdown?.equipment ?? Object.values(equipBonus || {}).reduce((s, v) => s + v, 0) * 3;
  const totalPower = powerBreakdown?.total ?? (power + equipPower);
  const combatRating = powerBreakdown?.combatRating;
  const winRate      = wins + losses > 0 ? Math.round((wins/(wins+losses))*100) : 0;
  const xpPercent    = Math.min(100, Math.round(lord.xp / lord.xpToNext * 100));
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [localeBusy, setLocaleBusy] = useState(false);
  const [vipLevels, setVipLevels] = useState(null);
  const profileAvatarSrc = resolveLordAvatar({ lordAvatarTemplateId }, heroes);
  const activeAvatarId = resolveLordAvatarTemplateId({ lordAvatarTemplateId }, heroes);
  const profileUsesHeroPortrait = true;

  useEffect(() => {
    api(`/api/vip/status/${userId}`)
      .then((data) => setVipLevels(data.levels || []))
      .catch(() => setVipLevels([]));
  }, [userId]);

  function showVipPrivileges() {
    openInfo({
      title: t('profile.vipPrivileges'),
      reactContent: <VipPrivilegesBody levels={vipLevels} vip={vip} />,
    });
  }

  async function changeLocale(next) {
    if (localeBusy || next === locale) return;
    setLocaleBusy(true);
    setLocale(next);
    try {
      const data = await api('/api/profile/locale', { userId, locale: next });
      onUserUpdate(data.user);
    } catch { /* локально уже применено */ }
    setLocaleBusy(false);
  }

  async function pickAvatar(templateId) {
    if (avatarBusy) return;
    setAvatarBusy(true);
    onUserUpdate((prev) => (prev ? { ...prev, lordAvatarTemplateId: templateId } : prev));
    onAvatarChanged?.();
    try {
      const data = await api('/api/profile/avatar', { userId, templateId });
      onUserUpdate(data.user);
      onAvatarChanged?.();
    } catch (e) {
      onUserUpdate((prev) => (prev ? { ...prev, lordAvatarTemplateId } : prev));
      onAvatarChanged?.();
    }
    setAvatarBusy(false);
  }

  const profileMenu = [
    { id: 'expertise', icon: '💎', action: onNavigateExpertise },
    { id: 'rating', icon: '🥇', action: onNavigateRating },
    { id: 'forge', icon: '⚒️', action: onNavigateForge },
    { id: 'guild', icon: '🛡️', action: onNavigateGuild },
    { id: 'chests', icon: '🎁', anchor: 'profile-rank-chests' },
    { id: 'friends', icon: '👥', anchor: 'profile-friends' },
  ];

  function scrollToAnchor(id) {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // Реальные бонусы построек — те же формулы, что и в бэкенде/фронте, показываем честно
  const kazarmaLvl = buildings?.kazarma?.level || 1;
  const kuznitsaLvl = buildings?.kuznitsa?.level || 1;
  const akademiyaLvl = buildings?.akademiya?.level || 1;
  const laboratoriyaLvl = buildings?.laboratoriya?.level || 1;
  const arenaLvl = buildings?.arena?.level || 1;
  const sokrovLvl = buildings?.sokrovischnitsa?.level || 1;

  const castleBonuses = [
    { icon:'⚔️', key:'kazarma', lvl:kazarmaLvl, params:{ dmg:kazarmaLvl*3, hp:kazarmaLvl*5 } },
    { icon:'⚒️', key:'kuznitsa', lvl:kuznitsaLvl, params:{ pct:Math.min(kuznitsaLvl*4,60) } },
    { icon:'📜', key:'akademiya', lvl:akademiyaLvl, params:{ xp:akademiyaLvl*6 } },
    { icon:'🧪', key:'laboratoriya', lvl:laboratoriyaLvl, params:{ pct:Math.min(laboratoriyaLvl*4,60) } },
    { icon:'🏟️', key:'arena', lvl:arenaLvl, params:{ pct:arenaLvl*4 } },
    { icon:'💰', key:'sokrovischnitsa', lvl:sokrovLvl, params:{ cap:sokrovLvl*500 } },
  ];

  return (
    <div className="tab-content profile-tab">
      <TabTitleRow titleImg={TAB_ICONS.profile} title={t('profile.title')} helpId="tabs.profile" />

      <div className="profile-rok-hero">
        <div className="profile-rok-banner">
          <div className="profile-rok-banner-vignette" />
        </div>

        <div className="profile-rok-avatar-wrap">
          <div className="profile-rok-avatar-frame">
            <div className="profile-rok-avatar-inner">
              <img
                className={`profile-rok-avatar-img hero-bust-crop${profileUsesHeroPortrait ? ' profile-rok-avatar-img--portrait' : ''}`}
                src={profileAvatarSrc}
                alt=""
                onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling && (e.target.nextSibling.style.display = 'flex'); }}
              />
              <span className="profile-rok-avatar-icon" style={{ display: 'none' }}>👑</span>
            </div>
            <span className="profile-rok-level-ring">{lordLevel}</span>
          </div>
        </div>

        <h2 className="profile-rok-name">{lordNick || t('common.lord')}</h2>
        <p className="profile-rok-kingdom">{t('profile.kingdom', { id: userId.slice(0, 8) })}</p>

        <div className="profile-rok-power-row">
          <span className="profile-rok-power-icon">⚡</span>
          <span className="profile-rok-power-val">{fmt(totalPower)}</span>
          <span className="profile-rok-power-label">{t('common.power')}</span>
          <InfoTip helpId="account.power" title={t('common.power')} />
        </div>

        {vip ? (
          <button type="button" className="profile-rok-vip" onClick={showVipPrivileges} aria-label={t('profile.vipPrivileges')}>
            <span className="profile-rok-vip-badge">VIP {vip.level}</span>
            <span className="profile-rok-vip-sub">
              {vip.next
                ? t('profile.vipUntil', { spent: fmt(vip.spent), need: fmt(vip.next.need), level: vip.next.level })
                : t('profile.vipMax')}
            </span>
            <span className="profile-rok-vip-hint">{t('profile.vipHint')}</span>
          </button>
        ) : (
          <button type="button" className="profile-rok-vip profile-rok-vip--empty" onClick={showVipPrivileges} aria-label={t('profile.vipPrivileges')}>
            <span className="profile-rok-vip-badge profile-rok-vip-badge--dim">VIP 0</span>
            <span className="profile-rok-vip-sub">{t('profile.vipShopHint')}</span>
            <span className="profile-rok-vip-hint">{t('profile.vipHint')}</span>
          </button>
        )}

        <div className="profile-rok-xp">
          <div className="profile-rok-xp-header">
            <span>{t('common.level')} {lordLevel}</span>
            <span>{lord.xp}/{lord.xpToNext} XP</span>
          </div>
          <div className="profile-xp-bar profile-rok-xp-bar">
            <div className="profile-xp-fill" style={{ width: `${xpPercent}%` }} />
          </div>
        </div>
      </div>

      <div className="profile-rok-stats">
        <div className="profile-rok-stat">
          <span className="profile-rok-stat-icon">🏆</span>
          <b>{wins}</b>
          <small>{t('profile.wins')}</small>
        </div>
        <div className="profile-rok-stat">
          <span className="profile-rok-stat-icon">💀</span>
          <b>{losses}</b>
          <small>{t('profile.losses')}</small>
        </div>
        <div className="profile-rok-stat">
          <span className="profile-rok-stat-icon">📊</span>
          <b>{winRate}%</b>
          <small>{t('profile.winRate')}</small>
        </div>
        <div className="profile-rok-stat">
          <span className="profile-rok-stat-icon">👥</span>
          <b>{referralCount}</b>
          <small>{t('profile.friends')}</small>
        </div>
      </div>

      <div className="profile-rok-res-strip">
        <div className="profile-rok-res"><NavIcon src={RES_ICON_PATHS.gold} alt="" className="profile-rok-res__icon" /><b>{fmt(resources.gold)}</b></div>
        <div className="profile-rok-res"><NavIcon src={RES_ICON_PATHS.wood} alt="" className="profile-rok-res__icon" /><b>{fmt(resources.wood)}</b></div>
        <div className="profile-rok-res"><NavIcon src={RES_ICON_PATHS.stone} alt="" className="profile-rok-res__icon" /><b>{fmt(resources.stone)}</b></div>
        <div className="profile-rok-res"><NavIcon src={RES_ICON_PATHS.crystals} alt="" className="profile-rok-res__icon" /><b>{fmt(resources.crystals)}</b></div>
        <div className="profile-rok-res profile-rok-res--ruby"><span className="profile-rok-res__ruby-icon" aria-hidden>💎</span><b>{fmt(bloodRubies || 0)}</b></div>
      </div>

      <div className="profile-language-picker">
        <h3 className="section-title">{t('profile.language')}</h3>
        <p className="profile-language-picker__hint">{t('profile.languageHint')}</p>
        <div className="profile-language-picker__grid">
          {Object.values(LOCALES).map((loc) => (
            <button
              key={loc.id}
              type="button"
              className={`profile-language-picker__btn ${locale === loc.id ? 'profile-language-picker__btn--active' : ''}`}
              disabled={localeBusy}
              onClick={() => changeLocale(loc.id)}
            >
              <span className="profile-language-picker__flag">{loc.flag}</span>
              <span className="profile-language-picker__label">{loc.label}</span>
            </button>
          ))}
        </div>
      </div>

      {heroes?.length > 0 && (
        <div className="profile-avatar-picker">
          <h3 className="section-title">{t('profile.avatarTitle')}</h3>
          <p className="profile-avatar-picker__hint">{t('profile.avatarHint')}</p>
          <div className="profile-avatar-picker__grid">
            {heroes.map((h) => (
              <button
                key={h.uid}
                type="button"
              className={`profile-avatar-picker__slot ${activeAvatarId === h.templateId ? 'profile-avatar-picker__slot--active' : ''}`}
              disabled={avatarBusy}
              onClick={() => pickAvatar(h.templateId)}
              title={h.name}
            >
              <img className="hero-bust-crop" src={heroCodexPortraitSrc(h.templateId)} alt={h.name} onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }} />
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="profile-rok-menu">
        {profileMenu.map(item => (
          <button
            key={item.id}
            type="button"
            className="profile-rok-menu-row"
            onClick={() => (item.action ? item.action() : scrollToAnchor(item.anchor))}
          >
            <span className="profile-rok-menu-icon">{item.icon}</span>
            <span className="profile-rok-menu-text">
              <span className="profile-rok-menu-label">{t(`profile.menu.${item.id}`)}</span>
              <span className="profile-rok-menu-sub">
                {t(`profile.menu.${item.id}Sub`, item.id === 'friends'
                  ? { count: referralCount }
                  : item.id === 'expertise'
                    ? { count: bloodRubies || 0 }
                    : undefined)}
              </span>
            </span>
            <span className="profile-rok-menu-chevron">›</span>
          </button>
        ))}
      </div>

      <div className="power-breakdown-card profile-rok-panel">
        <div className="power-breakdown-total">
          <span className="power-breakdown-icon">⚡</span>
          <div>
            <p className="power-breakdown-val">{fmt(totalPower)}</p>
            <p className="power-breakdown-label">{t('profile.powerBreakdown')}</p>
          </div>
        </div>
        {combatRating != null && combatRating !== totalPower && (
          <p className="power-breakdown-combat-rating">
            {t('profile.combatRating')}: <strong>{fmt(combatRating)}</strong>
          </p>
        )}
        <div className="power-breakdown-bars">
          {[
            { key:'heroes', val: heroesPower, max: totalPower, color:'#e8b94d' },
            { key:'equipment', val: equipPower, max: totalPower, color:'#5aa7e0' },
          ].map(row => (
            <div key={row.key} className="power-breakdown-row">
              <span className="power-breakdown-row-label">{t(`profile.${row.key}`)}</span>
              <div className="power-breakdown-row-track">
                <div className="power-breakdown-row-fill"
                  style={{ width:`${row.max>0?Math.round(row.val/row.max*100):0}%`, background:row.color }} />
              </div>
              <span className="power-breakdown-row-val">{fmt(row.val)}</span>
            </div>
          ))}
        </div>
        {vip?.bonusIncome > 0 && (
          <div className="profile-rok-vip-bonuses">
            <span>{t('profile.incomeBonus', { pct: Math.round(vip.bonusIncome * 100) })}</span>
            <span>{t('profile.combatBonus', { pct: Math.round(vip.bonusCombat * 100) })}</span>
          </div>
        )}
      </div>

      <h3 className="section-title">{t('profile.equipSection')}</h3>
      <div className="profile-equip-grid">
        {EQUIP_SLOTS.map(slot => {
          const item = equipped[slot];
          const meta = EQUIP_META[slot];
          return (
            <div key={slot} className={`profile-slot ${item ? 'profile-slot-filled profile-slot-'+item.rarity : 'profile-slot-empty'}`}>
              <span className="profile-slot-icon">{item ? meta.icon : '➕'}</span>
              {item ? (
                <>
                  <p className="profile-slot-name">{item.name}</p>
                  <p className="profile-slot-bonus">
                    {Object.entries(item.bonus).map(([k,v])=>`+${v} ${k.toUpperCase()}`).join(' ')}
                  </p>
                </>
              ) : (
                <p className="profile-slot-empty-label">{meta.name}</p>
              )}
            </div>
          );
        })}
      </div>

      {Object.values(equipBonus).some(v=>v>0) && (
        <div className="profile-equip-bonus">
          <p className="profile-equip-bonus-title">{t('profile.equipBonusTitle')}</p>
          <div className="profile-bonus-row">
            {Object.entries(equipBonus).filter(([,v])=>v>0).map(([k,v])=>(
              <span key={k} className="profile-bonus-chip">+{v} {k.toUpperCase()}</span>
            ))}
          </div>
        </div>
      )}
      {Object.values(equipSpecials || {}).some(v => v > 0) && (
        <div className="profile-equip-bonus profile-equip-bonus--special">
          <p className="profile-equip-bonus-title">{t('profile.equipSpecialTitle')}</p>
          <div className="profile-bonus-row">
            {Object.entries(equipSpecials).filter(([,v]) => v > 0).map(([k, v]) => (
              <span key={k} className="profile-bonus-chip profile-bonus-chip--legend">+{Math.round(v * 100)}% {SPECIAL_LABELS[k]}</span>
            ))}
          </div>
        </div>
      )}

      <h3 className="section-title">{t('profile.castleBonuses')}</h3>
      <div className="castle-bonus-list">
        {castleBonuses.map(b => (
          <div key={b.key} className="castle-bonus-row">
            <span className="castle-bonus-icon">{b.icon}</span>
            <div className="castle-bonus-info">
              <p className="castle-bonus-name">
                {t(`profile.buildings.${b.key}`)} <span className="castle-bonus-lvl">ур.{b.lvl}</span>
              </p>
              <p className="castle-bonus-text">{t(`profile.buildingBonus.${b.key}`, b.params)}</p>
            </div>
          </div>
        ))}
      </div>

      {/* 🔧 Временная кнопка для теста — потом можно удалить этот блок */}
      <button
        className="btn btn-ghost"
        style={{ marginTop: 10, fontSize: 11, opacity: 0.6 }}
        onClick={async () => {
          try {
            const data = await api('/api/debug/give-resources', { userId, crystals: 1000000 });
            onUserUpdate(data.user);
          } catch (e) { window.alert('Ошибка: ' + e.message); }
        }}
      >
        🔧 [Тест] +1 000 000 💎 алмазов
      </button>

      <Suspense fallback={<p className="web3-panel__hint">Загрузка Web3…</p>}>
        <LazyWeb3TokenPanel userId={userId} solana={solana} onUserUpdate={onUserUpdate} />
      </Suspense>

      <div id="profile-rank-chests">
        <RankChestsSection userId={userId} power={totalPower} onClaimed={(tier) => onLocalReward(tier)} />
      </div>

      <h3 className="section-title" id="profile-friends">👥 Друзья</h3>
      <InviteFriendSection referralCount={referralCount} />
    </div>
  );
}

// ── Кузница / крафт ──────────────────────────────────────────
function MaterialEconomyExtras({ userId, resources, materials, craftConfig, heroDust, onUserUpdate, onMsg }) {
  const converters = craftConfig?.converters || {};
  const sellPrices = craftConfig?.sellPrices || {};
  const sellRatio = craftConfig?.sellRatio ?? 0.55;
  const reforgeCost = craftConfig?.reforgeCost ?? 4;
  const dustCost = craftConfig?.dustExchangeCost ?? 1800;
  const dustReward = craftConfig?.dustExchangeReward?.gold ?? 2200;
  const [busy, setBusy] = useState(false);

  const converterLabel = (resType, emoji) => {
    const c = converters[resType];
    if (!c) return null;
    const net = Math.max(1, Math.round(c.materialGain * (1 - (c.feePct || 0))));
    return `${c.resourceCost}${emoji} → ${net} ${c.materialId === 'wood_mat' ? 'древ.' : c.materialId === 'stone_dust' ? 'пыли' : 'руды'}`;
  };

  async function run(action, body) {
    if (busy) return;
    setBusy(true);
    try {
      const data = await api(action, { userId, ...body });
      onUserUpdate(data.user);
      onMsg?.(data.gold != null ? `+${data.gold} 🪙` : 'Готово');
    } catch (e) {
      onMsg?.(normalizeAppError(e));
    }
    setBusy(false);
  }

  const commonMats = Object.entries(materials || {}).filter(([id, n]) => n > 0 && sellPrices[id]);

  return (
    <div className="material-economy-extras">
      <h4 className="section-title">⚗️ Материалы</h4>
      <div className="material-economy-extras__row">
        <button type="button" className="btn-tiny" disabled={busy || (resources?.wood || 0) < (converters.wood?.resourceCost || 90)}
          onClick={() => run('/api/craft/convert-resource', { resourceType: 'wood', batches: 1 })}>
          {converterLabel('wood', '🪵') || 'Конверт. дерева'}
        </button>
        <button type="button" className="btn-tiny" disabled={busy || (resources?.stone || 0) < (converters.stone?.resourceCost || 70)}
          onClick={() => run('/api/craft/convert-resource', { resourceType: 'stone', batches: 1 })}>
          {converterLabel('stone', '🪨') || 'Конверт. камня'}
        </button>
        <button type="button" className="btn-tiny" disabled={busy || (resources?.iron || 0) < (converters.iron?.resourceCost || 50)}
          onClick={() => run('/api/craft/convert-resource', { resourceType: 'iron', batches: 1 })}>
          {converterLabel('iron', '⚙️') || 'Конверт. железа'}
        </button>
      </div>
      <div className="material-economy-extras__row">
        <button type="button" className="btn-tiny" disabled={busy}
          onClick={() => run('/api/craft/reforge', { materialId: 'iron_ore', times: 1 })}>
          Переплавка {reforgeCost} common → rare
        </button>
        {(heroDust || 0) >= dustCost && (
          <button type="button" className="btn-tiny" disabled={busy}
            onClick={() => run('/api/dust/exchange', {})}>
            Обмен {dustCost} пыли → {fmt(dustReward)}🪙
          </button>
        )}
      </div>
      {commonMats.length > 0 && (
        <div className="material-economy-extras__sell">
          {commonMats.slice(0, 4).map(([id, n]) => (
            <button key={id} type="button" className="btn-tiny" disabled={busy}
              onClick={() => run('/api/craft/sell-material', { materialId: id, amount: Math.min(n, 5) })}>
              Продать ×{Math.min(n, 5)} (~{Math.round((sellPrices[id] || 10) * Math.min(n, 5) * sellRatio)}🪙)
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function MaterialCraftSection({ materials, onCraft, craftMsg, craftConfig, userId, resources, heroDust, onUserUpdate }) {
  const recipes = craftConfig?.recipes?.length ? craftConfig.recipes : MATERIAL_CRAFT_RECIPES;
  const materialsCatalog = craftConfig?.materials || CRAFT_MATERIALS;
  const rarityColors = craftConfig?.rarityColors || Object.fromEntries(
    Object.entries(MATERIAL_RARITY_META).map(([k, v]) => [k, v.color]),
  );

  function canAfford(cost) {
    return !Object.entries(cost).some(([k, v]) => (materials?.[k] || 0) < v);
  }

  return (
    <div className="material-craft-section">
      <MaterialEconomyExtras
        userId={userId}
        resources={resources}
        materials={materials}
        craftConfig={craftConfig}
        heroDust={heroDust}
        onUserUpdate={onUserUpdate}
        onMsg={(m) => { /* shown via craftMsg in parent if needed */ }}
      />
      {craftMsg && <p className="forge-msg">{craftMsg}</p>}
      <div className="material-craft-list">
        {recipes.map((recipe) => {
          const rarityMeta = MATERIAL_RARITY_META[recipe.rarity] || MATERIAL_RARITY_META.common;
          const rarityColor = rarityColors[recipe.rarity] || rarityMeta.color;
          const affordable = canAfford(recipe.cost);
          return (
            <div
              key={recipe.id}
              className={`material-craft-card material-craft-card--${recipe.rarity}`}
              style={{ '--craft-rarity-color': rarityColor }}
            >
              <div className="material-craft-card__icon">{recipe.icon}</div>
              <div className="material-craft-card__body">
                <p className="material-craft-card__name">{recipe.name}</p>
                <p className="material-craft-card__rarity" style={{ color: rarityColor }}>{rarityMeta.label}</p>
                <div className="material-craft-card__cost">
                  {Object.entries(recipe.cost).map(([matId, need]) => {
                    const meta = materialsCatalog[matId] || { icon: '🧪', name: matId };
                    const have = materials?.[matId] || 0;
                    return (
                      <span key={matId} className="material-craft-cost" style={{ color: have >= need ? '#6fcf97' : '#e05555' }}>
                        {meta.icon} {have}/{need}
                      </span>
                    );
                  })}
                </div>
              </div>
              <button
                type="button"
                className={`btn-tiny ${affordable ? '' : 'forge-btn-locked'}`}
                onClick={() => affordable && onCraft(recipe)}
              >
                {affordable ? 'Создать' : 'Нет материалов'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ForgeTab({ resources, inventory, equipped, recipes, onCraft, onMaterialCraft, materials, craftConfig, onEquip, onUnequip, kuznitsaLevel, userId, onUserUpdate, lordLevel, heroes, heroDust, embedded = false }) {
  const [filterSlot, setFilterSlot] = useState('all');
  const [craftMsg,   setCraftMsg]   = useState('');
  const [subTab, setSubTab]         = useState('gear'); // 'gear' | 'amulets' | 'materials'
  const slots = ['all', ...EQUIP_SLOTS];

  const maxHeroLevel = heroes && heroes.length ? Math.max(...heroes.map(h => h.level)) : 1;
  const discount = Math.min(0.6, (kuznitsaLevel || 1) * 0.04); // -4% за уровень, максимум -60%
  const recipesList = recipes?.length ? recipes : EQUIPMENT_CATALOG_LOCAL;
  const recipesFiltered = filterSlot === 'all' ? recipesList : recipesList.filter(r => r.slot === filterSlot);

  function discountedCost(cost) {
    const out = {};
    Object.entries(cost).forEach(([k, v]) => { out[k] = Math.round(v * (1 - discount)); });
    return out;
  }

  function canAfford(cost) {
    const dcost = discountedCost(cost);
    return !findMissingSpendableResource(resources, dcost);
  }

  async function handleCraft(recipe) {
    if (maxHeroLevel < recipe.reqLevel) { setCraftMsg(`Нужен герой ${recipe.reqLevel} уровня!`); setTimeout(()=>setCraftMsg(''),2500); return; }
    const dcost = discountedCost(recipe.cost);
    if (!canAfford(recipe.cost)) {
      setCraftMsg(insufficientResourcesMessage(resources, dcost));
      setTimeout(()=>setCraftMsg(''),2500);
      return;
    }
    try {
      await onCraft(recipe);
      setCraftMsg(`✅ Скрафтовано: ${recipe.name}`);
    } catch (e) {
      setCraftMsg(e.message || 'Ошибка крафта');
    }
    setTimeout(()=>setCraftMsg(''),2500);
  }

  async function handleMaterialCraft(recipe) {
    try {
      await onMaterialCraft(recipe);
      setCraftMsg(`✅ Создано: ${recipe.name}`);
    } catch (e) {
      setCraftMsg(e.message || 'Ошибка крафта');
    }
    setTimeout(()=>setCraftMsg(''),2500);
  }

  const body = (
    <>
      {!embedded && (
        <TabTitleRow titleImg={TAB_ICONS.forge} title="Кузница" helpId="tabs.forge" />
      )}

      <div className="castle-inner-tabs" style={{ marginBottom: 12 }}>
        <button type="button" className={`cit-btn ${subTab === 'gear' ? 'cit-active' : ''}`} onClick={() => setSubTab('gear')}>⚔️ Снаряжение</button>
        <button type="button" className={`cit-btn ${subTab === 'materials' ? 'cit-active' : ''}`} onClick={() => setSubTab('materials')}>🧪 Материалы</button>
        <button type="button" className={`cit-btn ${subTab === 'amulets' ? 'cit-active' : ''}`} onClick={() => setSubTab('amulets')}>🔺 Амулеты</button>
      </div>

      {subTab === 'amulets' ? (
        <AmuletsSection userId={userId} resources={resources} onUserUpdate={onUserUpdate} lordLevel={lordLevel} />
      ) : subTab === 'materials' ? (
        <MaterialCraftSection
          materials={materials}
          onCraft={handleMaterialCraft}
          craftMsg={craftMsg}
          craftConfig={craftConfig}
          userId={userId}
          resources={resources}
          heroDust={heroDust}
          onUserUpdate={onUserUpdate}
        />
      ) : (
      <>
      {discount > 0 && (
        <div className="forge-discount-banner">
          🏗️ Кузница ур.{kuznitsaLevel}: скидка на крафт −{Math.round(discount * 100)}%
        </div>
      )}

      <div className="forge-filter">
        {slots.map(s => (
          <button key={s} type="button" className={`cdx-filter-btn forge-filter-btn ${filterSlot === s ? 'cdx-filter-active' : ''}`}
            onClick={() => setFilterSlot(s)}>
            {s === 'all' ? 'Все' : (
              <>
                <span className="forge-filter-btn__icon">{EQUIP_META[s].icon}</span>
                <span>{EQUIP_META[s].name}</span>
              </>
            )}
          </button>
        ))}
      </div>

      {craftMsg && <p className="forge-msg">{craftMsg}</p>}

      {Object.values(equipped).some(Boolean) && (
        <div className="forge-equipped-bar">
          <span className="forge-eq-label">📦 Одето:</span>
          {EQUIP_SLOTS.map(slot => equipped[slot] && (
            <button key={slot} type="button" className="forge-equipped-chip" onClick={() => onUnequip(slot)}>
              {EQUIP_META[slot].icon} {equipped[slot].name} ✕
            </button>
          ))}
        </div>
      )}

      <div className={`forge-list ${embedded ? 'forge-list--room' : ''}`}>
        {!recipesFiltered.length && (
          <p className="forge-msg">Загрузка каталога снаряжения…</p>
        )}
        {recipesFiltered.map(recipe => {
          const owned      = inventory.find(i=>i.id===recipe.id);
          const levelLocked = maxHeroLevel < recipe.reqLevel;
          const affordable = canAfford(recipe.cost);
          const isEquipped = equipped[recipe.slot]?.id === recipe.id;
          const dcost      = discountedCost(recipe.cost);
          const imgSrc = equipImageSrc(recipe);

          return (
            <div key={recipe.id} className={`forge-card forge-card-${recipe.rarity} ${levelLocked?'forge-card-level-locked':''}`}>
              <div className="forge-card-thumb">
                <EquipSprite
                  src={imgSrc}
                  className="forge-card-img"
                  onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling && (e.target.nextSibling.style.display = 'flex'); }}
                />
                <span className="forge-card-icon-fallback">{EQUIP_META[recipe.slot].icon}</span>
              </div>
              <div className="forge-card-left">
                <div>
                  <p className="forge-card-name">{recipe.name}</p>
                  <p className="forge-card-rarity" style={{color:RARITY_CRAFT[recipe.rarity].color}}>
                    {RARITY_CRAFT[recipe.rarity].label} · Ур.{recipe.reqLevel}+
                  </p>
                  <p className="forge-card-bonus">
                    {Object.entries(recipe.bonus).map(([k,v])=>`+${v} ${k.toUpperCase()}`).join('  ')}
                  </p>
                  {recipe.special && (
                    <p className="forge-card-special">✦ {formatEquipSpecial(recipe.special)}</p>
                  )}
                  {levelLocked ? (
                    <p className="forge-card-locked-msg">🔒 Нужен герой {recipe.reqLevel} уровня (сейчас макс. {maxHeroLevel})</p>
                  ) : (
                    <p className="forge-card-cost">
                      {Object.entries(dcost).map(([k,v])=>{
                        const icons={wood:'🪵',stone:'🪨',gold:'🪙',crystals:'💎 Алм.'};
                        const has = (resources[k]||0) >= v;
                        const orig = recipe.cost[k];
                        return (
                          <span key={k} style={{color:has?'#6fcf97':'#e05555'}}>
                            {icons[k]}{v}{discount>0 && orig!==v ? <s style={{opacity:0.5,marginLeft:2}}>{orig}</s> : null}{' '}
                          </span>
                        );
                      })}
                    </p>
                  )}
                </div>
              </div>
              <div className="forge-card-actions">
                {isEquipped ? (
                  <button className="btn-tiny forge-btn-unequip" onClick={()=>onUnequip(recipe.slot)}>Снять</button>
                ) : owned ? (
                  <button className="btn-tiny" onClick={()=>onEquip(recipe)}>Надеть</button>
                ) : (
                  <button type="button" className={`btn-tiny ${affordable && !levelLocked ? '' : 'forge-btn-locked'}`}
                    onClick={() => handleCraft(recipe)}>
                    {levelLocked ? 'Закрыто' : affordable ? 'Скрафтовать' : 'Нет ресурсов'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      </>
      )}
    </>
  );

  if (embedded) return body;
  return <div className="tab-content">{body}</div>;
}
function BackpackTab({ backpackGrid, backpackSlots, backpackUsed, backpackItems, materials, craftConfig, resources, onExpand, onOpenBossChest, equipmentCatalog, userId, onUserUpdate, onError }) {
  const [bpTab, setBpTab] = useState('items'); // items | materials | chests
  const [selected, setSelected] = useState(null);
  const [bossOpenResult, setBossOpenResult] = useState(null);
  const [openingChestId, setOpeningChestId] = useState(null);

  useEffect(() => {
    setSelected(null);
  }, [bpTab]);

  const allSlots = filterBackpackGearGrid(backpackGrid);
  const itemSlots = Array.from({ length: backpackSlots }, (_, i) => allSlots[i] || null);
  const chestSlots = allSlots.filter((s) => s && s.type === 'chest' && BOSS_CHEST_IDS.includes(s.id));

  const expandCost = Math.round(750 * Math.pow(1.18, Math.max(0, Math.round((backpackSlots - 40) / 10))));
  const used = backpackUsed ?? allSlots.filter(Boolean).length;

  const displayCtx = { heroesCatalog: HEROES_CATALOG, heroLocal: HERO_LOCAL, equipmentCatalog, craftConfig };
  const selectedDisplay = selected && selected.type !== 'card' && selected.type !== 'summon'
    ? resolveBackpackItemDisplay(selected, displayCtx)
    : null;

  const materialsCatalog = craftConfig?.materials || CRAFT_MATERIALS;

  const allMaterialEntries = Object.entries(materialsCatalog)
    .map(([id, meta]) => ({ id, ...meta, count: materials?.[id] || 0 }))
    .sort((a, b) => (a.rarity || '').localeCompare(b.rarity || '') || a.name.localeCompare(b.name));

  async function handleOpenBossChest(chestId) {
    if (openingChestId) return;
    setOpeningChestId(chestId);
    await new Promise((r) => setTimeout(r, 680));
    try {
      const data = await onOpenBossChest(chestId);
      setBossOpenResult(data);
    } catch (e) {
      onError?.(e);
    }
    setOpeningChestId(null);
  }

  return (
    <div className="backpack-tab">
      <div className="backpack-tab__vault">
        <header className="backpack-tab__header">
          <div className="backpack-tab__title-row">
            <h1 className="backpack-tab__title">🎒 Рюкзак</h1>
            <span className="backpack-tab__capacity">{used} / {backpackSlots}</span>
          </div>
          <div className="backpack-tab__capacity-bar" aria-hidden>
            <span style={{ width: `${Math.min(100, Math.round((used / Math.max(1, backpackSlots)) * 100))}%` }} />
          </div>
          <button
            type="button"
            className="btn-tiny backpack-tab__expand"
            disabled={(resources.crystals || 0) < expandCost}
            onClick={onExpand}
          >
            ➕ Расширить +10 · {expandCost} 💎
          </button>
        </header>

        <div className="backpack-inner-tabs" role="tablist" aria-label="Разделы рюкзака">
          <button type="button" role="tab" aria-selected={bpTab === 'items'} className={`backpack-tab-btn ${bpTab === 'items' ? 'backpack-tab-btn--active' : ''}`} onClick={() => setBpTab('items')}>Снаряжение</button>
          <button type="button" role="tab" aria-selected={bpTab === 'materials'} className={`backpack-tab-btn ${bpTab === 'materials' ? 'backpack-tab-btn--active' : ''}`} onClick={() => setBpTab('materials')}>Материалы</button>
          <button type="button" role="tab" aria-selected={bpTab === 'chests'} className={`backpack-tab-btn ${bpTab === 'chests' ? 'backpack-tab-btn--active' : ''}`} onClick={() => setBpTab('chests')}>Сундуки</button>
        </div>

        <div className="backpack-tab__content">
          {bpTab === 'items' && (
            <div className="backpack-tab__grid" role="list" aria-label="Слоты снаряжения">
              {Array.from({ length: backpackSlots }, (_, i) => {
                const item = itemSlots[i] || null;
                const display = item ? resolveBackpackItemDisplay(item, displayCtx) : null;
                const slotClass = [
                  'backpack-slot',
                  item ? 'backpack-slot--filled' : 'backpack-slot--empty',
                  display?.isEquipment ? `backpack-slot--equip backpack-slot--rarity-${display.rarity || 'common'}` : '',
                  item?.type === 'crafted' ? `backpack-slot--crafted backpack-slot--rarity-${display?.rarity || 'common'}` : '',
                  item?.type === 'chest' ? 'backpack-slot--chest' : '',
                  item?.type === 'material' ? 'backpack-slot--material' : '',
                ].filter(Boolean).join(' ');
                return (
                  <button
                    key={i}
                    type="button"
                    role="listitem"
                    className={slotClass}
                    style={display?.rarityColor ? { '--slot-rarity-color': display.rarityColor, '--slot-rarity-glow': display.rarityGlow } : undefined}
                    onClick={() => item && setSelected(item)}
                    aria-label={display ? `${display.name} ×${item.count}` : `Пустой слот ${i + 1}`}
                  >
                    {display ? (
                      <>
                        {display.isEquipment && (
                          <span className="backpack-slot__slot-badge" aria-hidden>{display.slotIcon}</span>
                        )}
                        <span className={`backpack-slot__icon ${display.isEquipment ? 'backpack-slot__icon--equip' : ''}`}>
                          {display.isEquipment && display.image ? (
                            <EquipSprite src={display.image} variant="backpack" className="backpack-slot__equip-img" />
                          ) : (
                            <span className="backpack-slot__emoji">{display.emoji || display.icon || '📦'}</span>
                          )}
                        </span>
                        {item.count > 1 && <span className="backpack-slot__count">×{item.count}</span>}
                      </>
                    ) : (
                      <span className="backpack-slot__empty-mark" aria-hidden />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {bpTab === 'materials' && (
            <div className="backpack-materials-grid">
              {allMaterialEntries.map((m) => {
                const rarityMeta = MATERIAL_RARITY_META[m.rarity] || MATERIAL_RARITY_META.common;
                return (
                  <div
                    key={m.id}
                    className={`backpack-material-card backpack-material-card--${m.rarity} ${m.count > 0 ? '' : 'backpack-material-card--empty'}`}
                    style={{ '--mat-rarity-color': rarityMeta.color, '--mat-rarity-glow': rarityMeta.glow }}
                  >
                    <span className="backpack-material-card__icon">{m.icon}</span>
                    <div className="backpack-material-card__info">
                      <span className="backpack-material-card__name">{m.name}</span>
                      <span className="backpack-material-card__rarity">{rarityMeta.label}</span>
                    </div>
                    <b className="backpack-material-card__count">×{m.count}</b>
                  </div>
                );
              })}
            </div>
          )}

          {bpTab === 'chests' && (
            <div className="backpack-chests-grid">
              {BOSS_CHEST_IDS.map((chestId) => {
                const count = backpackItems?.[`chest:${chestId}`] || 0;
                const meta = CHEST_META[chestId] || { name: chestId, icon: '🎁' };
                const rarityMeta = MATERIAL_RARITY_META[meta.rarity] || MATERIAL_RARITY_META.common;
                const isOpening = openingChestId === chestId;
                return (
                  <div
                    key={chestId}
                    className={`backpack-boss-chest backpack-boss-chest--${meta.rarity || 'common'} ${count > 0 ? 'backpack-boss-chest--ready' : ''} ${isOpening ? 'backpack-boss-chest--opening' : ''}`}
                    style={{ '--chest-rarity-color': rarityMeta.color, '--chest-rarity-glow': rarityMeta.glow }}
                  >
                    <span className="backpack-boss-chest__glow" aria-hidden />
                    <span className="backpack-boss-chest__icon">{meta.icon}</span>
                    <p className="backpack-boss-chest__name">{meta.name}</p>
                    <p className="backpack-boss-chest__count">{count > 0 ? `×${count}` : 'Нет'}</p>
                    <button
                      type="button"
                      className="btn-tiny"
                      disabled={count < 1 || isOpening}
                      onClick={() => handleOpenBossChest(chestId)}
                    >
                      {isOpening ? '…' : 'Открыть'}
                    </button>
                  </div>
                );
              })}
              {chestSlots.length === 0 && (
                <p className="backpack-chests-hint">Сундуки боссов выпадают за победу над боссами на Арене</p>
              )}
            </div>
          )}
        </div>

        {IS_DEV && userId && (
          <div className="dev-craft-panel">
            <p className="dev-craft-panel__title">🛠 Dev: боссы</p>
            <div className="dev-craft-panel__btns">
              {['normal', 'enhanced', 'world'].map((tier) => (
                <button key={tier} type="button" className="btn-tiny" onClick={async () => {
                  try {
                    const data = await api('/api/dev/boss-victory', { userId, tier });
                    onUserUpdate(data.user);
                  } catch (e) { onError?.(e); }
                }}>Босс {tier}</button>
              ))}
              {BOSS_CHEST_IDS.map((id) => (
                <button key={id} type="button" className="btn-tiny" onClick={async () => {
                  try {
                    const data = await api('/api/dev/boss-victory', { userId, chestId: id });
                    onUserUpdate(data.user);
                  } catch (e) { onError?.(e); }
                }}>+{CHEST_META[id]?.icon}</button>
              ))}
            </div>
          </div>
        )}
      </div>

      {selectedDisplay && (
        <div className="backpack-detail" onClick={() => setSelected(null)}>
          <div
            className={`backpack-detail__panel ${selectedDisplay.isEquipment ? `backpack-detail__panel--equip backpack-detail__panel--rarity-${selectedDisplay.rarity || 'common'}` : ''}`}
            style={selectedDisplay.rarityColor ? { '--slot-rarity-color': selectedDisplay.rarityColor, '--slot-rarity-glow': selectedDisplay.rarityGlow } : undefined}
            onClick={(e) => e.stopPropagation()}
          >
            <button type="button" className="backpack-detail__close" onClick={() => setSelected(null)}>✕</button>
            <div className={`backpack-detail__icon ${selectedDisplay.isEquipment ? 'backpack-detail__icon--equip' : ''}`}>
              {selectedDisplay.isEquipment && selectedDisplay.image ? (
                <EquipSprite src={selectedDisplay.image} variant="backpack" className="backpack-detail__equip-img" />
              ) : (
                <span>{selectedDisplay.emoji || selectedDisplay.icon}</span>
              )}
              {selectedDisplay.isEquipment && (
                <span className="backpack-detail__slot-badge">{selectedDisplay.slotIcon}</span>
              )}
            </div>
            <h3 className="backpack-detail__name" style={selectedDisplay.rarityColor ? { color: selectedDisplay.rarityColor } : undefined}>
              {selectedDisplay.name}
            </h3>
            <p className="backpack-detail__sub">
              {selectedDisplay.isEquipment ? (
                <>
                  <span className="backpack-detail__rarity">{selectedDisplay.rarityLabel}</span>
                  {' · '}{selectedDisplay.subtitle}
                  {selectedDisplay.reqLevel ? ` · Ур.${selectedDisplay.reqLevel}+` : ''}
                  {' · ×'}{selected.count}
                </>
              ) : (
                <>{selectedDisplay.subtitle}{selectedDisplay.rarityLabel ? ` · ${selectedDisplay.rarityLabel}` : ''} · ×{selected.count}</>
              )}
            </p>
            {selectedDisplay.description && (
              <p className="backpack-detail__hint">{selectedDisplay.description}</p>
            )}
            {selectedDisplay.bonusText && (
              <p className="backpack-detail__bonus">{selectedDisplay.bonusText}</p>
            )}
            {selectedDisplay.specialText && (
              <p className="backpack-detail__special">✦ {selectedDisplay.specialText}</p>
            )}
            {selectedDisplay.isEquipment && (
              <p className="backpack-detail__hint">Надеть можно в Кузнице</p>
            )}
          </div>
        </div>
      )}

      {bossOpenResult && (
        <BossChestOpenModal
          result={bossOpenResult}
          onClose={() => setBossOpenResult(null)}
        />
      )}
    </div>
  );
}

// ============================================================
//  СУНДУК — открытие сундуков, добытых в боях
// ============================================================

function ChestVaultItem({ type, meta, count, busy, isOpening, onOpen, onOpenAll }) {
  const canOpen = count > 0 && !busy;
  return (
    <div className={`chest-vault-item chest-vault-item--${type.id} ${count > 0 ? 'chest-vault-item--ready' : 'chest-vault-item--empty'} ${isOpening ? 'chest-vault-item--opening' : ''}`}>
      <button
        type="button"
        className="chest-vault-item__hit"
        onClick={canOpen && !isOpening ? onOpen : undefined}
        disabled={!canOpen || isOpening}
        aria-label={`${meta.name || type.id}, ${count} шт.`}
      >
        <span className="chest-vault-item__glow" aria-hidden />
        <span className="chest-vault-item__coins" aria-hidden />
        <span className="chest-vault-item__sprite">
          <img src={type.img} alt="" className="chest-vault-item__img chest-vault-item__img--closed" />
          <img src={type.imgOpen || type.img} alt="" className="chest-vault-item__img chest-vault-item__img--open" />
          <span className="chest-vault-item__sparkles" aria-hidden />
        </span>
        {count > 0 && <span className="chest-vault-item__count">×{count}</span>}
      </button>
      <p className="chest-vault-item__name">
        {meta.name || type.id}
        <InfoTip helpId={`chest.${type.id}`} title={meta.name || type.id} />
      </p>
      <p className="chest-vault-item__desc">{type.desc}</p>
      {count > 1 && (
        <button
          type="button"
          className="chest-vault-item__open-all"
          disabled={busy || isOpening}
          onClick={onOpenAll}
        >
          Открыть ×{Math.min(count, 10)}
        </button>
      )}
    </div>
  );
}

function ChestTab({ backpackItems, userId, onUserUpdate, onError }) {
  const [openResult, setOpenResult] = useState(null);
  const [openedChestImg, setOpenedChestImg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [openingId, setOpeningId] = useState(null);

  const counts = {};
  for (const t of CHEST_TAB_TYPES) counts[t.id] = backpackItems?.[`chest:${t.id}`] || 0;
  const totalChests = Object.values(counts).reduce((s, v) => s + v, 0);

  async function openChest(chestId, count, chestImg) {
    if (busy) return;
    setOpeningId(chestId);
    setBusy(true);
    await new Promise((r) => setTimeout(r, 720));
    try {
      const data = await api('/api/chest/open', { userId, chestId, count });
      onUserUpdate(data.user);
      setOpenedChestImg(chestImg || CHEST_ICON_PATHS[chestId] || null);
      setOpenResult(data);
    } catch (e) { onError(e); }
    setOpeningId(null);
    setBusy(false);
  }

  return (
    <div className="tab-content chest-tab">
      <div className="chest-vault-screen">
        <header className="chest-vault-screen__head">
          <TabTitleRow titleImg={TAB_ICONS.shop} title="Сокровищница" helpId="tabs.chest" />
          <p className="chest-vault-screen__total">
            {totalChests > 0 ? `Сундуков: ${totalChests}` : 'Пока пусто — побеждай на Арене'}
          </p>
        </header>

        <div className="chest-vault-screen__stage">
          {CHEST_TAB_TYPES.map((t) => {
            const meta = CHEST_META[t.id] || {};
            const count = counts[t.id];
            return (
              <ChestVaultItem
                key={t.id}
                type={t}
                meta={meta}
                count={count}
                busy={busy}
                isOpening={openingId === t.id}
                onOpen={() => openChest(t.id, 1, t.imgOpen || t.img)}
                onOpenAll={() => openChest(t.id, Math.min(count, 10), t.imgOpen || t.img)}
              />
            );
          })}
        </div>

        {totalChests === 0 && (
          <p className="chest-vault-screen__hint">
            Сундуки выпадают за победы на этажах Арены.<br />
            Первое прохождение этажа — гарантированный сундук!
          </p>
        )}
      </div>

      {openResult && (
        <ChestRewardModal
          result={openResult}
          chestImg={openedChestImg}
          onClose={() => { setOpenResult(null); setOpenedChestImg(null); }}
        />
      )}
    </div>
  );
}
function TerritoryTimer({ claimedAt, rate, bonusMult = 1 }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 10000);
    return () => clearInterval(t);
  }, []);
  const pending = territoryPendingAmount({ claimed: true, claimedAt }, rate, bonusMult);
  const fill = territoryFillPct({ claimed: true, claimedAt });
  const capped = fill >= 100;
  return (
    <div className="territory-timer">
      <div className="territory-timer__bar" aria-hidden>
        <span className={capped ? 'territory-timer__fill territory-timer__fill--full' : 'territory-timer__fill'} style={{ width: `${fill}%` }} />
      </div>
      <span className={`territory-timer__amt ${capped ? 'territory-timer__amt--full' : ''}`}>
        {fmt(pending)} {capped ? '· полный склад' : 'накоплено'}
      </span>
    </div>
  );
}

function TerritoryTab({
  territory,
  territorySlots,
  territoryStats,
  castleLevel,
  onAttack,
  onCollect,
  onCollectAll,
  onRelease,
  onExpand,
  resources,
  lordLevel,
  bonusMult = 1,
  attackBusy = false,
}) {
  const [resFilter, setResFilter] = useState('gold');
  const [selectedKey, setSelectedKey] = useState(null);
  const [collectAllBusy, setCollectAllBusy] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 30000);
    return () => clearInterval(t);
  }, []);

  const allSlots = TERRITORY_TYPES_UI.flatMap((type) => {
    const slotCount = territorySlots?.[type.id] || 2;
    return Array.from({ length: slotCount }, (_, i) => {
      const key = `${type.id}_${i}`;
      const state = territory?.[key] || { claimed: false };
      return { key, type, state, guardName: TERRITORY_GUARDS[i % TERRITORY_GUARDS.length], index: i };
    });
  });

  const stats = territoryStats || {};
  const autoPct = stats.autoCollectPct ?? 0;
  const manualBonusPct = stats.manualBonusPct ?? 15;
  const passivePerHour = stats.passivePerHour || {};
  const passiveTotalHour = Object.values(passivePerHour).reduce((s, v) => s + (v || 0), 0);
  const fullSlots = stats.fullSlots ?? 0;
  const nextUnlock = stats.nextAutoUnlock;

  const ownedSlots = allSlots.filter((s) => s.state.claimed);
  const grossHourly = stats.grossPerHour ?? ownedSlots.reduce((sum, s) => sum + s.type.rate, 0);
  const hourlyIncome = grossHourly;
  const pendingTotal = stats.pendingManual ?? ownedSlots.reduce(
    (sum, s) => sum + territoryPendingAmount(s.state, s.type.rate, bonusMult),
    0,
  );
  const hasCollectable = pendingTotal > 0;

  const activeType = TERRITORY_TYPES_UI.find((t) => t.id === resFilter) || TERRITORY_TYPES_UI[0];
  const slotCount = territorySlots?.[activeType.id] || 2;
  const typeSlots = Array.from({ length: slotCount }, (_, i) => {
    const key = `${activeType.id}_${i}`;
    const state = territory?.[key] || { claimed: false };
    return {
      key,
      state,
      guardName: TERRITORY_GUARDS[i % TERRITORY_GUARDS.length],
      index: i,
      guardHp: territoryGuardHp(activeType, i, lordLevel),
    };
  });
  const claimedCount = typeSlots.filter((s) => s.state.claimed).length;
  const canExpand = slotCount < TERRITORY_MAX_SLOTS_UI;
  const expandCost = territoryExpandCostDisplay(slotCount);
  const selected = selectedKey ? typeSlots.find((s) => s.key === selectedKey) : null;

  async function handleCollectAll() {
    if (!hasCollectable || collectAllBusy) return;
    setCollectAllBusy(true);
    try {
      await onCollectAll?.();
    } finally {
      setCollectAllBusy(false);
    }
  }

  return (
    <div className="territory-tab">
      <div className="territory-tab__vault">
        <header className="territory-tab__header">
          <TabTitleRow titleImg={TAB_ICONS.mines} title="Территория" helpId="tabs.territory" />
          <p className="territory-tab__desc">
            Захватывай участки, получай пассивный автосбор и бонус +{manualBonusPct}% за ручной сбор.
          </p>
        </header>

        <div className={`territory-auto-card ${autoPct > 0 ? 'territory-auto-card--active' : 'territory-auto-card--locked'}`}>
          <div className="territory-auto-card__ring" style={{ '--auto-pct': autoPct }}>
            <span className="territory-auto-card__pct">{autoPct}%</span>
          </div>
          <div className="territory-auto-card__info">
            <h3 className="territory-auto-card__title">
              {autoPct > 0 ? '⚙️ Автосбор активен' : '🔒 Автосбор закрыт'}
            </h3>
            {autoPct > 0 ? (
              <>
                <p className="territory-auto-card__sub">
                  Пассивно: <b>+{fmt(passiveTotalHour)}/ч</b> с участков · видно в панели ресурсов
                </p>
                <div className="territory-auto-card__chips">
                  {TERRITORY_TYPES_UI.map((t) => (passivePerHour[t.id] > 0 ? (
                    <span key={t.id} className="territory-auto-chip" style={{ '--ter-color': t.color }}>
                      {t.resIcon}+{fmt(passivePerHour[t.id])}/ч
                    </span>
                  ) : null))}
                </div>
              </>
            ) : (
              <p className="territory-auto-card__sub">
                Улучши Замок до <b>2 ур.</b> — тогда {nextUnlock ? `${nextUnlock.pct}%` : '22%'} добычи пойдёт в ресурсы автоматически.
                {castleLevel != null && <span> Сейчас: ур. {castleLevel}.</span>}
              </p>
            )}
            {autoPct > 0 && nextUnlock && (
              <p className="territory-auto-card__next">
                След. бонус: Замок {nextUnlock.castleLevel} ур. → {nextUnlock.pct}% автосбора
              </p>
            )}
          </div>
        </div>

        {fullSlots > 0 && (
          <div className="territory-alert territory-alert--full" role="status">
            ⚠️ {fullSlots} участок(ов) заполнены ({TERRITORY_CAP_HOURS_UI} ч). Собери вручную — бонус +{manualBonusPct}%!
          </div>
        )}

        <div className="territory-dashboard">
          <div className="territory-dashboard__stat">
            <span className="territory-dashboard__label">Потенциал / ч</span>
            <b className="territory-dashboard__val">+{fmt(hourlyIncome)}</b>
          </div>
          <div className="territory-dashboard__stat">
            <span className="territory-dashboard__label">Участков</span>
            <b className="territory-dashboard__val">{ownedSlots.length}</b>
          </div>
          <div className="territory-dashboard__stat territory-dashboard__stat--pending">
            <span className="territory-dashboard__label">Ручной сбор</span>
            <b className="territory-dashboard__val">{fmt(pendingTotal)}</b>
          </div>
          <button
            type="button"
            className="btn-tiny territory-dashboard__collect-all"
            disabled={!hasCollectable || collectAllBusy}
            onClick={handleCollectAll}
          >
            {collectAllBusy ? '…' : `⛏️ Собрать (+${manualBonusPct}%)`}
          </button>
        </div>

        <div className="territory-res-tabs" role="tablist" aria-label="Тип ресурса">
          {TERRITORY_TYPES_UI.map((type) => {
            const count = territorySlots?.[type.id] || 2;
            const owned = Object.entries(territory || {}).filter(
              ([k, s]) => s?.claimed && k.startsWith(`${type.id}_`),
            ).length;
            return (
              <button
                key={type.id}
                type="button"
                role="tab"
                aria-selected={resFilter === type.id}
                className={`territory-res-tab ${resFilter === type.id ? 'territory-res-tab--active' : ''}`}
                style={{ '--ter-color': type.color }}
                onClick={() => { setResFilter(type.id); setSelectedKey(null); }}
              >
                <span className="territory-res-tab__icon">{type.resIcon}</span>
                <span className="territory-res-tab__name">{type.short}</span>
                <span className="territory-res-tab__count">{owned}/{count}</span>
              </button>
            );
          })}
        </div>

        <div className="territory-zone">
          <div className="territory-zone__head">
            <h3 className="territory-zone__title" style={{ color: activeType.color }}>
              {activeType.icon} {activeType.name}
            </h3>
            <span className="territory-zone__meta">+{activeType.rate}/ч · {claimedCount}/{slotCount}</span>
          </div>

          <div className="territory-map-grid" role="list" aria-label={`Участки: ${activeType.name}`}>
            {typeSlots.map(({ key, state, guardName, index, guardHp }) => {
              const isSel = selectedKey === key;
              const fill = state.claimed ? territoryFillPct(state) : 0;
              const pending = state.claimed ? territoryPendingAmount(state, activeType.rate, bonusMult) : 0;
              return (
                <button
                  key={key}
                  type="button"
                  role="listitem"
                  className={[
                    'territory-node',
                    state.claimed ? 'territory-node--owned' : 'territory-node--free',
                    fill >= 100 ? 'territory-node--full' : '',
                    autoPct > 0 && state.claimed ? 'territory-node--auto' : '',
                    isSel ? 'territory-node--sel' : '',
                  ].filter(Boolean).join(' ')}
                  style={{ '--ter-color': activeType.color }}
                  onClick={() => setSelectedKey(isSel ? null : key)}
                  aria-label={state.claimed ? `Участок ${index + 1}, накоплено ${pending}` : `Свободный участок ${index + 1}, страж ${guardName}`}
                >
                  <span className="territory-node__pin" aria-hidden />
                  <span className="territory-node__icon">{state.claimed ? activeType.resIcon : '⚔️'}</span>
                  <span className="territory-node__num">#{index + 1}</span>
                  {state.claimed && (
                    <span className="territory-node__fill" style={{ height: `${fill}%` }} aria-hidden />
                  )}
                  {state.claimed && pending > 0 && (
                    <span className="territory-node__badge">{fmt(pending)}</span>
                  )}
                </button>
              );
            })}
          </div>

          {selected && (
            <div className="territory-slot-panel" style={{ '--ter-color': activeType.color }}>
              <div className="territory-slot-panel__head">
                <h4 className="territory-slot-panel__title">
                  {activeType.short} #{selected.index + 1}
                </h4>
                <button type="button" className="territory-slot-panel__close" onClick={() => setSelectedKey(null)} aria-label="Закрыть">×</button>
              </div>
              {selected.state.claimed ? (
                <>
                  <p className="territory-slot-panel__rate">
                    Доход: <b>+{activeType.rate}/ч</b>
                    {autoPct > 0 && <span className="territory-slot-panel__auto"> · автосбор {autoPct}%</span>}
                  </p>
                  <TerritoryTimer claimedAt={selected.state.claimedAt} rate={activeType.rate} bonusMult={bonusMult} />
                  <p className="territory-slot-panel__bonus-hint">Ручной сбор: +{manualBonusPct}% к накопленному</p>
                  <div className="territory-slot-panel__actions">
                    <button
                      type="button"
                      className="btn-tiny territory-slot-panel__collect"
                      disabled={territoryPendingAmount(selected.state, activeType.rate, bonusMult) <= 0}
                      onClick={() => onCollect(selected.key)}
                    >
                      ⛏️ Собрать +{manualBonusPct}%
                    </button>
                    <button type="button" className="btn-tiny territory-slot-panel__release" onClick={() => { onRelease(selected.key); setSelectedKey(null); }}>
                      Покинуть
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="territory-slot-panel__guard">Страж: <b>{selected.guardName}</b></p>
                  <p className="territory-slot-panel__hp">HP стража: ~{fmt(selected.guardHp)}</p>
                  <p className="territory-slot-panel__hint">Победи стража отрядом из вкладки «Герои»</p>
                  <button
                    type="button"
                    className="btn-tiny territory-slot-panel__attack"
                    disabled={attackBusy}
                    onClick={() => onAttack(selected.key, activeType.id, selected.index)}
                  >
                    {attackBusy ? '⚔️ Бой…' : '⚔️ Атаковать'}
                  </button>
                </>
              )}
            </div>
          )}

          {canExpand && (
            <button
              type="button"
              className="territory-expand-btn"
              disabled={(resources.gold || 0) < expandCost}
              onClick={() => onExpand(activeType.id)}
            >
              ➕ Открыть участок #{slotCount + 1} — 🪙 {fmt(expandCost)}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================
//  ГИЛЬДИЯ — браузер гильдий, создание, рейд-босс подземелья
// ============================================================

function GuildBrowser({ userId, onGuildJoined, treasury, resources, onUserUpdate, onError, castleInvestment }) {
  const [list, setList]       = useState(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [name, setName]       = useState('');
  const [icon, setIcon]       = useState(GUILD_EMBLEMS[0]);
  const [error, setError]     = useState('');

  const loadList = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api('/api/guild/list');
      setList(data.guilds);
    } catch (e) { setError(normalizeAppError(e)); }
    setLoading(false);
  }, []);

  useEffect(() => { loadList(); }, [loadList]);

  async function handleJoin(guildId) {
    try {
      const data = await api('/api/guild/join', { userId, guildId });
      onGuildJoined(data.guild);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function handleCreate() {
    if (!name.trim()) { setError('Введи название гильдии'); return; }
    try {
      const data = await api('/api/guild/create', { userId, name, icon });
      onGuildJoined(data.guild);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  return (
    <div className="tab-content">
      <TabTitleRow titleImg={TAB_ICONS.guild} title="Гильдии" helpId="tabs.guild" />
      <p className="altar-desc">Объединяйся с другими Лордами и бей общего босса подземелья</p>

      <CastleTreasuryPanel
        treasury={treasury}
        resources={resources}
        userId={userId}
        onUserUpdate={onUserUpdate}
        onError={onError}
        castleInvestment={castleInvestment}
      />

      {error && <p className="sheet-error">{error}</p>}

      {!creating ? (
        <button className="btn btn-gold" onClick={() => setCreating(true)}>➕ Создать свою гильдию</button>
      ) : (
        <div className="guild-create-box">
          <p className="cds-hint" style={{margin:'0 0 8px'}}>Эмблема гильдии</p>
          <div className="guild-emblem-picker">
            {GUILD_EMBLEMS.map(e => (
              <button key={e} className={`guild-emblem-btn ${icon===e?'guild-emblem-active':''}`}
                onClick={() => setIcon(e)}>{e}</button>
            ))}
          </div>
          <input className="intro-input" style={{marginTop:10}} placeholder="Название гильдии…" maxLength={24}
            value={name} onChange={e => setName(e.target.value)} />
          <div className="summon-buttons" style={{marginTop:10}}>
            <button className="btn btn-gold" onClick={handleCreate}>Создать</button>
            <button className="btn btn-ghost" onClick={() => setCreating(false)}>Отмена</button>
          </div>
        </div>
      )}

      <h4 className="section-title">Существующие гильдии</h4>
      {loading ? (
        <p className="empty-text">Загрузка…</p>
      ) : list?.length === 0 ? (
        <p className="empty-text">Пока нет ни одной гильдии — стань первым!</p>
      ) : (
        <div className="guild-list">
          {list?.map(g => (
            <div key={g.id} className="guild-list-row">
              <span className="guild-list-icon">{g.icon}</span>
              <div className="guild-list-info">
                <p className="guild-list-name">{g.name}</p>
                <p className="guild-list-sub">{g.memberCount}/{g.maxMembers} участников · Босс ур.{g.bossLevel}</p>
              </div>
              <button className="btn-tiny" disabled={g.memberCount >= g.maxMembers}
                onClick={() => handleJoin(g.id)}>
                {g.memberCount >= g.maxMembers ? 'Полная' : 'Вступить'}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function GuildBossFight({ userId, heroes, guild, battleTeam = [], onAfterAttack }) {
  const [fighting, setFighting]   = useState(false);
  const [lastResult, setLastResult] = useState(null);
  const [error, setError]         = useState('');
  const teamSet = useMemo(() => new Set(battleTeam || []), [battleTeam]);

  async function handleAttack() {
    if (!battleTeam.length) {
      setError('Собери боевой отряд во вкладке «Герои»');
      return;
    }
    setFighting(true);
    setError('');
    try {
      const data = await api('/api/guild/boss/attack', { userId });
      setLastResult({
        damageDealt: data.damageDealt,
        defeated: data.defeated,
        rewardAll: data.rewardAll,
        reward: data.reward,
        bossChestDrop: data.bossChestDrop,
      });
      if (data.user) onAfterAttack(data.guild, data.user);
      else onAfterAttack(data.guild);
    } catch (e) { setError(normalizeAppError(e)); }
    setFighting(false);
  }

  const boss = guild.boss;
  const hpPct = Math.max(0, Math.min(100, (boss.hp / boss.maxHp) * 100));

  return (
    <div className="guild-boss-wrap">
      <div className="guild-boss-card">
        <div className="guild-boss-icon">{boss.icon}</div>
        <p className="guild-boss-name">{boss.name}</p>
        <p className="guild-boss-lvl">Подземелье, уровень {boss.level}</p>
        <div className="guild-boss-hp-track">
          <div className="guild-boss-hp-fill" style={{ width: `${hpPct}%` }} />
        </div>
        <p className="guild-boss-hp-text">{fmt(boss.hp)} / {fmt(boss.maxHp)} HP</p>
        {boss.defeatedCount > 0 && (
          <p className="guild-boss-defeated">🏆 Повержен {boss.defeatedCount} раз(а) гильдией</p>
        )}
      </div>

      {lastResult && (
        <div className={`guild-attack-result ${lastResult.defeated ? 'guild-attack-win' : ''}`}>
          <p>Ты нанёс боссу <b>{fmt(lastResult.damageDealt)}</b> урона!</p>
          <p className="guild-attack-reward">+{lastResult.reward.gold} 🪙 +{lastResult.reward.crystals} 💎</p>
          {lastResult.defeated && (
            <p className="guild-attack-defeat-msg">
              💥 БОСС ПОВЕРЖЕН! Вся гильдия получила +{lastResult.rewardAll.gold} 🪙 +{lastResult.rewardAll.crystals} 💎
              {lastResult.bossChestDrop && (
                <><br />🎁 Сундук: {lastResult.bossChestDrop.name}</>
              )}
            </p>
          )}
        </div>
      )}

      {error && <p className="sheet-error">{error}</p>}

      <p className="altar-desc" style={{marginTop:14}}>Боевой отряд ({battleTeam.length}/3) — настраивается во вкладке «Герои»</p>
      <div className="heroes-grid">
        {heroes.map(h => (
          <HeroCard key={h.uid} hero={h} selected={teamSet.has(h.uid)} onClick={() => {}} />
        ))}
      </div>
      <button className="btn btn-red" style={{marginTop:10}} disabled={!battleTeam.length || fighting} onClick={handleAttack}>
        {fighting ? 'Бой идёт…' : '⚔️ Атаковать босса'}
      </button>
    </div>
  );
}

function GuildScreen({ userId, guild, heroes, battleTeam, onGuildUpdate, onLeave, onUserUpdate, treasury, resources, onError, castleInvestment }) {
  const [tab, setTab] = useState('boss'); // 'boss' | 'members' | 'treasury'

  async function handleLeave() {
    if (!window.confirm('Точно покинуть гильдию?')) return;
    try {
      await api('/api/guild/leave', { userId });
      onLeave();
    } catch (e) {}
  }

  return (
    <div className="tab-content">
      <div className="guild-header">
        <span className="guild-header-icon">{guild.icon}</span>
        <div>
          <h2 className="guild-header-name">{guild.name}</h2>
          <p className="guild-header-sub">{guild.memberCount}/{guild.maxMembers} · ⚡ {fmt(guild.totalPower)}</p>
        </div>
      </div>

      <div className="castle-inner-tabs">
        <button className={`cit-btn ${tab==='boss'?'cit-active':''}`} onClick={()=>setTab('boss')}>👹 Подземелье</button>
        <button className={`cit-btn ${tab==='treasury'?'cit-active':''}`} onClick={()=>setTab('treasury')}>🏛️ Казна</button>
        <button className={`cit-btn ${tab==='members'?'cit-active':''}`} onClick={()=>setTab('members')}>👥 Участники</button>
      </div>

      {tab === 'treasury' && (
        <CastleTreasuryPanel
          treasury={treasury}
          resources={resources}
          userId={userId}
          onUserUpdate={onUserUpdate}
          onError={onError}
          castleInvestment={castleInvestment}
        />
      )}

      {tab === 'boss' && (
        <GuildBossFight
          userId={userId}
          heroes={heroes}
          guild={guild}
          battleTeam={battleTeam}
          onAfterAttack={(g, u) => {
            onGuildUpdate(g);
            if (u) onUserUpdate?.(u);
          }}
        />
      )}

      {tab === 'members' && (
        <div className="guild-members-list">
          {guild.members.map((m, i) => (
            <div key={m.id} className="guild-member-row">
              <span className="guild-member-rank">#{i+1}</span>
              <span className="guild-member-name">{m.isOwner ? '👑 ' : ''}{m.firstName}</span>
              <span className="guild-member-power">⚡ {fmt(m.power)}</span>
            </div>
          ))}
          <h4 className="section-title">🏆 Урон по боссу (текущий цикл)</h4>
          {guild.leaderboard.filter(m => m.damageDealt > 0).length === 0 ? (
            <p className="empty-text">Ещё никто не атаковал босса</p>
          ) : (
            guild.leaderboard.filter(m => m.damageDealt > 0).map((m, i) => (
              <div key={m.id} className="guild-member-row">
                <span className="guild-member-rank">#{i+1}</span>
                <span className="guild-member-name">{m.firstName}</span>
                <span className="guild-member-power" style={{color:'#e05555'}}>{fmt(m.damageDealt)} урона</span>
              </div>
            ))
          )}
          <button className="btn btn-ghost" style={{marginTop:16}} onClick={handleLeave}>Покинуть гильдию</button>
        </div>
      )}
    </div>
  );
}

function GuildTab({ userId, heroes, battleTeam, onUserUpdate, treasury, resources, onError, castleInvestment }) {
  const [guild, setGuild]     = useState(undefined); // undefined=loading, null=no guild, object=has guild
  const [error, setError]     = useState('');

  const loadGuild = useCallback(async () => {
    try {
      const data = await api(`/api/guild/mine/${userId}`);
      setGuild(data.guild);
    } catch (e) { setError(normalizeAppError(e)); setGuild(null); }
  }, [userId]);

  useEffect(() => { loadGuild(); }, [loadGuild]);

  if (guild === undefined) {
    return <div className="tab-content"><p className="empty-text">Загрузка…</p></div>;
  }
  if (!guild) {
    return (
      <GuildBrowser
        userId={userId}
        onGuildJoined={setGuild}
        treasury={treasury}
        resources={resources}
        onUserUpdate={onUserUpdate}
        onError={onError}
        castleInvestment={castleInvestment}
      />
    );
  }
  return (
    <GuildScreen
      userId={userId}
      guild={guild}
      heroes={heroes}
      battleTeam={battleTeam}
      onGuildUpdate={setGuild}
      onLeave={() => setGuild(null)}
      onUserUpdate={onUserUpdate}
      treasury={treasury}
      resources={resources}
      onError={onError}
      castleInvestment={castleInvestment}
    />
  );
}


function preloadImage(src) {
  if (!src || typeof src !== 'string') return;
  const img = new Image();
  img.decoding = 'async';
  img.src = src;
}

function extractBackgroundUrls(style) {
  const raw = style?.backgroundImage || '';
  if (!raw || typeof raw !== 'string') return [];
  const matches = raw.match(/url\(['"]?([^'")]+)['"]?\)/g) || [];
  return matches
    .map((m) => m.replace(/^url\(['"]?/, '').replace(/['"]?\)$/, ''))
    .filter(Boolean);
}

function App() {
  const [user, setUser]             = useState(null);
  const [avatarRevision, setAvatarRevision] = useState(0);
  const bumpAvatarRevision = useCallback(() => setAvatarRevision((n) => n + 1), []);
  const [lordNick, setLordNick]     = useState(() => localStorage.getItem('eradon_nick') || '');
  const [introShown, setIntroShown] = useState(() => !!localStorage.getItem('eradon_nick'));
  const [activeTab, setActiveTab]   = useState('home');
  const [castleSubView, setCastleSubView] = useState(null); // null | 'altar'
  const [error, setError] = useState('');
  const [lastPulls, setLastPulls] = useState(null);
  const [battleResult, setBattleResult] = useState(null);
  const [battleMeta, setBattleMeta] = useState(null);
  const [battleChestDrop, setBattleChestDrop] = useState(null);
  const [battleBossChestDrop, setBattleBossChestDrop] = useState(null);
  const [battleReward, setBattleReward] = useState(null);
  const [battleIsNewFloor, setBattleIsNewFloor] = useState(false);
  const [pvpOutcome, setPvpOutcome] = useState(null);
  const [battleCombatReport, setBattleCombatReport] = useState(null);
  const [battleTeamSnapshot, setBattleTeamSnapshot] = useState(null);
  const [soonModal, setSoonModal] = useState(null);
  const [showMail, setShowMail] = useState(false);
  const [wavesResult,  setWavesResult]  = useState(null);
  const [opponentName, setOpponentName] = useState('');
  const [starterPulls, setStarterPulls] = useState(null);
  const [offlineIncome, setOfflineIncome] = useState(null);
  const [showDaily, setShowDaily]     = useState(false);
  const [claimingQuestId, setClaimingQuestId] = useState(null);
  const [fightBusy, setFightBusy] = useState(false);
  const [dailyClaimBusy, setDailyClaimBusy] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [onboardingStep, setOnboardingStep] = useState(0);
  const onboardingStartedRef = useRef(false);

  // ---------- Снаряжение, профиль, отряд ----------
  const [equipped,    setEquipped]    = useState({ weapon:null, armor:null, helm:null, boots:null, ring:null, amulet:null });
  const [inventory,   setInventory]   = useState([]);
  const [equipmentCatalog, setEquipmentCatalog] = useState([]);
  const [craftConfig, setCraftConfig] = useState(() => {
    try {
      const cached = sessionStorage.getItem('aob_craft_config');
      return cached ? JSON.parse(cached) : null;
    } catch { return null; }
  });
  const [activeSquad, setActiveSquadRaw] = useState(() => loadSquadFromStorage(getUserId()));
  const clientUserId = useMemo(() => getUserId(), []);
  const teamSaveBusyRef = useRef(false);

  const persistBattleTeam = useCallback(async (heroIds) => {
    const uid = user?.id ?? clientUserId;
    if (!uid) return false;
    teamSaveBusyRef.current = true;
    const squad = squadFromBattleTeam(heroIds);
    try {
      let data;
      try {
        data = await api('/api/hero/team/update', { userId: uid, heroIds });
      } catch (e) {
        if (e.status === 404) {
          data = await api('/api/squad/set', { userId: uid, squad });
        } else {
          throw e;
        }
      }
      if (data?.user) setUser(data.user);
      return true;
    } catch (e) {
      setError(e.message || 'Не удалось сохранить отряд');
      return false;
    } finally {
      teamSaveBusyRef.current = false;
    }
  }, [user?.id, clientUserId]);

  const toggleHeroTeam = useCallback((heroUid) => {
    setActiveSquadRaw((prev) => {
      const current = battleTeamFromSquad(prev);
      let nextTeam;
      if (current.includes(heroUid)) {
        nextTeam = current.filter((uid) => uid !== heroUid);
      } else if (current.length >= 3) {
        setError('Можно выбрать только 3 героя — сначала уберите кого-то из отряда');
        return prev;
      } else {
        nextTeam = [...current, heroUid];
      }
      const squad = squadFromBattleTeam(nextTeam);
      saveSquadToStorage(user?.id ?? clientUserId, squad);
      persistBattleTeam(nextTeam).then((ok) => {
        if (!ok) {
          setActiveSquadRaw((latest) => {
            const latestTeam = battleTeamFromSquad(latest).join(',');
            const nextTeamStr = nextTeam.join(',');
            if (latestTeam !== nextTeamStr) return latest;
            return squadFromBattleTeam(current);
          });
        }
      });
      return squad;
    });
  }, [persistBattleTeam]);

  const battleTeam = useMemo(() => battleTeamFromSquad(activeSquad), [activeSquad]);
  const [mapBattleResult, setMapBattleResult] = useState(null);
  const [mapBattleMeta, setMapBattleMeta] = useState(null);
  const [mapContext,      setMapContext]       = useState(null); // { worldIdx, stageIdx }
  const [territoryBattleResult, setTerritoryBattleResult] = useState(null);
  const [territoryBattleMeta, setTerritoryBattleMeta] = useState(null);
  const [territoryAttackBusy, setTerritoryAttackBusy] = useState(false);
  const [shardResult,     setShardResult]      = useState(null);
  const [battleMode,      setBattleMode]       = useState('monsters');
  const [towerResult,     setTowerResult]      = useState(null);
  const [towerFightError, setTowerFightError]  = useState(null);
  // ---------- Витрина замка ----------
  const [displaySlots, setDisplaySlots] = useState({});
  const [expedition, setExpedition] = useState({ active: false, readyAt: null, ready: false });
  const [expeditionTimeLeft, setExpeditionTimeLeft] = useState('');
  const [localBonus, setLocalBonus] = useState(() => {
    try {
      const saved = localStorage.getItem('eradon_local_bonus');
      if (saved) return JSON.parse(saved);
    } catch { /* ignore */ }
    return { gold: 0, crystals: 0 };
  });
  const [resourceFloats, setResourceFloats] = useState([]);
  const prevResourcesRef = useRef(null);

  const userId = user?.id ?? clientUserId;
  const { setLocale } = useI18n();

  useEffect(() => {
    if (user?.locale) setLocale(user.locale);
  }, [user?.locale, setLocale]);
  const mapProgress = user?.mapProgress ?? { forest: 0, desert: -1, winter: -1 };
  const lord = user?.lord ?? { level: 1, xp: 0, xpToNext: 100 };
  const winsDisplay = user?.wins ?? 0;
  const lossesDisplay = user?.losses ?? 0;
  const dailyQuests = user?.dailyQuests || [];

  const reportError = useCallback((e) => setError(normalizeAppError(e)), []);
  const navigate = useCallback((key) => { setActiveTab(key); setCastleSubView(null); }, []);
  const navigateTo = useCallback((key, subView = null) => {
    setActiveTab(key);
    setCastleSubView(subView);
  }, []);
  const goToCastleUpgrade = useCallback(() => { setActiveTab('castle'); setCastleSubView(null); }, []);

  const finishOnboarding = useCallback(() => {
    localStorage.setItem(ONBOARDING_STORAGE_KEY, 'done');
    setShowOnboarding(false);
    onboardingStartedRef.current = false;
  }, []);

  const handleOnboardingNext = useCallback(() => {
    const next = onboardingStep + 1;
    if (next >= 3) {
      finishOnboarding();
      return;
    }
    if (next === 2) {
      navigateTo('castle', 'altar');
    } else if (activeTab !== 'home') {
      navigate('home');
    }
    setOnboardingStep(next);
  }, [onboardingStep, finishOnboarding, navigateTo, navigate, activeTab]);

  useEffect(() => {
    const critical = [];
    const avatarTid = resolveLordAvatarTemplateId(user, user?.heroes || []);
    if (avatarTid) {
      critical.push(heroCardThumbSrc(avatarTid));
      critical.push(heroCodexPortraitSrc(avatarTid));
    }
    const teamHeroes = (user?.heroes || []).filter((h) => battleTeam.includes(h.uid)).slice(0, 3);
    for (const hero of teamHeroes) {
      critical.push(heroCardThumbSrc(hero.templateId));
      critical.push(HERO_LOCAL[hero.templateId]?.battleStance || null);
    }
    const tabStyle = sceneBackgroundStyle(activeTab);
    critical.push(...extractBackgroundUrls(tabStyle));
    critical.push(
      '/images/ui/res/res-gold.webp',
      '/images/ui/res/res-wood.webp',
      '/images/ui/res/res-stone.webp',
      '/images/ui/res/res-crystal.webp',
    );
    const unique = [...new Set(critical.filter(Boolean))];
    unique.slice(0, 16).forEach(preloadImage);
  }, [activeTab, battleTeam, user]);

  const handleOnboardingSkip = useCallback(() => {
    finishOnboarding();
  }, [finishOnboarding]);

  const onboardingEligible = useMemo(() => {
    if (!user) return false;
    if (localStorage.getItem(ONBOARDING_STORAGE_KEY) === 'done') return false;
    return (user.pveTier || 0) === 0 && (user.wins || 0) === 0;
  }, [user]);

  const progressGoals = useMemo(() => {
    if (!user) return null;
    return computeProgressGoals({ user, activeSquad });
  }, [user, activeSquad]);

  const loadGameConfig = useCallback(async (configVersion) => {
    try {
      const cachedVer = configVersion || sessionStorage.getItem('aob_config_version');
      const q = cachedVer ? `?v=${encodeURIComponent(cachedVer)}` : '';
      const data = await api(`/api/game-config${q}`);
      if (data.notModified) return;
      if (data.craftConfig) {
        setCraftConfig(data.craftConfig);
        try { sessionStorage.setItem('aob_craft_config', JSON.stringify(data.craftConfig)); } catch { /* ignore */ }
      }
      if (data.equipmentCatalog?.length) setEquipmentCatalog(data.equipmentCatalog);
      if (data.version) {
        try { sessionStorage.setItem('aob_config_version', data.version); } catch { /* ignore */ }
      }
    } catch { /* ignore — local fallbacks remain */ }
  }, []);

  const loadUser = useCallback(async () => {
    try {
      const ref = getReferralFromStartParam();
      const initData = getTelegramInitData();
      const tgProfile = getTelegramProfile();
      const data = await api('/api/init', {
        userId: clientUserId,
        profile: tgProfile,
        ref,
        initData,
        guestSecret: getGuestSecret(),
      });
      if (data.sessionToken) setSessionToken(data.sessionToken);
      if (data.guestSecret) setGuestSecret(data.guestSecret);
      if (data.user?.id) setCanonicalUserId(data.user.id);
      setUser(data.user);
      if (data.user?.expedition) {
        const exp = data.user.expedition;
        setExpedition({
          active: !!exp.active,
          readyAt: exp.readyAt || null,
          ready: !!exp.ready,
        });
      }
      if (data.starterPulls) setStarterPulls(data.starterPulls);
      if (data.offline) setOfflineIncome(data.offline);
      if (data.user && canShowDailyLogin(data.user) && !data.starterPulls) {
        setShowDaily(true);
      }
      const scheduleConfig = () => loadGameConfig(data.configVersion);
      if (typeof requestIdleCallback !== 'undefined') {
        requestIdleCallback(scheduleConfig, { timeout: 3000 });
      } else {
        setTimeout(scheduleConfig, 200);
      }
    } catch (e) {
      reportError(e);
    }
  }, [clientUserId, reportError, loadGameConfig]);

  const withUserRetry = useCallback(async (fn) => {
    try {
      return await fn();
    } catch (e) {
      if (e.code === 'USER_NOT_INITIALIZED' || e.meta?.code === 'USER_NOT_INITIALIZED') {
        await loadUser();
        return await fn();
      }
      throw e;
    }
  }, [loadUser]);

  useEffect(() => {
    setApiInitHandler(loadUser);
    return () => setApiInitHandler(null);
  }, [loadUser]);

  useEffect(() => { loadUser(); }, [loadUser]);

  useEffect(() => {
    if (!onboardingEligible) {
      setShowOnboarding(false);
      return;
    }
    if (starterPulls || offlineIncome || showDaily) return;
    if (battleResult || wavesResult || towerResult || mapBattleResult || territoryBattleResult) return;

    if (!onboardingStartedRef.current) {
      onboardingStartedRef.current = true;
      setOnboardingStep(0);
      setActiveTab('home');
      setCastleSubView(null);
    }
    setShowOnboarding(true);
  }, [
    onboardingEligible,
    starterPulls,
    offlineIncome,
    showDaily,
    battleResult,
    wavesResult,
    towerResult,
    mapBattleResult,
    territoryBattleResult,
  ]);

  const heroSquadKey = useMemo(() => {
    if (!user?.heroes?.length) return '';
    const uids = user.heroes.map((h) => h.uid).join(',');
    const team = Array.isArray(user.battleTeam) && user.battleTeam.length
      ? user.battleTeam.join(',')
      : (Array.isArray(user.activeSquad) ? user.activeSquad.filter(Boolean).join(',') : '');
    return `${user.id}|${uids}|${team}`;
  }, [user?.id, user?.heroes, user?.battleTeam, user?.activeSquad]);

  useEffect(() => {
    if (!user?.heroes?.length) return;
    if (teamSaveBusyRef.current) return;
    const valid = new Set(user.heroes.map((h) => h.uid));
    const serverTeam = Array.isArray(user.battleTeam) && user.battleTeam.length
      ? user.battleTeam.slice(0, 3)
      : battleTeamFromSquad(Array.isArray(user.activeSquad) ? user.activeSquad : []);
    const normalized = serverTeam.filter((uid) => valid.has(uid));

    setActiveSquadRaw((prev) => {
      const prevTeam = battleTeamFromSquad(prev.map((uid) => (uid && valid.has(uid) ? uid : null)));
      const prevStr = prevTeam.join(',');
      const serverStr = normalized.join(',');
      if (serverStr && serverStr === prevStr) return prev;
      const nextTeam = normalized.length > 0
        ? normalized
        : (prevTeam.length > 0 ? prevTeam : user.heroes.slice(0, 3).map((h) => h.uid));
      const next = squadFromBattleTeam(nextTeam);
      const same = prev.length === 3 && prev.every((uid, i) => uid === next[i]);
      if (same) return prev;
      saveSquadToStorage(user.id, next);
      return next;
    });
  }, [heroSquadKey]);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    const loadSecondary = () => {
      if (cancelled) return;
      api('/api/equipment/catalog').then((d) => {
        if (!cancelled) setEquipmentCatalog(d.recipes || []);
      }).catch(() => {});
      api('/api/craft/config').then((d) => {
        if (!cancelled) setCraftConfig(d);
      }).catch(() => {});
    };
    const delay = isMobileClient() ? 2500 : 600;
    let idleId;
    let timeoutId;
    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(loadSecondary, { timeout: delay + 3000 });
    } else {
      timeoutId = window.setTimeout(loadSecondary, delay);
    }
    return () => {
      cancelled = true;
      if (idleId != null) window.cancelIdleCallback?.(idleId);
      if (timeoutId != null) clearTimeout(timeoutId);
    };
  }, [user?.id]);

  useEffect(() => {
    if (!user) return;
    const catalog = equipmentCatalog.length ? equipmentCatalog : EQUIPMENT_CATALOG_LOCAL;
    const resolved = resolveEquipmentFromUser(user, catalog);
    setEquipped(resolved.equipped);
    setInventory(resolved.inventory);
  }, [user, equipmentCatalog]);

  const activeEquipmentCatalog = equipmentCatalog.length ? equipmentCatalog : EQUIPMENT_CATALOG_LOCAL;

  useEffect(() => {
    if (!user?.id) return;
    const pollId = user.id;
    const intervalMs = userPollIntervalMs();
    let timer = null;

    const poll = () => {
      api(`/api/user/${pollId}`)
        .then((d) => setUser(d.user))
        .catch(() => {});
    };

    const startPoll = () => {
      if (timer) clearInterval(timer);
      if (document.visibilityState === 'hidden') return;
      timer = setInterval(poll, intervalMs);
    };

    startPoll();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        poll();
        startPoll();
      } else if (timer) {
        clearInterval(timer);
        timer = null;
      }
    };

    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      if (timer) clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [user?.id]);

  // ---------- Таймер похода (Маяк героев) ----------
  useEffect(() => {
    if (!expedition.active || expedition.ready) return;
    const t = setInterval(() => {
      const msLeft = expedition.readyAt - Date.now();
      if (msLeft <= 0) {
        setExpedition(prev => ({ ...prev, ready: true }));
        setExpeditionTimeLeft('00:00:00');
        clearInterval(t);
        return;
      }
      const h = Math.floor(msLeft / 3_600_000);
      const m = Math.floor((msLeft % 3_600_000) / 60_000);
      const s = Math.floor((msLeft % 60_000) / 1000);
      setExpeditionTimeLeft(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`);
    }, 1000);
    return () => clearInterval(t);
  }, [expedition.active, expedition.ready, expedition.readyAt]);

  function startExpedition() {
    api('/api/expedition/start', { userId })
      .then((data) => {
        setUser(data.user);
        setExpedition({
          active: !!data.expedition?.active,
          readyAt: data.expedition?.readyAt || null,
          ready: !!data.expedition?.ready,
        });
      })
      .catch(reportError);
  }

  function claimExpedition() {
    api('/api/expedition/claim', { userId })
      .then((data) => {
        setUser(data.user);
        setExpedition({ active: false, readyAt: null, ready: false });
      })
      .catch(reportError);
  }

  // ---------- Опыт Лорда начисляется на сервере после боёв ----------

  useEffect(() => {
    try {
      localStorage.setItem('eradon_local_bonus', JSON.stringify(localBonus));
    } catch { /* ignore */ }
  }, [localBonus]);

  const displayResources = useMemo(() => {
    if (!user) return null;
    const res = user.resources || {};
    return {
      ...res,
      gold: (res.gold || 0) + localBonus.gold,
      crystals: (res.crystals || 0) + localBonus.crystals,
      goldCap: user.goldCap || 0,
    };
  }, [user, localBonus.gold, localBonus.crystals]);

  useEffect(() => {
    if (!displayResources) return;
    if (!prevResourcesRef.current) {
      prevResourcesRef.current = displayResources;
      return;
    }
    const keys = ['gold', 'wood', 'stone', 'crystals'];
    const spawned = [];
    keys.forEach((key) => {
      const delta = (displayResources[key] || 0) - (prevResourcesRef.current[key] || 0);
      if (delta > 0.5) {
        spawned.push({
          id: `${key}-${Date.now()}-${Math.random()}`,
          key,
          amount: delta,
          x: 10 + Math.random() * 80,
          y: 14 + Math.random() * 10,
        });
      }
    });
    if (spawned.length) {
      setResourceFloats((prev) => [...prev, ...spawned]);
      spawned.forEach((entry) => {
        setTimeout(() => {
          setResourceFloats((prev) => prev.filter((x) => x.id !== entry.id));
        }, 1500);
      });
    }
    prevResourcesRef.current = displayResources;
  }, [displayResources]);

  async function claimQuest(questId) {
    if (claimingQuestId) return;
    setClaimingQuestId(questId);
    try {
      const data = await api('/api/quests/claim', { userId, questId });
      setUser(data.user);
      setError('');
    } catch (e) {
      const msg = normalizeAppError(e);
      if (msg.toLowerCase().includes('награда уже получена')) {
        // Сервер уже засчитал награду — сразу отражаем это в UI.
        setUser((prev) => {
          if (!prev?.dailyQuests) return prev;
          return {
            ...prev,
            dailyQuests: prev.dailyQuests.map((q) => (
              q.id === questId ? { ...q, claimed: true, claimable: false } : q
            )),
          };
        });
        // Если ответ пришёл после повторного клика/задержки сети, просто синхронизируем локальный state.
        try {
          const fresh = await api(`/api/user/${userId}`);
          if (fresh?.user) {
            setUser(fresh.user);
            setError('');
            return;
          }
        } catch {
          // Если синхронизация не удалась — покажем исходную ошибку.
        }
        setError('');
        return;
      }
      if (msg.toLowerCase().includes('слишком много запросов') || msg.toLowerCase().includes('too many')) {
        setError('Слишком много запросов. Подожди 2-3 секунды и попробуй снова.');
        return;
      }
      setError(msg);
    } finally {
      setClaimingQuestId(null);
    }
  }

  // ---------- API-действия ----------
  async function handleSummon(count) {
    setError('');
    try {
      const data = await api('/api/summon', { userId, count });
      setUser(data.user);
      setLastPulls(data.pulls);
    } catch (e) {
      setError(normalizeAppError(e));
    }
  }

  async function handleLevelUp(heroUid) {
    try {
      const data = await api('/api/hero/levelup', { userId, heroUid });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function handleSkillUp(heroUid, slot) {
    try {
      const data = await api('/api/hero/skill/upgrade', { userId, heroUid, slot });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function handleAllocateExpertise(heroUid, stat) {
    const data = await api('/api/hero/expertise/allocate', { userId, heroUid, stat });
    setUser(data.user);
  }

  async function handleResetExpertise(heroUid) {
    try {
      const data = await api('/api/hero/expertise/reset', { userId, heroUid });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function handleStarUp(heroUid) {
    try {
      const data = await api('/api/hero/star-up', { userId, heroUid });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function handleFuse(heroUid) {
    try {
      const data = await api('/api/hero/fuse', { userId, heroUid });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function handleDestroy(templateId, amount) {
    try {
      const data = await api('/api/backpack/destroy', { userId, templateId, amount });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function handleExpandBackpack() {
    try {
      const data = await api('/api/backpack/expand', { userId });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function handlePve(focusTargetName, floor, battleId) {
    if (fightBusy) return;
    if (!battleTeam.length) { setError('Собери боевой отряд во вкладке «Герои»'); return; }
    if (!battleId) { setError('Подождите загрузку противника и попробуйте снова'); return; }
    setFightBusy(true);
    try {
      const data = await api('/api/battle/pve', { userId, focusTargetName, floor, battleId });
      setUser(data.user);
      setBattleResult(data.result);
      setBattleMeta(data.battleMeta || null);
      setBattleChestDrop(data.chestDrop || null);
      setBattleBossChestDrop(data.bossChestDrop || null);
      setBattleReward(data.reward || null);
      setBattleIsNewFloor(!!data.isNewFloor);
      setPvpOutcome(null);
      setBattleCombatReport(data.combatReport || null);
      setBattleTeamSnapshot(data.teamSnapshot || null);
      setOpponentName('');
    } catch (e) { setError(normalizeAppError(e)); }
    finally { setFightBusy(false); }
  }

  async function handlePvp(pvpSessionId) {
    if (fightBusy) return;
    if (!battleTeam.length) { setError('Собери боевой отряд во вкладке «Герои»'); return; }
    if (!pvpSessionId) { setError('Подождите загрузку соперника и попробуйте снова'); return; }
    setFightBusy(true);
    try {
      const data = await api('/api/battle/pvp', { userId, pvpSessionId });
      setUser(data.user);
      setBattleResult(data.result);
      setBattleMeta(data.battleMeta || null);
      setBattleReward(data.reward || null);
      setPvpOutcome(data.pvpOutcome || null);
      setBattleIsNewFloor(false);
      setBattleChestDrop(null);
      setBattleBossChestDrop(null);
      setBattleCombatReport(data.combatReport || null);
      setBattleTeamSnapshot(data.teamSnapshot || null);
      setOpponentName(data.opponentName);
    } catch (e) { setError(normalizeAppError(e)); }
    finally { setFightBusy(false); }
  }

  async function handleWaves() {
    if (!user || fightBusy) return;
    if (!battleTeam.length) { setError('Собери боевой отряд во вкладке «Герои»'); return; }
    setFightBusy(true);
    try {
      const data = await withUserRetry(() => api('/api/battle/waves', { userId }));
      setUser(data.user);
      setWavesResult(data);
    } catch (e) { setError(normalizeAppError(e)); }
    finally { setFightBusy(false); }
  }

  async function handleDailyClaim() {
    if (!user || dailyClaimBusy) return;
    setDailyClaimBusy(true);
    try {
      const data = await withUserRetry(() => api('/api/daily/claim', { userId }));
      setUser(data.user);
      setShowDaily(false);
    } catch (e) { setError(normalizeAppError(e)); }
    finally { setDailyClaimBusy(false); }
  }

  function handleIntroEnter(nick, gender) {
    localStorage.setItem('eradon_nick', nick);
    localStorage.setItem('eradon_gender', gender || 'male');
    setLordNick(nick);
    setIntroShown(true);
  }

  if (!introShown) {
    return <IntroScreen onEnter={handleIntroEnter} />;
  }

  if (!user) {
    return (
      <div className="loading-screen">
        <img className="loading-screen__bg" src="/images/ui/loading-background.webp" alt="" onError={(e) => { e.target.onerror = null; e.target.src = '/images/ui/loading-background.jpg'; }} />
        <div className="loading-screen__panel">
          <div className="ls-sword">⚔️</div>
          <p className="ls-text">Загружаем замок, {lordNick || 'воин'}…</p>
          {error && (
            <>
              <p className="loading-screen__error">{typeof error === 'string' ? error : error?.message}</p>
              <p className="loading-screen__hint">Запустите бэкенд: <code>cd backend && node server.js</code></p>
              <button type="button" className="btn btn-gold loading-screen__retry" onClick={() => { setError(''); loadUser(); }}>
                Повторить
              </button>
            </>
          )}
          {!error && (
            <div className="ls-dots"><span /><span /><span /></div>
          )}
        </div>
      </div>
    );
  }

  const inBattle = !!(battleResult || wavesResult || towerResult || mapBattleResult || territoryBattleResult);
  const sceneKey = (() => {
    if (activeTab === 'castle' && castleSubView) {
      const castleScenes = { altar: 'altar', forge: 'forge', upgrades: 'upgrades', display: 'display', institute: 'institute' };
      return castleScenes[castleSubView] || 'castle';
    }
    if (activeTab === 'battle' && !inBattle) {
      if (battleMode === 'world') return 'map';
      if (battleMode === 'tower') return 'tower';
      return 'battle-lobby';
    }
    return activeTab;
  })();
  const scene = SCENE_META[sceneKey] || SCENE_META.castle;

  const contentAreaClass = [
    'content-area',
    sceneKey && `scene-${sceneKey}`,
    activeTab === 'home' && 'content-area--home',
    activeTab === 'heroes' && 'content-area--heroes',
    activeTab === 'castle' && castleSubView === 'altar' && 'content-area--altar',
    activeTab === 'backpack' && 'content-area--backpack',
    activeTab === 'mines' && 'content-area--mines',
    activeTab === 'chest' && 'content-area--chest',
    inBattle && 'content-area--battle',
    activeTab === 'battle' && !inBattle && 'content-area--arena-lobby',
    activeTab === 'castle' && castleSubView && 'content-area--castle-room',
    activeTab !== 'home' && activeTab !== 'heroes' && !inBattle && 'content-area--scene',
    sceneKey && `content-area--scene-${sceneKey}`,
  ].filter(Boolean).join(' ');

  async function handleMapBattle(worldIdx, stageIdx) {
    if (!battleTeam.length) { setError('Собери боевой отряд во вкладке «Герои»'); return; }

    setMapContext({ worldIdx, stageIdx });
    try {
      const preview = await api('/api/battle/pve-preview', { userId, worldIdx, stageIdx });
      const data = await api('/api/battle/pve', { userId, worldIdx, stageIdx, battleId: preview.battleId });
      setUser(data.user);
      setMapBattleResult(data.result);
      setMapBattleMeta(data.battleMeta || null);

      if (data.result.winner === 'A' && stageIdx === 9) {
        try {
          const shardData = await api('/api/shards/claim-boss', {
            userId,
            worldIdx,
            battleId: preview.battleId,
          });
          setUser(shardData.user);
          setShardResult(shardData);
        } catch { /* shard already claimed or event missing */ }
      }
    } catch (e) { setError(normalizeAppError(e)); }
  }

  function resetMapBattle() {
    setMapBattleResult(null);
    setMapBattleMeta(null);
    setMapContext(null);
  }

  // ── Башня ──
  async function handleTowerFight(floor, focusTargetName, battleId) {
    if (fightBusy) return;
    if (!battleTeam.length) { setError('Собери боевой отряд во вкладке «Герои»'); return; }
    if (!battleId) { setError('Подождите загрузку противника и попробуйте снова'); return; }
    setTowerFightError(null);
    setFightBusy(true);
    try {
      const data = await api('/api/tower/fight', { userId, floor, focusTargetName, battleId });
      setUser(data.user);
      setTowerResult(data);
      setTowerFightError(null);
    } catch (e) {
      if (e?.code === 'BATTLE_SESSION_INVALID' || e?.code === 'BATTLE_SESSION_EXPIRED') {
        setTowerFightError({ code: e.code, message: e.message, meta: e.meta || null });
        return;
      }
      setError(normalizeAppError(e));
    }
    finally { setFightBusy(false); }
  }
  function resetTowerResult() {
    setTowerResult(null);
    setTowerFightError(null);
  }

  // ── Территория ──
  async function territoryAttack(slotKey, resType, slotIndex) {
    if (territoryAttackBusy) return;
    if (!battleTeam.length) { setError('Собери боевой отряд во вкладке «Герои»'); return; }
    setTerritoryAttackBusy(true);
    setError('');
    try {
      const data = await api('/api/territory/attack', { userId, slotKey, resType, slotIndex });
      setUser(data.user);
      setTerritoryBattleResult(data.result);
      setTerritoryBattleMeta(data.battleMeta || { mode: 'territory', resType, slotIndex, captured: data.captured });
    } catch (e) { setError(normalizeAppError(e)); }
    finally { setTerritoryAttackBusy(false); }
  }

  function resetTerritoryBattle() {
    setTerritoryBattleResult(null);
    setTerritoryBattleMeta(null);
  }

  async function territoryCollect(slotKey) {
    try {
      const data = await api('/api/territory/collect', { userId, slotKey });
      setUser(data.user);
    } catch (e) { setError(normalizeAppError(e)); }
  }

  async function territoryCollectAll() {
    try {
      const data = await api('/api/territory/collect-all', { userId });
      setUser(data.user);
    } catch (e) {
      const isMissingRoute = e?.status === 404
        && (e?.message?.includes('collect-all') || e?.meta?.error === 'API route not found');
      if (isMissingRoute && user?.territory) {
        const keys = Object.entries(user.territory)
          .filter(([, slot]) => slot?.claimed)
          .map(([key]) => key);
        for (const key of keys) {
          try {
            const data = await api('/api/territory/collect', { userId, slotKey: key });
            setUser(data.user);
          } catch (inner) {
            setError(normalizeAppError(inner));
            return;
          }
        }
        return;
      }
      setError(normalizeAppError(e));
    }
  }

  async function territoryRelease(slotKey) {
    try {
      const data = await api('/api/territory/release', { userId, slotKey });
      setUser(data.user);
    } catch(e) { setError(normalizeAppError(e)); }
  }

  async function territoryExpand(resType) {
    try {
      const data = await api('/api/territory/expand', { userId, resType });
      setUser(data.user);
    } catch(e) { setError(normalizeAppError(e)); }
  }

  // ── Магазин — все покупки через сервер ──
  async function handleShopBuy(pkg, dealId = null) {
    try {
      if (pkg.isCrystalPurchase) {
        const data = await api('/api/shop/buy-crystals', { userId, packId: pkg.id });
        setUser(data.user);
      } else {
        const data = await api('/api/shop/buy-pack', { userId, packId: pkg.id, dealId });
        setUser(data.user);
      }
    } catch (e) {
      setError(normalizeAppError(e));
    }
  }

  // ── Квест: проверяем героев 3+ ──
  // (перенесено выше, до раннего return)

  const equipBonus = calcEquipBonus(equipped);
  const equipSpecials = calcEquipSpecials(equipped);
  const power = user.power ?? user.heroes.reduce(
    (sum, h) => sum + h.stats.str + h.stats.int + h.stats.sta + h.stats.agi + h.stats.acc,
    0
  );
  const powerBreakdown = user.powerBreakdown;
  const lordAvatarSrc = resolveLordAvatar(user, user.heroes);

  async function handleMaterialCraft(recipe) {
    try {
      const data = await api('/api/craft/material', { userId, recipeId: recipe.id });
      setUser(data.user);
      setError('');
    } catch (e) {
      setError(normalizeAppError(e));
      throw e;
    }
  }

  async function handleOpenBossChest(chestId) {
    const data = await api('/api/chest/open', { userId, chestId, count: 1 });
    setUser(data.user);
    return data;
  }

  async function handleCraft(recipe) {
    try {
      const data = await api('/api/equipment/craft', { userId, recipeId: recipe.id });
      setUser(data.user);
      setError('');
    } catch (e) {
      setError(normalizeAppError(e));
      throw e;
    }
  }

  async function handleEquip(item) {
    try {
      const data = await api('/api/equipment/equip', { userId, recipeId: item.id });
      setUser(data.user);
      setError('');
    } catch (e) {
      setError(normalizeAppError(e));
      throw e;
    }
  }

  async function handleUnequip(slot) {
    try {
      const data = await api('/api/equipment/unequip', { userId, slot });
      setUser(data.user);
      setError('');
    } catch (e) {
      setError(normalizeAppError(e));
      throw e;
    }
  }

  let content;
  if (activeTab === 'home') {
    content = (
      <CastleHubScreen
        onNavigate={navigate}
        onNavigateTo={navigateTo}
        progressGoals={progressGoals}
        onDailyClaimOpen={() => { if (canShowDailyLogin(user)) setShowDaily(true); }}
        onQuestClaim={claimQuest}
        claimingQuestId={claimingQuestId}
        lordLevel={lord.level}
        lordNick={lordNick}
        lord={lord}
        lordAvatarSrc={lordAvatarSrc}
        resources={displayResources}
        income={user.income}
        heroes={user.heroes}
        activeSquad={activeSquad}
        onOpenMail={() => setShowMail(true)}
        userId={userId}
        solana={user.solana}
        onUserUpdate={setUser}
        power={user.power}
        vip={user.vip}
        vipNotify={canShowDailyLogin(user) && !user.dailyClaimedToday}
      />
    );
  } else if (activeTab === 'castle') {
    const constructionDiscount = user.research?.construction ? user.research.construction * 0.05 : 0;
    const castleRoomBg = (key) => CASTLE_ROOMS.find((r) => r.key === key)?.bg || uiAsset('/images/backgrounds/home-hub-bg.png');
    const backToHub = () => setCastleSubView(null);

    if (castleSubView === 'altar') {
      content = (
        <AltarPanel
          onSummon={handleSummon}
          onBack={backToHub}
          lastPulls={lastPulls}
          onDismissPulls={() => setLastPulls(null)}
          resources={displayResources}
          summonPity={user.summonPity || 0}
          heroes={user.heroes}
        />
      );
    } else if (castleSubView === 'forge') {
      content = (
        <CastleRoomShell
          titleImg={TAB_ICONS.forge}
          title="Кузница"
          bg={castleRoomBg('forge')}
          roomKey="forge"
          onBack={backToHub}
          helpId="tabs.forge"
        >
          <p className="castle-room__hint">Выбери предмет на столе кузнеца — скрафтай или надень.</p>
          <ForgeTab
            embedded
            recipes={activeEquipmentCatalog}
            resources={displayResources}
            materials={user.materials}
            craftConfig={craftConfig}
            inventory={inventory}
            equipped={equipped}
            onCraft={handleCraft}
            onMaterialCraft={handleMaterialCraft}
            onEquip={handleEquip}
            onUnequip={handleUnequip}
            kuznitsaLevel={user.buildings.kuznitsa.level}
            userId={userId}
            onUserUpdate={setUser}
            lordLevel={lord.level}
            heroes={user.heroes}
            heroDust={user.heroDust || 0}
          />
        </CastleRoomShell>
      );
    } else if (castleSubView === 'upgrades') {
      content = (
        <CastleRoomShell titleImg={TAB_ICONS.upgrades} title="Улучшения" bg={castleRoomBg('upgrades')} roomKey="upgrades" onBack={backToHub} helpId="tabs.upgrades">
          <p className="castle-room__hint">Качай здания — каждое даёт постоянный бонус.</p>
          {user.constructionQueue?.type === 'castle' && (
            <QueueTimer finishAt={user.constructionQueue.finishAt} label="Прокачка Замка" onSpeedup={async () => {
              try { const data = await api('/api/building/speedup', { userId }); setUser(data.user); } catch (e) { reportError(e); }
            }} resources={displayResources} />
          )}
          <CastleUpgradesSection
            buildings={user.buildings}
            resources={displayResources}
            onUpgrade={async (building) => {
              try { const data = await api('/api/building/upgrade', { userId, building }); setUser(data.user); } catch (e) { reportError(e); }
            }}
            castleLevel={user.castleLevel}
            constructionDiscount={constructionDiscount}
            constructionQueue={user.constructionQueue}
            onSpeedupConstruction={async () => {
              try { const data = await api('/api/building/speedup', { userId }); setUser(data.user); } catch (e) { reportError(e); }
            }}
            onGoCastleUpgrade={goToCastleUpgrade}
          />
        </CastleRoomShell>
      );
    } else if (castleSubView === 'display') {
      content = (
        <CastleRoomShell titleImg={TAB_ICONS.display} title="Витрина" bg={castleRoomBg('display')} roomKey="display" onBack={backToHub} helpId="tabs.display">
          <CastleDisplaySection heroes={user.heroes} displaySlots={displaySlots} onAssign={(slotId, heroUid) => setDisplaySlots(prev => ({ ...prev, [slotId]: heroUid }))} castleLevel={user.castleLevel} />
        </CastleRoomShell>
      );
    } else if (castleSubView === 'institute') {
      content = (
        <CastleRoomShell titleImg={TAB_ICONS.institute} title="Институт" bg={castleRoomBg('institute')} roomKey="institute" onBack={backToHub} helpId="tabs.institute">
          <InstituteSection userId={userId} resources={displayResources} onUserUpdate={setUser} researchQueue={user.researchQueue} onSpeedupResearch={async () => {
            try { const data = await api('/api/research/speedup', { userId }); setUser(data.user); } catch (e) { reportError(e); }
          }} onGoCastleUpgrade={goToCastleUpgrade} />
        </CastleRoomShell>
      );
    } else {
      content = (
        <CastleHubTab
          onOpenRoom={setCastleSubView}
          onNavigate={navigate}
          onStartExpedition={startExpedition}
          onClaimExpedition={claimExpedition}
          expedition={expedition}
          expeditionTimeLeft={expeditionTimeLeft}
          castleLevel={user.castleLevel}
          resources={displayResources}
          onCastleUpgrade={async () => {
            try { const data = await api('/api/castle/upgrade', { userId }); setUser(data.user); } catch (e) { reportError(e); }
          }}
          constructionQueue={user.constructionQueue}
        />
      );
    }
  } else if (activeTab === 'backpack') {
    content = (
      <BackpackTab
        backpackGrid={user.backpackGrid}
        backpackSlots={user.backpackSlots || 40}
        backpackUsed={user.backpackUsed}
        backpackItems={user.backpackItems}
        materials={user.materials}
        craftConfig={craftConfig}
        resources={displayResources}
        equipmentCatalog={activeEquipmentCatalog}
        userId={userId}
        onUserUpdate={setUser}
        onError={reportError}
        onExpand={handleExpandBackpack}
        onOpenBossChest={handleOpenBossChest}
      />
    );
  } else if (activeTab === 'heroes') {
    content = <HeroesTab heroes={user.heroes} onLevelUp={handleLevelUp} onSkillUp={handleSkillUp}
                onAllocateExpertise={handleAllocateExpertise} onResetExpertise={handleResetExpertise}
                heroDust={user.heroDust || 0} onStarUp={handleStarUp}
                backpack={user.backpack} backpackItems={user.backpackItems}
                onFuse={handleFuse} onDestroy={handleDestroy}
                resources={displayResources}
                battleTeam={battleTeam}
                onTeamToggle={toggleHeroTeam} />;
  } else if (activeTab === 'battle') {
    content = (
      <BattleTab
        heroes={user.heroes}
        userId={userId}
        pveTier={user.pveTier || 0}
        onPve={handlePve}
        onPvp={handlePvp}
        onWaves={handleWaves}
        battleResult={battleResult}
        battleMeta={battleMeta}
        battleChestDrop={battleChestDrop}
        battleBossChestDrop={battleBossChestDrop}
        battleReward={battleReward}
        battleIsNewFloor={battleIsNewFloor}
        pvpOutcome={pvpOutcome}
        battleCombatReport={battleCombatReport}
        battleTeamSnapshot={battleTeamSnapshot}
        wavesResult={wavesResult}
        opponentName={opponentName}
        onResetResult={() => {
          setBattleResult(null);
          setBattleMeta(null);
          setBattleChestDrop(null);
          setBattleBossChestDrop(null);
          setBattleReward(null);
          setBattleIsNewFloor(false);
          setPvpOutcome(null);
          setBattleCombatReport(null);
          setBattleTeamSnapshot(null);
        }}
        onResetWaves={() => setWavesResult(null)}
        arenaEnergy={user.arenaEnergy}
        arenaEnergyMax={user.arenaEnergyMax}
        msUntilNextArenaEnergy={user.msUntilNextArenaEnergy}
        activeSquad={activeSquad}
        battleTeam={battleTeam}
        season={user.season}
        onUserUpdate={setUser}
        mapProgress={mapProgress}
        onMapBattle={handleMapBattle}
        mapBattleResult={mapBattleResult}
        mapBattleMeta={mapBattleMeta}
        onResetMapBattle={resetMapBattle}
        towerFloor={user.towerFloor || 0}
        onTowerFight={handleTowerFight}
        towerResult={towerResult}
        onResetTowerResult={resetTowerResult}
        towerFightError={towerFightError}
        onClearTowerFightError={() => setTowerFightError(null)}
        battleMode={battleMode}
        onBattleModeChange={setBattleMode}
        fightBusy={fightBusy}
      />
    );
  } else if (activeTab === 'expertise') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyExpertiseTab
          userId={userId}
          onUserUpdate={setUser}
        />
      </Suspense>
    );
  } else if (activeTab === 'wallet') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyWalletTab
          userId={userId}
          solana={user.solana}
          onUserUpdate={setUser}
        />
      </Suspense>
    );
  } else if (activeTab === 'profile') {
    content = (
      <ProfileTab
        userId={userId}
        lordNick={lordNick}
        lordLevel={lord.level}
        lord={lord}
        power={power}
        powerBreakdown={powerBreakdown}
        equipBonus={equipBonus}
        equipSpecials={equipSpecials}
        equipped={equipped}
        inventory={inventory}
        resources={displayResources}
        buildings={user.buildings}
        heroes={user.heroes}
        lordAvatarTemplateId={user.lordAvatarTemplateId}
        onNavigateForge={() => setActiveTab('forge')}
        onNavigateRating={() => setActiveTab('rating')}
        onNavigateGuild={() => setActiveTab('guild')}
        onNavigateExpertise={() => setActiveTab('expertise')}
        bloodRubies={user.bloodRubies || 0}
        wins={winsDisplay}
        losses={lossesDisplay}
        referralCount={user.referralCount || 0}
        onLocalReward={(tier) => setLocalBonus(b => ({ gold: b.gold + tier.gold, crystals: b.crystals + tier.crystals }))}
        onUserUpdate={setUser}
        onAvatarChanged={bumpAvatarRevision}
        vip={user.vip}
        solana={user.solana}
      />
    );
  } else if (activeTab === 'forge') {
    content = (
      <ForgeTab
        resources={displayResources}
        materials={user.materials}
        craftConfig={craftConfig}
        recipes={activeEquipmentCatalog}
        inventory={inventory}
        equipped={equipped}
        onCraft={handleCraft}
        onMaterialCraft={handleMaterialCraft}
        onEquip={handleEquip}
        onUnequip={handleUnequip}
        kuznitsaLevel={user.buildings.kuznitsa.level}
        userId={userId}
        onUserUpdate={setUser}
        lordLevel={lord.level}
        heroes={user.heroes}
        heroDust={user.heroDust || 0}
      />
    );
  } else if (activeTab === 'events') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyEventsTab quests={dailyQuests} onClaim={claimQuest} claimingId={claimingQuestId} />
      </Suspense>
    );
  } else if (activeTab === 'shop') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyShopTab userId={userId} resources={user.resources} onBuy={handleShopBuy} localBonus={localBonus} onUserUpdate={setUser} vip={user.vip} />
      </Suspense>
    );
  } else if (activeTab === 'rating') {
    content = (
      <Suspense fallback={<TabLoadingFallback />}>
        <LazyRatingTab
          userId={userId}
          lordNick={lordNick}
          lord={lord}
          wins={winsDisplay}
          losses={lossesDisplay}
          power={power}
          heroes={user.heroes}
          mapProgress={mapProgress}
          season={user.season}
          guildId={user.guildId}
          towerFloor={user.towerFloor}
          pveTier={user.pveTier}
          lordAvatarTemplateId={user.lordAvatarTemplateId}
          avatarRevision={avatarRevision}
          onUserUpdate={setUser}
        />
      </Suspense>
    );
  } else if (activeTab === 'mines') {
    content = territoryBattleResult ? (
      <BattleAnimationView
        battleResult={territoryBattleResult}
        battleMeta={territoryBattleMeta}
        onDone={resetTerritoryBattle}
        onBackToArena={resetTerritoryBattle}
        backLabel="Вернуться к территории"
        outcomeContext={{
          mode: 'territory',
          resType: territoryBattleMeta?.resType,
          guardName: territoryBattleMeta?.guardName,
          captured: territoryBattleMeta?.captured,
          lordXp: territoryBattleResult?.winner === 'A' ? 20 : 0,
          heroDust: territoryBattleResult?.winner === 'A' ? 2 : 0,
        }}
      />
    ) : (
      <TerritoryTab
        territory={user.territory}
        territorySlots={user.territorySlots}
        territoryStats={user.territoryStats}
        castleLevel={user.castleLevel}
        onAttack={territoryAttack}
        onCollect={territoryCollect}
        onCollectAll={territoryCollectAll}
        onRelease={territoryRelease}
        onExpand={territoryExpand}
        resources={displayResources}
        lordLevel={lord.level}
        bonusMult={territoryBonusMultClient(user)}
        attackBusy={territoryAttackBusy}
      />
    );
  } else if (activeTab === 'guild') {
    content = (
      <GuildTab
        userId={userId}
        heroes={user.heroes}
        battleTeam={battleTeam}
        onUserUpdate={setUser}
        treasury={user.castleTreasury}
        resources={displayResources}
        onError={reportError}
        castleInvestment={user.castleInvestment}
      />
    );
  } else if (activeTab === 'chest') {
    content = <ChestTab backpackItems={user.backpackItems} userId={userId} onUserUpdate={setUser} onError={reportError} />;
  } else if (activeTab === 'equipment') {
    content = <ForgeTab resources={displayResources} materials={user.materials} craftConfig={craftConfig} recipes={activeEquipmentCatalog} inventory={inventory} equipped={equipped}
                onCraft={handleCraft} onMaterialCraft={handleMaterialCraft} onEquip={handleEquip} onUnequip={handleUnequip}
                kuznitsaLevel={user.buildings.kuznitsa.level}
                userId={userId} onUserUpdate={setUser} lordLevel={lord.level} heroes={user.heroes} />;
  }

  return (
    <div className={`app ${inBattle ? 'app--in-battle' : ''}`}>
      <div
        className={`scene-bg scene-${sceneKey} ${activeTab === 'home' ? 'scene-bg--hidden' : ''}`}
        style={activeTab === 'home' ? undefined : sceneBackgroundStyle(sceneKey)}
      >
        <Embers key={sceneKey} variant={scene.variant} count={isMobileClient() ? Math.min(scene.count, 8) : scene.count} />
        <TorchFlames preset={sceneKey} />
      </div>

      {starterPulls && (
        <WelcomeTicketsModal pulls={starterPulls} onDone={() => { setStarterPulls(null); }} />
      )}

      {!starterPulls && offlineIncome && (
        <OfflineIncomeModal offline={offlineIncome} onClose={() => setOfflineIncome(null)} />
      )}

      {!starterPulls && !offlineIncome && showDaily && user && canShowDailyLogin(user) && (
        <DailyLoginModal streak={user.loginStreak || 1} onClaim={handleDailyClaim} onClose={() => setShowDaily(false)} claiming={dailyClaimBusy} />
      )}

      {shardResult && (
        <ModalSheet title="🧩 Осколки героя" onClose={() => setShardResult(null)}>
          <p className="sheet-desc">Получено осколков: +{shardResult.gained}</p>
          {shardResult.unlockedHero ? (
            <p className="sheet-desc" style={{color:'#6fcf97',fontWeight:700}}>
              🎉 Герой «{shardResult.unlockedHero.name}» открыт бесплатно!
            </p>
          ) : (
            <>
              <div className="profile-xp-bar" style={{marginTop:10}}>
                <div className="profile-xp-fill" style={{ width:`${Math.min(100,Math.round(shardResult.totalShards/shardResult.need*100))}%` }} />
              </div>
              <p className="sheet-desc" style={{marginTop:6}}>{shardResult.totalShards}/{shardResult.need} — собери все и получишь героя бесплатно</p>
            </>
          )}
        </ModalSheet>
      )}

      {soonModal && <SoonModal title={soonModal} onClose={() => setSoonModal(null)} />}
      {showMail && <MailModal onClose={() => setShowMail(false)} />}

      {activeTab !== 'home' && displayResources && !inBattle && !(activeTab === 'castle' && castleSubView === 'altar') && (
        <TopPanel
          resources={displayResources}
          income={user.income}
          lord={lord}
          lordNick={lordNick}
          lordAvatarSrc={lordAvatarSrc}
          expedition={expedition}
          expeditionTimeLeft={expeditionTimeLeft}
          onClaimExpedition={claimExpedition}
          onProfile={() => navigate('profile')}
        />
      )}

      <ResourceFloatLayer floats={resourceFloats} />

      <div className={contentAreaClass}>
        {error && !inBattle && (
          <div className={`global-error-wrap${typeof error === 'object' && error.action ? ' global-error-wrap--actionable' : ''}`}>
            <p className="global-error">{typeof error === 'string' ? error : error.message}</p>
            {typeof error === 'object' && error.action === 'castle_upgrade' && (
              <button type="button" className="btn btn-tiny global-error-action" onClick={() => { setError(''); goToCastleUpgrade(); }}>
                🏰 Перейти к улучшению Замка
              </button>
            )}
          </div>
        )}
        <TabTransition tabKey={activeTab}>
          {activeTab !== 'home' && !inBattle && !(activeTab === 'castle' && castleSubView) && (
            <TabBackBar
              onBack={() => navigate('home')}
              label="На главную"
            />
          )}
          {content}
        </TabTransition>
      </div>

      <BottomNav
        hidden={inBattle}
        active={activeTab}
        onChange={(key) => { setActiveTab(key); setCastleSubView(null); }}
        onSoon={(label) => setSoonModal(label)}
      />

      {showOnboarding && (
        <Suspense fallback={null}>
          <LazyOnboardingGuide
            step={onboardingStep}
            onNext={handleOnboardingNext}
            onSkip={handleOnboardingSkip}
          />
        </Suspense>
      )}
    </div>
  );
}

export default App;
