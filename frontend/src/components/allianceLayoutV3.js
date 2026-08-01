/**
 * Раскладка экранов альянса V3 по фонам пакетов `alliance-internal-v2`
 * (внутренние экраны) и `alliance-complete-pack` (экраны до вступления).
 *
 * Фон — не подложка, а СЕТКА: на каждой картинке нарисованы пустые рамки, и
 * задача раскладки — посадить блоки ровно в них. Координаты сняты с самих
 * файлов (941×1672) разбором золотых линий, а не на глаз, поэтому у каждого
 * экрана своя шапка и своя полоса вкладок — они действительно разные.
 *
 * Значения — проценты сцены: { left, top, width, height }.
 */

/** Прямоугольник → inline-стиль. */
export function box(rect) {
  if (!rect) return undefined;
  const style = {};
  if (rect.left != null) style.left = `${rect.left}%`;
  if (rect.top != null) style.top = `${rect.top}%`;
  if (rect.width != null) style.width = `${rect.width}%`;
  if (rect.height != null) style.height = `${rect.height}%`;
  return style;
}

/** Ряд из n одинаковых ячеек между left и right. */
function cols(left, right, n, gap = 0.8) {
  const w = (right - left - gap * (n - 1)) / n;
  return Array.from({ length: n }, (_, i) => [Number((left + i * (w + gap)).toFixed(1)), Number(w.toFixed(1))]);
}

/** Планка ресурсов: «домой» + четыре ячейки казны. */
function topbar(top, height) {
  return {
    home: { left: 1.6, top, width: 13, height },
    res: cols(19, 97.5, 4).map(([left, width]) => ({ left, top, width, height })),
  };
}

/** Шапка с гербом и названием. */
function header(top, height, emblem) {
  return {
    emblem: { left: emblem[0], top: top + emblem[2], width: emblem[1], height: height - emblem[2] * 2 },
    ident: { left: 34, top, width: 62, height },
  };
}

const TABS = cols(1.4, 98.6, 5);

/**
 * Каркас каждого экрана. Полосы сняты с фонов: у «Обзора» вкладки на 26.5%, у
 * «Развития» на 22.7%, у «Битв» на 30.2% — общей полосы не существует.
 */
const SHELL = {
  overview: {
    ...topbar(1.1, 4.2),
    ...header(6.4, 19, [6, 26, 1]),
    tabs: { top: 26.5, height: 3.9, cols: TABS },
    content: { left: 0, top: 32.2, width: 100, height: 67 },
  },
  buildings: {
    ...topbar(0.8, 4.2),
    ...header(5.4, 16.6, [6, 24, 0.6]),
    tabs: { top: 22.9, height: 4.6, cols: TABS },
    // Контент начинается НИЖЕ полосы подвкладок: они живут на сцене, и
    // прокручиваемая область накрывала их собой — вкладка «Технологии»
    // переставала нажиматься.
    content: { left: 1.7, top: 31.8, width: 96.6, height: 67.4 },
  },
  technologies: {
    ...topbar(0.8, 4.2),
    ...header(5.4, 16.6, [6, 24, 0.6]),
    tabs: { top: 22.6, height: 4.1, cols: TABS },
    content: { left: 2.6, top: 28.1, width: 94.5, height: 71 },
  },
  battles: {
    ...topbar(1, 4.4),
    ...header(6, 23.5, [4, 28, 1.5]),
    tabs: { top: 30.4, height: 4.6, cols: TABS },
    content: { left: 0, top: 35.8, width: 100, height: 63.5 },
  },
  members: {
    ...topbar(1, 4.2),
    ...header(6, 24.5, [7, 27, 1.5]),
    tabs: { top: 31.4, height: 4.4, cols: TABS },
    content: { left: 0, top: 36.4, width: 100, height: 63 },
  },
  settings: {
    ...topbar(1.3, 4.1),
    ...header(5.7, 20.4, [9, 25, 1]),
    tabs: { top: 26.7, height: 4.1, cols: TABS },
    content: { left: 2.4, top: 31.2, width: 95.2, height: 68 },
  },
};

