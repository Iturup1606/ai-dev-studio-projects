/**
 * Раскладка экранов альянса по фонам пакета alliance-ui-pack-v1 (1.9.25).
 *
 * Числа сняты с самих фонов (сетка с шагом 5%): каждая рамка на картинке
 * получила координаты в процентах от сцены 941×1672. Благодаря этому блоки
 * попадают ровно в нарисованные рамки, а не живут своей вёрсткой поверх фона —
 * это и есть «точь-в-точь как макет».
 *
 * Все значения — проценты от ширины/высоты сцены: { left, top, width, height }.
 */

/** Общие зоны: планка ресурсов, шапка и полоса вкладок. У каждого фона свои. */
const SHELL = {
  overview: {
    topbar: { left: 3, top: 1, width: 94, height: 3.6 },
    emblem: { left: 8, top: 8.4, width: 18, height: 10.2 },
    ident: { left: 28, top: 6.6, width: 64, height: 12.6 },
    tabs: { top: 20.4, height: 3.7, cols: [[3.5, 17.5], [22, 18.5], [41.5, 17], [59.5, 17], [77.5, 18.5]] },
    content: { left: 0, top: 25, width: 100, height: 74 },
  },
  development: {
    topbar: { left: 3, top: 1, width: 94, height: 3.6 },
    emblem: { left: 6, top: 9, width: 17, height: 10 },
    ident: { left: 25, top: 9, width: 68, height: 10 },
    tabs: { top: 22.4, height: 3.6, cols: [[3.5, 17.5], [22, 18.5], [41.5, 17], [59.5, 17], [77.5, 18.5]] },
    content: { left: 2, top: 27, width: 96, height: 71 },
  },
  battles: {
    topbar: { left: 3, top: 1.4, width: 94, height: 3.6 },
    // Герб — в круг на знамени слева (замер по фону: круг 9.5–23% × 8.4–16%).
    emblem: { left: 9.5, top: 8.4, width: 13.5, height: 7.6 },
    ident: { left: 26, top: 7.4, width: 68, height: 11.6 },
    tabs: { top: 24.6, height: 3.9, cols: [[6, 16.5], [23.5, 16.5], [41, 16.5], [58.5, 16.5], [76, 17]] },
    content: { left: 0, top: 29, width: 100, height: 70 },
  },
  members: {
    topbar: { left: 4, top: 2.2, width: 92, height: 3.4 },
    // На фоне «Участники» шапка иная: щит по центру (герб) и две полосы по
    // бокам — слева название с уровнем, справа состав.
    emblem: { left: 41, top: 9.6, width: 18, height: 9.4 },
    ident: { left: 10, top: 11.4, width: 28, height: 7 },
    identRight: { left: 62, top: 11.4, width: 28, height: 7 },
    tabs: { top: 22.4, height: 3.8, cols: [[4.5, 17], [23.5, 17], [42.5, 16.5], [60.5, 17], [79, 17]] },
    content: { left: 0, top: 28, width: 100, height: 71 },
  },
  chat: {
    topbar: { left: 3, top: 1, width: 94, height: 3.6 },
    emblem: { left: 6, top: 8, width: 18, height: 11 },
    ident: { left: 26, top: 7, width: 68, height: 13 },
    tabs: { top: 23.5, height: 3.8, cols: [[3.5, 17.5], [22, 18.5], [41.5, 17], [59.5, 17], [77.5, 18.5]] },
    content: { left: 2, top: 28, width: 96, height: 70 },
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
  rowHeight: 12.1, // высота одной строки в % сцены — шаг рамок на фоне
  row: {
    avatar: { left: 3.5, top: 8, width: 17.5 },
    shield: { left: 23, top: 12, width: 8 },
    ident: { left: 33, top: 14, width: 47, height: 42 },
    contrib: { left: 33, top: 58, width: 47, height: 30 },
    menu: { left: 84, top: 26, width: 11.5 },
  },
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
