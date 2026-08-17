/**
 * All resource mutations go through this ledger — audit trail per user.
 */

const crypto = require('crypto');
const { normalizeUserResources, spendResource, grantPurchasedCrystals } = require('../resources');
const { appendResourceLogEntry } = require('./security-profile');
const { recordEconomyDelta } = require('../economy-telemetry');
const { makeRequestId, wasClaimed, recordClaim } = require('./idempotency');

const TRACKED_KEYS = ['gold', 'wood', 'stone', 'iron', 'crystals', 'summonCards'];

/**
 * Ключи, которые леджер начисляет сам: TRACKED_KEYS плюс пыль (у неё своё поле
 * в профиле, но обрабатывается здесь же).
 *
 * Всё, что сюда не входит, живёт в других хранилищах и начисляется другими
 * функциями: материалы — addMaterial, рубины — addBloodRubies, герои и вещи —
 * своими путями. Раньше такой ключ проходил через цикл ниже БЕЗ СЛЕДА: ошибки
 * нет, в логе выдача есть, у игрока пусто. Так пропадал «Багровый жребий» из
 * крафта камней (1.9.x) и рубины из письма при «Забрать всё» (2.0.21) — оба раза
 * баг находили по жалобам игроков, спустя недели.
 *
 * Поэтому неизвестный ключ теперь ГРОМКИЙ: в разработке и тестах он роняет
 * вызов сразу, на бою — пишет ошибку в лог и продолжает начисление остальных
 * ключей. Ронять живой сервер нельзя: игрок потеряет и то, что начислилось бы
 * законно, а нам нужен сигнал, а не отказ в выдаче.
 */
const LEDGER_KEYS = new Set([...TRACKED_KEYS, 'heroDust']);
const STRICT_UNKNOWN_KEYS = process.env.NODE_ENV === 'test' || !!process.env.AOB_STRICT_LEDGER;

function reportUnknownLedgerKey(key, amount, ctx) {
  const where = ctx?.actionType || 'unknown_action';
  const message = `Ресурсный леджер не умеет начислять «${key}» (${amount}, ${where}). `
    + 'Материалы начисляются через addMaterial, рубины — через addBloodRubies.';
  if (STRICT_UNKNOWN_KEYS) throw new Error(message);
  console.error('[resource-ledger]', message);
}

function snapshotResources(user) {
  normalizeUserResources(user);
  const snap = {};
  for (const k of TRACKED_KEYS) {
    snap[k] = user.resources[k] || 0;
  }
  snap.heroDust = user.heroDust || 0;
  return snap;
}

/**
 * Apply resource delta with audit log.
 * @param {object} user
 * @param {Record<string, number>} deltas — positive = grant, negative = spend
 * @param {{ actionType: string, requestId?: string, transactionId?: string, meta?: object }} ctx
 * @param {object} [gameSecurity] — optional global log
 */
function applyResourceChange(user, deltas, ctx, gameSecurity = null) {
  normalizeUserResources(user);
  const before = snapshotResources(user);
  const requestId = ctx.requestId || makeRequestId();
  const transactionId = ctx.transactionId || `tx_${requestId}`;

  // ctx.logOnly — «записать в журнал, но ничего не начислять». Нужен там, где
  // выдача уже прошла своим путём (addMaterial у камней кузницы), а журнал
  // экономики всё равно должен видеть источник: анти-чит по нему отслеживает,
  // откуда у игрока взялся предмет. Флаг обязателен именно явный — молчаливый
  // проход неизвестного ключа неотличим от потерянной выдачи.
  for (const [key, amount] of Object.entries(deltas)) {
    if (!amount || amount === 0) continue;
    if (ctx.logOnly) continue;
    if (!LEDGER_KEYS.has(key)) {
      reportUnknownLedgerKey(key, amount, ctx);
      continue;
    }
    if (key === 'heroDust') {
      user.heroDust = Math.max(0, (user.heroDust || 0) + amount);
    } else if (TRACKED_KEYS.includes(key)) {
      if (key === 'crystals' && amount > 0 && ctx.meta?.paidCrystals) {
        grantPurchasedCrystals(user, amount);
      } else if (amount < 0) {
        // spendResource() runs the raw key through normalizeResourceKey(), which
        // lowercases it. Canonical keys like 'summonCards' become 'summoncards',
        // fail the VALID_RESOURCES check, and the spend silently no-ops — so the
        // charge is logged but the balance never drops (cards "reappear"). Only
        // 'crystals' needs spendResource (purchasedCrystalsBalance bookkeeping);
        // every other tracked key is a plain decrement we can apply directly.
        if (key === 'crystals') {
          spendResource(user, key, Math.abs(amount));
        } else {
          user.resources[key] = Math.max(0, (user.resources[key] || 0) + amount);
        }
      } else {
        user.resources[key] = Math.max(0, (user.resources[key] || 0) + amount);
      }
    }
  }

  const after = snapshotResources(user);
  const entry = {
    userId: user.id,
    actionType: ctx.actionType,
    deltas,
    before,
    after,
    createdAt: Date.now(),
    requestId,
    transactionId,
    meta: ctx.meta || null,
  };

  appendResourceLogEntry(user, entry);
  recordEconomyDelta(user, deltas, ctx.actionType);

  if (gameSecurity) {
    const { logGlobalResource } = require('./suspicious-log');
    logGlobalResource(gameSecurity, entry);
  }

  return { before, after, requestId, transactionId };
}

/**
 * Charge resources — returns false if insufficient.
 */
function chargeResources(user, cost, ctx, gameSecurity = null) {
  normalizeUserResources(user);
  const requestId = ctx.requestId || makeRequestId();
  // Idempotency: the same requestId must never charge twice. A replayed request
  // (double click, network retry, serverless cold-start duplicate) gets a safe
  // no-op response instead of silently double-spending the player's resources.
  // Ключ скоуплен по actionType: клиент присылает x-request-id сам, и без
  // скоупа requestId с дешёвого роута делал списание no-op на ЛЮБОМ другом —
  // бесплатная выдача. Ретрай того же действия (тот же actionType) по-прежнему
  // дедупится.
  const chargeScope = `resource_charge:${ctx.actionType || 'unknown'}`;
  if (wasClaimed(user, chargeScope, requestId)) {
    return { ok: true, idempotentReplay: true, requestId };
  }
  for (const [key, amount] of Object.entries(cost)) {
    if (!amount) continue;
    const have = key === 'heroDust' ? (user.heroDust || 0) : (user.resources[key] || 0);
    if (have < amount) {
      return { ok: false, error: `Недостаточно ${key}`, need: amount, have };
    }
  }
  const neg = {};
  for (const [key, amount] of Object.entries(cost)) {
    if (amount) neg[key] = -amount;
  }
  applyResourceChange(user, neg, { ...ctx, requestId }, gameSecurity);
  recordClaim(user, chargeScope, requestId, { requestId });
  return { ok: true, requestId };
}

module.exports = {
  TRACKED_KEYS,
  snapshotResources,
  applyResourceChange,
  chargeResources,
};
