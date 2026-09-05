import visualCatalog from '../data/visual-catalog.json';

/** Cache-bust + WebP-first paths for mobile-optimized images. */
export const ASSET_VER = '39'; // листы анимаций 5 мификов: idle.webp подменён спрайт-листом по тому же URL (SW кэш) // фон пропуска «Сияние» (45_warm_glow, SW кэш) // фон пропуска «Золотой зал» (44_gold_hall, SW кэш) // тёплый фон пропуска: 43_castle_sky → 43_warm_sky (SW кэш) // маркер дня пропуска без впечатанной «8» (37_day_marker_8 → 37_day_marker_blank) // 1.9.71: руна перековки без белого фона (в v33 уехала непрозрачная) // 1.9.71: руна перековки и фон вкладки перековки // 1.9.39: иконка закалочного ядра, красные стрелки кузницы // 1.9.35: новые фоны альянса (только шапка, низ — холст) // 1.9.33: пакет альянса v4 (новые фоны, иконки, гербы) // 1.9.31: альянс v3 (SW кэширует /images/*) // 1.9.28: ассеты сезонного пропуска // 1.9.22: ассеты альянса v2 (SW кэширует /images/*)

/** Battle FX / status sprites — WebP in /images/battle-fx/ */
export function fxAsset(name) {
  const base = `/images/battle-fx/${name}.webp`;
  return assetUrl(base);
}

/** Craft material icon */
export function materialAsset(id) {
  return assetUrl(`/images/materials/${id}.webp`);
}

/** Crafted consumable / buff item */
export function craftedAsset(id) {
  return assetUrl(`/images/crafted/${id}.webp`);
}

/** Lord amulet seal */
export function amuletAsset(id) {
  return assetUrl(`/images/amulets/${id}.webp`);
}

/** UI misc icons (shop packs, power, crown, territory) */
export function miscUiAsset(id) {
  return assetUrl(`/images/ui/misc/icon-${id}.webp`);
}

/** Кузница: фон алтаря крафта и иконки слотов/вкладок (/images/forge/) */
export function forgeAsset(name) {
  return assetUrl(`/images/forge/${name}.webp`);
}

/** Castle map building */
export function buildingAsset(id) {
  return assetUrl(`/images/buildings/${id}.webp`);
}

/** Optional CDN origin, e.g. https://cdn.example.com — set VITE_CDN_URL at build time. */
export const CDN_BASE = (import.meta.env.VITE_CDN_URL || '').replace(/\/$/, '');

export function assetUrl(path, ver = ASSET_VER) {
  if (!path || typeof path !== 'string') return path;
  if (path.startsWith('data:') || path.includes('?v=')) return path;
  const base = CDN_BASE && path.startsWith('/') ? `${CDN_BASE}${path}` : path;
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}v=${ver}`;
}

export function toWebp(path) {
  if (!path || typeof path !== 'string') return path;
  return path.replace(/\.(png|jpe?g)$/i, '.webp');
}

/** UI sprite/icon path: WebP + cache-bust (PNG originals were pruned from public/). */
export function uiAsset(path) {
  if (!path || typeof path !== 'string') return path;
  if (path.startsWith('data:')) return path;
  const base = path.split('?')[0];
  return assetUrl(/\.webp$/i.test(base) ? base : toWebp(base));
}

/* ── Single-source visual-catalog resolvers (cache-busted) ───────────────── */

/** Resolve a nested path from visual-catalog.json and cache-bust it. */
function catalogPath(...keys) {
  let node = visualCatalog;
  for (const k of keys) node = node?.[k];
  return typeof node === 'string' ? assetUrl(node) : null;
}

/** Mastery / expertise talent icon by talent id (power, vitality, …). */
export function masteryIcon(talentId) {
  return catalogPath('mastery', talentId);
}

/** Season pass art by key (banner, trackFree, rewardHero, …). */
export function seasonPassAsset(key) {
  return catalogPath('seasonPass', key);
}

/** Alliance art by nested keys, e.g. allianceAsset('tabs','hq'). */
export function allianceAsset(...keys) {
  return catalogPath('alliance', ...keys);
}

/** Real-shop product tile image by productId. */
export function shopItemImage(productId) {
  return catalogPath('shop', 'products', productId);
}

/** Real-shop category banner by key (starter, seasonPass, battlePass, founder). */
export function shopBannerImage(key) {
  return catalogPath('shop', 'banners', key);
}

/** Cosmetic image by cosmeticId (arena_crown, founder_frame). */
export function cosmeticImage(id) {
  return catalogPath('cosmetics', id);
}

/** Misc single-asset lookups (hub.claimRewards, wallet.vaultHero, altar.threeHeroes). */
export function catalogAsset(section, key) {
  return catalogPath(section, key);
}

/** @deprecated Hero art comes from shared/heroes-config.json via heroesCatalog.js */
export function heroThumbWebp(templateId) {
  if (!templateId) return '/images/heroes/placeholder.png';
  console.warn(`Missing hero asset: ${templateId} portrait (legacy thumb helper)`);
  return assetUrl('/images/heroes/placeholder.png');
}

/** @deprecated Hero art comes from shared/heroes-config.json via heroesCatalog.js */
export function heroStanceWebp(templateId) {
  if (!templateId) return '/images/heroes/placeholder.png';
  console.warn(`Missing hero asset: ${templateId} battleSide (legacy stance helper)`);
  return assetUrl('/images/heroes/placeholder.png');
}

export function monsterBossWebp(id) {
  return assetUrl(`/images/monsters/battle-stance/${id}.webp`);
}

/** Equipment icon — WebP in /images/equipment/{id}.webp */
/**
 * Версия картинок снаряжения. Раздача стоит с `cache-control: immutable,
 * max-age=1y`, поэтому у игроков, заходивших раньше, старый арт живёт в кэше
 * ровно до смены этого номера. 7 — арт-комплект 1.9.0 (красный/золотой/фиолетовый).
 */
export const EQUIP_IMG_VER = '7';

export function equipAsset(recipeOrId) {
  if (!recipeOrId) return assetUrl('/images/equipment/iron_sword.webp', EQUIP_IMG_VER);
  if (typeof recipeOrId === 'string') {
    const raw = recipeOrId.includes('/') ? recipeOrId.split('?')[0] : `/images/equipment/${recipeOrId}.webp`;
    return assetUrl(/\.webp$/i.test(raw) ? raw : toWebp(raw), EQUIP_IMG_VER);
  }
  const base = recipeOrId.image || `/images/equipment/${recipeOrId.id}.webp`;
  return assetUrl(/\.webp$/i.test(base) ? base : toWebp(base), EQUIP_IMG_VER);
}
