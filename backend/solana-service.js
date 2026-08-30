/**
 * Solana SPL-token operations: signature verification, balance, transfers.
 * Treasury key lives ONLY in backend env — never expose to frontend.
 */
const { Connection, PublicKey, Keypair, Transaction, sendAndConfirmTransaction } = require('@solana/web3.js');
const {
  getAssociatedTokenAddress,
  createAssociatedTokenAccountInstruction,
  createTransferInstruction,
  getAccount,
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
} = require('@solana/spl-token');
const bs58 = require('bs58');
const nacl = require('tweetnacl');
const { getSolanaConfig, getSolanaProductionReadiness } = require('./solana-config');

let treasuryKeypair = null;

function getConnection() {
  const cfg = getSolanaConfig();
  return new Connection(cfg.rpcUrl, 'confirmed');
}

function getTreasuryKeypair() {
  const cfg = getSolanaConfig();
  if (!cfg.treasurySecret) return null;
  if (treasuryKeypair) return treasuryKeypair;
  try {
    if (cfg.treasurySecret.startsWith('[')) {
      treasuryKeypair = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(cfg.treasurySecret)));
    } else {
      treasuryKeypair = Keypair.fromSecretKey(bs58.decode(cfg.treasurySecret));
    }
    return treasuryKeypair;
  } catch (e) {
    console.error('⚠️  Invalid SOLANA_TREASURY_SECRET_KEY:', e.message);
    return null;
  }
}

function isValidSolanaAddress(address) {
  try {
    // eslint-disable-next-line no-new
    new PublicKey(address);
    return true;
  } catch {
    return false;
  }
}

/**
 * Verify ed25519 detached signature from Phantom / Solflare / Backpack.
 * @param {string} message - exact UTF-8 message the user signed
 * @param {string} signatureBase58
 * @param {string} walletAddress
 */
function verifyWalletSignature(message, signatureBase58, walletAddress) {
  if (!message || !signatureBase58 || !walletAddress) return false;
  if (!isValidSolanaAddress(walletAddress)) return false;
  try {
    const messageBytes = new TextEncoder().encode(message);
    const signature = bs58.decode(signatureBase58);
    const publicKeyBytes = new PublicKey(walletAddress).toBytes();
    return nacl.sign.detached.verify(messageBytes, signature, publicKeyBytes);
  } catch {
    return false;
  }
}

function buildWalletLinkMessage({ userId, timestamp }) {
  return [
    'Age of Blood wallet link',
    `userId: ${userId}`,
    `timestamp: ${timestamp}`,
  ].join('\n');
}

function rawToUiAmount(raw, decimals) {
  const n = BigInt(raw);
  const base = BigInt(10) ** BigInt(decimals);
  const whole = n / base;
  const frac = n % base;
  const fracStr = frac.toString().padStart(decimals, '0').replace(/0+$/, '');
  return fracStr ? `${whole}.${fracStr}` : whole.toString();
}

function uiToRawAmount(uiAmount, decimals) {
  const [whole = '0', frac = ''] = String(uiAmount).split('.');
  const fracPadded = frac.padEnd(decimals, '0').slice(0, decimals);
  return BigInt(whole) * (BigInt(10) ** BigInt(decimals)) + BigInt(fracPadded || '0');
}

/**
 * Fetch on-chain SPL token balance for wallet (returns UI amount string).
 */
async function fetchTokenBalance(walletAddress) {
  const cfg = getSolanaConfig();
  if (!cfg.enabled) return { ok: false, error: 'Token not configured', balance: '0' };

  if (!isValidSolanaAddress(walletAddress)) {
    return { ok: false, error: 'Invalid wallet address', balance: '0' };
  }

  try {
    const connection = getConnection();
    const mint = new PublicKey(cfg.tokenMint);
    const owner = new PublicKey(walletAddress);
    const ata = await getAssociatedTokenAddress(mint, owner, false, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID);

    try {
      const account = await getAccount(connection, ata, 'confirmed', TOKEN_PROGRAM_ID);
      return {
        ok: true,
        balance: rawToUiAmount(account.amount, cfg.tokenDecimals),
        balanceRaw: account.amount.toString(),
        ata: ata.toBase58(),
      };
    } catch {
      return { ok: true, balance: '0', balanceRaw: '0', ata: ata.toBase58() };
    }
  } catch (e) {
    return { ok: false, error: e.message, balance: '0' };
  }
}

