/**
 * Раскладка экранов альянса V4 по фонам пакета `alliance-generated-v4`.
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

/**
 * Шапка с гербом и названием. У части фонов v4 щит нарисован ПО ЦЕНТРУ — там
 * название нельзя ставить в правую половину, иначе оно ложится на герб.
 * Поэтому ident задаётся отдельно.
 */
function header(top, height, emblem, ident = [34, 62]) {
  return {
    emblem: { left: emblem[0], top: top + emblem[2], width: emblem[1], height: height - emblem[2] * 2 },
    ident: { left: ident[0], top: ident[1] != null && ident.length > 2 ? ident[1] : top, width: ident[ident.length - 1], height },
  };
}

const TABS = cols(1.4, 98.6, 5);

/**
 * Каркас каждого экрана. Полосы сняты заново с фонов v4 анализом яркости граней
 * (у каждой картинки своя высота шапки и своя полоса вкладок).
 */
const SHELL = {
  overview: {
    ...topbar(2.6, 3.2),
    ...header(11, 13.5, [11, 22, 0.5]),
    tabs: { top: 26.9, height: 3.6, cols: cols(8.5, 92, 5) },
    content: { left: 0, top: 32.4, width: 100, height: 66 },
  },
  buildings: {
    ...topbar(1.6, 3.2),
    ...header(7.4, 9.4, [42, 16, 0.2], [60, 36]),
    tabs: { top: 18.4, height: 5.2, cols: cols(6.4, 92, 5) },
    // Контент начинается ПОД полосой подвкладок: они живут на сцене отдельно.
    content: { left: 6, top: 31.5, width: 88, height: 64 },
  },
  technologies: {
    ...topbar(1.6, 3.2),
    ...header(7.4, 9.4, [42, 16, 0.2], [60, 36]),
    tabs: { top: 19.4, height: 3.2, cols: cols(5.5, 93, 5) },
    content: { left: 5, top: 30.5, width: 90, height: 66 },
  },
  battles: {
    ...topbar(2, 3.2),
    ...header(10.4, 13.2, [34, 13, 0.5], [50, 44]),
    tabs: { top: 26.4, height: 3.2, cols: cols(6, 93, 5) },
    content: { left: 0, top: 36.4, width: 100, height: 60 },
  },
  members: {
    ...topbar(3.4, 3.4),
    ...header(9, 16.2, [37.7, 25, 0.5], [6, 30]),
    tabs: { top: 26.4, height: 3.5, cols: cols(5.8, 93, 5) },
    content: { left: 0, top: 32.3, width: 100, height: 62 },
  },
  settings: {
    ...topbar(2, 3.4),
    ...header(9.6, 11.1, [40, 20, 0.4], [62, 32]),
    tabs: { top: 20.9, height: 3.4, cols: cols(6, 93, 5) },
    content: { left: 6, top: 28.9, width: 88, height: 66 },
  },
};

/** «Обзор»: показатели → «Сегодня» → неделя → казна → объявление → кнопки. */
const OVERVIEW = {
  stats: { top: 33.1, height: 7.4, cols: [[10, 16.4], [31.1, 16.5], [52.1, 16.5], [73.2, 16.4]] },
  todayTitle: { left: 20, top: 41.3, width: 60, height: 2 },
  today: { top: 43.5, height: 8.6, cols: [[9.3, 25.7], [35, 27.9], [62.9, 27.7]] },
  weekTitle: { left: 12, top: 52.2, width: 76, height: 1.9 },
  weekBar: { left: 10.6, top: 54.2, width: 78.7, height: 1.9 },
  chests: { top: 57.3, height: 8, cols: [[17.8, 12.1], [43.7, 12.7], [69.5, 12.6]] },
  treasuryTitle: { left: 25, top: 66.1, width: 50, height: 1.9 },
  treasury: { top: 68.2, height: 5.5, cols: [[8.8, 20.4], [29.2, 20.7], [49.9, 20.7], [70.6, 20.4]] },
  announceTitle: { left: 25, top: 76.2, width: 50, height: 2.2 },
  announce: { left: 8, top: 79, width: 84, height: 11 },
  buttons: { top: 93.3, height: 4.4, cols: [[6, 42], [52, 42]] },
};

