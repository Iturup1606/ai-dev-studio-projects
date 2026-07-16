/** Shared UI chrome constants extracted from App.jsx. */
import { TAB_ICONS } from './tabIcons';
import { uiAsset } from '../utils/imageAssets';

export const RARITY_CRAFT = {
  common: { label: 'Обычное', labelKey: 'gearRarity.common', color: '#8a939c' },
  rare: { label: 'Редкое', labelKey: 'gearRarity.rare', color: '#b27cff' },
  epic: { label: 'Эпическое', labelKey: 'gearRarity.epic', color: '#f6cd5f' },
  legendary: { label: 'Легендарное', labelKey: 'gearRarity.legendary', color: '#c0392b' },
};

export const HERO_STATUS_IN_SQUAD = 'В отряде';
export const HERO_STATUS_CASTLE = 'В замке';

export const NAV_TABS = [
  { key: 'chest', label: 'Сундук', img: TAB_ICONS.shop, unlockLordLevel: 1 },
  { key: 'heroes', label: 'Герои', img: TAB_ICONS.heroes, unlockLordLevel: 1 },
  { key: 'guild', label: 'Альянс', img: TAB_ICONS.guild, unlockLordLevel: 4 },
  { key: 'backpack', label: 'Рюкзак', img: uiAsset('/images/ui/nav/nav-backpack.png'), unlockLordLevel: 2 },
  { key: 'rating', label: 'Рейтинг', img: TAB_ICONS.rating, unlockLordLevel: 3 },
];

export const CASTLE_INFO = {
  kuznitsa: { name: 'Кузница', icon: '🔨', text: 'Создавайте экипировку и перерабатывайте материалы для героев.' },
  laboratoriya: { name: 'Лаборатория', icon: '🧪', text: 'Исследуйте постоянные бонусы и ускоряйте развитие замка.' },
  sokrovischnitsa: { name: 'Сокровищница', icon: '💰', text: 'Ваш резервный фонд. Хранилище ресурсов.' },
};
