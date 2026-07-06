/**
 * Solana wallet + SPL token API routes.
 */
const crypto = require('crypto');
const {
  verifyWalletSignature,
  fetchTokenBalance,
  transferTokensToWallet,
  getTreasuryStatus,
  buildWalletAuthMessage,
  publicSolanaConfig,
  isValidSolanaAddress,
} = require('./solana-service');
const { getSolanaProductionReadiness, getSolanaConfig } = require('./solana-config');
const {
  ensureSolanaUser,
  evaluateClaimEligibility,
  recordSuccessfulClaim,
  publicSolanaState,
} = require('./token-economy');
const { buildClaimIdempotencyKey, verifyRewardEvent } = require('./token-events');

const AUTH_TTL_MS = 10 * 60 * 1000;

function registerSolanaRoutes(app, deps) {
  const { users, saveDataToDisk, publicState, antiCheat } = deps;

  function getUser(userId, res) {
    const user = users[userId];
    if (!user) {
      res.status(404).json({ error: 'not found' });
      return null;
    }
    return user;
  }

  app.get('/api/solana/config', (_req, res) => {
    res.json({ config: publicSolanaConfig() });
  });

  app.get('/api/solana/health', async (_req, res) => {
    const readiness = getSolanaProductionReadiness();
    const treasury = await getTreasuryStatus();
    const ok = !readiness.checks.tokenMintConfigured || (treasury.ok && readiness.ready);
    res.status(ok ? 200 : 503).json({
      ok,
      readiness,
      treasury: {
        ok: treasury.ok,
        payoutsEnabled: treasury.payoutsEnabled,
        network: treasury.network,
        tokenBalance: treasury.tokenBalance,
        solBalance: treasury.solBalance,
        solLow: treasury.solLow,
        tokenLow: treasury.tokenLow,
        treasuryAddress: treasury.treasuryAddress,
        error: treasury.error || null,
      },
      timestamp: Date.now(),
    });
  });

  app.post('/api/wallet/connect', (req, res) => {
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ error: 'userId required' });

    const user = getUser(userId, res);
    if (!user) return undefined;

    const cfg = publicSolanaConfig();
    if (!cfg.enabled) {
      return res.status(503).json({ error: 'Solana token integration not configured' });
    }

    const sol = ensureSolanaUser(user);
    const nonce = crypto.randomBytes(16).toString('hex');
    const expiresAt = Date.now() + AUTH_TTL_MS;
    const message = buildWalletAuthMessage({ userId, nonce, network: cfg.network });

    sol.pendingAuth = { message, nonce, expiresAt };

    saveDataToDisk();
    return res.json({
      message,
      nonce,
      expiresAt,
      network: cfg.network,
      tokenSymbol: cfg.tokenSymbol,
    });
  });

  app.post('/api/wallet/verify-signature', async (req, res) => {
    const { userId, walletAddress, signature, message } = req.body;
    if (!userId || !walletAddress || !signature || !message) {
      return res.status(400).json({ error: 'userId, walletAddress, signature, message required' });
    }

    const user = getUser(userId, res);
    if (!user) return undefined;

    if (!isValidSolanaAddress(walletAddress)) {
      return res.status(400).json({ error: 'Invalid Solana wallet address' });
    }

    const sol = ensureSolanaUser(user);
    const pending = sol.pendingAuth;
    if (!pending || pending.message !== message) {
      return res.status(400).json({ error: 'Сначала запросите подключение кошелька (/api/wallet/connect)' });
    }
    if (Date.now() > pending.expiresAt) {
      sol.pendingAuth = null;
      saveDataToDisk();
      return res.status(400).json({ error: 'Срок подписи истёк — подключите кошелёк снова' });
    }

    const duplicate = Object.values(users).find(
      (u) => u.id !== userId && u.solana?.walletAddress === walletAddress && u.solana?.walletVerifiedAt,
    );
    if (duplicate) {
      return res.status(409).json({ error: 'Этот кошелёк уже привязан к другому профилю' });
    }

    const valid = verifyWalletSignature(message, signature, walletAddress);
    if (!valid) {
      return res.status(401).json({ error: 'Неверная подпись — кошелёк не подтверждён' });
    }

    if (antiCheat) {
      antiCheat.runAntiAbuseChecks(user, 'wallet_change', req, { walletAddress });
      if (antiCheat.isSoftLocked(user, 'wallet')) {
        return res.status(403).json({ error: 'Привязка кошелька временно ограничена', code: 'SOFT_LOCKED' });
      }
      const sec = antiCheat.ensureSecurityProfile(user);
      if (sec.walletBanned) {
        return res.status(403).json({ error: 'Этот профиль не может привязать кошелёк', code: 'WALLET_BANNED' });
      }
    }

    sol.walletAddress = walletAddress;
    sol.walletVerifiedAt = Date.now();
    sol.pendingAuth = null;

    const bal = await fetchTokenBalance(walletAddress);
    if (bal.ok) {
      sol.tokenBalanceCached = bal.balance;
      sol.lastTokenSyncAt = Date.now();
    }

    saveDataToDisk();
    return res.json({
      ok: true,
      walletAddress,
      balance: sol.tokenBalanceCached,
      user: publicState(user),
      solana: publicSolanaState(user),
    });
  });

  app.get('/api/wallet/balance', async (req, res) => {
    const userId = req.query.userId;
    if (!userId) return res.status(400).json({ error: 'userId required' });

    const user = getUser(userId, res);
    if (!user) return undefined;

    const sol = ensureSolanaUser(user);
    if (!sol.walletAddress || !sol.walletVerifiedAt) {
      return res.json({
        connected: false,
        balance: '0',
        walletAddress: null,
        solana: publicSolanaState(user),
      });
    }

    const bal = await fetchTokenBalance(sol.walletAddress);
    if (bal.ok) {
      sol.tokenBalanceCached = bal.balance;
      sol.lastTokenSyncAt = Date.now();
      saveDataToDisk();
    }

    return res.json({
      connected: true,
      walletAddress: sol.walletAddress,
      balance: sol.tokenBalanceCached,
      balanceRaw: bal.balanceRaw || '0',
      syncedAt: sol.lastTokenSyncAt,
      network: publicSolanaConfig().network,
      tokenSymbol: publicSolanaConfig().tokenSymbol,
      error: bal.ok ? null : bal.error,
      solana: publicSolanaState(user),
    });
  });

  app.post('/api/token/claim', async (req, res) => {
    const { userId, rewardId, battleId, floor, bossAttackId } = req.body;
    if (!userId || !rewardId) {
      return res.status(400).json({ error: 'userId and rewardId required' });
    }

    const user = getUser(userId, res);
    if (!user) return undefined;

    if (antiCheat) {
      const lock = antiCheat.assertActionAllowed(user, 'tokenClaim');
      if (!lock.ok) return res.status(403).json(lock);
    }

    const eligibility = evaluateClaimEligibility(user, rewardId);
    if (!eligibility.ok) {
      return res.status(400).json({ error: eligibility.error });
    }

    const eventContext = { battleId, floor, bossAttackId };
    const eventCheck = verifyRewardEvent(user, rewardId, eventContext);
    if (!eventCheck.ok) {
      return res.status(400).json({ error: eventCheck.error });
    }

    const claimId = buildClaimIdempotencyKey(rewardId, user, {
      ...eventContext,
      eventId: eventCheck.eventId,
    });

    if (antiCheat) {
      const dup = antiCheat.assertNotClaimed(user, 'token_claim', claimId);
      if (!dup.ok) return res.status(400).json(dup);
    }

    const sol = ensureSolanaUser(user);
    const { amount, def } = eligibility;
    const cfg = getSolanaConfig();

    // Reserve claim BEFORE on-chain transfer (prevents treasury drain on retry)
    if (!sol.pendingClaims) sol.pendingClaims = {};
    if (sol.pendingClaims[claimId]?.status === 'confirmed') {
      return res.status(400).json({ error: 'Награда уже получена' });
    }
    sol.pendingClaims[claimId] = { status: 'pending', rewardId, amount, at: Date.now() };

    if (antiCheat) {
      antiCheat.recordClaim(user, 'token_claim', claimId, {
        rewardId,
        amount,
        status: 'pending',
      });
    }
    saveDataToDisk();

    const transfer = await transferTokensToWallet(sol.walletAddress, amount);
    if (!transfer.ok) {
      sol.pendingClaims[claimId] = { status: 'failed', rewardId, at: Date.now(), error: transfer.error };
      saveDataToDisk();
      return res.status(502).json({
        error: transfer.error || 'Не удалось отправить токены',
        hint: cfg.isMainnet
          ? 'Проверьте treasury, SOL для комиссий и SOLANA_MAINNET_ENABLED=1'
          : 'Проверьте treasury wallet и devnet SOL для комиссий',
      });
    }

    let entry;
    try {
      entry = recordSuccessfulClaim(user, rewardId, amount, transfer.signature);
      sol.pendingClaims[claimId] = {
        status: 'confirmed',
        rewardId,
        amount,
        signature: transfer.signature,
        at: Date.now(),
      };
    } catch (err) {
      sol.pendingClaims[claimId] = {
        status: 'record_failed',
        rewardId,
        signature: transfer.signature,
        error: err.message,
        at: Date.now(),
      };
      saveDataToDisk();
      return res.status(500).json({
        error: 'Токены отправлены, но запись награды не удалась — обратитесь в поддержку',
        signature: transfer.signature,
        code: 'CLAIM_RECORD_FAILED',
      });
    }

    if (antiCheat) {
      antiCheat.runAntiAbuseChecks(user, 'reward', req, { rewardId, token: true });
    }

    const bal = await fetchTokenBalance(sol.walletAddress);
    if (bal.ok) {
      sol.tokenBalanceCached = bal.balance;
      sol.lastTokenSyncAt = Date.now();
    }

    saveDataToDisk();
    return res.json({
      ok: true,
      rewardId,
      title: def.title,
      amount,
      signature: transfer.signature,
      historyEntry: entry,
      balance: sol.tokenBalanceCached,
      user: publicState(user),
      solana: publicSolanaState(user),
    });
  });

  app.get('/api/token/history', (req, res) => {
    const userId = req.query.userId;
    if (!userId) return res.status(400).json({ error: 'userId required' });

    const user = getUser(userId, res);
    if (!user) return undefined;

    const sol = ensureSolanaUser(user);
    return res.json({
      rewardHistory: sol.rewardHistory || [],
      txHistory: sol.txHistory || [],
      claimedRewards: sol.claimedRewards || {},
      solana: publicSolanaState(user),
    });
  });

  app.post('/api/wallet/disconnect', (req, res) => {
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ error: 'userId required' });

    const user = getUser(userId, res);
    if (!user) return undefined;

    const sol = ensureSolanaUser(user);
    sol.walletAddress = null;
    sol.walletVerifiedAt = null;
    sol.pendingAuth = null;
    sol.tokenBalanceCached = '0';
    sol.lastTokenSyncAt = null;

    saveDataToDisk();
    return res.json({ ok: true, user: publicState(user), solana: publicSolanaState(user) });
  });
}

module.exports = { registerSolanaRoutes };
