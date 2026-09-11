// Геометрия кадра спрайт-листа с учётом обрезки.
//
// Листы героев (assets/norm) обрезаны по общей рамке силуэта всех кадров
// (scripts/crop-battle-sheets.py): ячейка листа — это только кусок исходного
// кадра frameW×frameH, смещённый на crop = [ox, oy, cw, ch]. Вся раскладка
// (масштаб, линия ног, центр тела из sheet-fit.js) по-прежнему считается в
// координатах ИСХОДНОГО кадра — меняется лишь то, какой кусок копируется и куда.
// Листы без crop (эффекты, перекрашенные канвасы) работают как раньше.

// Логический кадр (fw×fh) и ячейка в картинке (cw×ch со смещением ox,oy).
export function sheetGeom(sheet, img) {
  const c = sheet.crop;
  if (c) return { fw: sheet.frameW, fh: sheet.frameH, ox: c[0], oy: c[1], cw: c[2], ch: c[3] };
  const fw = img.width / sheet.cols, fh = img.height / sheet.rows;
  return { fw, fh, ox: 0, oy: 0, cw: fw, ch: fh };
}

// Аргументы drawImage для кадра `frame`: прямоугольник-источник (с отступом
// inset внутрь ячейки) и место на экране — так, как если бы ПОЛНЫЙ кадр
// [inset, fw - inset] клали в (dx, dy, dw, dh). Для необрезанного листа это
// ровно прежний вызов; для обрезанного — та же точка кадра попадает в тот же
// пиксель экрана (поля обрезки прозрачные, их не рисуем).
export function frameDrawRect(sheet, img, frame, inset, dx, dy, dw, dh) {
  const g = sheetGeom(sheet, img);
  const sx = (frame % sheet.cols) * g.cw, sy = Math.floor(frame / sheet.cols) * g.ch;
  const fw = g.fw - 2 * inset, fh = g.fh - 2 * inset;
  const sw = g.cw - 2 * inset, sh = g.ch - 2 * inset;
  // доли, а не «пиксели × масштаб»: без crop sw/fw ровно 1 и ox/fw ровно 0 —
  // аргументы drawImage побитово те же, что до обрезки (без хвостов 99.99999…)
  return [sx + inset, sy + inset, sw, sh, dx + dw * (g.ox / fw), dy + dh * (g.oy / fh), dw * (sw / fw), dh * (sh / fh)];
}
