/**
 * Раскладка экрана сезонного пропуска по фонам пакета season-pass-ui-pack-v1.
 *
 * Тот же принцип, что и у альянса: фон — не подложка, а СЕТКА. Координаты сняты
 * с самого рисунка (season-pass-rewards-bg.webp, 941×1672, шаг сетки 5%), и
 * элементы попадают ровно в нарисованные рамки. Никаких затемняющих накладок
 * поверх фона: рамки уже нарисованы, вторая заливка их только пачкает.
 *
 * Значения — проценты сцены: { left, top, width, height }.
 */

export const PASS_LAYOUT = {
  // Верхняя планка: «домой» и четыре ресурса в своих ячейках.
  // Чуть правее и выше: слева от кнопки на фоне нарисован уголок рамки,
  // и подпись «HOME» на него наезжала.
  home: { left: 4.5, top: 1, width: 11, height: 2.6 },
  res: [
    { left: 19, top: 1.2, width: 16, height: 3 },
    { left: 36, top: 1.2, width: 16, height: 3 },
    { left: 53, top: 1.2, width: 16, height: 3 },
    { left: 70, top: 1.2, width: 22, height: 3 },
  ],

  // Шапка (порядок макета): крупный заголовок, под ним название сезона и
  // таймер, ещё ниже — круг уровня со шкалой опыта справа.
  title: { left: 13, top: 4.6, width: 78, height: 4.6 },
  season: { left: 20, top: 9.4, width: 60, height: 2.8 },
  timer: { left: 25, top: 12.4, width: 50, height: 2.4 },

  levelBadge: { left: 6, top: 13.6, width: 18, height: 9.4 },
  xpBar: { left: 26, top: 16.6, width: 68, height: 3.4 },

  // Две вкладки.
  tabs: [
    { left: 4, top: 24.6, width: 44, height: 3.6 },
    { left: 50, top: 24.6, width: 45, height: 3.6 },
  ],

  // Карточки тарифов (Free / Gold / Diamond).
  tiers: [
    { left: 14, top: 30.4, width: 25, height: 8.4 },
    { left: 41, top: 30.4, width: 26, height: 8.4 },
    // Карточка Diamond чуть выше остальных: в неё влезают три буллита.
    { left: 69, top: 29.4, width: 26, height: 9.6 },
  ],

  // Область строк уровней: внутри неё список прокручивается — уровней сорок,
  // а окон на фоне шесть, растягивать сцену под них нельзя. Шаг строки равен
  // шагу рамок на рисунке, поэтому строки садятся ровно в окна.
  list: { left: 4, top: 39.2, width: 92, height: 45.4 },
  rowsVisible: 6,
  // Внутри строки: номер уровня в круге слева и три ячейки наград.
  row: {
    badge: { left: 1, width: 11 },
    cells: [[13, 27], [41, 27], [69, 28]],
  },

  // Низ: «Забрать всё» и «Улучшить пропуск».
  claimAll: { left: 4, top: 86.4, width: 58, height: 8 },
  upgrade: { left: 63, top: 88, width: 32, height: 5.6 },
};

/** Прямоугольник → inline-стиль. */
export function pbox(rect) {
  if (!rect) return undefined;
  return {
    left: `${rect.left}%`,
    top: `${rect.top}%`,
    width: `${rect.width}%`,
    height: `${rect.height}%`,
  };
}
