// Слепок user-стейта для дедупликации поллинга (useGameSync).
//
// /api/user/:id каждый раз применяет applyPassiveIncome — часть полей меняется
// на КАЖДОМ полле даже когда для игрока ничего не произошло (эмпирически,
// свежий гость, 3 секунды между поллами):
//   updatedAt — метка сохранения/пассивки (Date.now() в fallback);
//   msRemaining — обратные отсчёты сезонов (season/gameSeason/seasonPass);
//   msUntilNextArenaEnergy — обратный отсчёт регенерации энергии арены.
// Эти поля — таймерный шум: UI обновляет их своими тиками, ререндер всего
// дерева ради них не нужен. Числа сравниваем по floor — UI показывает целые,
// дробный дрейф (сила отрядов и т.п.) «изменением» не считается.
//
// Проверено на паре реальных ответов: из 368 полей между поллами меняются 6 —
// 4 из них этот шум, остальные 2 (resources.gold/wood) — честный прирост,
// который и должен приводить к обновлению.

const VOLATILE_KEYS = new Set(['updatedAt', 'msRemaining', 'msUntilNextArenaEnergy']);

/**
 * Стабильная ревизия профиля: одинаковая, пока значимые данные не изменились.
 * Порядок ключей детерминирован сериализатором publicState на backend.
 */
export function userRevision(user) {
  if (!user || typeof user !== 'object') return '';
  return JSON.stringify(user, (key, value) => {
    if (VOLATILE_KEYS.has(key)) return undefined;
    return typeof value === 'number' ? Math.floor(value) : value;
  });
}
