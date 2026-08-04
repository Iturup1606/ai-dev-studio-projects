/**
 * Отчёты о крахах вкладок на клиенте.
 *
 * Повод: игрок сообщил, что Alliance на телефоне показывает «Раздел временно
 * недоступен». На десктопе работает, в коде альянса за 15 версий ни одной
 * правки, воспроизвести не удалось. Единственным следом был скриншот:
 * TabErrorBoundary писал только в console.error, до которой у игрока не
 * добраться. Час диагностики вслепую — и версия так и осталась версией.
 *
 * Теперь краш вкладки уезжает на сервер: что за вкладка, что за ошибка, какая
 * сборка, в каком состоянии service worker, какой браузер. Этого хватает, чтобы
 * отличить «сломали код» от «у игрока старый чанк в кэше PWA» — двух причин с
 * одинаковым экраном и совершенно разным лечением.
 *
 * Хранение — кольцевой буфер в отдельном KV-ключе с TTL, НЕ в карточке игрока:
 * отчёты приходят числом и часто, профиль от них раздувается (§17, правило
 * «часто и числом → отдельный ключ»).
 */

const CLIENT_ERRORS_KEY = 'aob:client-errors';
const CLIENT_ERRORS_MAX = 50;
const CLIENT_ERRORS_TTL_SEC = 14 * 24 * 60 * 60; // две недели: дольше отчёт бесполезен

/** Обрезаем всё, что приходит с клиента: длина ограничена, объекты не пускаем. */
function str(value, max) {
  if (value == null) return null;
  const s = typeof value === 'string' ? value : String(value);
  return s.slice(0, max);
}

function normalizeReport(body, { userId = null } = {}) {
  const b = body && typeof body === 'object' ? body : {};
  return {
    at: Date.now(),
    userId,
    tab: str(b.tab, 40),
    message: str(b.message, 300),
    // Стек компонентов длинный, но именно он показывает, где рвётся: обрезаем
    // щедро, а не до бесполезного огрызка.
    componentStack: str(b.componentStack, 1500),
    appVersion: str(b.appVersion, 20),
    swState: str(b.swState, 40),
    userAgent: str(b.userAgent, 200),
    url: str(b.url, 200),
  };
}

function createClientErrorLog({ storage = null } = {}) {
  const memory = [];

  async function push(entry) {
    memory.unshift(entry);
    if (memory.length > CLIENT_ERRORS_MAX) memory.length = CLIENT_ERRORS_MAX;
    if (!storage || !storage.useKv || typeof storage.getRedis !== 'function') return;
    try {
      const redis = storage.getRedis();
      if (!redis) return;
      await redis.lpush(CLIENT_ERRORS_KEY, JSON.stringify(entry));
      await redis.ltrim(CLIENT_ERRORS_KEY, 0, CLIENT_ERRORS_MAX - 1);
      await redis.expire(CLIENT_ERRORS_KEY, CLIENT_ERRORS_TTL_SEC);
    } catch (e) {
      // Отчёт об ошибке не имеет права ронять запрос игрока.
      console.warn('⚠️  client error log push:', e.message);
    }
  }

  async function list(limit = CLIENT_ERRORS_MAX) {
    const n = Math.min(CLIENT_ERRORS_MAX, Math.max(1, Number(limit) || CLIENT_ERRORS_MAX));
    if (!storage || !storage.useKv || typeof storage.getRedis !== 'function') {
      return { entries: memory.slice(0, n), source: 'memory' };
    }
    try {
      const redis = storage.getRedis();
      if (!redis) return { entries: memory.slice(0, n), source: 'memory' };
      const raw = await redis.lrange(CLIENT_ERRORS_KEY, 0, n - 1);
      const entries = (raw || []).map((r) => {
        try { return typeof r === 'string' ? JSON.parse(r) : r; } catch { return null; }
      }).filter(Boolean);
      return { entries, source: 'kv' };
    } catch (e) {
      console.warn('⚠️  client error log read:', e.message);
      return { entries: memory.slice(0, n), source: 'memory-fallback', error: e.message };
    }
  }

  return { push, list };
}

module.exports = {
  createClientErrorLog,
  normalizeReport,
  CLIENT_ERRORS_KEY,
  CLIENT_ERRORS_MAX,
  CLIENT_ERRORS_TTL_SEC,
};