/** «Развитие»: подвкладки, медальон уровня и четыре здания. */
const DEVELOPMENT = {
  subTabs: { top: 25.6, height: 4.8, cols: [[10.6, 38.3], [50, 39.3]] },
  level: { left: 8, top: 31.7, width: 84, height: 11 },
  buildings: { left: 8, top: 43.6, width: 84, height: 52 },
};

/** «Технологии»: очки, раскрытая категория с узлами и три свёрнутые строки. */
const TECHNOLOGIES = {
  points: { left: 6, top: 31.5, width: 88, height: 9 },
  pointsIcon: { left: 8.6, top: 33, width: 11, height: 6 },
  open: { left: 6, top: 41.2, width: 88, height: 32.7 },
  openIcon: { left: 6.4, top: 42.3, width: 8, height: 4.4 },
  openTitle: { left: 16.5, top: 42.3, width: 60, height: 4.4 },
  openToggle: { left: 86, top: 42.3, width: 7, height: 4.4 },
  nodes: [
    { left: 14.5, top: 44.6, width: 16, height: 10.4 },
    { left: 41.5, top: 44.6, width: 16.5, height: 10.4 },
    { left: 69.2, top: 44.6, width: 16.7, height: 10.4 },
  ],
  nodeLabels: [
    { left: 12, top: 55.4, width: 21, height: 2.4 },
    { left: 39, top: 55.4, width: 21, height: 2.4 },
    { left: 66.7, top: 55.4, width: 21, height: 2.4 },
  ],
  cost: { left: 8, top: 59.6, width: 84, height: 5.2 },
  cta: { left: 20, top: 67.2, width: 60, height: 4.5 },
  rows: [
    { left: 6, top: 74.5, width: 88, height: 5 },
    { left: 6, top: 81.6, width: 88, height: 4.9 },
    { left: 6, top: 88.7, width: 88, height: 5 },
  ],
  // Когда раскрытой категории нет, все четыре строки встают подряд, начиная с
  // верхнего блока: пустая рамка на пол-экрана выглядела бы ошибкой.
  rowsAll: [
    { left: 6, top: 42.5, width: 88, height: 5 },
    { left: 6, top: 74.5, width: 88, height: 5 },
    { left: 6, top: 81.6, width: 88, height: 4.9 },
    { left: 6, top: 88.7, width: 88, height: 5 },
  ],
  rowIcon: { left: 8, width: 12 },
};

/** «Битвы»: три карточки-входа в уже работающие режимы. */
const BATTLES = {
  cardTops: [37.6, 58.1, 79.1],
  cardHeight: 11.8,
  art: { left: 7.2, top: 1, width: 30, height: 9.8 },
  title: { left: 40, top: 1.2, width: 50, height: 3 },
  line1: { left: 40, top: 4.2, width: 50, height: 2.4 },
  line2: { left: 40, top: 6.4, width: 50, height: 2.4 },
  cta: { left: 40, top: 8.8, width: 50, height: 2.8 },
};

/** «Участники»: поиск, три фильтра, четыре строки состава, две кнопки. */
const MEMBERS = {
  search: { left: 5.8, top: 32.3, width: 55.8, height: 5.4 },
  filters: { top: 32.3, height: 5.4, cols: [[63.2, 9.6], [74.4, 9], [85, 9.6]] },
  list: { left: 5.5, top: 39.2, width: 87, height: 45.1 },
  buttons: { top: 86.4, height: 6.9, cols: [[5.8, 42], [51, 43.6]] },
};

/**
 * «Настройки» (фон v4): квадрат герба и две широкие строки — «Информация»;
 * три строки с ромбами и рамкой справа — «Набор»; три строки со щитом, широким
 * полем и выпадашкой — «Права ролей»; строка с колоколом — уведомления; внизу
 * две кнопки. Координаты сняты с картинки построчно.
 */
