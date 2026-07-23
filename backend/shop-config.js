/**
 * Real-money shop — Solana Mainnet only.
 * Completely separate from BLOOD devnet token config (solana-config.js).
 */
const MAINNET_USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const { validateTreasuryAddress, shortenSolanaAddress } = require('./shop-treasury');

// SAFETY KILL-SWITCH. While true, NO real (SOL/USDC) order can be created — the
// storefront shows "temporarily unavailable". Fulfillment is proven in production
// (grant → awaited KV save → read-back proof → fulfilled, idempotent), and a paid
// order now self-heals even if the wallet never returns a signature (on-chain memo
// lookup), so real purchases are enabled. Flip back to true to halt instantly;
// env REAL_SHOP_HALT=1 halts without a code change.
const REAL_SHOP_FORCE_HALT = false;

function realShopHalted() {
  if (process.env.REAL_SHOP_HALT === '0') return false;
  if (process.env.REAL_SHOP_HALT === '1') return true;
  return REAL_SHOP_FORCE_HALT;
}

function getRealShopConfig() {
  const enabled = process.env.REAL_SHOP_ENABLED === '1';
  const halted = realShopHalted();
  const network = (process.env.REAL_SHOP_NETWORK || 'mainnet-beta').trim() || 'mainnet-beta';
  const rpcUrl = (process.env.REAL_SHOP_RPC_URL || process.env.SOLANA_MAINNET_RPC_URL || '').trim();
  const treasuryRaw = (process.env.REAL_SHOP_TREASURY_ADDRESS || '').trim();
  const treasuryCheck = validateTreasuryAddress(treasuryRaw);
  const treasuryAddress = treasuryCheck.ok ? treasuryCheck.address : '';
  const usdcMint = (process.env.REAL_SHOP_USDC_MINT || MAINNET_USDC_MINT).trim();
  const usdcDecimals = parseInt(process.env.REAL_SHOP_USDC_DECIMALS || '6', 10);
  const solEnabled = process.env.REAL_SHOP_SOL_ENABLED !== '0';
  const usdcEnabled = process.env.REAL_SHOP_USDC_ENABLED !== '0';
  const orderTtlMs = parseInt(process.env.REAL_SHOP_ORDER_TTL_MS || String(30 * 60 * 1000), 10);
  // SOL price is locked into an order for this window. After it lapses the SOL
  // amount is stale, so the order is treated as expired and the player re-orders
  // (re-quotes). USDC has no rate risk and uses the full orderTtlMs.
  const solQuoteTtlMs = parseInt(process.env.REAL_SHOP_SOL_QUOTE_TTL_MS || String(3 * 60 * 1000), 10);
  // Real (SOL/USDC) purchases unlock at this Lord level. Browsing is always
  // allowed; only order creation is gated. Free/in-game rewards are unaffected.
  const minLordLevel = parseInt(process.env.REAL_SHOP_MIN_LORD_LEVEL || '3', 10);

  const paymentsReady = !halted && enabled && !!rpcUrl && treasuryCheck.ok && (solEnabled || usdcEnabled);

  // A real-money shop must NEVER run in dry-run on a live money-taking
  // deployment: in production the free payment-verification path is force
  // disabled here. The per-request confirm handler additionally refuses
  // dry-run whenever the network is 'mainnet-beta', so free fulfillment is
  // impossible on a mainnet money server even outside NODE_ENV=production.
  let dryRun = process.env.REAL_SHOP_DRY_RUN === '1';
  if (process.env.NODE_ENV === 'production') {
    dryRun = false;
  }

  return {
    enabled,
    halted,
    paymentsReady,
    dryRun,
    network,
    rpcUrl,
    treasuryAddress,
    treasuryValid: treasuryCheck.ok,
    treasuryError: treasuryCheck.ok ? null : treasuryCheck.error,
    treasuryAddressShort: treasuryAddress ? shortenSolanaAddress(treasuryAddress) : null,
    usdcMint,
    usdcDecimals: Number.isFinite(usdcDecimals) ? usdcDecimals : 6,
    solEnabled,
    usdcEnabled,
    orderTtlMs: Number.isFinite(orderTtlMs) && orderTtlMs > 0 ? orderTtlMs : 30 * 60 * 1000,
    solQuoteTtlMs: Number.isFinite(solQuoteTtlMs) && solQuoteTtlMs > 0 ? solQuoteTtlMs : 3 * 60 * 1000,
    minLordLevel: Number.isFinite(minLordLevel) && minLordLevel > 0 ? minLordLevel : 3,
    /** BLOOD devnet is unrelated — never mix configs */
    bloodTokenSeparate: true,
  };
}

function publicRealShopConfig() {
  const cfg = getRealShopConfig();
  return {
    enabled: cfg.enabled,
    paymentsReady: cfg.paymentsReady,
    halted: cfg.halted,
    network: cfg.network,
    minLordLevel: cfg.minLordLevel,
    treasuryAddress: cfg.paymentsReady ? cfg.treasuryAddress : null,
    treasuryAddressShort: cfg.treasuryAddressShort,
    usdcMint: cfg.usdcEnabled ? cfg.usdcMint : null,
    usdcDecimals: cfg.usdcDecimals,
    currencies: [
      ...(cfg.usdcEnabled ? ['USDC'] : []),
      ...(cfg.solEnabled ? ['SOL'] : []),
    ],
    // rpcUrl сюда НЕ включаем: /api/real-shop/catalog — публичный роут
    // (auth/middleware.js PUBLIC_API_PATHS), а URL содержит приватный ключ Helius.
    // Клиенту приватный RPC не отдаём вообще: фронт отправляет транзакцию через
    // публичный mainnet RPC (solanaPay.js), верификация — на сервере.
    note: cfg.halted
      ? 'Покупки за SOL/USDC временно приостановлены на техобслуживание.'
      : (cfg.dryRun
        ? 'DRY RUN: реальные списания отключены. Покупки — USDC/SOL на Solana Mainnet.'
        : 'Реальные покупки — USDC/SOL на Solana Mainnet.'),
  };
}

module.exports = { getRealShopConfig, publicRealShopConfig, MAINNET_USDC_MINT };
