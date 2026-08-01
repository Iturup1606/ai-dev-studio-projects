/**
 * QA-аккаунты: технические профили, которыми проверяют прод.
 *
 * Зачем отдельный модуль. Проверки прода (check:deploy, пробы мирового босса,
 * браузерные замеры) заводили НОВОГО гостя на каждый запуск — за два дня
 * набралось больше десятка пустых профилей. Они не просто мусор в списке
 * игроков: число активных участвует в расчёте запаса HP мирового босса
 * (`BASE_BOSS_HP + HP_PER_ACTIVE_PLAYER × активных`, world-boss.js), то есть
 * технические аккаунты делают событие тяжелее для живых игроков.
 *
 * Список id задаётся переменной окружения `QA_USER_IDS` (через запятую) —
 * профиль при этом НЕ мутируется: флаг в данных пришлось бы бэкфиллить, а env
 * меняется без деплоя данных и не переживает в KV ничего лишнего.
 */

function parseIds(raw) {
  return new Set(
    String(raw || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

// Читаем при загрузке модуля: список меняется деплоем/настройкой окружения,
// на горячем пути перечитывать нечего.
const QA_IDS = parseIds(process.env.QA_USER_IDS);

/** Технический ли это аккаунт. */
function isQaUser(userId) {
  return !!userId && QA_IDS.has(String(userId));
}

/**
 * Сколько ЖИВЫХ игроков в карте профилей (QA-аккаунты не в счёт).
 * @param {Record<string, object>} usersMap
 */
function countRealPlayers(usersMap) {
  let n = 0;
  for (const id of Object.keys(usersMap || {})) {
    if (!isQaUser(id)) n += 1;
  }
  return n;
}

/** Для тестов и диагностики: какие id считаются техническими. */
function qaUserIds() {
  return [...QA_IDS];
}

module.exports = {
  isQaUser,
  countRealPlayers,
  qaUserIds,
  // для тестов: пересобрать список из произвольной строки
  _parseIds: parseIds,
};
