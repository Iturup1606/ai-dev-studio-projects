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

/** Планка ресурсов: «домой» + пять ячеек казны (с алмазами). */
function topbar(top, height) {
  return {
    home: { left: 1.6, top, width: 13, height },
    // Пять ячеек казны: к четырём ресурсам добавились алмазы (2.0.8) — ими
    // оплачиваются высокие уровни зданий и технологий.
    res: cols(17.5, 96.5, 5).map(([left, width]) => ({ left, top, width, height })),
  };
}

/**
 * Точечная правка ячеек планки.
 *
 * Пятую ячейку (алмазы) владелец ставил под нарисованную рамку на КАЖДОМ фоне
 * отдельно (2.0.8, режим «✎»): равномерная сетка попадала в рамку не везде —
 * у фонов разная ширина планки и разный правый орнамент. Ширину и высоту не
 * трогаем, если он их не менял: он двигал ячейку, а не растягивал.
 */
function resAt(res, patch) {
  return res.map((cell, i) => (patch[i] ? { ...cell, ...patch[i] } : cell));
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
    // Алмазы — под правую рамку этого фона (правка владельца 2.0.8).
    res: resAt(topbar(2.6, 3.2).res, { 4: { left: 75.8, top: 2.6 } }),
    ...header(11, 13.5, [11, 22, 0.5]),
    /**
     * Полоса вкладок правлена вручную владельцем (2.0.8, режим «✎»): он
     * подгонял вторую ячейку под рамку фона — стала выше и шире прежней. Ряд
     * обязан быть однородным, поэтому его размеры применены ко ВСЕМ пяти:
     * вкладки разной высоты в одной полосе читались бы браком вёрстки.
     * Левые края остались от cols(8.5, 92, 5) — они по рамкам и совпали.
     */
    tabs: {
      top: 26.6,
      height: 4.7,
      cols: [[8.5, 17.3], [25.4, 17.3], [42.2, 17.3], [59.1, 17.3], [75.9, 17.3]],
    },
    content: { left: 0, top: 32.4, width: 100, height: 66 },
  },
  buildings: {
    home: { left: 0.6, top: 0.7, width: 8.6, height: 4.2 },
    res: resAt(
      cols(11, 89, 5).map(([left, width]) => ({ left, top: 1, width, height: 3.6 })),
      { 4: { left: 71.3, top: 1.1 } },
    ),
    emblem: { left: 41.4, top: 7.2, width: 17.6, height: 10.4 },
    ident: { left: 61.5, top: 8.6, width: 34, height: 8 },
    tabs: { top: 21, height: 6.4, cols: cols(6.4, 94, 5, 1.3) },
    subTabs: { top: 29.1, height: 6.3, cols: [[6.4, 42.5], [49.9, 44.1]] },
    content: { left: 3.6, top: 36.8, width: 92.8, height: 61.4 },
  },
  technologies: {
    // Правка владельца (2.0.8): «домой» на этом фоне чуть крупнее рамки.
    home: { left: 0.6, top: 0.7, width: 9.3, height: 4.3 },
    res: resAt(
      cols(11, 89, 5).map(([left, width]) => ({ left, top: 1, width, height: 3.6 })),
      { 4: { left: 75, top: 1, width: 15.3, height: 3.6 } },
    ),
    emblem: { left: 41.4, top: 7.2, width: 17.6, height: 10.4 },
    ident: { left: 61.5, top: 8.6, width: 34, height: 8 },
    /**
     * Владелец расставил все пять вкладок поштучно (2.0.8): равномерная сетка
     * cols(6.4, 94, 5, 1.3) не совпадала с рамками именно этого фона. Левые
     * края — из его правки, ширина прежняя. Общий сдвиг вниз, который он задал
     * поверх этого, живёт в AllianceStage.css: он относится к самим кнопкам,
     * а не к рамкам раскладки.
     */
    tabs: {
      top: 21,
      height: 6.4,
      cols: [[3.3, 16.5], [21.1, 16.5], [40.6, 16.5], [60.8, 16.5], [79.4, 16.5]],
    },
    subTabs: { top: 29.1, height: 6.3, cols: [[6.4, 42.5], [49.9, 44.1]] },
    content: { left: 3.6, top: 36.8, width: 92.8, height: 61.4 },
  },
  battles: {
    ...topbar(2, 3.2),
    // Планка этого фона у́же остальных: владелец расставил все пять ячеек
    // поштучно (2.0.8), равномерная сетка в рамки не попадала.
    res: resAt(topbar(2, 3.2).res, {
      0: { left: 15.3, top: 1.9 },
      1: { left: 30.9, top: 1.8 },
      2: { left: 45.9, top: 1.7 },
      3: { left: 61.5, top: 1.9 },
      4: { left: 71.7, top: 1.9 },
    }),
    emblem: { left: 39.4, top: 8, width: 21.1, height: 12.2 },
    ident: { left: 50, top: 10.4, width: 44, height: 13.2 },
    tabs: { top: 29, height: 5.4, cols: [[6.1, 17], [23.7, 16.9], [41.3, 17.1], [59.1, 17.3], [76.2, 17.3]] },
    content: { left: 0, top: 36.4, width: 100, height: 60 },
  },
  members: {
    home: { left: 0.6, top: 1.7, width: 8.2, height: 4.2 },
    res: resAt(
      cols(10.5, 89.5, 5).map(([left, width]) => ({ left, top: 2.6, width, height: 3.6 })),
      { 4: { left: 70.6, top: 2.6 } },
    ),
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
    res: [[9.6, 17.5], [27.8, 17.9], [46.8, 17], [66, 16.5], [83.6, 12.2]]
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
  weekBar: { left: 6.3, top: 54.4, width: 78.2, height: 1.5 },
  // Ряд сундуков подрос по высоте (правка владельца 2.0.8): иконки упирались
  // в нижнюю грань рамки. Высота у ряда общая, ширина — своя у каждой ячейки.
  chests: { top: 57.3, height: 9.2, cols: [[17.8, 12.1], [43.7, 12.6], [69.5, 12.6]] },
  treasuryTitle: { left: 25, top: 66.1, width: 50, height: 1.9 },
  treasury: { top: 68.2, height: 5.5, cols: [[8.8, 20.4], [29.2, 20.7], [49.9, 20.7], [70.6, 20.4]] },
  announceTitle: { left: 25, top: 76.2, width: 50, height: 2.2 },
  announce: { left: 8, top: 79, width: 84, height: 11 },
  // Нижние кнопки: владелец подвинул «Вложить» под рамку фона (2.0.8) —
  // ряд опустился и стал ниже, левая кнопка чуть у́же.
  buttons: { top: 93.2, height: 3.8, cols: [[4.6, 40.2], [49.8, 44]] },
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
  art: { left: 7.2, top: 1, width: 31.7, height: 14 },
  title: { left: 40, top: 1.2, width: 50, height: 3 },
  line1: { left: 46.4, top: 4.6, width: 50, height: 2.4 },
  line2: { left: 47, top: 6.6, width: 50, height: 2.4 },
  cta: { left: 40.1, top: 13.5, width: 50, height: 2.8 },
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
  // 1.9.35: фоны экранов до вступления тоже несут только шапку (арка, рамка
  // заголовка и три вкладки), а ниже — чёрный холст. Всё остальное рисует CSS.
  find: {
    home: { left: 13.3, top: 12.2, width: 9, height: 5.2 },
    title: { left: 22.8, top: 12, width: 65, height: 5.4 },
    tabs: { top: 18.5, height: 6.6, cols: [[11.7, 25], [37.7, 25], [63.8, 24.4]] },
    content: { left: 5, top: 27.5, width: 90, height: 61 },
    quick: { left: 12, top: 90, width: 76, height: 6.2 },
  },
  applications: {
    home: { left: 8.3, top: 2.7, width: 9.8, height: 5.1 },
    title: { left: 24.2, top: 15.7, width: 51.5, height: 6.5 },
    tabs: { top: 23.7, height: 5.6, cols: [[10.1, 23.9], [35.1, 27.6], [63.8, 27.1]] },
    content: { left: 5, top: 31.5, width: 90, height: 57 },
    footer: { left: 12, top: 90, width: 76, height: 6.2 },
  },
  create: {
    home: { left: 5.8, top: 3.3, width: 7, height: 4 },
    title: { left: 28.7, top: 7.8, width: 42.5, height: 4 },
    tabs: { top: 13.5, height: 4.3, cols: [[20.5, 18.8], [40.2, 18.8], [60, 19.5]] },
    // Большой щит на постаменте — предпросмотр выбранного герба.
    preview: { left: 31.5, top: 20.5, width: 37.4, height: 26 },
    content: { left: 5, top: 53.5, width: 90, height: 35.5 },
    submit: { left: 12, top: 90, width: 76, height: 6.2 },
  },
};

export const ALLIANCE_LAYOUT = { SHELL, OVERVIEW, DEVELOPMENT, TECHNOLOGIES, BATTLES, MEMBERS, SETTINGS, BROWSER };
export { SHELL, OVERVIEW, DEVELOPMENT, TECHNOLOGIES, BATTLES, MEMBERS, SETTINGS, BROWSER };
