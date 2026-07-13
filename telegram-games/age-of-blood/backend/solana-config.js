/**
 * Solana / SPL-token configuration from environment variables.
 *
 * Mainnet-only. There are NO hardcoded network, RPC, mint or treasury values and
 * NO public devnet fallback. Every value comes from Environment Variables:
 *   SOLANA_NETWORK           (default mainnet-beta)
 *   SOLANA_RPC_URL           (private Mainnet RPC — no public fallback)
 *   SOLANA_TOKEN_MINT        (Mainnet BLOOD mint — must be provided; never auto-created)
 *   SOLANA_TREASURY_SECRET_KEY (backend only — required for real payouts)
 *
 * If the Mainnet variables are absent the app does NOT crash: Web3/BLOOD is
 * reported as temporarily unavailable and claim/payouts stay disabled.
 */

function getSolanaConfig() {
  const network = (process.env.SOLANA_NETWORK || 'mainnet-beta').trim() || 'mainnet-beta';
  const isMainnet = network === 'mainnet-beta';

  // No public fallback — RPC must be supplied explicitly.
  const rpcUrl = (process.env.SOLANA_RPC_URL || '').trim();

  const tokenMint = (process.env.SOLANA_TOKEN_MINT || '').trim();
  const tokenDecimals = parseInt(process.env.SOLANA_TOKEN_DECIMALS || '9', 10);
  const treasurySecret = (process.env.SOLANA_TREASURY_SECRET_KEY || '').trim();
  const tokenSymbol = (process.env.SOLANA_TOKEN_SYMBOL || 'BLOOD').trim();
  const tokenName = (process.env.SOLANA_TOKEN_NAME || 'Age of Blood').trim();
  const maxClaimUi = parseFloat(process.env.SOLANA_MAX_CLAIM_AMOUNT || '100');

  // BLOOD Web3 is only considered configured on Mainnet with an explicit RPC and mint.
  const configured = isMainnet && !!rpcUrl && !!tokenMint;
  const enabled = configured;
  const payoutsEnabled = enabled && !!treasurySecret;

  // Reason Web3 is unavailable (for graceful UI messaging — no crash).
  let unavailableReason = null;
  if (!isMainnet) unavailableReason = 'network_not_mainnet';
  else if (!rpcUrl) unavailableReason = 'rpc_missing';
  else if (!tokenMint) unavailableReason = 'mint_missing';

  return {
    network,
    isMainnet,
    rpcUrl,
    tokenMint,
    tokenDecimals: Number.isFinite(tokenDecimals) ? tokenDecimals : 9,
    treasurySecret,
    tokenSymbol,
    tokenName,
    maxClaimUi: Number.isFinite(maxClaimUi) && maxClaimUi > 0 ? maxClaimUi : 100,
    configured,
    enabled,
    payoutsEnabled,
    unavailableReason,
  };
}

/** Readiness checklist for Mainnet production deploy (no secrets exposed). */
function getSolanaProductionReadiness() {
  const cfg = getSolanaConfig();
  const checks = {
    networkMainnet: cfg.isMainnet,
    rpcConfigured: !!cfg.rpcUrl,
    tokenMintConfigured: !!cfg.tokenMint,
    treasuryConfigured: !!cfg.treasurySecret,
    payoutsEnabled: cfg.payoutsEnabled,
  };
  const ready = checks.networkMainnet
    && checks.rpcConfigured
    && checks.tokenMintConfigured
    && checks.payoutsEnabled;
  return { ready, checks, network: cfg.network, isMainnet: cfg.isMainnet };
}

module.exports = { getSolanaConfig, getSolanaProductionReadiness };
