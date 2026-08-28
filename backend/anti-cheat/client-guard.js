/**
 * Reject client-supplied authoritative values — frontend may only send actions.
 */

const FORBIDDEN_BODY_FIELDS = [
  'gold', 'gems', 'damage', 'rewardAmount', 'heroLevel', 'win', 'tokenReward',
  'inventory', 'inventoryItems', 'battleResult', 'resources', 'reward',
  'crystals', 'wood', 'stone', 'iron', 'heroDust', 'summonCards',
  'pveTier', 'towerFloor', 'wins', 'losses', 'level', 'stars',
  'walletAddress', // wallet bind only via signed verify flow
  'give', 'goldCost', 'crystalsAmount', // shop — только packId, награды считает сервер
];

/** Fields allowed on specific routes even if normally forbidden */
const ROUTE_FIELD_ALLOWLIST = {
  '/api/wallet/verify-signature': ['walletAddress'],
  '/api/solana/wallet/link': ['walletAddress'],
  '/api/wallet/bind': ['walletAddress'], // signed bind — address is verified, not trusted
  '/api/rank/claim': [], // tierId only
  // Treasury donation amounts are player-chosen INPUTS (server verifies the player
  // actually has them), not client-computed rewards — otherwise donation is impossible.
  // crystals тоже легальный вклад (donateTreasury: свой кап TREASURY_CRYSTAL_CAP +
  // проверка баланса) — без него в списке алмазный донат и «внести всё» с алмазами
  // падали с CLIENT_TRUST_VIOLATION (прод, 28.08).
  '/api/alliance/treasury/donate': ['gold', 'wood', 'stone', 'iron', 'crystals'],
};

const ROUTE_FIELD_ALLOWLIST_PATTERNS = [
  { pattern: /^\/api\/real-shop\/orders\/[^/]+\/confirm$/, allow: ['walletAddress'] },
];

function getForbiddenFieldsForRoute(path) {
  const allow = ROUTE_FIELD_ALLOWLIST[path];
  if (allow) {
    return FORBIDDEN_BODY_FIELDS.filter((f) => !allow.includes(f));
  }
  for (const entry of ROUTE_FIELD_ALLOWLIST_PATTERNS) {
    if (entry.pattern.test(path)) {
      return FORBIDDEN_BODY_FIELDS.filter((f) => !entry.allow.includes(f));
    }
  }
  return FORBIDDEN_BODY_FIELDS;
}

function findForbiddenFields(body, forbidden) {
  if (!body || typeof body !== 'object') return [];
  return forbidden.filter((key) => {
    if (!(key in body)) return false;
    const val = body[key];
    if (val === undefined || val === null) return false;
    if (typeof val === 'object' && key === 'reward' && Object.keys(val).length === 0) return false;
    return true;
  });
}

function rejectUntrustedClientFields(req, res, next) {
  if (req.method !== 'POST' && req.method !== 'PUT' && req.method !== 'PATCH') {
    return next();
  }
  const path = req.path || req.url?.split('?')[0] || '';
  if (!path.startsWith('/api/')) return next();
  if (path.startsWith('/api/admin/')) return next();

  const forbidden = getForbiddenFieldsForRoute(path);
  const found = findForbiddenFields(req.body, forbidden);
  if (found.length > 0) {
    return res.status(400).json({
      error: 'Недопустимые поля в запросе — сервер сам рассчитывает результат',
      rejectedFields: found,
      code: 'CLIENT_TRUST_VIOLATION',
    });
  }
  return next();
}

module.exports = {
  FORBIDDEN_BODY_FIELDS,
  rejectUntrustedClientFields,
  findForbiddenFields,
};