const SETTINGS = {
  infoEmblem: { left: 13.2, top: 26.9, width: 22.4, height: 11.5 },
  infoRow1: { left: 39.5, top: 28.2, width: 50, height: 4.2 },
  infoRow2: { left: 39.5, top: 33.4, width: 50, height: 4.2 },
  recruit: { left: 9.5, top: 41.5, width: 81, height: 13.5 },
  recruitRows: [
    { top: 41.8, height: 3.6 },
    { top: 46.3, height: 3.6 },
    { top: 50.8, height: 3.6 },
  ],
  roles: { left: 9.5, top: 56.5, width: 81, height: 17.5 },
  rolesRows: [
    { top: 57.6, height: 4.4 },
    { top: 63.6, height: 4.4 },
    { top: 69.6, height: 4.4 },
  ],
  notify: { left: 9.5, top: 76.3, width: 81, height: 4.8 },
  buttons: { top: 83.8, height: 5.4, cols: [[7, 39], [51, 41]] },
};

/**
 * Экраны до вступления (фоны v4). У каждого своя структура, поэтому раскладка
 * разбита по экранам — как и было, только числа сняты заново.
 */
const BROWSER = {
  find: {
    title: { left: 20, top: 15.2, width: 60, height: 4.6 },
    tabs: { top: 23.4, height: 3.4, cols: [[19.5, 21], [41, 20.5], [61.5, 20.5]] },
    search: { left: 19.5, top: 29.4, width: 48, height: 4.6 },
    filterBtn: { left: 70.5, top: 29.4, width: 9.5, height: 4.6 },
    chips: { top: 35.8, height: 3, cols: [[20.5, 19], [40.5, 20], [61, 19.5]] },
    list: { left: 18, top: 40.3, width: 64, height: 36.5 },
    rowPitch: 12.5,
    quick: { left: 21, top: 81.2, width: 58, height: 5.4 },
  },
  applications: {
    title: { left: 20, top: 8, width: 60, height: 4.4 },
    tabs: { top: 14.2, height: 5.5, cols: [[8.4, 24.5], [34.5, 24.5], [61, 24.5]] },
    strip: { left: 7, top: 24.1, width: 86, height: 2.4 },
    list: { left: 6.4, top: 28.5, width: 87, height: 41 },
    rowPitch: 13.5,
    footer: { left: 13.9, top: 70.1, width: 71, height: 22.9 },
  },
  create: {
    // Рамки сняты с create.webp пакета v4: сверху широкая полоса заголовка,
    // под ней три вкладки (третья подсвечена), затем щит на постаменте, две
    // широкие полосы под название и тег, ряд из пяти гнёзд под герб, три круга
    // акцентов, две полосы (язык и тип вступления) и красная кнопка внизу.
    title: { left: 17, top: 1.8, width: 66, height: 6.5 },
    tabs: { top: 9.6, height: 4.8, cols: [[11.6, 25], [37.5, 25], [63.4, 25.4]] },
    preview: { left: 30, top: 15.4, width: 40, height: 26 },
    name: { left: 16, top: 53.6, width: 68, height: 3.4 },
    tag: { left: 16, top: 57.4, width: 68, height: 3.4 },
    arts: { left: 9, top: 62.6, width: 82, height: 8, cell: 16 },
    tints: { top: 72.2, height: 6.4, cols: [[23.5, 14], [42, 14], [61, 14]] },
    language: { left: 16, top: 81.3, width: 68, height: 3.2 },
    joinMode: { left: 16, top: 85.4, width: 68, height: 3.2 },
    submit: { left: 15, top: 90.7, width: 70, height: 5.4 },
  },
};

export const ALLIANCE_LAYOUT = { SHELL, OVERVIEW, DEVELOPMENT, TECHNOLOGIES, BATTLES, MEMBERS, SETTINGS, BROWSER };
export { SHELL, OVERVIEW, DEVELOPMENT, TECHNOLOGIES, BATTLES, MEMBERS, SETTINGS, BROWSER };