/**
 * Transfer SPL tokens from treasury to player wallet.
 * @param {string} walletAddress
 * @param {string|number} uiAmount - human-readable token amount
 */
async function transferTokensToWallet(walletAddress, uiAmount) {
  const cfg = getSolanaConfig();
  if (!cfg.payoutsEnabled) {
    return { ok: false, error: 'Token payouts disabled (configure mint + treasury)' };
  }

  const treasury = getTreasuryKeypair();
  if (!treasury) return { ok: false, error: 'Treasury wallet not configured' };

  if (!isValidSolanaAddress(walletAddress)) {
    return { ok: false, error: 'Invalid recipient wallet' };
  }

  const amountRaw = uiToRawAmount(uiAmount, cfg.tokenDecimals);
  if (amountRaw <= 0n) return { ok: false, error: 'Amount must be positive' };

  const maxRaw = uiToRawAmount(cfg.maxClaimUi, cfg.tokenDecimals);
  if (amountRaw > maxRaw) {
    return { ok: false, error: `Превышен лимит одной выплаты (${cfg.maxClaimUi} ${cfg.tokenSymbol})` };
  }

  try {
    const connection = getConnection();
    const mint = new PublicKey(cfg.tokenMint);
    const recipient = new PublicKey(walletAddress);
    const treasuryAta = await getAssociatedTokenAddress(
      mint, treasury.publicKey, false, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID,
    );
    const recipientAta = await getAssociatedTokenAddress(
      mint, recipient, false, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID,
    );

    const tx = new Transaction();
    const recipientAtaInfo = await connection.getAccountInfo(recipientAta);
    if (!recipientAtaInfo) {
      tx.add(
        createAssociatedTokenAccountInstruction(
          treasury.publicKey,
          recipientAta,
          recipient,
          mint,
          TOKEN_PROGRAM_ID,
          ASSOCIATED_TOKEN_PROGRAM_ID,
        ),
      );
    }

    tx.add(
      createTransferInstruction(
        treasuryAta,
        recipientAta,
        treasury.publicKey,
        amountRaw,
        [],
        TOKEN_PROGRAM_ID,
      ),
    );

    const signature = await sendAndConfirmTransaction(connection, tx, [treasury], {
      commitment: 'confirmed',
    });

    return { ok: true, signature, amount: String(uiAmount), amountRaw: amountRaw.toString() };
  } catch (e) {
    console.error('SPL transfer failed:', e.message);
    return { ok: false, error: e.message };
  }
}

function buildWalletAuthMessage({ userId, nonce, network }) {
  const cfg = getSolanaConfig();
  return [
    'Age of Blood — Wallet Verification',
    '',
    `User ID: ${userId}`,
    `Nonce: ${nonce}`,
    `Network: ${network || cfg.network}`,
    '',
    'Sign this message to prove you own this Solana wallet.',
    'This does not spend tokens or approve any transaction.',
  ].join('\n');
}

async function getTreasuryStatus() {
  const cfg = getSolanaConfig();
  if (!cfg.enabled) {
    return { ok: false, configured: false, error: 'Token not configured' };
  }

  const treasury = getTreasuryKeypair();
  if (!treasury) {
    return {
      ok: false,
      configured: true,
      payoutsEnabled: false,
      error: 'Treasury key not configured',
      network: cfg.network,
      tokenMint: cfg.tokenMint,
    };
  }

  try {
    const connection = getConnection();
    const mint = new PublicKey(cfg.tokenMint);
    const treasuryAta = await getAssociatedTokenAddress(
      mint, treasury.publicKey, false, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID,
    );

    let tokenBalance = '0';
    let tokenBalanceRaw = '0';
    try {
      const account = await getAccount(connection, treasuryAta, 'confirmed', TOKEN_PROGRAM_ID);
      tokenBalance = rawToUiAmount(account.amount, cfg.tokenDecimals);
      tokenBalanceRaw = account.amount.toString();
    } catch { /* empty ATA */ }

    const solLamports = await connection.getBalance(treasury.publicKey, 'confirmed');
    const solBalance = (solLamports / 1e9).toFixed(4);

    return {
      ok: true,
      configured: true,
      payoutsEnabled: cfg.payoutsEnabled,
      network: cfg.network,
      isMainnet: cfg.isMainnet,
      tokenMint: cfg.tokenMint,
      tokenSymbol: cfg.tokenSymbol,
      treasuryAddress: treasury.publicKey.toBase58(),
      treasuryAta: treasuryAta.toBase58(),
      tokenBalance,
      tokenBalanceRaw,
      solBalance,
      solLow: parseFloat(solBalance) < 0.05,
      tokenLow: BigInt(tokenBalanceRaw || '0') < BigInt(10) ** BigInt(cfg.tokenDecimals),
    };
  } catch (e) {
    return { ok: false, configured: true, error: e.message, network: cfg.network };
  }
}

