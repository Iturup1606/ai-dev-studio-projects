/**
 * Живой отсчёт для окна мирового босса.
 *
 * Сервер отдаёт `window.msLeft` / `msUntilNext` — это остаток НА МОМЕНТ ОТВЕТА,
 * а не самотикающее значение. Экран заводил интервал на секунду и звал
 * re-render, но рисовал ту же самую константу: часы стояли на месте, пока
 * состояние не перезапросят (в EventsTab — только при перемонтировании вкладки,
 * отсюда жалоба «осталось 21:56 и нужен перезаход»).
 *
 * Здесь остаток пересчитывается от метки времени ответа: сколько реально
 * прошло с получения, столько и вычитаем. Сервер при этом не трогаем — он
 * тикает верно (проверено на проде 01.08: два чтения с интервалом 14 с дали
 * ровно −14 с).
 */

/** Остаток с поправкой на время, прошедшее с получения ответа. Не уходит ниже 0. */
export function liveRemaining(ms, receivedAt, now = Date.now()) {
  const base = Number(ms);
  if (!Number.isFinite(base) || base <= 0) return 0;
  // Метки нет — показываем как есть. Ноль тоже считаем «метки нет»: это
  // начальное значение состояния до первого ответа, и вычитать из остатка
  // «время с 1970 года» нельзя — таймер мгновенно схлопнулся бы в 00:00.
  const stamp = Number(receivedAt);
  if (!stamp || !Number.isFinite(stamp)) return base;
  const elapsed = Math.max(0, now - stamp); // часы клиента «назад» не ускоряют отсчёт
  return Math.max(0, base - elapsed);
}

/** Копия window с ЖИВЫМИ остатками — то, что показывать на экране. */
export function liveWindow(win, receivedAt, now = Date.now()) {
  if (!win) return win;
  return {
    ...win,
    msLeft: liveRemaining(win.msLeft, receivedAt, now),
    msUntilNext: liveRemaining(win.msUntilNext, receivedAt, now),
  };
}

/**
 * Отсчёт добежал до нуля → состояние надо перезапросить: окно открылось или
 * закрылось, и все остальные числа (атаки, активность) уже другие. Без этого
 * экран замирал бы на 00:00 до перезахода.
 */
export function windowCrossed(win, receivedAt, now = Date.now()) {
  if (!win) return false;
  const source = win.active ? win.msLeft : win.msUntilNext;
  const base = Number(source);
  if (!Number.isFinite(base) || base <= 0) return false; // нечему было истекать
  return liveRemaining(base, receivedAt, now) <= 0;
}
