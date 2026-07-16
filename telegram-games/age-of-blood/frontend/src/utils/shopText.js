/**
 * Shop display text. The server is the source of truth for prices and rewards,
 * but never for wording: it only ships Russian names/labels, so everything the
 * player reads is resolved from the i18n dictionaries by stable id.
 *
 * t() returns the key itself when a key is missing, which is how each helper
 * detects a gap and falls back to whatever the backend sent — a product added
 * server-side before its translation lands still renders, just untranslated.
 */

const missing = (value, key) => value === key;

export function productName(t, productId, fallback) {
  if (!productId) return fallback || '';
  const key = `shop.products.${productId}.name`;
  const s = t(key);
  return missing(s, key) ? (fallback || productId) : s;
}

export function productDesc(t, productId, fallback) {
  if (!productId) return fallback || '';
  const key = `shop.products.${productId}.desc`;
  const s = t(key);
  // An empty string in the dictionary is deliberate: that product has no blurb.
  return missing(s, key) ? (fallback || '') : s;
}

export function chestName(t, chestId, fallback) {
  const key = `shop.chest.${chestId}`;
  const s = t(key);
  return missing(s, key) ? (fallback || chestId) : s;
}

/** Legacy orders predate destination.key — recover it from the stable area. */
const AREA_TO_KEY = {
  heroes: 'hero',
  battlepass: 'battlepass',
  backpack: 'chest',
  altar: 'altar',
  collection: 'cosmetic',
  balance: 'generic',
};

export function destinationText(t, dest) {
  if (!dest) return null;
  const key = dest.key || AREA_TO_KEY[dest.area] || 'generic';
  const locKey = `shop.dest.${key}.location`;
  const btnKey = `shop.dest.${key}.button`;
  const loc = t(locKey);
  const btn = t(btnKey);
  return {
    area: dest.area,
    location: missing(loc, locKey) ? (dest.location || '') : loc,
    button: missing(btn, btnKey) ? (dest.buttonLabel || '') : btn,
  };
}