/** «Обзор»: показатели → «Сегодня» → неделя → казна → объявление → кнопки. */
const OVERVIEW = {
  stats: { top: 32.6, height: 10.8, cols: [[4.3, 21.9], [27.9, 21.1], [50.7, 21.2], [73.4, 21.9]] },
  todayTitle: { left: 20, top: 43.7, width: 60, height: 2.6 },
  today: { top: 46.8, height: 9.4, cols: cols(5.5, 94.5, 3) },
  weekTitle: { left: 12, top: 55, width: 76, height: 2.4 },
  weekBar: { left: 9.5, top: 57.8, width: 81, height: 1.9 },
  chests: { top: 61.6, height: 7.4, cols: cols(8, 92, 3, 6) },
  treasuryTitle: { left: 25, top: 72.2, width: 50, height: 2.6 },
  treasury: { top: 75.6, height: 4.2, cols: cols(5, 95, 4) },
  announceTitle: { left: 25, top: 81.3, width: 50, height: 2.8 },
  announce: { left: 6, top: 84.6, width: 88, height: 5.6 },
  buttons: { top: 91.6, height: 4.6, cols: [[4.7, 43], [51.2, 42.8]] },
};

/** «Развитие»: две подвкладки, медальон уровня и список зданий. */
const DEVELOPMENT = {
  subTabs: { top: 28.2, height: 2.9, cols: [[3.5, 46.5], [50.5, 46]] },
  level: { left: 1.7, top: 32.4, width: 96.6, height: 11 },
  buildings: { left: 1.7, top: 44.4, width: 96.6, height: 55 },
};

/**
 * «Технологии» — свой фон и своя структура: панель очков, одна раскрытая
 * категория с тремя узлами и связями, под ней три свёрнутые строки. Раскрытая
 * категория ВСЕГДА занимает верхний блок: так нарисован фон, и переставлять
 * рамки местами нельзя.
 */
const TECHNOLOGIES = {
  points: { left: 2.6, top: 32.6, width: 94.8, height: 8.7 },
  pointsIcon: { left: 7.4, top: 33.6, width: 11.7, height: 6.7 },
  open: { left: 2.6, top: 42.2, width: 94.8, height: 31.7 },
  openIcon: { left: 5.8, top: 43.5, width: 9.1, height: 4.3 },
  openTitle: { left: 17, top: 43.5, width: 68, height: 4.3 },
  openToggle: { left: 87, top: 43.5, width: 7, height: 4.3 },
  nodes: [
    { left: 15.4, top: 49.6, width: 14.4, height: 7.8 },
    { left: 43, top: 49.6, width: 14.4, height: 7.8 },
    { left: 70.7, top: 49.6, width: 14.3, height: 7.8 },
  ],
  nodeLabels: [
    { left: 12.7, top: 58.2, width: 19.8, height: 2.4 },
    { left: 40.3, top: 58.2, width: 19.8, height: 2.4 },
    { left: 68, top: 58.2, width: 19.8, height: 2.4 },
  ],
  cost: { left: 6.9, top: 61.8, width: 85.6, height: 4.5 },
  cta: { left: 21.8, top: 67.2, width: 56.8, height: 4.5 },
  rows: [
    { left: 2.6, top: 75.1, width: 94.8, height: 6 },
    { left: 2.6, top: 82.2, width: 94.8, height: 5.9 },
    { left: 2.6, top: 89.1, width: 94.8, height: 6.1 },
  ],
  rowIcon: { left: 5.8, width: 9.1 },
};

/** «Битвы»: три карточки-входа в уже работающие режимы. */
const BATTLES = {
  cardTops: [36.4, 57.4, 78.4],
  cardHeight: 20.4,
  art: { left: 5, top: 1.5, width: 30, height: 17.4 },
  title: { left: 38, top: 2, width: 58, height: 5 },
  line1: { left: 38, top: 7.6, width: 58, height: 3 },
  line2: { left: 38, top: 10.6, width: 58, height: 3 },
  cta: { left: 41, top: 14, width: 52, height: 5 },
};

