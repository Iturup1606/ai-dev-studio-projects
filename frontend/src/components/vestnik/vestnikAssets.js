import { assetUrl } from '../../utils/imageAssets';

/**
 * Ассеты раздела «Вестник» (пакет vestnik-ui-pack-v1).
 *
 * Собраны в одном месте по двум причинам: во-первых, `/images/*` отдаётся с
 * годовым immutable-кэшем, и менять картинку можно только вместе с версией в
 * URL (её добавляет assetUrl); во-вторых, экранные макеты из пакета в игру не
 * попадают — интерфейс собран из этих иконок и HTML, как требует README пакета.
 */
export const VESTNIK_ICON = (name) => assetUrl(`/images/vestnik/icons/${name}.webp`);
export const VESTNIK_BANNER = (name) => assetUrl(`/images/vestnik/news-banners/${name}.webp`);
export const VESTNIK_BG = assetUrl('/images/vestnik/vestnik-bg.webp');

export const TAB_ICON = {
  mail: VESTNIK_ICON('tab-mail'),
  news: VESTNIK_ICON('tab-news'),
  chat: VESTNIK_ICON('tab-chat'),
  friends: VESTNIK_ICON('tab-friends'),
};

export const FILTER_ICON = {
  all: VESTNIK_ICON('filter-all'),
  rewards: VESTNIK_ICON('filter-rewards'),
  system: VESTNIK_ICON('filter-system'),
  read: VESTNIK_ICON('filter-read'),
};

export const CHANNEL_ICON = {
  world: VESTNIK_ICON('channel-world'),
  alliance: VESTNIK_ICON('channel-alliance'),
  dm: VESTNIK_ICON('channel-direct'),
};

export const UI_ICON = {
  claimAll: VESTNIK_ICON('claim-all'),
  pinned: VESTNIK_ICON('pinned-message'),
  reply: VESTNIK_ICON('reply'),
  report: VESTNIK_ICON('report'),
  search: VESTNIK_ICON('search-player'),
};

// Баннер новости по типу карточки: текста в картинках нет, заголовки и таймеры
// рисуются поверх (требование пакета).
export const NEWS_BANNER = {
  worldBoss: VESTNIK_BANNER('world-boss'),
  event: VESTNIK_BANNER('bloody-lands'),
  update: VESTNIK_BANNER('forge-update'),
};
