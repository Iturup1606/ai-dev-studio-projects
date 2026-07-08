/** Cache-bust + WebP-first paths for mobile-optimized images. */
export const ASSET_VER = '8';

export function assetUrl(path, ver = ASSET_VER) {
  if (!path || typeof path !== 'string') return path;
  if (path.startsWith('data:') || path.includes('?v=')) return path;
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}v=${ver}`;
}

export function toWebp(path) {
  if (!path || typeof path !== 'string') return path;
  return path.replace(/\.(png|jpe?g)$/i, '.webp');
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

export function monsterStanceWebp(id) {
  return assetUrl(`/images/monsters/stance/${id}.webp`);
}

export function monsterBossWebp(id) {
  return assetUrl(`/images/monsters/battle-stance/${id}.webp`);
}
