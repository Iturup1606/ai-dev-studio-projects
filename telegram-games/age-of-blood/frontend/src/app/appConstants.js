import { TAB_ICONS } from '../constants/tabIcons';

export const APP_VERSION = '1.3.7';

export const IS_DEV = import.meta.env.VITE_ENABLE_DEV_TOOLS === '1'
  && typeof window !== 'undefined'
  && new URLSearchParams(window.location.search).has('dev');

// ── app/constants.js ──
export const TELEGRAM_BOT_USERNAME = 'your_bot_username';


export const SCENE_META = {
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

export const LORD_EMBLEM = TAB_ICONS.castle;

export const STAT_GROWTH    = { str:2.7, int:3.6, sta:2.43, agi:1.5, acc:1.8 };

export const LOADING_PHRASES = [
  'Пробуждаем древних героев…',
  'Куём мечи в горниле войны…',
  'Собираем армии Эрадона…',
  'Открываем врата Алтаря…',
  'Считаем золото в сокровищнице…',
  'Вызываем духов павших воинов…',
  'Точим клинки перед битвой…',
  'Читаем пророчество о Лорде…',
];

export const LORE_LINES = [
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

// Значения совпадают с бэкендом DAILY_REWARDS (daily-quests.js, S=20): золото/дерево/камень масштабированы ×20, кристаллы — как есть.
export const DAILY_REWARDS_UI = [
  { day: 1, iconType: 'gold', reward: { gold: 2000 } },
  { day: 2, iconType: 'wood', reward: { gold: 3000, wood: 2000 } },
  { day: 3, iconType: 'crystals', reward: { gold: 4000, stone: 2000, crystals: 1 } },
  { day: 4, iconType: 'stone', reward: { gold: 5000, wood: 3000, stone: 2000 } },
  { day: 5, iconType: 'crystals', reward: { gold: 6000, crystals: 2 } },
  { day: 6, iconType: 'crystals', reward: { gold: 8000, wood: 4000, stone: 3000, crystals: 2 } },
  { day: 7, crown: true, reward: { gold: 12000, wood: 6000, stone: 5000, crystals: 6 } },
];

export const EXPEDITION_DURATION_MS = 4 * 60 * 60 * 1000; // 4 часа

export function canShowDailyLogin(user) {
  if (!user || user.dailyClaimedToday) return false;
  if ((user.loginStreak || 0) < 1) return false;
  return true;
}
