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
// был no-op — и выдача доставалась бесплатно.
//
// Защита от дупа через ВЫТЕСНЕНИЕ кэша (атакующий шлёт N дешёвых запросов,
// чтобы смыть запись дорогого requestId, и повторяет его) — НЕ здесь, а в
// роутах: проверка charge.idempotentReplay после chargeResources (эталон —
// /api/battle/buy-energy в routes/battle.js). Кэш отвечает только за точное
// воспроизведение ответа при честном ретрае (секунды/минуты), поэтому лимит
// поднят 100 → 300 с запасом на реальные ретраи, а раздутие профиля (кэш
// живёт в KV-blob игрока, §17 AGENTS.md) держит бюджет REPLAY_MAX_TOTAL_CHARS:
// без него 300 тел по 24 КБ добавляли бы до ~7 МБ к профилю.
const REPLAY_MAX_ENTRIES = 300;
const REPLAY_TTL_MS = 90 * 24 * 60 * 60 * 1000;
// Суммарный бюджет тел кэша в профиле: при превышении вытесняются старейшие,
// даже если лимит по числу записей не достигнут.
const REPLAY_MAX_TOTAL_CHARS = 256 * 1024;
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
  if (keys.length > REPLAY_MAX_ENTRIES) {
    keys.sort((a, b) => (store[a].at || 0) - (store[b].at || 0));
    for (const k of keys.slice(0, keys.length - REPLAY_MAX_ENTRIES)) delete store[k];
  }
  // Бюджет суммарного размера тел (кэш — часть профиля в KV): вытесняем
  // старейшие, пока не влезем. Считаем по JSON тел — тот же вид, в котором
  // записи уедут в blob.
  let total = 0;
  const sized = [];
  for (const [k, v] of Object.entries(store)) {
    let size = REPLAY_BODY_MAX_CHARS;
    try { size = JSON.stringify(v.body || {}).length; } catch { /* оставляем потолок */ }
    sized.push([k, v.at || 0, size]);
    total += size;
  }
  if (total <= REPLAY_MAX_TOTAL_CHARS) return;
  sized.sort((a, b) => a[1] - b[1]);
  for (const [k, , size] of sized) {
    if (total <= REPLAY_MAX_TOTAL_CHARS) break;
    delete store[k];
    total -= size;
  }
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
  REPLAY_MAX_TOTAL_CHARS,
};
