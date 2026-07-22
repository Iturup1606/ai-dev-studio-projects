import { cosmeticImage } from './imageAssets';

/**
 * Cosmetics whose reward is live but whose art is not drawn yet. The item IS
 * granted and owned — we just must not show a broken image or, worse, borrow
 * another cosmetic's art and misrepresent the reward. Add an id here when its
 * reward ships ahead of its asset, and remove it the moment the asset lands in
 * visual-catalog.json (season_elite_frame was removed when its art shipped).
 */
const PENDING_ART = new Set();

/** Kept for ids that may be added to PENDING_ART in future. */
const LABELS = {};

const NAMES = {
  season_elite_frame: { ru: 'Эксклюзивная сезонная рамка', en: 'Exclusive season frame', zh: '专属赛季头像框' },
  founder_frame: { ru: 'Эксклюзивная рамка', en: 'Exclusive frame', zh: '专属头像框' },
  arena_crown: { ru: 'Корона арены', en: 'Arena Crown', zh: '竞技场王冠' },
};

function pickLocale(locale) {
  const l = String(locale || 'ru').slice(0, 2).toLowerCase();
  return ['ru', 'en', 'zh'].includes(l) ? l : 'ru';
}

/** True while the cosmetic has no dedicated art yet. */
export function isCosmeticArtPending(id) {
  return PENDING_ART.has(id);
}

/** Human name for a cosmeticId — never show the raw id to a player. */
export function cosmeticName(id, locale = 'ru') {
  if (!id) return '';
  const entry = NAMES[id];
  return entry ? entry[pickLocale(locale)] : id.replace(/_/g, ' ');
}

/**
 * What to render for a cosmetic reward.
 * @returns {{ name: string, image: (string|null), pending: boolean, status: (string|null) }}
 */
export function cosmeticDisplay(id, locale = 'ru') {
  const pending = isCosmeticArtPending(id);
  return {
    name: cosmeticName(id, locale),
    image: pending ? null : (cosmeticImage(id) || null),
    pending,
    status: pending ? (LABELS[id]?.[pickLocale(locale)] || null) : null,
  };
}
