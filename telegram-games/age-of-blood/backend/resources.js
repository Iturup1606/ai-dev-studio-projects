/** Canonical resource keys and validation helpers (server + tests). */

const VALID_RESOURCES = ['gold', 'wood', 'stone', 'crystals', 'iron', 'summonCards'];

const RESOURCE_LABELS = {
  gold: 'золота',
  wood: 'дерева',
  stone: 'камня',
  crystals: 'алмазов',
  iron: 'железа',
  summonCards: 'карт призыва',
};

/** Legacy / typo aliases → canonical key (cost payloads, API params). */
const RESOURCE_ALIASES = {
  crystal: 'crystals',
  ore: 'iron',
  diamond: 'crystals',
  diamonds: 'crystals',
};

function normalizeResourceKey(key) {
  if (!key || typeof key !== 'string') return null;
  const k = key.trim().toLowerCase();
  const mapped = RESOURCE_ALIASES[k] || k;
  return VALID_RESOURCES.includes(mapped) ? mapped : null;
}

function normalizeUserResources(user) {
  if (!user.resources) user.resources = {};
  for (const k of VALID_RESOURCES) {
    const v = user.resources[k];
    if (v === undefined || v === null || Number.isNaN(v)) user.resources[k] = 0;
  }
}

function getResourceAmount(user, resKey) {
  const k = normalizeResourceKey(resKey);
  if (!k) return null;
  normalizeUserResources(user);
  return user.resources[k] || 0;
}

function findMissingResource(user, cost) {
  for (const [rawKey, need] of Object.entries(cost || {})) {
    const k = normalizeResourceKey(rawKey);
    if (!k) return { invalid: true, key: rawKey };
    const have = getResourceAmount(user, k);
    if (have < need) return { key: k, need, have };
  }
  return null;
}

function notEnoughRes(resKey, need, have) {
  const k = normalizeResourceKey(resKey) || resKey;
  const label = RESOURCE_LABELS[k] || k;
  if (need != null && have != null) {
    return `Недостаточно ${label} (нужно ${need}, есть ${Math.floor(have)})`;
  }
  return `Недостаточно ${label}`;
}

function insufficientCostError(user, cost) {
  const miss = findMissingResource(user, cost);
  if (!miss) return 'Недостаточно ресурсов';
  if (miss.invalid) return `Нет такого ресурса: «${miss.key}»`;
  return notEnoughRes(miss.key, miss.need, miss.have);
}

function unknownResourceTypeError(got) {
  const gotStr = got ? `«${got}»` : '(не указан)';
  return `Неизвестный тип ресурса ${gotStr}. Доступны: золото, дерево, камень, железо`;
}

function canPayCost(user, cost) {
  return !findMissingResource(user, cost);
}

function payCost(user, cost) {
  normalizeUserResources(user);
  Object.entries(cost).forEach(([rawKey, v]) => {
    const k = normalizeResourceKey(rawKey);
    if (!k) return;
    user.resources[k] = (user.resources[k] || 0) - v;
  });
}

function normalizeCostObject(cost) {
  const out = {};
  Object.entries(cost || {}).forEach(([rawKey, v]) => {
    const k = normalizeResourceKey(rawKey);
    if (k) out[k] = (out[k] || 0) + v;
  });
  return out;
}

module.exports = {
  VALID_RESOURCES,
  RESOURCE_LABELS,
  RESOURCE_ALIASES,
  normalizeResourceKey,
  normalizeUserResources,
  getResourceAmount,
  findMissingResource,
  notEnoughRes,
  insufficientCostError,
  unknownResourceTypeError,
  canPayCost,
  payCost,
  normalizeCostObject,
};
