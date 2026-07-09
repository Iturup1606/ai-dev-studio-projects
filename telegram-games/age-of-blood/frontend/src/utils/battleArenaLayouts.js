/** Профиль арены под конкретный фон — позиция bg, колонки героев, «земля» */
const DEFAULT = {
  bgPos: 'center 56%',
  bgScale: 1.03,
  bgOrigin: 'center 62%',
  sideBottom: '5%',
  sideWidth: '24%',
  alliesLeft: '15%',
  enemiesRight: '15%',
  sideHeight: '58%',
  fieldTop: '7.7%',
  groundH: '28%',
  slot0: '54%',
  slot1: '27%',
  slot2: '3%',
  groundWarmth: '0.1',
};

/** slug → переопределения под композицию фона */
const BY_SLUG = {
  'blood-arena': {
    // Tuned for the new 16:9 blood arena backdrop.
    bgPos: 'center 62%',
    bgScale: 1.16,
    bgOrigin: 'center 74%',
    sideBottom: '10%',
    sideWidth: '27%',
    alliesLeft: '7%',
    enemiesRight: '7%',
    sideHeight: '54%',
    fieldTop: '6%',
    groundH: '34%',
    slot0: '6%',
    slot1: '36%',
    slot2: '66%',
    groundWarmth: '0.24',
  },
};

export function arenaLayoutForSlug(slug) {
  const patch = BY_SLUG[slug] || {};
  return { ...DEFAULT, ...patch };
}

export function arenaLayoutStyle(slug) {
  const L = arenaLayoutForSlug(slug);
  return {
    '--arena-bg-pos': L.bgPos,
    '--arena-bg-scale': L.bgScale,
    '--arena-bg-origin': L.bgOrigin,
    '--arena-side-bottom': L.sideBottom,
    '--arena-side-width': L.sideWidth,
    '--arena-allies-left': L.alliesLeft,
    '--arena-enemies-right': L.enemiesRight,
    '--arena-side-height': L.sideHeight,
    '--arena-field-top': L.fieldTop,
    '--arena-ground-h': L.groundH,
    '--arena-slot-0': L.slot0,
    '--arena-slot-1': L.slot1,
    '--arena-slot-2': L.slot2,
    '--arena-ground-warmth': L.groundWarmth,
  };
}
