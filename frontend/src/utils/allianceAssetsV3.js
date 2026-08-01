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
// Пакет v4 (1.9.33): имена файлов совпадают с ключами экранов — переименование
// сделано при копировании, чтобы в коде не было второй таблицы соответствий.
const SCREENS = [
  'overview', 'buildings', 'technologies', 'battles', 'members', 'settings',
  'find', 'applications', 'create', 'hall',
];

export function allianceBgV3(screen) {
  const key = SCREENS.includes(screen) ? screen : 'overview';
  return assetUrl(`/images/alliance/v4/bg/${key}.webp`);
}

/**
 * Свой фон владельца (1.9.31). Кладём файл с именем экрана в
 * `frontend/public/images/alliance/custom/` — и «пустой режим» подхватит его
 * вместо фона пакета. Файла нет — остаётся ровная тёмная подложка, ничего не
 * ломается: браузер просто не находит картинку.
 *
 * Имена: overview, buildings, technologies, battles, members, settings,
 * find, applications, create.
 */
export function allianceCustomBg(screen) {
  return assetUrl(`/images/alliance/custom/${screen}.webp`);
}

/** Иконка пакета по имени файла без расширения. */
export function allianceIcon(name) {
  return assetUrl(`/images/alliance/v4/icons/${name}.webp`);
}

/** Пять гербов пакета. */
// В пакете v4 гербов восемь: к пяти прежним добавились волк, наковальня и чаша.
export const ALLIANCE_EMBLEMS = [
  'vanguard-blade',
  'blood-raven',
  'iron-crown',
  'dragon-fang',
  'blood-eye',
  'ash-wolf',
  'molten-anvil',
  'crimson-chalice',
];

export function allianceEmblemArt(id) {
  const safe = ALLIANCE_EMBLEMS.includes(id) ? id : ALLIANCE_EMBLEMS[0];
  return assetUrl(`/images/alliance/v4/emblems/emblem-${safe}.webp`);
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
