// ============================================================
//  Идемпотентность выдачи (grant-side).
//  chargeResources дедупит СПИСАНИЕ по requestId, но если сохранение прошло,
//  а HTTP-ответ потерялся (сеть, cold start), повтор запроса с тем же
//  requestId повторял ВЫДАЧУ: лишние герои и pity в summon, бесплатный
//  +1 уровень в levelup/skill/amulets.
//  Решение: результат обработки requestId кэшируется в профиле игрока
//  (user.processedRequests[requestId] = { status, body, at }) В ТОМ ЖЕ
//  сохранении, что и выдача. Повтор с тем же requestId получает сохранённый
//  ответ БЕЗ повторной мутации и выдачи.
// ============================================================

// Храним последние N ответов. TTL выровнен с claims-дедупом списаний
// (CLAIM_TTL_MS = 90 дней в anti-cheat/idempotency.js): при TTL 24ч replay
// старого requestId проходил мимо вытесненного кэша, charge по живому claim
// был no-op — и выдача доставалась бесплатно. Профиль не раздувается:
// прунинг по размеру (REPLAY_MAX_ENTRIES) ограничивает число записей.
const REPLAY_MAX_ENTRIES = 100;
const REPLAY_TTL_MS = 90 * 24 * 60 * 60 * 1000;
// Поле user в теле НЕ храним (это весь профиль — раздуло бы blob и мгновенно
// протухло бы); при replay подставляем актуальный publicState. Остальное тело
// ограничиваем по размеру — слишком большой ответ не кэшируем (остаточный риск,
// на практике ответы этих эндпоинтов заметно меньше лимита).
const REPLAY_BODY_MAX_CHARS = 24 * 1024;

function pruneProcessedRequests(user, now = Date.now()) {
  const store = user.processedRequests;
  if (!store || typeof store !== 'object') return;
  for (const [k, v] of Object.entries(store)) {
    if (!v || typeof v !== 'object' || !v.at || now - v.at > REPLAY_TTL_MS) delete store[k];
  }
  const keys = Object.keys(store);
  if (keys.length <= REPLAY_MAX_ENTRIES) return;
  keys.sort((a, b) => (store[a].at || 0) - (store[b].at || 0));
  for (const k of keys.slice(0, keys.length - REPLAY_MAX_ENTRIES)) delete store[k];
}

/** Сохранённый ответ для requestId или null. */
function readProcessedResult(user, requestId) {
  if (!user || !requestId) return null;
  pruneProcessedRequests(user);
  const rec = user.processedRequests?.[requestId];
  if (!rec || typeof rec !== 'object' || rec.status == null) return null;
  return { status: rec.status, body: { ...(rec.body || {}) } };
}

/**
 * Запомнить результат requestId в профиле (вызывать ДО saveDataToDisk,
 * чтобы запись попала в то же сохранение, что и выдача).
 */
function recordProcessedResult(user, requestId, result) {
  if (!user || !requestId || !result) return;
  // Кэшируем только успешные ответы: ошибки валидации не мутируют состояние,
  // их повторное исполнение безопасно (и дешевле, чем хранить).
  if (result.status < 200 || result.status >= 300) return;
  const { user: _omit, ...rest } = result.body || {};
  let stored;
  try {
    stored = JSON.parse(JSON.stringify(rest));
  } catch {
    return;
  }
  if (JSON.stringify(stored).length > REPLAY_BODY_MAX_CHARS) return;
  if (!user.processedRequests || typeof user.processedRequests !== 'object') user.processedRequests = {};
  user.processedRequests[requestId] = { status: result.status, body: stored, at: Date.now() };
  // Чистка ПОСЛЕ вставки: новая запись самая свежая, вытесняются только старые.
  pruneProcessedRequests(user);
}

/**
 * Обёртка над withConflictRetry: replay-кэш + CAS-retry в одном вызове.
 *
 * op(user, markResult) — как op у withConflictRetry (валидация + мутация +
 * await saveDataToDisk + { status, body }), с одним добавлением: перед
 * сохранением успешный результат передаётся в markResult(result).
 *
 * При STORAGE_CONFLICT сохранение НЕ прошло — кэш-запись теряется вместе с
 * протухшим состоянием, op исполняется заново на свежем пользователе:
 * кэш никогда не ссылается на несохранённую выдачу.
 */
function createRequestReplay({ withConflictRetry, publicState }) {
  return function withIdempotentResult(userId, requestId, op) {
    return withConflictRetry(userId, async (user) => {
      const cached = user ? readProcessedResult(user, requestId) : null;
      if (cached) {
        return {
          status: cached.status,
          body: { ...cached.body, user: publicState(user) },
        };
      }
      return op(user, (result) => recordProcessedResult(user, requestId, result));
    });
  };
}

module.exports = {
  createRequestReplay,
  readProcessedResult,
  recordProcessedResult,
  REPLAY_MAX_ENTRIES,
  REPLAY_TTL_MS,
};
