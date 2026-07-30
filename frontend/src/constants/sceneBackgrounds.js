/** Scene backgrounds — WebP only (PNG fallbacks removed to avoid double download). */
const OVERLAY_DARK = 'linear-gradient(180deg, rgba(24, 14, 6, 0.48) 0%, rgba(18, 10, 6, 0.62) 100%)';
const OVERLAY_MAP = 'linear-gradient(180deg, rgba(24, 18, 10, 0.28) 0%, rgba(14, 10, 6, 0.42) 100%)';
const OVERLAY_ICE = 'linear-gradient(180deg, rgba(18, 14, 28, 0.38) 0%, rgba(10, 8, 18, 0.52) 100%)';
const OVERLAY_BATTLE = 'linear-gradient(180deg, rgba(18, 14, 22, 0.48) 0%, rgba(10, 8, 14, 0.58) 100%)';
const OVERLAY_EVENTS = 'linear-gradient(180deg, rgba(10, 6, 4, 0.78) 0%, rgba(4, 2, 1, 0.9) 100%), radial-gradient(ellipse 95% 80% at 50% 35%, rgba(0, 0, 0, 0.12) 0%, rgba(0, 0, 0, 0.55) 100%)';
const OVERLAY_SHOP = 'linear-gradient(180deg, rgba(14, 8, 4, 0.55) 0%, rgba(6, 4, 2, 0.78) 100%), radial-gradient(ellipse 90% 70% at 50% 20%, rgba(153, 69, 255, 0.08) 0%, transparent 55%)';

function bg(webp, overlay = OVERLAY_DARK, position = 'center top') {
  return {
    backgroundImage: `${overlay}, url('${webp}')`,
    backgroundSize: 'cover',
    backgroundPosition: position,
    backgroundRepeat: 'no-repeat',
  };
}

export const SCENE_BACKGROUND_STYLES = {
  home: bg('/images/backgrounds/home-hub-bg.webp'),
  castle: bg('/images/backgrounds/home-hub-bg.webp'),
  altar: bg('/images/backgrounds/altar-summoning-bg.webp'),
  heroes: bg('/images/backgrounds/home-hub-bg.webp'),
  battle: bg('/images/battle-bg/blood-arena.webp', OVERLAY_BATTLE, 'center'),
  // Фон события рисует сам экран (wb-stage), поэтому вкладке хватает тёмной
  // подложки — иначе арт дублировался бы под сценой.
  worldBoss: { backgroundImage: 'linear-gradient(180deg, #0a0807 0%, #12100e 100%)' },
  profile: bg('/images/backgrounds/profile-lord-chamber-bg.webp'),
  wallet: bg('/images/backgrounds/profile-lord-chamber-bg.webp'),
  expertise: bg('/images/backgrounds/institute-library-bg.webp'),
  rating: bg('/images/backgrounds/rating-hall-of-fame-bg.webp', OVERLAY_DARK, 'center 20%'),
  events: bg('/images/backgrounds/events-notice-board-bg.webp', OVERLAY_EVENTS, 'center 30%'),
  shop: bg('/images/backgrounds/shop-bazaar-bg.webp', OVERLAY_SHOP, 'center 25%'),
  equipment: bg('/images/backgrounds/forge-room-bg-v2.webp', OVERLAY_DARK),
  forge: bg('/images/backgrounds/forge-room-bg-v2.webp'),
  upgrades: bg('/images/backgrounds/upgrades-war-room-bg.webp'),
  display: bg('/images/backgrounds/display-throne-room-bg.webp'),
  institute: bg('/images/backgrounds/institute-library-bg.webp'),
  'battle-lobby': bg('/images/backgrounds/arena-lobby-bg.webp', 'linear-gradient(180deg, rgba(24, 14, 6, 0.22) 0%, rgba(18, 10, 6, 0.38) 100%)'),
  map: bg('/images/backgrounds/territory-map-bg.webp', OVERLAY_MAP),
  tower: bg('/images/backgrounds/institute-library-bg.webp', OVERLAY_ICE),
  mines: bg('/images/backgrounds/territory-map-bg.webp', OVERLAY_MAP),
  guild: bg('/images/backgrounds/guild-hall-bg.webp'),
  backpack: bg('/images/backgrounds/chest-vault-bg.webp', 'linear-gradient(180deg, rgba(12, 8, 4, 0.72) 0%, rgba(6, 4, 2, 0.88) 100%)', 'center top'),
  chest: bg('/images/backgrounds/chest-vault-bg.webp'),
};

export function sceneBackgroundStyle(sceneKey) {
  return SCENE_BACKGROUND_STYLES[sceneKey] || SCENE_BACKGROUND_STYLES.castle;
}
