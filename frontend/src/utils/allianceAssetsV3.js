import { assetUrl } from './imageAssets';

/**
 * Ассеты альянса V3 — пакеты `alliance-complete-pack` (экраны до вступления) и
 * `alliance-internal-v2` (внутренние экраны).
 *
 * Всё идёт через assetUrl: Service Worker кэширует /images/*, и без общей
 * версии игроки продолжали бы видеть прежние картинки (этим уже ловили в 1.9.0).
 *
 * Фоны — полноэкранная СЕТКА: на них нарисованы пустые рамки, а числа, тексты и
 * кнопки живут в React поверх. Иконки расставлены строго по карте пакета
 * (CLAUDE-ASSET-PLACEMENT-PROMPT-RU.md), а не «по смыслу».
 */

/** Полноэкранный фон экрана. Ключи совпадают с идентификаторами вкладок. */
const BG = {
  // Внутри альянса.
  overview: 'overview-fullscreen',
  buildings: 'development-buildings-fullscreen',
  technologies: 'development-technologies-fullscreen',
  battles: 'battles-fullscreen',
  members: 'members-fullscreen',
  settings: 'settings-fullscreen',
  // До вступления.
  find: 'find-alliance-bg',
  applications: 'applications-bg',
  create: 'create-alliance-bg',
};

export function allianceBgV3(screen) {
  return assetUrl(`/images/alliance/v3/bg/${BG[screen] || BG.overview}.webp`);
}

/** Иконка пакета по имени файла без расширения. */
export function allianceIcon(name) {
  return assetUrl(`/images/alliance/v3/icons/${name}.webp`);
}

/** Пять гербов пакета. */
export const ALLIANCE_EMBLEMS = [
  'vanguard-blade',
  'blood-raven',
  'iron-crown',
  'dragon-fang',
  'blood-eye',
];

export function allianceEmblemArt(id) {
  const safe = ALLIANCE_EMBLEMS.includes(id) ? id : ALLIANCE_EMBLEMS[0];
  return assetUrl(`/images/alliance/v3/emblems/emblem-${safe}.webp`);
}

/**
 * Цветовые акценты герба из пакета: делаем CSS-фильтром поверх одного и того же
 * файла, а не тремя копиями каждой картинки.
 */
export const EMBLEM_TINTS = {
  crimson: 'none',
  violet: 'hue-rotate(255deg) saturate(1.15)',
  gold: 'hue-rotate(35deg) saturate(1.35) brightness(1.08)',
};
