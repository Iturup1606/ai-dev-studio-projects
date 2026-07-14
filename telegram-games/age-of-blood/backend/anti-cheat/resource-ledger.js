/**
 * All resource mutations go through this ledger — audit trail per user.
 */

const crypto = require('crypto');
const { normalizeUserResources, spendResource, grantPurchasedCrystals } = require('../resources');
const { appendResourceLogEntry } = require('./security-profile');
const { recordEconomyDelta } = require('../economy-telemetry');
const { makeRequestId } = require('./idempotency');

const TRACKED_KEYS = ['gold', 'wood', 'stone', 'iron', 'crystals', 'summonCards'];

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

  for (const [key, amount] of Object.entries(deltas)) {
    if (!amount || amount === 0) continue;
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
  applyResourceChange(user, neg, ctx, gameSecurity);
  return { ok: true };
}

module.exports = {
  TRACKED_KEYS,
  snapshotResources,
  applyResourceChange,
  chargeResources,
};
