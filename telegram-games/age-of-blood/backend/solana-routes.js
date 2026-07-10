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
  buildWalletLinkMessage,
  publicSolanaConfig,
  isValidSolanaAddress,
  getTreasuryKeypair,
  uiToRawAmount,
} = require('./solana-service');
const { getSolanaConfig } = require('./solana-config');
const {
  ensureSolanaUser,
  evaluateClaimEligibility,
  recordSuccessfulClaim,
  publicSolanaState,
  totalClaimedToday,
} = require('./token-economy');
const { buildClaimIdempotencyKey, verifyRewardEvent, commitRewardEvent } = require('./token-events');
const { isClosedBetaEnabled } = require('./beta-access');

const AUTH_TTL_MS = 10 * 60 * 1000;
const WALLET_LINK_MAX_SKEW_MS = 10 * 60 * 1000;
const SOLANA_DAILY_CLAIM_CAP = parseInt(process.env.SOLANA_DAILY_CLAIM_CAP || '200', 10);
const SOLANA_DAILY_CLAIM_AMOUNT = Math.min(
  parseInt(process.env.SOLANA_DAILY_CLAIM_AMOUNT || '20', 10),
  SOLANA_DAILY_CLAIM_CAP,
);

function todayUtcKey() {
  return new Date().toISOString().slice(0, 10);
}

function msUntilNextUtcDay() {
  const now = new Date();
  const next = new Date(now);
  next.setUTCHours(24, 0, 0, 0);
  return Math.max(1000, next.getTime() - now.getTime());
}

function shortWallet(address) {
  const value = String(address || '');
  return value.length > 12 ? `${value.slice(0, 6)}...${value.slice(-4)}` : value || null;
}

function logRewardClaim(stage, details = {}) {
  const safe = {
    stage,
    rewardId: details.rewardId || null,
    userId: details.userId || null,
    walletAddress: shortWallet(details.walletAddress),
    eligibility: details.eligibility ?? null,
    alreadyClaimed: !!details.alreadyClaimed,
    dailyCap: details.dailyCap ?? SOLANA_DAILY_CLAIM_CAP,
    dailyClaimed: details.dailyClaimed ?? null,
    signature: details.signature || null,
    errorCode: details.errorCode || null,
  };
  console.info('[reward-claim]', JSON.stringify(safe));
}

