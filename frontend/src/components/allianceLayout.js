/**
 * Раскладка экранов альянса по фонам пакета alliance-ui-pack-v1.
 *
 * Числа сняты с самих фонов (сетка с шагом 5%): каждая рамка на картинке
 * получила координаты в процентах от сцены 941×1672. Благодаря этому блоки
 * попадают ровно в нарисованные рамки, а не живут своей вёрсткой поверх фона.
 *
 * 1.9.27: шапка разобрана поэлементно — «Домой», каждый ресурс, название,
 * уровень и состав это самостоятельные блоки. Так их можно двигать по
 * отдельности в режиме правки (кнопка «✎» на сцене), а присланные оттуда
 * координаты переносятся сюда как есть.
 *
 * Все значения — проценты от ширины/высоты сцены: { left, top, width, height }.
 */

/** Планка ресурсов: «Домой» + четыре ячейки. По форме одинакова у всех фонов. */
function topbar(top, cols) {
  return {
    home: { left: cols[0], top, width: 18, height: 3.2 },
    res: [
      { left: cols[1], top, width: 18, height: 3.2 },
      { left: cols[2], top, width: 18, height: 3.2 },
      { left: cols[3], top, width: 18, height: 3.2 },
      { left: cols[4], top, width: 18, height: 3.2 },
    ],
  };
}

const TABS_WIDE = [[3.5, 17.5], [22, 18.5], [41.5, 17], [59.5, 17], [77.5, 18.5]];

const SHELL = {
  overview: {
    ...topbar(1.2, [4, 23, 42, 60, 78]),
    emblem: { left: 8, top: 8.4, width: 18, height: 10.2 },
    name: { left: 28, top: 7, width: 64, height: 4.4 },
    lvl: { left: 28, top: 11.6, width: 64, height: 2.8 },
    members: { left: 28, top: 14.8, width: 64, height: 3.4 },
    tabs: { top: 20.4, height: 3.7, cols: TABS_WIDE },
    content: { left: 0, top: 25, width: 100, height: 74 },
  },
  development: {
    ...topbar(1.2, [4, 23, 42, 60, 78]),
    emblem: { left: 6, top: 9, width: 17, height: 10 },
    name: { left: 26, top: 9.4, width: 68, height: 4.2 },
    lvl: { left: 26, top: 13.4, width: 68, height: 2.6 },
    members: { left: 26, top: 16.2, width: 68, height: 3.2 },
    tabs: { top: 22.4, height: 3.6, cols: TABS_WIDE },
    content: { left: 2, top: 27, width: 96, height: 71 },
  },
  settings: {
    ...topbar(1.2, [4, 23, 42, 60, 78]),
    emblem: { left: 6, top: 9, width: 17, height: 10 },
    name: { left: 26, top: 9.4, width: 68, height: 4.2 },
    lvl: { left: 26, top: 13.4, width: 68, height: 2.6 },
    members: { left: 26, top: 16.2, width: 68, height: 3.2 },
    tabs: { top: 22.4, height: 3.6, cols: TABS_WIDE },
    content: { left: 4, top: 28, width: 92, height: 68 },
  },
  battles: {
    ...topbar(1.6, [4, 23, 42, 60, 78]),
    // Герб — в круг на знамени слева (замер по фону: 9.5–23% × 8.4–16%).
    emblem: { left: 9.5, top: 8.4, width: 13.5, height: 7.6 },
    name: { left: 26, top: 8.4, width: 68, height: 4.2 },
    lvl: { left: 26, top: 12.6, width: 68, height: 2.6 },
    members: { left: 26, top: 15.4, width: 68, height: 3.2 },
    tabs: { top: 24.6, height: 3.9, cols: [[6, 16.5], [23.5, 16.5], [41, 16.5], [58.5, 16.5], [76, 17]] },
    content: { left: 0, top: 29, width: 100, height: 70 },
  },
  members: {
    ...topbar(2.2, [5, 24, 43, 62, 80]),
    // У этого фона шапка иная: щит по центру (герб) и две полосы по бокам —
    // слева название с уровнем, справа состав.
    emblem: { left: 41, top: 9.6, width: 18, height: 9.4 },
    name: { left: 8, top: 10.6, width: 30, height: 4 },
    lvl: { left: 8, top: 14.4, width: 30, height: 2.6 },
    members: { left: 62, top: 11.6, width: 30, height: 3.4 },
    tabs: { top: 22.4, height: 3.8, cols: [[4.5, 17], [23.5, 17], [42.5, 16.5], [60.5, 17], [79, 17]] },
    content: { left: 0, top: 28, width: 100, height: 71 },
  },
};

/** «Обзор»: показатели → «Сегодня» → шкала недели → казна → объявление. */
const OVERVIEW = {
  stats: { top: 26.4, height: 12.4, cols: [[5, 21.5], [27.5, 20.5], [49.5, 20.5], [71, 22]] },
  todayTitle: { left: 20, top: 40.4, width: 60, height: 2.6 },
  today: { top: 43.4, height: 10, cols: [[5, 28], [34, 32], [67, 27]] },
  weekTitle: { left: 12, top: 55.4, width: 76, height: 2.4 },
  weekBar: { left: 9, top: 58.8, width: 82, height: 1.8 },
  chests: { top: 61.6, height: 6, cols: [[12, 15], [42.5, 15], [72, 15]] },
  treasuryTitle: { left: 25, top: 70.2, width: 50, height: 2.4 },
  // Ячейки казны — по рамкам фона (замер: 12–24, 32–45, 51–64, 71–84%).
  treasury: { top: 72.6, height: 5.4, cols: [[10, 18], [30, 18], [49, 18], [69, 19]] },
  announceTitle: { left: 25, top: 80.6, width: 50, height: 2.6 },
  announce: { left: 8, top: 83.6, width: 84, height: 6 },
  buttons: { top: 91.4, height: 5, cols: [[8, 39], [53, 39]] },
};

/** «Битвы»: три карточки-входа в уже работающие режимы. */
const BATTLES = {
  cardTops: [30.2, 51.6, 73.2],
  art: { left: 6.5, top: 0.9, width: 43, height: 17.4 },
  // Название стоит СПРАВА от круглого медальона режима, не поверх него.
  title: { left: 66, top: 1.4, width: 28, height: 6 },
  line1: { left: 52.5, top: 9.4, width: 40, height: 2.6 },
  line2: { left: 52.5, top: 12.2, width: 40, height: 2.6 },
  cta: { left: 52.5, top: 15, width: 40, height: 3.6 },
};

/** «Участники»: поиск, три фильтра, строки состава, две кнопки внизу. */
const MEMBERS = {
  search: { left: 6, top: 29.6, width: 43, height: 4.2 },
  filters: { top: 29.6, height: 4.2, cols: [[54, 11.5], [67.5, 11.5], [81, 13]] },
  list: { left: 3, top: 35.2, width: 94, height: 48.5 },
  buttons: { top: 86.6, height: 8.4, cols: [[4, 44], [52, 44]] },
};

export const ALLIANCE_LAYOUT = { SHELL, OVERVIEW, BATTLES, MEMBERS };

/** Хелпер: прямоугольник раскладки → inline-стиль сцены. */
export function box(rect) {
  if (!rect) return undefined;
  const style = {};
  if (rect.left != null) style.left = `${rect.left}%`;
  if (rect.top != null) style.top = `${rect.top}%`;
  if (rect.width != null) style.width = `${rect.width}%`;
  if (rect.height != null) style.height = `${rect.height}%`;
  return style;
}
