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
/**
 * Цветовые акценты герба (1.9.34).
 *
 * Гербы пакета v4 нарисованы ХОЛОДНЫМ железом, а не багровыми: прежние
 * фильтры считались от красного и давали не тот цвет (замечание владельца
 * «при создании цвет неправильно»). Теперь сначала переводим в серый, потом
 * красим — так каждый акцент даёт ровно свой оттенок на любом гербе.
 */
/*
 * 1.9.35: красного больше нет (решение владельца: «гербы не должны быть
 * красными, убери красность»). Три акцента — бронза, сталь и золото; ключи
 * оставлены прежними, чтобы у альянсов не слетел уже выбранный цвет.
 */
export const EMBLEM_TINTS = {
  // 1.9.35 (владелец: «сделай серый, синий, зелёный и красный»). Гербы пакета
  // нарисованы холодным железом, поэтому сначала обесцвечиваем, потом красим —
  // так каждый акцент даёт ровно свой оттенок на любом гербе.
  steel: 'grayscale(1) brightness(1.55) contrast(1.15)',
  azure: 'grayscale(1) sepia(1) saturate(4) hue-rotate(175deg) brightness(1.05)',
  jade: 'grayscale(1) sepia(1) saturate(3.5) hue-rotate(75deg) brightness(1.05)',
  crimson: 'grayscale(1) sepia(1) saturate(6) hue-rotate(-25deg) brightness(0.95)',
};

/**
 * Старые ключи акцентов (до 1.9.35) — чтобы у альянсов, выбравших цвет раньше,
 * герб не остался без фильтра.
 */
const TINT_ALIASES = { violet: 'azure', gold: 'steel' };

/** Фильтр по ключу акцента с учётом старых значений. */
export function emblemTint(id) {
  return EMBLEM_TINTS[id] || EMBLEM_TINTS[TINT_ALIASES[id]] || EMBLEM_TINTS.steel;
}

/** Цвет кружка-акцента в выборе — тот же оттенок, что даст фильтр. */
export const TINT_SWATCH = {
  steel: '#9aa3ab',
  azure: '#4f7fd0',
  jade: '#4ba36a',
  crimson: '#c0392b',
};
