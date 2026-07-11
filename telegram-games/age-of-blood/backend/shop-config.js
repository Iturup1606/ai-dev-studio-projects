/**
 * Real-money shop — Solana Mainnet only.
 * Completely separate from BLOOD devnet token config (solana-config.js).
 */
const MAINNET_USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';

function getRealShopConfig() {
  const enabled = process.env.REAL_SHOP_ENABLED === '1';
  const network = 'mainnet-beta';
  const rpcUrl = (process.env.REAL_SHOP_RPC_URL || process.env.SOLANA_MAINNET_RPC_URL || '').trim();
  const treasuryAddress = (process.env.REAL_SHOP_TREASURY_ADDRESS || '').trim();
  const usdcMint = (process.env.REAL_SHOP_USDC_MINT || MAINNET_USDC_MINT).trim();
  const usdcDecimals = parseInt(process.env.REAL_SHOP_USDC_DECIMALS || '6', 10);
  const solEnabled = process.env.REAL_SHOP_SOL_ENABLED !== '0';
  const usdcEnabled = process.env.REAL_SHOP_USDC_ENABLED !== '0';
  const orderTtlMs = parseInt(process.env.REAL_SHOP_ORDER_TTL_MS || String(30 * 60 * 1000), 10);

  const paymentsReady = enabled && !!rpcUrl && !!treasuryAddress && (solEnabled || usdcEnabled);

  return {
    enabled,
    paymentsReady,
    network,
    rpcUrl,
    treasuryAddress,
    usdcMint,
    usdcDecimals: Number.isFinite(usdcDecimals) ? usdcDecimals : 6,
    solEnabled,
    usdcEnabled,
    orderTtlMs: Number.isFinite(orderTtlMs) && orderTtlMs > 0 ? orderTtlMs : 30 * 60 * 1000,
    /** BLOOD devnet is unrelated — never mix configs */
    bloodTokenSeparate: true,
  };
}

function publicRealShopConfig() {
  const cfg = getRealShopConfig();
  return {
    enabled: cfg.enabled,
    paymentsReady: cfg.paymentsReady,
    network: cfg.network,
    treasuryAddress: cfg.paymentsReady ? cfg.treasuryAddress : null,
    usdcMint: cfg.usdcEnabled ? cfg.usdcMint : null,
    usdcDecimals: cfg.usdcDecimals,
    currencies: [
      ...(cfg.usdcEnabled ? ['USDC'] : []),
      ...(cfg.solEnabled ? ['SOL'] : []),
    ],
    rpcUrl: cfg.paymentsReady ? cfg.rpcUrl : null,
    note: 'BLOOD — только Devnet. Реальные покупки — USDC/SOL на Mainnet.',
  };
}

module.exports = { getRealShopConfig, publicRealShopConfig, MAINNET_USDC_MINT };
