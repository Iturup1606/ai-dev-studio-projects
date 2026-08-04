/**
 * Что даёт элитный боевой пропуск — числа ПРИХОДЯТ С СЕРВЕРА (/api/game-config).
 *
 * Здесь намеренно нет ни одного значения по умолчанию: копия чисел на клиенте —
 * главная причина того, что интерфейс начинает врать после правки баланса.
 * Пока сервер не ответил, магазин просто не показывает список плюшек.
 *
 * Кэш в sessionStorage нужен из-за того, что /api/game-config отвечает
 * notModified, когда версия конфига у клиента совпала: без кэша при повторном
 * заходе список плюшек пропадал бы.
 */
const KEY = 'aob_elite_perks';

let perks = null;
try {
  const raw = sessionStorage.getItem(KEY);
  if (raw) perks = JSON.parse(raw);
} catch { /* приватный режим — обойдёмся без кэша */ }

export function setElitePassPerks(next) {
  if (!next) return;
  perks = next;
  try { sessionStorage.setItem(KEY, JSON.stringify(next)); } catch { /* ignore */ }
}

export function getElitePassPerks() {
  return perks;
}