/** «Участники»: поиск, три фильтра, строки состава, две кнопки внизу. */
const MEMBERS = {
  search: { left: 3.4, top: 37.3, width: 39.5, height: 4 },
  filters: { top: 37.3, height: 4, cols: cols(44, 96.6, 3) },
  list: { left: 2.6, top: 42.6, width: 94.8, height: 46.6 },
  buttons: { top: 90.4, height: 6, cols: [[4.9, 42.9], [51.6, 42.4]] },
};

/** «Настройки»: информация, набор, права ролей, уведомления, две кнопки. */
const SETTINGS = {
  info: { left: 2.4, top: 31.4, width: 95.2, height: 14.5 },
  recruit: { left: 2.4, top: 46.5, width: 95.2, height: 14.6 },
  roles: { left: 2.4, top: 61.4, width: 95.2, height: 19 },
  notify: { left: 2.4, top: 82.4, width: 95.2, height: 5.4 },
  buttons: { top: 90.6, height: 5, cols: [[4.3, 43.2], [50.6, 44.9]] },
};

/**
 * Экраны до вступления (пакет alliance-complete-pack). У каждого фона своя
 * полоса вкладок — общей нет, как и внутри альянса.
 */
const BROWSER = {
  find: {
    tabs: { top: 20.4, height: 4.1, cols: [[19, 20.5], [40, 20.4], [61, 22]] },
    search: { left: 14.9, top: 27.2, width: 58, height: 5.2 },
    filterBtn: { left: 74.4, top: 27.2, width: 9.6, height: 5.2 },
    chips: { top: 34.1, height: 3.6, cols: [[16.5, 21.3], [39.3, 21.3], [62.2, 21.3]] },
    list: { left: 14.9, top: 39.4, width: 70.2, height: 39.6 },
    rowPitch: 13.1,
    quick: { left: 18.6, top: 80.4, width: 62.7, height: 8.7 },
  },
  applications: {
    tabs: { top: 27, height: 3.6, cols: [[12.4, 23.8], [36.2, 27.1], [63.3, 24.2]] },
    strip: { left: 12.5, top: 31.4, width: 75, height: 4.4 },
    list: { left: 9.7, top: 37.4, width: 80.4, height: 44.6 },
    rowPitch: 14,
    footer: { left: 12, top: 83, width: 76, height: 8 },
  },
  create: {
    // Рамки сняты с create-alliance-bg заново: пять квадратов внизу — это ВЫБОР
    // ГЕРБА, а не поля формы (в первой версии их перепутали), три круга под
    // ними — цветовые акценты, две широкие полосы над кнопкой — язык и тип
    // вступления, а сама стоимость уходит в кнопку.
    tabs: { top: 14.4, height: 3.6, cols: [[13.8, 23.9], [38.3, 22.8], [61.6, 23.4]] },
    preview: { left: 31.9, top: 19.7, width: 36.6, height: 25.8 },
    name: { left: 19.1, top: 49.9, width: 62.2, height: 3.9 },
    tag: { left: 19.1, top: 54.4, width: 62.2, height: 3.9 },
    arts: {
      top: 59.5,
      height: 5.7,
      cols: [[17.5, 11.7], [31.3, 11.7], [45.2, 11.7], [57.9, 11.7], [70.7, 11.7]],
    },
    tints: { top: 67.6, height: 6, cols: [[28.7, 12.8], [44.1, 12.2], [59.5, 12.2]] },
    language: { left: 18.6, top: 76.3, width: 63.2, height: 4.1 },
    joinMode: { left: 18.6, top: 81.3, width: 63.2, height: 4.2 },
    submit: { left: 21.8, top: 89.1, width: 56.8, height: 6.6 },
  },
};

export const ALLIANCE_LAYOUT = { SHELL, OVERVIEW, DEVELOPMENT, TECHNOLOGIES, BATTLES, MEMBERS, SETTINGS, BROWSER };
export { SHELL, OVERVIEW, DEVELOPMENT, TECHNOLOGIES, BATTLES, MEMBERS, SETTINGS, BROWSER };
