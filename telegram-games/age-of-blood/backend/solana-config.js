/**
 * Solana / SPL-token configuration from environment variables.
 * Never hardcode mint addresses or private keys.
 */
const DEFAULT_DEVNET_RPC = 'https://api.devnet.solana.com';
const DEFAULT_MAINNET_RPC = 'https://api.mainnet-beta.solana.com';

function getSolanaConfig() {
  const network = (process.env.SOLANA_NETWORK || 'devnet').trim();
  const rpcUrl = (process.env.SOLANA_RPC_URL || '').trim()
    || (network === 'mainnet-beta' ? DEFAULT_MAINNET_RPC : DEFAULT_DEVNET_RPC);

  const tokenMint = (process.env.SOLANA_TOKEN_MINT || '').trim();
  const tokenDecimals = parseInt(process.env.SOLANA_TOKEN_DECIMALS || '9', 10);
  const treasurySecret = (process.env.SOLANA_TREASURY_SECRET_KEY || '').trim();
  const tokenSymbol = (process.env.SOLANA_TOKEN_SYMBOL || 'BLOOD').trim();
  const tokenName = (process.env.SOLANA_TOKEN_NAME || 'Age of Blood').trim();
  const maxClaimUi = parseFloat(process.env.SOLANA_MAX_CLAIM_AMOUNT || '100', 10);

  const isMainnet = network === 'mainnet-beta';
  const enabled = !!tokenMint;
  const payoutsEnabled = enabled && !!treasurySecret;

  return {
    network,
    rpcUrl,
    tokenMint,
    tokenDecimals: Number.isFinite(tokenDecimals) ? tokenDecimals : 9,
    treasurySecret,
    tokenSymbol,
    tokenName,
    maxClaimUi: Number.isFinite(maxClaimUi) && maxClaimUi > 0 ? maxClaimUi : 100,
    isMainnet,
    enabled,
    payoutsEnabled,
  };
}

/** Readiness checklist for production deploy (no secrets). */
function getSolanaProductionReadiness() {
  const cfg = getSolanaConfig();
  const checks = {
    tokenMintConfigured: !!cfg.tokenMint,
    treasuryConfigured: !!cfg.treasurySecret,
    rpcConfigured: !!cfg.rpcUrl,
    payoutsEnabled: cfg.payoutsEnabled,
    mainnetAcknowledged: !cfg.isMainnet || process.env.SOLANA_MAINNET_ENABLED === '1',
  };
  const ready = checks.tokenMintConfigured
    && checks.treasuryConfigured
    && checks.payoutsEnabled
    && checks.mainnetAcknowledged;
  return { ready, checks, network: cfg.network, isMainnet: cfg.isMainnet };
}

module.exports = { getSolanaConfig, getSolanaProductionReadiness, DEFAULT_DEVNET_RPC, DEFAULT_MAINNET_RPC };