function registerSolanaRoutes(app, deps) {
  const { users, saveDataToDisk, publicState, antiCheat } = deps;

  function getAuthUserId(req) {
    return String(req.authenticatedUserId || req.body?.userId || req.query?.userId || '').trim();
  }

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
    try {
      const cfg = getSolanaConfig();
      if (!cfg.tokenMint) {
        return res.status(503).json({
          ok: false,
          configured: false,
          network: cfg.network,
          rpc: cfg.rpcUrl,
          tokenMint: null,
          symbol: cfg.tokenSymbol,
          decimals: cfg.tokenDecimals,
          runtimeReady: true,
          mintReady: false,
          treasuryReady: false,
          treasuryTokenBalance: '0',
          error: 'SOLANA_TOKEN_MINT не задан на сервере',
          hint: 'Локально: скопируйте .env.example в backend/.env и перезапустите backend',
        });
      }

      const treasury = await getTreasuryStatus();
      const treasuryReady = !!(treasury.ok && treasury.ready && cfg.payoutsEnabled);
      const payload = {
        ok: cfg.enabled,
        configured: true,
        runtimeReady: true,
        payoutsEnabled: cfg.payoutsEnabled,
        network: cfg.network,
        rpc: cfg.rpcUrl,
        tokenMint: cfg.tokenMint,
        symbol: cfg.tokenSymbol,
        tokenName: cfg.tokenName,
        decimals: cfg.tokenDecimals,
        mintReady: !!treasury.mintReady,
        treasuryReady,
        treasuryTokenBalance: treasury.tokenBalance || '0',
        treasuryBalance: treasury.tokenBalance || '0',
        solBalance: treasury.solBalance || '0',
      };
      if (!treasury.ok && treasury.error) payload.treasuryError = treasury.error;
      if (!cfg.payoutsEnabled) {
        payload.hint = 'Токен настроен. Для выплат добавьте SOLANA_TREASURY_SECRET_KEY';
      }
      return res.status(cfg.enabled ? 200 : 503).json(payload);
    } catch (e) {
      return res.status(200).json({
        ok: false,
        runtimeReady: true,
        network: 'devnet',
        rpc: process.env.SOLANA_RPC_URL || 'https://api.devnet.solana.com',
        tokenMint: process.env.SOLANA_TOKEN_MINT || null,
        symbol: process.env.SOLANA_TOKEN_SYMBOL || 'BLOOD',
        decimals: parseInt(process.env.SOLANA_TOKEN_DECIMALS || '9', 10),
        mintReady: false,
        treasuryReady: false,
        treasuryTokenBalance: '0',
        treasuryBalance: '0',
        solBalance: '0',
        error: e.message,
      });
    }
  });

  app.post('/api/solana/wallet/link', async (req, res) => {
    const userId = getAuthUserId(req);
    const { walletAddress, signature, timestamp } = req.body || {};
    if (!userId || !walletAddress || !signature || !timestamp) {
      return res.status(400).json({ error: 'userId, walletAddress, signature, timestamp required' });
    }

    const user = getUser(userId, res);
    if (!user) return undefined;
    if (isClosedBetaEnabled() && !user.betaAccess) {
      return res.status(403).json({ error: 'Используйте закрытый пред-бета flow', code: 'BETA_ACCESS_REQUIRED' });
    }
    if (!isValidSolanaAddress(walletAddress)) {
      return res.status(400).json({ error: 'Invalid Solana wallet address' });
    }

    const ts = Number(timestamp);
    if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > WALLET_LINK_MAX_SKEW_MS) {
      return res.status(400).json({ error: 'Signature timestamp expired', maxSkewMs: WALLET_LINK_MAX_SKEW_MS });
    }
    const message = buildWalletLinkMessage({ userId, timestamp: ts });
    const valid = verifyWalletSignature(message, signature, walletAddress);
    if (!valid) return res.status(401).json({ error: 'Invalid wallet signature' });

    const duplicate = Object.values(users).find(
      (u) => u.id !== userId && u.solana?.walletAddress === walletAddress && u.solana?.walletVerifiedAt,
    );
    if (duplicate) {
      return res.status(409).json({ error: 'This wallet is already linked to another profile' });
    }

    const sol = ensureSolanaUser(user);
    sol.walletAddress = walletAddress;
    sol.walletVerifiedAt = Date.now();
    sol.pendingAuth = null;
    sol.lastWalletLinkMessage = message;
    sol.lastWalletLinkAt = Date.now();

    const bal = await fetchTokenBalance(walletAddress);
    if (bal.ok) {
      sol.tokenBalanceCached = bal.balance;
      sol.lastTokenSyncAt = Date.now();
    }
    saveDataToDisk();
    return res.json({
      ok: true,
      walletAddress,
      linkedAt: sol.walletVerifiedAt,
      message,
      solana: publicSolanaState(user),
      user: publicState(user),
    });
  });

  app.post('/api/wallet/connect', (req, res) => {
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ error: 'userId required' });

    const user = getUser(userId, res);
    if (!user) return undefined;

    if (isClosedBetaEnabled() && !user.inviteCodeId) {
      return res.status(403).json({ error: 'Сначала подтвердите invite code', code: 'INVITE_REQUIRED' });
    }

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

  app.get('/api/solana/balance/:wallet', async (req, res) => {
    const userId = getAuthUserId(req);
    const walletAddress = String(req.params?.wallet || '').trim();
    if (!walletAddress) return res.status(400).json({ error: 'wallet required' });
    if (!isValidSolanaAddress(walletAddress)) return res.status(400).json({ error: 'Invalid wallet address' });

    let linkedUser = null;
    if (userId) {
      const user = getUser(userId, res);
      if (!user) return undefined;
      const sol = ensureSolanaUser(user);
      if (!sol.walletAddress || !sol.walletVerifiedAt) {
        return res.status(403).json({ error: 'Wallet not linked for this user' });
      }
      if (sol.walletAddress !== walletAddress) {
        return res.status(403).json({ error: 'Wallet mismatch for authenticated user' });
      }
      linkedUser = user;
    }

    const bal = await fetchTokenBalance(walletAddress);
    if (bal.ok && linkedUser) {
      const sol = ensureSolanaUser(linkedUser);
      sol.tokenBalanceCached = bal.balance;
      sol.lastTokenSyncAt = Date.now();
      saveDataToDisk();
    }
    return res.json({
      ok: !!bal.ok,
      wallet: walletAddress,
      balance: bal.balance || '0',
      balanceRaw: bal.balanceRaw || '0',
      network: publicSolanaConfig().network,
      tokenSymbol: publicSolanaConfig().tokenSymbol,
      tokenMint: publicSolanaConfig().tokenMint,
      error: bal.ok ? null : bal.error,
      solana: linkedUser ? publicSolanaState(linkedUser) : undefined,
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

  async function handleTokenRewardClaim(req, res) {
    const userId = getAuthUserId(req);
    const { rewardId, battleId, floor, bossAttackId } = req.body || {};
    if (!userId || !rewardId) {
      return res.status(400).json({ error: 'userId and rewardId required', code: 'INVALID_REWARD_REQUEST' });
    }

    const user = getUser(userId, res);
    if (!user) return undefined;
    if (isClosedBetaEnabled() && !user.inviteCodeId) {
      return res.status(403).json({ error: 'Сначала подтвердите invite code', code: 'INVITE_REQUIRED' });
    }
    if (isClosedBetaEnabled() && !user.betaAccess) {
      return res.status(403).json({ error: 'Сначала подтвердите invite code', code: 'BETA_ACCESS_REQUIRED' });
    }
    const sol = ensureSolanaUser(user);
    logRewardClaim('attempt', {
      rewardId,
      userId,
      walletAddress: sol.walletAddress,
      dailyClaimed: totalClaimedToday(user),
    });

    if (antiCheat) {
      const lock = antiCheat.assertActionAllowed(user, 'tokenClaim');
      if (!lock.ok) {
        logRewardClaim('rejected', {
          rewardId, userId, walletAddress: sol.walletAddress, eligibility: false, errorCode: lock.code,
        });
        return res.status(403).json(lock);
      }
    }

    const eligibility = evaluateClaimEligibility(user, rewardId);
    if (!eligibility.ok) {
      logRewardClaim('ineligible', {
        rewardId,
        userId,
        walletAddress: sol.walletAddress,
        eligibility: false,
        alreadyClaimed: eligibility.code === 'ALREADY_CLAIMED',
        dailyClaimed: totalClaimedToday(user),
        errorCode: eligibility.code || 'REWARD_NOT_ELIGIBLE',
      });
      return res.status(400).json({
        error: eligibility.error,
        code: eligibility.code || 'REWARD_NOT_ELIGIBLE',
        rewardId,
        solana: publicSolanaState(user),
      });
    }

    const eventContext = { battleId, floor, bossAttackId };
    const eventCheck = verifyRewardEvent(user, rewardId, eventContext);
    if (!eventCheck.ok) {
      logRewardClaim('event_ineligible', {
        rewardId,
        userId,
        walletAddress: sol.walletAddress,
        eligibility: false,
        dailyClaimed: totalClaimedToday(user),
        errorCode: eventCheck.code || 'REWARD_EVENT_REQUIRED',
      });
      return res.status(400).json({
        error: eventCheck.error,
        code: eventCheck.code || 'REWARD_EVENT_REQUIRED',
        rewardId,
        solana: publicSolanaState(user),
      });
    }

    const claimId = buildClaimIdempotencyKey(rewardId, user, {
      ...eventContext,
      eventId: eventCheck.eventId,
      floor: eventCheck.floor ?? floor,
    });

    if (!sol.pendingClaims) sol.pendingClaims = {};
    const previous = sol.pendingClaims[claimId];
    if (previous?.status === 'confirmed') {
      logRewardClaim('duplicate', {
        rewardId, userId, walletAddress: sol.walletAddress, eligibility: false, alreadyClaimed: true,
        dailyClaimed: totalClaimedToday(user), errorCode: 'ALREADY_CLAIMED',
      });
      return res.status(409).json({ error: 'Награда уже получена', code: 'ALREADY_CLAIMED', rewardId });
    }
    const reservationFresh = previous?.status === 'pending' && Date.now() - (previous.at || 0) < 120_000;
    if (reservationFresh) {
      return res.status(409).json({ error: 'Награда уже отправляется', code: 'CLAIM_IN_PROGRESS', rewardId });
    }
    if (previous?.status === 'failed' || previous?.status === 'pending') {
      antiCheat?.releaseClaim(user, 'token_claim', claimId);
    }

    if (antiCheat) {
      const dup = antiCheat.assertNotClaimed(user, 'token_claim', claimId);
      if (!dup.ok) {
        logRewardClaim('duplicate', {
          rewardId, userId, walletAddress: sol.walletAddress, eligibility: false, alreadyClaimed: true,
          dailyClaimed: totalClaimedToday(user), errorCode: dup.code || 'ALREADY_CLAIMED',
        });
        return res.status(409).json({ ...dup, rewardId });
      }
    }

    const { amount, def } = eligibility;
    const cfg = getSolanaConfig();

    // Persist the reservation before the transfer so concurrent serverless calls cannot pay twice.
    sol.pendingClaims[claimId] = {
      status: 'pending',
      rewardId,
      amount,
      eventId: eventCheck.eventId || null,
      at: Date.now(),
    };

    if (antiCheat) {
      antiCheat.recordClaim(user, 'token_claim', claimId, {
        rewardId,
        amount,
        status: 'pending',
      });
    }
    try {
      await saveDataToDisk(userId);
    } catch (e) {
      delete sol.pendingClaims[claimId];
      antiCheat?.releaseClaim(user, 'token_claim', claimId);
      logRewardClaim('reservation_failed', {
        rewardId, userId, walletAddress: sol.walletAddress, eligibility: true, errorCode: e.code || 'STORAGE_ERROR',
      });
      return res.status(503).json({ error: 'Не удалось сохранить заявку на награду. Повторите ещё раз.', code: e.code || 'STORAGE_ERROR' });
    }

    const transfer = await transferTokensToWallet(sol.walletAddress, amount);
    if (!transfer.ok) {
      sol.pendingClaims[claimId] = { status: 'failed', rewardId, at: Date.now(), error: transfer.error };
      antiCheat?.releaseClaim(user, 'token_claim', claimId);
      await saveDataToDisk(userId);
      logRewardClaim('transfer_failed', {
        rewardId, userId, walletAddress: sol.walletAddress, eligibility: true,
        dailyClaimed: totalClaimedToday(user), errorCode: 'TRANSFER_FAILED',
      });
      return res.status(502).json({
        error: transfer.error || 'Не удалось отправить токены',
        code: 'TRANSFER_FAILED',
        rewardId,
        hint: cfg.isMainnet
          ? 'Проверьте treasury, SOL для комиссий и SOLANA_MAINNET_ENABLED=1'
          : 'Проверьте treasury wallet и devnet SOL для комиссий',
      });
    }

    let entry;
    try {
      entry = recordSuccessfulClaim(user, rewardId, amount, transfer.signature);
      const eventCommit = commitRewardEvent(user, rewardId, eventCheck, transfer.signature);
      sol.pendingClaims[claimId] = {
        status: 'confirmed',
        rewardId,
        amount,
        signature: transfer.signature,
        at: Date.now(),
      };
      antiCheat?.recordClaim(user, 'token_claim', claimId, {
        rewardId,
        amount,
        status: 'confirmed',
        transactionId: transfer.signature,
      });
      if (!eventCommit.ok) {
        console.warn('[reward-claim] event commit warning', eventCommit.code || 'REWARD_EVENT_COMMIT_FAILED');
      }
    } catch (err) {
      sol.pendingClaims[claimId] = {
        status: 'record_failed',
        rewardId,
        signature: transfer.signature,
        error: err.message,
        at: Date.now(),
      };
      await saveDataToDisk(userId);
      logRewardClaim('record_failed', {
        rewardId, userId, walletAddress: sol.walletAddress, eligibility: true,
        signature: transfer.signature, errorCode: 'CLAIM_RECORD_FAILED',
      });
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

    await saveDataToDisk(userId);
    const solanaState = publicSolanaState(user);
    logRewardClaim('confirmed', {
      rewardId,
      userId,
      walletAddress: sol.walletAddress,
      eligibility: true,
      dailyClaimed: totalClaimedToday(user),
      signature: transfer.signature,
    });
    return res.json({
      ok: true,
      rewardId,
      title: def.title,
      amount,
      signature: transfer.signature,
      historyEntry: entry,
      balance: sol.tokenBalanceCached,
      user: publicState(user),
      solana: solanaState,
      reward: solanaState.rewards.find((reward) => reward.id === rewardId) || null,
    });
  }

  app.post('/api/token/claim', handleTokenRewardClaim);
  app.post('/api/solana/rewards/claim', handleTokenRewardClaim);

  app.post('/api/solana/claim', async (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(400).json({ error: 'userId required' });
    const user = getUser(userId, res);
    if (!user) return undefined;
    if (isClosedBetaEnabled() && (!user.betaAccess || !user.walletVerified || user.walletNetwork !== 'devnet')) {
      return res.status(403).json({
        error: 'Требуется одобренный доступ к закрытой пред-бете и подтверждённый Phantom Devnet',
        code: 'BETA_ACCESS_REQUIRED',
      });
    }
    const sol = ensureSolanaUser(user);
    const cfg = getSolanaConfig();
    const cap = Number.isFinite(SOLANA_DAILY_CLAIM_CAP) ? SOLANA_DAILY_CLAIM_CAP : 200;
    const claimAmount = Number.isFinite(SOLANA_DAILY_CLAIM_AMOUNT) ? SOLANA_DAILY_CLAIM_AMOUNT : 20;

    if (!sol.walletAddress || !sol.walletVerifiedAt) {
      return res.status(400).json({ error: 'Wallet is not linked. Link wallet first.' });
    }
    if (!isValidSolanaAddress(sol.walletAddress)) {
      return res.status(400).json({ error: 'Linked wallet is invalid' });
    }
    if (antiCheat) {
      const lock = antiCheat.assertActionAllowed(user, 'tokenClaim');
      if (!lock.ok) return res.status(403).json(lock);
    }

    const day = todayUtcKey();
    if (!sol.dailyDevnetClaims) sol.dailyDevnetClaims = {};
    if (!sol.dailyDevnetClaimHistory) sol.dailyDevnetClaimHistory = [];
    const todayClaim = sol.dailyDevnetClaims[day] || { count: 0, total: 0, signatures: [] };
    const remainingCap = Math.max(0, cap - (todayClaim.total || 0));

    if (todayClaim.count > 0) {
      const waitMs = msUntilNextUtcDay();
      return res.status(400).json({
        ok: false,
        claimedToday: true,
        message: `Already claimed today. Next claim available in ${Math.ceil(waitMs / 1000)}s.`,
        waitMs,
        remainingToday: remainingCap,
        dailyCap: cap,
      });
    }

    if (remainingCap <= 0 || claimAmount > remainingCap) {
      return res.status(400).json({
        ok: false,
        claimedToday: false,
        message: 'Daily claim cap reached',
        remainingToday: remainingCap,
        dailyCap: cap,
      });
    }

    const treasury = await getTreasuryStatus();
    if (!treasury.ok) {
      return res.status(503).json({ error: treasury.error || 'Treasury is not ready' });
    }
    if ((parseFloat(treasury.solBalance || '0') || 0) < 0.001) {
      return res.status(503).json({ error: 'Treasury SOL balance is too low for fees' });
    }
    const treasuryRaw = uiToRawAmount(treasury.tokenBalance || '0', cfg.tokenDecimals);
    const claimRaw = uiToRawAmount(claimAmount, cfg.tokenDecimals);
    if (treasuryRaw < claimRaw) {
      return res.status(503).json({ error: 'Treasury token balance is insufficient' });
    }
    const treasuryKeypair = getTreasuryKeypair();
    if (!treasuryKeypair) {
      return res.status(503).json({ error: 'Treasury key is not configured' });
    }

    const transfer = await transferTokensToWallet(sol.walletAddress, claimAmount);
    if (!transfer.ok) {
      return res.status(502).json({ error: transfer.error || 'Failed to transfer devnet tokens' });
    }

    todayClaim.count += 1;
    todayClaim.total += claimAmount;
    todayClaim.lastAt = Date.now();
    todayClaim.signatures.push(transfer.signature);
    sol.dailyDevnetClaims[day] = todayClaim;
    sol.dailyDevnetClaimHistory.unshift({
      day,
      amount: claimAmount,
      signature: transfer.signature,
      at: Date.now(),
      walletAddress: sol.walletAddress,
    });
    if (sol.dailyDevnetClaimHistory.length > 100) sol.dailyDevnetClaimHistory.length = 100;

    const bal = await fetchTokenBalance(sol.walletAddress);
    if (bal.ok) {
      sol.tokenBalanceCached = bal.balance;
      sol.lastTokenSyncAt = Date.now();
    }
    saveDataToDisk();

    return res.json({
      ok: true,
      network: cfg.network,
      tokenMint: cfg.tokenMint,
      symbol: cfg.tokenSymbol,
      amount: claimAmount,
      signature: transfer.signature,
      claimedToday: true,
      remainingToday: Math.max(0, cap - todayClaim.total),
      dailyCap: cap,
      walletAddress: sol.walletAddress,
      balance: sol.tokenBalanceCached,
      history: sol.dailyDevnetClaimHistory.slice(0, 5),
      solana: publicSolanaState(user),
      user: publicState(user),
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

    if (isClosedBetaEnabled() && user.betaAccess && user.walletVerified) {
      return res.json({
        ok: true,
        bindingPreserved: true,
        message: 'Сессия Phantom отключена. Привязка тестового кошелька сохранена; смена требует подтверждения.',
        user: publicState(user),
        solana: publicSolanaState(user),
      });
    }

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
