/**
 * Real-shop pricing — single source of truth is priceUsd (USD).
 *
 * Rules (see shop spec):
 *  - Every product has ONE base price in USD (`priceUsd`).
 *  - A discount / sale / promo is applied EXACTLY ONCE, to priceUsd, to get
 *    finalPriceUsd. It is never re-applied after currency conversion.
 *  - USDC: 1 USDC = 1 USD → amountRaw = finalPriceUsd * 10^decimals.
 *  - SOL: solAmount = finalPriceUsd / solUsdPrice → amountLamports rounded.
 *
 * These are pure functions (no network, no clock) so they are fully testable;
 * the live SOL/USD quote comes from sol-price-service.js and is passed in.
 */

const USDC_DECIMALS_DEFAULT = 6;
const LAMPORTS_PER_SOL = 1_000_000_000;

/** Round to cents, avoiding binary float drift (e.g. 4 * 0.85 = 3.3999…). */
function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

/**
 * Base + optional single discount → final USD price.
 * @returns {{ priceUsd:number, finalPriceUsd:number, discountPercent:(number|null) }}
 */
function computeFinalPriceUsd(product) {
  const priceUsd = Number(product?.priceUsd);
  if (!Number.isFinite(priceUsd) || priceUsd <= 0) {
    return { priceUsd: 0, finalPriceUsd: 0, discountPercent: null };
  }
  const discountPercent = Number(product?.discountPercent) || 0;
  const clamped = Math.max(0, Math.min(100, discountPercent));
  const finalPriceUsd = clamped > 0 ? round2(priceUsd * (1 - clamped / 100)) : round2(priceUsd);
  return {
    priceUsd: round2(priceUsd),
    finalPriceUsd,
    discountPercent: clamped > 0 ? clamped : null,
  };
}

/** USD → USDC base units (1 USDC = 1 USD). */
function usdcRawFromUsd(usd, decimals = USDC_DECIMALS_DEFAULT) {
  const n = Number(usd);
  if (!Number.isFinite(n) || n <= 0) return '0';
  return BigInt(Math.round(n * 10 ** decimals)).toString();
}

/**
 * USD → SOL amount + lamports at a given SOL/USD price.
 * @returns {{ solAmount:number, amountLamports:string }}
 */
function lamportsFromUsd(usd, solUsdPrice) {
  const price = Number(solUsdPrice);
  const n = Number(usd);
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(n) || n <= 0) {
    return { solAmount: 0, amountLamports: '0' };
  }
  const solAmount = n / price;
  const amountLamports = BigInt(Math.round(solAmount * LAMPORTS_PER_SOL)).toString();
  return { solAmount, amountLamports };
}

/**
 * Build a locked payment quote for one product + currency.
 *
 * The whole quote (priceUsd, finalPriceUsd, solUsdPrice, solAmount,
 * amountLamports, quotedAt, expiresAt) is snapshotted onto the order so the
 * frontend, the wallet and the backend verifier all agree on the exact amount.
 *
 * @param {object} product        catalog product (must have priceUsd)
 * @param {'USDC'|'SOL'} currency
 * @param {object} opts
 * @param {number} [opts.solUsdPrice]  required for SOL — live SOL/USD
 * @param {number} [opts.usdcDecimals]
 * @param {number} [opts.quoteTtlMs]   how long the quote is valid
 * @param {number} opts.now            current epoch ms (injected for testability)
 * @returns {{ ok:boolean, error?:string, quote?:object }}
 */
function buildQuote(product, currency, {
  solUsdPrice, usdcDecimals = USDC_DECIMALS_DEFAULT, quoteTtlMs = 180_000, now,
  priceUsdOverride = null,
} = {}) {
  // An override (e.g. a pass upgrade charging only the difference) replaces the
  // catalog price outright — discounts are NOT stacked on top of it.
  const pricing = priceUsdOverride != null
    ? { priceUsd: round2(priceUsdOverride), finalPriceUsd: round2(priceUsdOverride), discountPercent: null }
    : computeFinalPriceUsd(product);
  const { priceUsd, finalPriceUsd, discountPercent } = pricing;
  if (finalPriceUsd <= 0) {
    return { ok: false, error: 'У товара не задана цена в USD' };
  }
  const quotedAt = Number(now);
  const expiresAt = quotedAt + Number(quoteTtlMs);
  const base = {
    priceUsd,
    finalPriceUsd,
    discountPercent,
    currency,
    quotedAt,
    expiresAt,
  };

  if (currency === 'USDC') {
    const amountRaw = usdcRawFromUsd(finalPriceUsd, usdcDecimals);
    return {
      ok: true,
      quote: {
        ...base,
        solUsdPrice: null,
        solAmount: null,
        amountRaw,
        amountLamports: null,
        // Human-readable charge for the UI (equals finalPriceUsd for USDC).
        displayAmount: finalPriceUsd,
      },
    };
  }

  if (currency === 'SOL') {
    const price = Number(solUsdPrice);
    if (!Number.isFinite(price) || price <= 0) {
      return { ok: false, error: 'Курс SOL/USD недоступен — попробуйте позже' };
    }
    const { solAmount, amountLamports } = lamportsFromUsd(finalPriceUsd, price);
    if (amountLamports === '0') {
      return { ok: false, error: 'Не удалось рассчитать сумму в SOL' };
    }
    return {
      ok: true,
      quote: {
        ...base,
        solUsdPrice: price,
        solAmount,
        amountRaw: amountLamports,
        amountLamports,
        // Exact SOL charge that the wallet will show (lamports back to SOL).
        displayAmount: Number(amountLamports) / LAMPORTS_PER_SOL,
      },
    };
  }

  return { ok: false, error: `Валюта ${currency} не поддерживается` };
}

/**
 * Telegram Stars price for a product, or null when the product is not
 * sellable for Stars. Catalog-only for now — no Stars payment flow yet.
 *
 * Conversion rule for future products (≈$0.013 per Star):
 *   starsPrice = Math.round(priceUsd * 77)
 * Explicit `starsPrice` in the catalog always wins over any formula.
 */
function getStarsPrice(product) {
  const n = Number(product?.starsPrice);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

module.exports = {
  USDC_DECIMALS_DEFAULT,
  LAMPORTS_PER_SOL,
  round2,
  computeFinalPriceUsd,
  usdcRawFromUsd,
  lamportsFromUsd,
  buildQuote,
  getStarsPrice,
};
