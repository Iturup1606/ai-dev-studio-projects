/**
 * Global suspicious activity log for admin review.
 *
 * ВАЖНО про стоимость KV. Этот объект (`gameSecurity`) целиком уезжает в Upstash
 * одной командой SET на КАЖДОМ мутирующем запросе (storage.saveGameData →
 * saveSecurityBlob). Поэтому всё, что здесь копится, оплачивается трафиком на
 * каждое действие любого игрока, а при росте упирается в лимит Upstash 10 МБ —
 * и тогда падает уже запись, то есть сохранение прогресса.
 *
 * До 1.9.1 здесь жил `globalResourceLog` на 10 000 записей (~5 МБ, замер:
 * 513 Б на запись — в ней три снимка баланса) плюс 5 000 событий (~2,4 МБ):
 * блоб сидел на 7,5 МБ = 75% лимита. Теперь журнал ресурсов пишется в Redis
 * LIST (RPUSH + LTRIM, как мировой чат) — 601 Б на запись вместо перезаливки
 * 5 МБ, — а в блобе остаются только редкие события анти-чита с капом 1000.
 */

// Кап событий в блобе. 5000 → 1000: блоб пишется целиком, а читатель
// (/api/admin/security/events) и так отдаёт максимум 500 за раз.
const MAX_EVENTS = 1000;

// Сколько записей журнала ресурсов держим в KV-списке (aob:security:resource-log).
// Хранится в Redis, по сети целиком не ходит — читается LRANGE'ом с limit.
const RESOURCE_LOG_MAX = 2000;

// Буфер записей текущего запроса: сбрасывается в LIST одним RPUSH при
// сохранении. Кап — предохранитель от разрастания памяти, если сохранение
// почему-то не случилось (обычно в буфере 1-3 записи).
const PENDING_MAX = 500;

// Схема блоба. Смотри AGENTS.md §17: чужая версия = поля нет. Блоб v1 содержит
// globalResourceLog на 10 000 записей — при чтении он ОТБРАСЫВАЕТСЯ, иначе мы
// затянули бы его обратно в память и записали назад, обнулив всю экономию.
const SECURITY_BLOB_VERSION = 2;

function ensureGameSecurity(gameSecurity) {
  if (!gameSecurity.suspiciousEvents) gameSecurity.suspiciousEvents = [];
  if (!gameSecurity.pendingResourceLog) gameSecurity.pendingResourceLog = [];
  return gameSecurity;
}

function logSuspiciousEvent(gameSecurity, event) {
  ensureGameSecurity(gameSecurity);
  const entry = {
    id: `sus_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    userId: event.userId || null,
    wallet: event.wallet || null,
    action: event.action || 'unknown',
    reason: event.reason || '',
    severity: event.severity || 'low',
    ip: event.ip || null,
    userAgent: event.userAgent || null,
    meta: event.meta || null,
    createdAt: Date.now(),
  };
  gameSecurity.suspiciousEvents.unshift(entry);
  if (gameSecurity.suspiciousEvents.length > MAX_EVENTS) {
    gameSecurity.suspiciousEvents.length = MAX_EVENTS;
  }
  return entry;
}

/**
 * Запись в глобальный журнал ресурсов. НЕ растит блоб: кладёт запись в буфер
 * запроса, откуда storage сливает её в KV-список одним RPUSH.
 */
function logGlobalResource(gameSecurity, entry) {
  ensureGameSecurity(gameSecurity);
  gameSecurity.pendingResourceLog.push(entry);
  if (gameSecurity.pendingResourceLog.length > PENDING_MAX) {
    gameSecurity.pendingResourceLog.splice(0, gameSecurity.pendingResourceLog.length - PENDING_MAX);
  }
}

/** Забрать накопленные записи (буфер очищается — повторной записи не будет). */
function takePendingResourceLog(gameSecurity) {
  if (!gameSecurity || !Array.isArray(gameSecurity.pendingResourceLog)) return [];
  return gameSecurity.pendingResourceLog.splice(0, gameSecurity.pendingResourceLog.length);
}

/**
 * Привести состояние безопасности к текущей схеме: выбросить легаси-журнал,
 * подрезать под капы, проставить версию. Применяется и при чтении блоба из KV,
 * и при загрузке монолита в файловом режиме — чтобы старьё не всплыло с другой
 * стороны.
 */
function sanitizeSecurityState(raw) {
  const state = { ...(raw || {}) };
  const legacyCount = Array.isArray(state.globalResourceLog) ? state.globalResourceLog.length : 0;
  delete state.globalResourceLog; // схема v1 — в память не тянем и назад не пишем
  state.suspiciousEvents = Array.isArray(state.suspiciousEvents)
    ? state.suspiciousEvents.slice(0, MAX_EVENTS)
    : [];
  // Буфер — состояние процесса, из хранилища его не поднимаем.
  state.pendingResourceLog = [];
  state.securityBlobVersion = SECURITY_BLOB_VERSION;
  return { state, legacyCount };
}

function extractRequestMeta(req) {
  return {
    ip: req.headers['x-forwarded-for']?.split(',')[0]?.trim()
      || req.headers['x-real-ip']
      || req.socket?.remoteAddress
      || null,
    userAgent: req.headers['user-agent'] || null,
  };
}

module.exports = {
  ensureGameSecurity,
  logSuspiciousEvent,
  logGlobalResource,
  takePendingResourceLog,
  sanitizeSecurityState,
  extractRequestMeta,
  MAX_EVENTS,
  RESOURCE_LOG_MAX,
  SECURITY_BLOB_VERSION,
};
