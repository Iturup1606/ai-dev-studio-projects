/**
 * Арт-рамки аватара (founder/season/beta) — единый источник путей для профиля
 * и рейтингов. Раньше копия жила в ProfileTab.jsx, и рамка вне профиля была
 * невидима: рейтинг рендерил портрет без неё (запрос игроков).
 * Ключи совпадают с backend/cosmetics.js и visual-catalog.json → cosmetics.
 */
export const FRAME_ART = {
  founder_frame: '/images/ui/cosmetics/exclusive-frame.webp',
  season_elite_frame: '/images/ui/cosmetics/season-elite-frame.webp',
  beta_winner_frame: '/images/rating/icons/reward-beta-frame.webp',
};

/** Есть ли у рамки арт-оверлей (остальные — CSS-свечение). */
export function frameArtSrc(frameId) {
  return FRAME_ART[frameId] || null;
}
