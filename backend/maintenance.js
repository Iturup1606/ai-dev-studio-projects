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
const ALLOW_LIMIT = 10;

let cache = null;
let cacheAt = 0;

/** Список допущенных ID: строки, без пустых и дублей, не длиннее ALLOW_LIMIT. */
function normalizeAllowList(raw) {
  const list = Array.isArray(raw) ? raw : String(raw || '').split(/[\s,;]+/);
  const out = [];
  for (const item of list) {
    const id = String(item || '').trim();
    if (!id || out.includes(id)) continue;
    out.push(id);
    if (out.length >= ALLOW_LIMIT) break;
  }
  return out;
}

function normalize(raw) {
  if (!raw || !raw.active) {
    return { active: false, message: '', since: null, etaMinutes: null, allowUserIds: [] };
  }
  return {
    active: true,
    message: String(raw.message || DEFAULT_MESSAGE).slice(0, 300),
    since: raw.since || null,
    etaMinutes: Number.isFinite(raw.etaMinutes) ? raw.etaMinutes : null,
    // Кому играть можно, пока закрыто для всех: тестовые аккаунты владельца.
    allowUserIds: normalizeAllowList(raw.allowUserIds),
  };
}

/** Публичный вид статуса: список допущенных ID наружу не отдаём. */
function publicMaintenance(state) {
  const { allowUserIds, ...rest } = state || {};
  return rest;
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

async function setMaintenance({ active, message, etaMinutes, allowUserIds }, prev) {
  /**
   * В этом же блобе живут ЧУЖИЕ отметки: contestLastMonth (какой цикл конкурса
   * уже роздан) и betaStartAt. Раньше сохранялся объект «с нуля», и каждое
   * включение-выключение обслуживания стирало их — а значит, следующий холодный
   * старт раздавал призы конкурса ЗАНОВО. Поэтому пишем поверх прочитанного.
   */
  // Читаем СЫРОЙ блоб, а не prev: prev уже прошёл normalize(), который знает
  // только про свои поля и чужие отметки отбрасывает.
  const raw = await storage.loadMaintenanceBlob().catch(() => null);
  const carry = { ...(raw || {}) };
  delete carry.active; delete carry.message; delete carry.since;
  delete carry.etaMinutes; delete carry.allowUserIds; delete carry._savedAt;
  const next = active
    ? {
      ...carry,
      active: true,
      message: String(message || DEFAULT_MESSAGE).slice(0, 300),
      since: prev?.active ? prev.since : Date.now(),
      etaMinutes: Number.isFinite(Number(etaMinutes)) ? Math.max(0, Math.round(Number(etaMinutes))) : null,
      // Не передали список — сохраняем прежний, чтобы правка текста не выбила
      // тестовый аккаунт из игры.
      allowUserIds: normalizeAllowList(allowUserIds === undefined ? prev?.allowUserIds : allowUserIds),
    }
    : { ...carry, active: false, message: '', since: null, etaMinutes: null, allowUserIds: [] };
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
  // Общие справочники — не игровой прогресс, а описание контента. Их блокировка
  // ничего не бережёт, зато ломает интерфейс всем, кто смотрит игру во время
  // обновления (в том числе админский просмотр аккаунта): плитки остаются без
  // картинок и подписей.
  '/api/game-config',
  '/api/config',
  '/api/catalog',
  '/api/craft-config',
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

/**
 * ID игрока из запроса — до authMiddleware, поэтому берём его из пути
 * (`/api/user/<id>/...`), тела и query. Подделать ID мало: дальше по цепочке
 * стоит настоящая проверка подписи, и чужой аккаунт всё равно не откроется.
 * Здесь это только пропуск через шлагбаум обслуживания.
 */
function requestUserIds(req, path) {
  const ids = [];
  const fromPath = /\/api\/(?:user|users|pvp|guild)\/([^/?]+)/.exec(path || '');
  if (fromPath) ids.push(decodeURIComponent(fromPath[1]));
  const body = req?.body;
  if (body && typeof body === 'object') {
    for (const key of ['userId', 'uid', 'id', 'attackerId']) {
      if (body[key]) ids.push(String(body[key]));
    }
  }
  const q = req?.query;
  if (q && typeof q === 'object') {
    for (const key of ['userId', 'uid']) {
      if (q[key]) ids.push(String(q[key]));
    }
  }
  return ids;
}

/** Пускать ли этот запрос при включённом обслуживании (тестовый аккаунт). */
function isUserAllowedDuringMaintenance(state, req, path) {
  const allow = state?.allowUserIds || [];
  if (!allow.length) return false;
  return requestUserIds(req, path).some((id) => allow.includes(String(id).trim()));
}

function maintenanceMiddleware(req, res, next) {
  const path = req.path || req.url?.split('?')[0] || '';
  if (isAllowedDuringMaintenance(path)) return next();
  getMaintenance()
    .then((state) => {
      if (!state.active) return next();
      if (isUserAllowedDuringMaintenance(state, req, path)) return next();
      return res.status(503).json({
        error: state.message,
        code: 'MAINTENANCE',
        maintenance: publicMaintenance(state),
      });
    })
    .catch(() => next());
  // Осознанный FAIL-OPEN: при сбое чтения флага (KV недоступен, таймаут)
  // игроков ПУСКАЕМ, а не закрываем. Альтернатива (fail-closed) превращала бы
  // любую деградацию Redis в полный даунтайм игры — maintenance-режим
  // существует, чтобы защитить прогресс во время выката, а не чтобы стать
  // второй точкой отказа. Цена решения: если KV лёг ПОСЛЕ включения режима,
  // инстансы без закэшированного флага пустят игроков во время обкатки —
  // принимаемо, т.к. деплой без KV и так не считается готовым (health → 503).
}

function registerMaintenanceRoutes(app, { adminAuth }) {
  app.get('/api/maintenance', async (_req, res) => {
    const state = await getMaintenance();
    res.json(publicMaintenance(state));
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
      allowUserIds: req.body?.allowUserIds,
    }, prev);
    const allowNote = state.allowUserIds?.length ? ` (допущены: ${state.allowUserIds.join(', ')})` : '';
    console.log(`🛠  Режим обслуживания: ${state.active ? 'ВКЛЮЧЁН' : 'выключен'}${allowNote}`);
    res.json(state);
  });
}

module.exports = {
  DEFAULT_MESSAGE,
  getMaintenance,
  setMaintenance,
  isAllowedDuringMaintenance,
  isUserAllowedDuringMaintenance,
  publicMaintenance,
  maintenanceMiddleware,
  registerMaintenanceRoutes,
};
