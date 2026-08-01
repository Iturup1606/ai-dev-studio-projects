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
 * Каркас каждого экрана. Полосы сняты заново с фонов анализом яркости граней
 * (у каждой картинки своя высота шапки и своя полоса вкладок).
 *
 * 1.9.35: у «Развития», «Технологий», «Участников» и «Настроек» фон новый —
 * на нём нарисована ТОЛЬКО шапка, а низ оставлен чёрным холстом (решение
 * владельца: «шапка есть, а нижнюю часть заполни сам имеющимися иконками и
 * стилем»). Поэтому у этих экранов вместо десятка нарисованных рамок один
 * блок `content`, а рамки внутри рисует CSS — они всегда совпадают с
 * содержимым, и текст физически не может вылезти «мимо рамки».
 *
 * «Домой» на новых фонах живёт в угловом орнаменте: сама планка занята
 * ячейками казны.
 */
const SHELL = {
  overview: {
    ...topbar(2.6, 3.2),
    ...header(11, 13.5, [11, 22, 0.5]),
    tabs: { top: 26.9, height: 3.6, cols: cols(8.5, 92, 5) },
    content: { left: 0, top: 32.4, width: 100, height: 66 },
  },
  buildings: {
    home: { left: 0.6, top: 0.7, width: 8.6, height: 4.2 },
    res: cols(11, 89, 4).map(([left, width]) => ({ left, top: 1, width, height: 3.6 })),
    emblem: { left: 41.4, top: 7.2, width: 17.6, height: 10.4 },
    ident: { left: 61.5, top: 8.6, width: 34, height: 8 },
    tabs: { top: 21, height: 6.4, cols: cols(6.4, 94, 5, 1.3) },
    subTabs: { top: 29.1, height: 6.3, cols: [[6.4, 42.5], [49.9, 44.1]] },
    content: { left: 3.6, top: 36.8, width: 92.8, height: 61.4 },
  },
  technologies: {
    home: { left: 0.6, top: 0.7, width: 8.6, height: 4.2 },
    res: cols(11, 89, 4).map(([left, width]) => ({ left, top: 1, width, height: 3.6 })),
    emblem: { left: 41.4, top: 7.2, width: 17.6, height: 10.4 },
    ident: { left: 61.5, top: 8.6, width: 34, height: 8 },
    tabs: { top: 21, height: 6.4, cols: cols(6.4, 94, 5, 1.3) },
    subTabs: { top: 29.1, height: 6.3, cols: [[6.4, 42.5], [49.9, 44.1]] },
    content: { left: 3.6, top: 36.8, width: 92.8, height: 61.4 },
  },
  battles: {
    ...topbar(2, 3.2),
    ...header(10.4, 13.2, [34, 13, 0.5], [50, 44]),
    tabs: { top: 26.4, height: 3.2, cols: cols(6, 93, 5) },
    content: { left: 0, top: 36.4, width: 100, height: 60 },
  },
  members: {
    home: { left: 0.6, top: 1.7, width: 8.2, height: 4.2 },
    res: cols(10.5, 89.5, 4).map(([left, width]) => ({ left, top: 2.6, width, height: 3.6 })),
    emblem: { left: 35, top: 10.4, width: 27.7, height: 16.4 },
    ident: { left: 63.5, top: 13.4, width: 30, height: 8.6 },
    tabs: { top: 30.2, height: 3.9, cols: cols(5.8, 93.5, 5, 0.7) },
    search: { left: 5.8, top: 35.9, width: 59, height: 5.7 },
    filters: { top: 35.9, height: 5.7, cols: [[66.4, 7.5], [75.5, 7.4], [84.5, 8]] },
    content: { left: 4.6, top: 43.4, width: 90.8, height: 46 },
    buttons: { top: 90.6, height: 6.4, cols: [[6, 42], [52, 42]] },
  },
  settings: {
    home: { left: 0.6, top: 0.5, width: 8.2, height: 4 },
    // На этом фоне у планки ПЯТЬ ячеек и в них уже нарисованы значки ресурсов —
    // свои иконки не дублируем, ставим только числа (пятая ячейка — активность).
    resIconsPainted: true,
    res: [[9.6, 17.5], [27.8, 17.9], [46.8, 17], [64.8, 16.5], [82.4, 12.2]]
      .map(([left, width]) => ({ left, top: 0.8, width, height: 3.4 })),
    emblem: { left: 18.6, top: 6.4, width: 21.8, height: 12.6 },
    ident: { left: 45, top: 8, width: 50, height: 10 },
    tabs: { top: 22.1, height: 4.2, cols: cols(2.1, 94, 5, 1.4) },
    infoEmblem: { left: 10.1, top: 29.6, width: 17.5, height: 9.6 },
    infoRow1: { left: 33.5, top: 30.4, width: 54.7, height: 3.7 },
    infoRow2: { left: 33.5, top: 35.3, width: 54.7, height: 3.6 },
    content: { left: 4.6, top: 42, width: 90.8, height: 48 },
    buttons: { top: 91, height: 6, cols: [[6, 42], [52, 42]] },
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

/**
 * «Развитие» и «Технологии» (фон 1.9.35): ниже подвкладок фон пустой, поэтому
 * панели раскладываются потоком внутри `SHELL.*.content`, а рамки рисует CSS.
 * Здесь остались только координаты, общие для сцены.
 */
const DEVELOPMENT = { subTabs: SHELL.buildings.subTabs, content: SHELL.buildings.content };
const TECHNOLOGIES = { content: SHELL.technologies.content };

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

/** «Участники»: поиск и фильтры нарисованы на фоне, список — наш. */
const MEMBERS = {
  search: SHELL.members.search,
  filters: SHELL.members.filters,
  list: SHELL.members.content,
  buttons: SHELL.members.buttons,
};

/** «Настройки»: герб и две строки информации нарисованы, остальное — наше. */
const SETTINGS = {
  infoEmblem: SHELL.settings.infoEmblem,
  infoRow1: SHELL.settings.infoRow1,
  infoRow2: SHELL.settings.infoRow2,
  content: SHELL.settings.content,
  buttons: SHELL.settings.buttons,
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
    arts: { left: 9, top: 62.2, width: 82, height: 12.4 },
    tints: { top: 75.4, height: 5, cols: [[23.5, 14], [42, 14], [61, 14]] },
    language: { left: 16, top: 81.3, width: 68, height: 3.2 },
    joinMode: { left: 16, top: 85.4, width: 68, height: 3.2 },
    submit: { left: 15, top: 90.7, width: 70, height: 5.4 },
  },
};

export const ALLIANCE_LAYOUT = { SHELL, OVERVIEW, DEVELOPMENT, TECHNOLOGIES, BATTLES, MEMBERS, SETTINGS, BROWSER };
export { SHELL, OVERVIEW, DEVELOPMENT, TECHNOLOGIES, BATTLES, MEMBERS, SETTINGS, BROWSER };