function publicSolanaConfig() {
  const cfg = getSolanaConfig();
  const { ready, checks } = getSolanaProductionReadiness();
  return {
    enabled: cfg.enabled,
    payoutsEnabled: cfg.payoutsEnabled,
    network: cfg.network,
    isMainnet: cfg.isMainnet,
    available: cfg.enabled,
    unavailableReason: cfg.unavailableReason,
    productionReady: ready,
    productionChecks: checks,
    tokenMint: cfg.enabled ? cfg.tokenMint : null,
    tokenSymbol: cfg.tokenSymbol,
    tokenName: cfg.tokenName,
    tokenDecimals: cfg.tokenDecimals,
    maxClaimUi: cfg.maxClaimUi,
    // rpcUrl намеренно не отдаём: приватный RPC (Helius API key) не должен
    // уходить на публичный GET /api/solana/config — фронт ходит через rpc-proxy.
  };
}

function solToLamports(sol) {
  const n = Number(sol);
  if (!Number.isFinite(n) || n <= 0) return 0n;
  return BigInt(Math.round(n * 1e9));
}

/**
 * Verify a confirmed SOL transfer to treasury (shop crystal purchases).
 */
async function verifySolTransfer({
  signature,
  expectedFrom,
  expectedTo,
  minLamports,
  maxAgeSec = 15 * 60,
}) {
  if (!signature || !expectedFrom || !expectedTo || !minLamports) {
    return { ok: false, error: 'Invalid verification params' };
  }
  if (!isValidSolanaAddress(expectedFrom) || !isValidSolanaAddress(expectedTo)) {
    return { ok: false, error: 'Invalid wallet address' };
  }

  try {
    const connection = getConnection();
    const tx = await connection.getParsedTransaction(signature, {
      maxSupportedTransactionVersion: 0,
      // Платёж подтверждаем только по finalized (как в shop-payment-service):
      // confirmed-блок ещё может быть откачен сетью.
      commitment: 'finalized',
    });
    if (!tx) return { ok: false, error: 'Транзакция не найдена — подождите подтверждения сети' };
    if (tx.meta?.err) return { ok: false, error: 'Транзакция отклонена сетью' };

    // Tx без blockTime отклоняем, а не подставляем Date.now(): подстановка
    // позволяла подсунуть неподтверждённую по времени транзакцию как свежую.
    if (!tx.blockTime) {
      return { ok: false, error: 'Транзакция без blockTime — не подтверждена сетью' };
    }
    const blockTime = tx.blockTime * 1000;
    if (Date.now() - blockTime > maxAgeSec * 1000) {
      return { ok: false, error: 'Транзакция слишком старая' };
    }

    const fromKey = new PublicKey(expectedFrom).toBase58();
    const toKey = new PublicKey(expectedTo).toBase58();
    const minRaw = BigInt(minLamports);
    let matched = 0n;

    const instructions = tx.transaction.message.instructions || [];
    for (const ix of instructions) {
      if (ix.program !== 'system' || ix.parsed?.type !== 'transfer') continue;
      const info = ix.parsed?.info;
      if (!info) continue;
      if (info.source !== fromKey || info.destination !== toKey) continue;
      matched += BigInt(info.lamports || 0);
    }

    if (matched < minRaw) {
      return { ok: false, error: 'Сумма перевода не совпадает с ценой набора' };
    }

    return { ok: true, lamports: matched.toString() };
  } catch (e) {
    return { ok: false, error: e.message || 'Не удалось проверить транзакцию' };
  }
}

module.exports = {
  verifyWalletSignature,
  fetchTokenBalance,
  transferTokensToWallet,
  getTreasuryStatus,
  buildWalletAuthMessage,
  buildWalletLinkMessage,
  publicSolanaConfig,
  isValidSolanaAddress,
  rawToUiAmount,
  uiToRawAmount,
  getTreasuryKeypair,
  solToLamports,
  verifySolTransfer,
};
