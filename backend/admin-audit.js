/**
 * Журнал действий администраторов.
 *
 * Зачем: панель умеет выдавать ресурсы, банить, сбрасывать сезон и стирать всех
 * игроков. Без записи «кто/когда/что/кому» разобрать спор или найти
 * злоупотребление невозможно — особенно когда админов несколько.
 *
 * Хранение: KV-список aob:admin:audit (обрезается до AUDIT_MAX последних
 * записей). Без KV (локально) живёт в памяти процесса — там журнал нужен только
 * для разработки. Запись НИКОГДА не роняет операцию: ошибки логируются.
 */
const AUDIT_KEY = 'aob:admin:audit';
const AUDIT_MAX = 1000;

/** Локальный буфер: используется без KV и как кэш последней записи. */
const memoryLog = [];

/** Значения, которые нельзя писать в журнал даже случайно. */
const SECRET_KEYS = /^(key|password|token|secret|authorization|cookie|csrf)$/i;

/** Ужимаем meta: без секретов, без гигантских объектов. */
function safeMeta(meta) {
  if (!meta || typeof meta !== 'object') return {};
  const out = {};
  for (const [k, v] of Object.entries(meta)) {
    if (SECRET_KEYS.test(k)) continue;
    if (v == null) continue;
    if (typeof v === 'object') {
      const json = JSON.stringify(v);
      out[k] = json.length > 500 ? `${json.slice(0, 500)}…` : v;
    } else {
      const s = String(v);
      out[k] = s.length > 200 ? `${s.slice(0, 200)}…` : v;
    }
  }
  return out;
}

function clientIp(req) {
  const fwd = req?.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd) return fwd.split(',')[0].trim();
  return req?.socket?.remoteAddress || null;
}

function createAdminAudit({ storage = null } = {}) {
  const useKv = !!(storage && storage.useKv);

  async function push(entry) {
    memoryLog.unshift(entry);
    if (memoryLog.length > AUDIT_MAX) memoryLog.length = AUDIT_MAX;
    if (!useKv || typeof storage.getRedis !== 'function') return;
    try {
      const redis = storage.getRedis();
      if (!redis) return;
      await redis.lpush(AUDIT_KEY, JSON.stringify(entry));
      await redis.ltrim(AUDIT_KEY, 0, AUDIT_MAX - 1);
    } catch (e) {
      console.warn('⚠️  admin audit push:', e.message);
    }
  }

  /**
   * Записать действие. Вызывать ПОСЛЕ успешного выполнения — журнал фиксирует
   * то, что реально произошло, а не попытки.
   * @param {object} req    — за ролью и IP
   * @param {object} action — { action, target, meta }
   */
  function record(req, { action, target = null, meta = {} } = {}) {
    if (!action) return null;
    const entry = {
      at: Date.now(),
      action: String(action).slice(0, 60),
      role: req?.adminRole || 'owner',
      target: target ? String(target).slice(0, 80) : null,
      ip: clientIp(req),
      meta: safeMeta(meta),
    };
    // fire-and-forget: журнал не должен задерживать ответ админу.
    Promise.resolve(push(entry)).catch(() => {});
    return entry;
  }

  /** Последние записи (свежие сверху), с фильтром по действию/цели. */
  async function list({ limit = 100, action = '', target = '' } = {}) {
    const want = Math.max(1, Math.min(AUDIT_MAX, Number(limit) || 100));
    let rows = memoryLog;
    if (useKv && typeof storage.getRedis === 'function') {
      try {
        const redis = storage.getRedis();
        const raw = redis ? await redis.lrange(AUDIT_KEY, 0, AUDIT_MAX - 1) : [];
        rows = (raw || [])
          .map((r) => { try { return typeof r === 'string' ? JSON.parse(r) : r; } catch { return null; } })
          .filter(Boolean);
      } catch (e) {
        console.warn('⚠️  admin audit list:', e.message);
      }
    }
    const a = String(action || '').toLowerCase();
    const t = String(target || '').toLowerCase();
    const filtered = rows.filter((r) => {
      if (a && !String(r.action || '').toLowerCase().includes(a)) return false;
      if (t && !String(r.target || '').toLowerCase().includes(t)) return false;
      return true;
    });
    return { total: filtered.length, entries: filtered.slice(0, want) };
  }

  return { record, list };
}

module.exports = { createAdminAudit, AUDIT_KEY, AUDIT_MAX };
