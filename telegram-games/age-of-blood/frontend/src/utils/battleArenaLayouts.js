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

/** slug → переопределения (замеры по композиции JPG 768×1024 / 1536×1024) */
const BY_SLUG = {
  'forest-clash': {
    bgPos: 'center 42%',
    bgScale: 1,
    bgOrigin: 'center 78%',
    sideBottom: '6%',
    sideWidth: '22%',
    alliesLeft: '14%',
    enemiesRight: '14%',
    sideHeight: '56%',
    groundH: '22%',
    slot0: '54%',
    slot1: '27%',
    slot2: '3%',
    groundWarmth: '0.06',
  },
  'desert-storm': {
    bgPos: 'center 74%',
    bgScale: 1.06,
    sideBottom: '1%',
    sideHeight: '50%',
    groundH: '36%',
    slot0: '48%',
    slot1: '23%',
    slot2: '0%',
    alliesLeft: '12%',
    enemiesRight: '12%',
    groundWarmth: '0.26',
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
