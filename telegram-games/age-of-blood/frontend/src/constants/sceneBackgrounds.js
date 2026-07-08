/** Scene backgrounds — loaded only for the active tab (not all in CSS). */
const OVERLAY_DARK = 'linear-gradient(180deg, rgba(24, 14, 6, 0.48) 0%, rgba(18, 10, 6, 0.62) 100%)';
const OVERLAY_MAP = 'linear-gradient(180deg, rgba(24, 18, 10, 0.28) 0%, rgba(14, 10, 6, 0.42) 100%)';
const OVERLAY_ICE = 'linear-gradient(180deg, rgba(18, 14, 28, 0.38) 0%, rgba(10, 8, 18, 0.52) 100%)';
const OVERLAY_BATTLE = 'linear-gradient(180deg, rgba(18, 14, 22, 0.48) 0%, rgba(10, 8, 14, 0.58) 100%)';

function bg(webp, fallback, overlay = OVERLAY_DARK, position = 'center top') {
  const layers = [overlay, `url('${webp}')`];
  if (fallback) layers.push(`url('${fallback}')`);
  return {
    backgroundImage: layers.join(', '),
    backgroundSize: 'cover',
    backgroundPosition: position,
    backgroundRepeat: 'no-repeat',
  };
}

export const SCENE_BACKGROUND_STYLES = {
  home: bg('/images/backgrounds/home-hub-bg.webp', '/images/backgrounds/home-hub-bg.png'),
  castle: bg('/images/backgrounds/home-hub-bg.webp', '/images/backgrounds/home-hub-bg.png'),
  altar: bg('/images/backgrounds/altar-summoning-bg.webp', '/images/backgrounds/altar-summoning-bg.png'),
  heroes: bg('/images/backgrounds/home-hub-bg.webp', '/images/backgrounds/home-hub-bg.png'),
  battle: bg('/images/battle-bg/blood-arena.webp', '/images/battle-bg/blood-arena.png', OVERLAY_BATTLE, 'center'),
  profile: bg('/images/backgrounds/profile-lord-chamber-bg.webp', '/images/backgrounds/profile-lord-chamber-bg.png'),
  wallet: bg('/images/backgrounds/profile-lord-chamber-bg.webp', '/images/backgrounds/profile-lord-chamber-bg.png'),
  expertise: bg('/images/backgrounds/institute-library-bg.webp', '/images/backgrounds/institute-library-bg.png'),
  rating: bg('/images/backgrounds/rating-hall-of-fame-bg.webp', '/images/backgrounds/rating-hall-of-fame-bg.png', OVERLAY_DARK, 'center 20%'),
  events: bg('/images/backgrounds/events-notice-board-bg.webp', '/images/backgrounds/events-notice-board-bg.png'),
  shop: bg('/images/backgrounds/shop-bazaar-bg.webp', '/images/backgrounds/shop-bazaar-bg.png'),
  equipment: bg('/images/backgrounds/forge-room-bg-v2.webp', '/images/backgrounds/forge-room-bg-v2.png', OVERLAY_DARK),
  forge: bg('/images/backgrounds/forge-room-bg-v2.webp', '/images/backgrounds/forge-room-bg-v2.png'),
  upgrades: bg('/images/backgrounds/upgrades-war-room-bg.webp', '/images/backgrounds/upgrades-war-room-bg.png'),
  display: bg('/images/backgrounds/display-throne-room-bg.webp', '/images/backgrounds/display-throne-room-bg.png'),
  institute: bg('/images/backgrounds/institute-library-bg.webp', '/images/backgrounds/institute-library-bg.png'),
  'battle-lobby': bg('/images/backgrounds/arena-lobby-bg.webp', '/images/backgrounds/arena-lobby-bg.png', 'linear-gradient(180deg, rgba(24, 14, 6, 0.22) 0%, rgba(18, 10, 6, 0.38) 100%)'),
  map: bg('/images/backgrounds/territory-map-bg.webp', '/images/backgrounds/territory-map-bg.png', OVERLAY_MAP),
  tower: bg('/images/backgrounds/institute-library-bg.webp', '/images/backgrounds/institute-library-bg.png', OVERLAY_ICE),
  mines: bg('/images/backgrounds/guild-hall-bg.webp', '/images/backgrounds/guild-hall-bg.png'),
  guild: bg('/images/backgrounds/guild-hall-bg.webp', '/images/backgrounds/guild-hall-bg.png'),
  backpack: bg('/images/backgrounds/backpack-interior-v2.webp', '/images/backgrounds/backpack-interior-v2.png', OVERLAY_DARK),
  chest: bg('/images/backgrounds/chest-vault-bg.webp', '/images/backgrounds/chest-vault-bg.png'),
};

export function sceneBackgroundStyle(sceneKey) {
  return SCENE_BACKGROUND_STYLES[sceneKey] || SCENE_BACKGROUND_STYLES.castle;
}
