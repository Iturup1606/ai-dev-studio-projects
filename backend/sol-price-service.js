/**
 * Live SOL/USD price for the real shop.
 *
 * Backend-only: the SOL amount for an order MUST be computed here, never trusted
 * from the client. We fetch a spot price right before creating a SOL order and
 * lock it into the order's quote for a short window (see shop-pricing.buildQuote).
 *
 * Sources (public, no API key): CoinGecko primary, Binance fallback. If every
 * source fails we throw — a SOL order must NOT fall back to a stale hardcoded
 * rate (that stale-rate behaviour is exactly the bug this replaces).
 */

const CACHE_TTL_MS = 60_000; // reuse a spot price for up to 60s to limit calls
const FETCH_TIMEOUT_MS = 4_000;
const MIN_PLAUSIBLE = 1; // guard against a broken 0/NaN price
const MAX_PLAUSIBLE = 100_000;

let cache = { price: null, at: 0 };

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const resp = await fetch(url, { signal: controller.signal, headers: { accept: 'application/json' } });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.json();
  } finally {
    clearTimeout(timer);
  }
}

function plausible(price) {
  return Number.isFinite(price) && price >= MIN_PLAUSIBLE && price <= MAX_PLAUSIBLE;
}

async function fromCoinGecko() {
  const j = await fetchJson('https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd');
  const p = Number(j?.solana?.usd);
  if (!plausible(p)) throw new Error('coingecko: implausible price');
  return p;
}

async function fromBinance() {
  const j = await fetchJson('https://api.binance.com/api/v3/ticker/price?symbol=SOLUSDT');
  const p = Number(j?.price);
  if (!plausible(p)) throw new Error('binance: implausible price');
  return p;
}

/**
 * @param {object} [opts]
 * @param {number} [opts.now]      epoch ms (injected in tests)
 * @param {boolean} [opts.force]   bypass cache
 * @returns {Promise<{ price:number, source:string, cached:boolean, at:number }>}
 */
async function getSolUsdPrice({ now = Date.now(), force = false } = {}) {
  if (!force && cache.price && now - cache.at < CACHE_TTL_MS) {
    return { price: cache.price, source: 'cache', cached: true, at: cache.at };
  }

  const sources = [
    ['coingecko', fromCoinGecko],
    ['binance', fromBinance],
  ];
  let lastErr = null;
  for (const [source, fn] of sources) {
    try {
      const price = await fn();
      cache = { price, at: now };
      return { price, source, cached: false, at: now };
    } catch (e) {
      lastErr = e;
    }
  }
  // Never invent a rate. If we have a very recent cached value, let the caller
  // decide; otherwise surface the failure so the SOL order is refused.
  const err = new Error(`SOL/USD price unavailable: ${lastErr?.message || 'all sources failed'}`);
  err.code = 'SOL_PRICE_UNAVAILABLE';
  throw err;
}

/** Test/ops helper — clear the in-memory cache. */
function _resetSolPriceCache() {
  cache = { price: null, at: 0 };
}

module.exports = { getSolUsdPrice, _resetSolPriceCache, CACHE_TTL_MS };
