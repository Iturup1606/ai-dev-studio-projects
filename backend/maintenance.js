/**
 * Режим обслуживания: во время выката обновления игроков не пускаем в игру,
 * показываем экран «Идёт обновление».
 *
 * Состояние лежит в KV (на Vercel инстансы не делят память), в процессе
 * кэшируется на несколько секунд — иначе каждый запрос дёргал бы Redis.
 * Админ-маршруты не блокируются никогда, иначе режим было бы нечем выключить.
 */
const storage = require('./storage');

const CACHE_MS = 5000;
const DEFAULT_MESSAGE = 'Идёт обновление игры. Скоро вернёмся — прогресс сохранён.';

let cache = null;
let cacheAt = 0;

function normalize(raw) {
  if (!raw || !raw.active) return { active: false, message: '', since: null, etaMinutes: null };
  return {
    active: true,
    message: String(raw.message || DEFAULT_MESSAGE).slice(0, 300),
    since: raw.since || null,
    etaMinutes: Number.isFinite(raw.etaMinutes) ? raw.etaMinutes : null,
  };
}

/** Кэшированное чтение — для middleware на каждом запросе. */
async function getMaintenance({ fresh = false } = {}) {
  const now = Date.now();
  if (!fresh && cache && now - cacheAt < CACHE_MS) return cache;
  const raw = await storage.loadMaintenanceBlob().catch(() => null);
  cache = normalize(raw);
  cacheAt = now;
  return cache;
}

async function setMaintenance({ active, message, etaMinutes }, prev) {
  const next = active
    ? {
      active: true,
      message: String(message || DEFAULT_MESSAGE).slice(0, 300),
      since: prev?.active ? prev.since : Date.now(),
      etaMinutes: Number.isFinite(Number(etaMinutes)) ? Math.max(0, Math.round(Number(etaMinutes))) : null,
    }
    : { active: false, message: '', since: null, etaMinutes: null };
  await storage.saveMaintenanceBlob(next);
  cache = normalize(next);
  cacheAt = Date.now();
  return cache;
}

// Маршруты, которые обязаны работать и во время обслуживания: админка (чтобы
// выключить режим), health (мониторинг) и сам статус (чтобы клиент узнал причину).
const ALWAYS_ALLOWED = [
  '/api/admin/',
  '/api/debug/',
  '/api/dev/',
];
const ALWAYS_ALLOWED_EXACT = new Set([
  '/api/maintenance',
  '/api/health',
  '/health',
  // Telegram Bot API webhook — не игрок, показывать ему «идёт обновление»
  // нечего. Хуже: 503 на message.successful_payment нарушает контракт роута
  // «всегда 200» (telegram-webhook.js) — Telegram будет бесконечно ретраить
  // апдейт об уже полученных деньгах, пока maintenance не выключат.
  '/api/telegram/webhook',
]);

function isAllowedDuringMaintenance(path) {
  if (!path.startsWith('/api/')) return true;
  if (ALWAYS_ALLOWED_EXACT.has(path)) return true;
  return ALWAYS_ALLOWED.some((prefix) => path.startsWith(prefix));
}

function maintenanceMiddleware(req, res, next) {
  const path = req.path || req.url?.split('?')[0] || '';
  if (isAllowedDuringMaintenance(path)) return next();
  getMaintenance()
    .then((state) => {
      if (!state.active) return next();
      return res.status(503).json({
        error: state.message,
        code: 'MAINTENANCE',
        maintenance: state,
      });
    })
    .catch(() => next()); // сбой чтения флага не должен ронять игру
}

function registerMaintenanceRoutes(app, { adminAuth }) {
  app.get('/api/maintenance', async (_req, res) => {
    const state = await getMaintenance();
    res.json(state);
  });

  app.get('/api/admin/maintenance', adminAuth, async (_req, res) => {
    res.json(await getMaintenance({ fresh: true }));
  });

  app.post('/api/admin/maintenance', adminAuth, async (req, res) => {
    const prev = await getMaintenance({ fresh: true });
    const state = await setMaintenance({
      active: !!req.body?.active,
      message: req.body?.message,
      etaMinutes: req.body?.etaMinutes,
    }, prev);
    console.log(`🛠  Режим обслуживания: ${state.active ? 'ВКЛЮЧЁН' : 'выключен'}`);
    res.json(state);
  });
}

module.exports = {
  DEFAULT_MESSAGE,
  getMaintenance,
  setMaintenance,
  isAllowedDuringMaintenance,
  maintenanceMiddleware,
  registerMaintenanceRoutes,
};
