/**
 * Lightweight request validation (no zod dependency — keeps backend lean).
 * Returns { ok: true, value } or { ok: false, error }.
 */

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

function requireFields(body, fields) {
  for (const f of fields) {
    if (body[f] === undefined || body[f] === null || body[f] === '') {
      return { ok: false, error: `${f} required` };
    }
  }
  return { ok: true };
}

function parseUserId(body) {
  if (!isNonEmptyString(body?.userId)) return { ok: false, error: 'userId required' };
  return { ok: true, value: String(body.userId) };
}

function parseHeroUids(body) {
  if (!Array.isArray(body?.heroUids) || body.heroUids.length === 0) {
    return { ok: false, error: 'no heroes selected' };
  }
  return { ok: true, value: body.heroUids.map(String) };
}

function parsePositiveInt(v, { min = 0, max = 1e9 } = {}) {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n) || n < min || n > max) return { ok: false, error: 'invalid number' };
  return { ok: true, value: n };
}

function parseTerritorySlotKey(slotKey, resType, maxSlots) {
  if (!isNonEmptyString(slotKey)) return { ok: false, error: 'slotKey required' };
  const m = slotKey.match(/^([a-z]+)_(\d+)$/);
  if (!m) return { ok: false, error: 'invalid slotKey format' };
  if (m[1] !== resType) return { ok: false, error: 'slotKey resType mismatch' };
  const idx = parseInt(m[2], 10);
  if (idx < 0 || idx >= maxSlots) return { ok: false, error: 'slot index out of range' };
  return { ok: true, value: { resType: m[1], index: idx } };
}

function parseRecipeId(body) {
  if (!isNonEmptyString(body?.recipeId)) return { ok: false, error: 'recipeId required' };
  return { ok: true, value: String(body.recipeId) };
}

function parseBossTier(body) {
  const tier = body?.tier ?? body?.bossType;
  if (!tier) return { ok: true, value: 'normal' };
  if (!['normal', 'enhanced', 'world'].includes(tier)) {
    return { ok: false, error: 'tier must be normal, enhanced, or world' };
  }
  return { ok: true, value: tier };
}

module.exports = {
  requireFields,
  parseUserId,
  parseHeroUids,
  parsePositiveInt,
  parseTerritorySlotKey,
  parseRecipeId,
  parseBossTier,
  isNonEmptyString,
};
