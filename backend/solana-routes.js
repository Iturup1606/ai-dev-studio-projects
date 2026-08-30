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
const { getSolanaConfig, getSolanaProductionReadiness } = require('./solana-config');
const { getRealShopConfig } = require('./shop-config');
const {
  ensureSolanaUser,
  evaluateClaimEligibility,
  recordSuccessfulClaim,
  publicSolanaState,
  pendingRewardContext,
} = require('./token-economy');
const { buildClaimIdempotencyKey, verifyRewardEvent, commitRewardEvent } = require('./token-events');
const { reserveDistributedClaim, releaseDistributedClaim } = require('./anti-cheat/distributed-claim');
const storage = require('./storage');

// ── SET NX-дедуп привязки кошелька (паттерн claimPaymentRef в storage.js) ──
// In-memory проверка дубля (`Object.values(users).find(...)`) пуста на холодном
// serverless-инстансе, поэтому в гонке двух запросов один кошелёк мог быть
// привязан к двум профилям. KV-ключ переживает cold start; значение — userId
// владельца. Ключ освобождается при /api/wallet/disconnect.
const WALLET_LINK_CLAIM_PREFIX = 'aob:solana:walletlink:';
const WALLET_LINK_CLAIM_TTL_SEC = 400 * 24 * 60 * 60;

function createWalletLinkClaim(redis) {
  return async function claimWalletLinkKey(walletAddress, userId) {
    try {
      const key = WALLET_LINK_CLAIM_PREFIX + walletAddress;
      const set = await redis.set(key, String(userId), { nx: true, ex: WALLET_LINK_CLAIM_TTL_SEC });
      if (set === 'OK') return { ok: true };
      const owner = await redis.get(key);
      if (owner != null && String(owner) === String(userId)) return { ok: true, alreadyOurs: true };
      return { ok: false, conflict: true, ownerUserId: owner != null ? String(owner) : null };
    } catch (e) {
      // Fail-closed (как claimPaymentRef): без KV дубль привязки не проверить —
      // отказ безопасен, привязка ещё не записана, повторная попытка сработает.
      console.error('⚠️  claimWalletLink:', e.message);
      return { ok: false, code: 'WALLET_LINK_STORAGE_UNAVAILABLE' };
    }
  };
}

async function claimWalletLink(walletAddress, userId) {
  if (!storage.useKv) return { ok: true, mode: 'local' };
  return createWalletLinkClaim(storage.getRedis())(walletAddress, userId);
}

async function releaseWalletLink(walletAddress, userId) {
  if (!storage.useKv || !walletAddress) return;
  try {
    const redis = storage.getRedis();
    const key = WALLET_LINK_CLAIM_PREFIX + walletAddress;
    const owner = await redis.get(key);
    // Чужой ключ не трогаем: кошелёк могли успеть привязать к другому профилю.
    if (owner != null && String(owner) === String(userId)) await redis.del(key);
  } catch (e) {
    console.error('⚠️  releaseWalletLink:', e.message);
  }
}

const AUTH_TTL_MS = 10 * 60 * 1000;
const WALLET_LINK_MAX_SKEW_MS = 10 * 60 * 1000;
const SOLANA_DAILY_CLAIM_CAP = parseInt(process.env.SOLANA_DAILY_CLAIM_CAP || '200', 10);
const SOLANA_DAILY_CLAIM_AMOUNT = Math.min(
  parseInt(process.env.SOLANA_DAILY_CLAIM_AMOUNT || '20', 10),
  SOLANA_DAILY_CLAIM_CAP,
);

function authenticatedUserId(req) {
  return String(req.authenticatedUserId || '').trim();
}

function todayUtcKey() {
  return new Date().toISOString().slice(0, 10);
}

function msUntilNextUtcDay() {
  const now = new Date();
  const next = new Date(now);
  next.setUTCHours(24, 0, 0, 0);
  return Math.max(1000, next.getTime() - now.getTime());
}

function registerSolanaRoutes(app, deps) {
  const { users, saveDataToDisk, publicState, antiCheat } = deps;

  // Точки инъекции для тестов (как deps.claimPaymentRef у telegram-webhook).
  // Без KV (file-mode, один процесс) KV-claim не нужен и ВРЕДЕН: in-memory
  // проверка дубля атомарна только потому, что между ней и записью привязки
  // нет await — лишний await здесь позволил бы двум запросам одного процесса
  // пройти проверку до записи. Поэтому без KV claim-шаг пропускаем полностью.
  const claimWalletLinkFn = deps.claimWalletLink || (storage.useKv ? claimWalletLink : null);
  const releaseWalletLinkFn = deps.releaseWalletLink || releaseWalletLink;

  // SET NX-claim привязки кошелька ПОСЛЕ проверки подписи (чтобы запрос с
  // невалидной подписью не мог «присвоить» ключ чужого кошелька) и ДО записи
  // привязки в профиль. true — можно продолжать, false — ответ уже отправлен.
  async function guardWalletLinkClaim(res, walletAddress, userId, conflictMessage) {
    if (!claimWalletLinkFn) return true;
    const claim = await claimWalletLinkFn(walletAddress, userId);
    if (claim.ok) return true;
    if (claim.conflict) {
      res.status(409).json({ error: conflictMessage });
      return false;
    }
    res.status(503).json({
      error: 'Хранилище привязки кошелька недоступно — повторите попытку',
      code: 'WALLET_LINK_STORAGE_UNAVAILABLE',
    });
    return false;
  }

  function getAuthUserId(req) {
    return authenticatedUserId(req);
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

  // Safe Mainnet readiness — booleans + short treasury only, never RPC URL / secrets.
  app.get('/api/mainnet/readiness', (_req, res) => {
    const cfg = getSolanaConfig();
    const { checks } = getSolanaProductionReadiness();
    const shop = getRealShopConfig();
    res.json({
      network: shop.network,
      rpcConfigured: checks.rpcConfigured,
      tokenMintConfigured: checks.tokenMintConfigured,
      // Shop treasury (REAL_SHOP_TREASURY_ADDRESS) is the single source of truth
      // for USDC/SOL payments — not the BLOOD payout secret key.
      treasuryConfigured: shop.treasuryValid,
      treasuryAddressShort: shop.treasuryAddressShort,
      bloodEnabled: cfg.enabled,
      shopDryRun: shop.dryRun,
    });
  });

  app.get('/api/solana/health', async (_req, res) => {
    const cfg = getSolanaConfig();
    // A. Feature intentionally off (not configured / flag off) → NOT an error.
    //    200 + FEATURE_DISABLED so the browser logs nothing and Error Rate is
    //    unaffected. No RPC URL, keys or secrets in the body.
    if (!cfg.enabled) {
      return res.status(200).json({
        ok: false,
        enabled: false,
        available: false,
        reason: 'FEATURE_DISABLED',
        configured: !!cfg.tokenMint,
        network: cfg.network,
        symbol: cfg.tokenSymbol,
      });
    }
    // B. Feature enabled → probe the real service. A genuine failure is an
    //    outage: 503 with a safe errorCode (no RPC URL / secrets).
    try {
      const treasury = await getTreasuryStatus();
      const treasuryReady = !!(treasury.ok && cfg.payoutsEnabled);
      const payload = {
        ok: true,
        enabled: true,
        available: true,
        configured: true,
        payoutsEnabled: cfg.payoutsEnabled,
        network: cfg.network,
        tokenMint: cfg.tokenMint,
        symbol: cfg.tokenSymbol,
        tokenName: cfg.tokenName,
        decimals: cfg.tokenDecimals,
        treasuryReady,
        // Точные суммы казны из публичного health убраны (WAVE 2-2): раскрытие
        // запасов казны — разведка перед атакой. Флага treasuryReady достаточно;
        // балансы остаются только в admin-контуре за adminAuth.
      };
      if (!treasury.ok && treasury.error) payload.treasuryError = treasury.error;
      if (!cfg.payoutsEnabled) {
        payload.hint = 'Токен настроен. Для выплат добавьте SOLANA_TREASURY_SECRET_KEY';
      }
      return res.status(200).json(payload);
    } catch (e) {
      return res.status(503).json({
        ok: false,
        enabled: true,
        available: false,
        reason: 'SERVICE_UNAVAILABLE',
        errorCode: 'SOLANA_RUNTIME_ERROR',
        network: cfg.network,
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

    // Кросс-инстанс дедуп (SET NX в KV) — in-memory проверка выше пуста на
    // холодном serverless-инстансе. После проверки подписи, до записи в профиль.
    if (!(await guardWalletLinkClaim(res, walletAddress, userId, 'This wallet is already linked to another profile'))) {
      return undefined;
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

    const cfg = publicSolanaConfig();
    if (!cfg.enabled) {
      return res.status(503).json({
        error: 'Web3-функция BLOOD временно недоступна',
        code: 'WEB3_UNAVAILABLE',
        reason: cfg.unavailableReason || null,
      });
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

    // Кросс-инстанс дедуп (SET NX в KV) — in-memory проверка выше пуста на
    // холодном serverless-инстансе. После проверки подписи, до записи в профиль.
    if (!(await guardWalletLinkClaim(res, walletAddress, userId, 'Этот кошелёк уже привязан к другому профилю'))) {
      return undefined;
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
    }

    const bal = await fetchTokenBalance(walletAddress);
    return res.json({
      ok: !!bal.ok,
      wallet: walletAddress,
      balance: bal.balance || '0',
      balanceRaw: bal.balanceRaw || '0',
      network: publicSolanaConfig().network,
      tokenSymbol: publicSolanaConfig().tokenSymbol,
      tokenMint: publicSolanaConfig().tokenMint,
      error: bal.ok ? null : bal.error,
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

    // Safe-disable: no real BLOOD payouts until a Mainnet mint + treasury key are
    // configured. Until then the Web3 claim is temporarily unavailable (no crash).
    const claimCfg = getSolanaConfig();
    if (!claimCfg.payoutsEnabled) {
      return res.status(503).json({
        error: 'Web3-функция BLOOD временно недоступна',
        code: 'WEB3_UNAVAILABLE',
        reason: claimCfg.unavailableReason || 'payouts_disabled',
      });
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

    // Серверный контекст (pendingRewardContext) идёт ПОСЛЕДНИМ и перекрывает
    // клиентские поля body: battleId/floor/bossAttackId из запроса не могут
    // подменить реально записанное сервером игровое событие.
    const eventContext = {
      ...(battleId ? { battleId } : {}),
      ...(floor != null ? { floor } : {}),
      ...(bossAttackId ? { bossAttackId } : {}),
      ...(pendingRewardContext(user, rewardId) || {}),
    };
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

    let reservation;
    try {
      reservation = await reserveDistributedClaim('token_reward', userId, claimId);
    } catch (e) {
      return res.status(503).json({ error: 'Хранилище резервирования выплат недоступно', code: 'CLAIM_STORAGE_UNAVAILABLE' });
    }
    if (!reservation.ok) return res.status(409).json(reservation);

    const sol = ensureSolanaUser(user);
    const { amount, def } = eligibility;
    const cfg = getSolanaConfig();

    // Reserve claim BEFORE on-chain transfer (prevents treasury drain on retry)
    if (!sol.pendingClaims) sol.pendingClaims = {};
    if (sol.pendingClaims[claimId]?.status === 'confirmed') {
      return res.status(400).json({ error: 'Награда уже получена' });
    }
    sol.pendingClaims[claimId] = { status: 'pending', rewardId, amount, at: Date.now() };

    try {
      await saveDataToDisk(userId);
    } catch (e) {
      delete sol.pendingClaims[claimId];
      await releaseDistributedClaim(reservation).catch((relErr) => {
        console.error('⚠️  token claim: не удалось снять резервацию после сбоя сохранения', { userId, claimId, error: relErr.message });
      });
      return res.status(503).json({ error: 'Не удалось зарезервировать выплату', code: 'PERSISTENCE_FAILED' });
    }

    const transfer = await transferTokensToWallet(sol.walletAddress, amount);
    if (!transfer.ok) {
      delete sol.pendingClaims[claimId];
      await releaseDistributedClaim(reservation).catch((relErr) => {
        console.error('⚠️  token claim: не удалось снять резервацию после неудачного трансфера', { userId, claimId, error: relErr.message });
      });
      try { await saveDataToDisk(userId); } catch (saveErr) {
        // Трансфер не прошёл — деньги не потеряны, но откат резервации мог
        // остаться только в памяти: без лога такой сбой невидим.
        console.error('⚠️  token claim: откат резервации не сохранился', { userId, claimId, error: saveErr.message });
      }
      return res.status(502).json({
        error: transfer.error || 'Не удалось отправить токены',
        hint: 'Проверьте Mainnet treasury и наличие SOL для комиссий сети',
      });
    }

    let entry;
    try {
      const committedEvent = commitRewardEvent(user, rewardId, eventContext);
      if (!committedEvent.ok) throw new Error(committedEvent.error || 'Reward event commit failed');
      entry = recordSuccessfulClaim(user, rewardId, amount, transfer.signature);
      sol.pendingClaims[claimId] = {
        status: 'confirmed',
        rewardId,
        amount,
        signature: transfer.signature,
        at: Date.now(),
      };
      if (antiCheat) {
        antiCheat.recordClaim(user, 'token_claim', claimId, {
          rewardId,
          amount,
          status: 'confirmed',
          transactionId: transfer.signature,
        });
      }
    } catch (err) {
      sol.pendingClaims[claimId] = {
        status: 'record_failed',
        rewardId,
        signature: transfer.signature,
        error: err.message,
        at: Date.now(),
      };
      // Токены УЖЕ on-chain: факт выплаты нельзя потерять молча. Логируем всё
      // нужное для ручной сверки по блокчейну (signature + сумма + игрок),
      // плюс критический audit-алерт. KV-резервация остаётся заблокированной —
      // двойная выплата невозможна даже если это сохранение тоже упадёт.
      console.error('🚨 token claim: токены отправлены, но запись награды не удалась', {
        userId, claimId, rewardId, amount, signature: transfer.signature, error: err.message,
      });
      antiCheat?.logSuspicious?.({
        userId,
        action: 'token_claim_record_failed',
        reason: `on-chain выплата без записи награды: ${amount} BLOOD, sig ${transfer.signature}`,
        severity: 'critical',
        meta: { claimId, rewardId, amount, signature: transfer.signature, error: err.message },
      });
      try { await saveDataToDisk(userId); } catch (saveErr) {
        console.error('🚨 token claim: статус record_failed НЕ сохранился', {
          userId, claimId, signature: transfer.signature, error: saveErr.message,
        });
      }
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

    try {
      await saveDataToDisk(userId);
    } catch (e) {
      return res.status(500).json({
        error: 'Токены отправлены, но подтверждение не сохранено — обратитесь в поддержку',
        signature: transfer.signature,
        code: 'CLAIM_RECORD_FAILED',
      });
    }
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

  app.post('/api/solana/claim', async (req, res) => {
    const userId = getAuthUserId(req);
    if (!userId) return res.status(400).json({ error: 'userId required' });
    const user = getUser(userId, res);
    if (!user) return undefined;
    const sol = ensureSolanaUser(user);
    const cfg = getSolanaConfig();

    // Safe-disable: no real BLOOD payouts until a Mainnet mint + treasury key exist.
    if (!cfg.payoutsEnabled) {
      return res.status(503).json({
        error: 'Web3-функция BLOOD временно недоступна',
        code: 'WEB3_UNAVAILABLE',
        reason: cfg.unavailableReason || 'payouts_disabled',
      });
    }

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

    let reservation;
    try {
      reservation = await reserveDistributedClaim('solana_daily', userId, day, { ttlSec: Math.ceil(msUntilNextUtcDay() / 1000) + 60 });
    } catch (e) {
      return res.status(503).json({ error: 'Хранилище резервирования выплат недоступно', code: 'CLAIM_STORAGE_UNAVAILABLE' });
    }
    if (!reservation.ok) {
      return res.status(409).json({ ...reservation, claimedToday: true, waitMs: msUntilNextUtcDay() });
    }

    const transfer = await transferTokensToWallet(sol.walletAddress, claimAmount);
    if (!transfer.ok) {
      await releaseDistributedClaim(reservation).catch(() => {});
      return res.status(502).json({ error: transfer.error || 'Failed to transfer tokens' });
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
    try {
      await saveDataToDisk(userId);
    } catch (e) {
      return res.status(500).json({
        error: 'Токены отправлены, но подтверждение не сохранено — обратитесь в поддержку',
        signature: transfer.signature,
        code: 'CLAIM_RECORD_FAILED',
      });
    }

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

  app.post('/api/wallet/disconnect', async (req, res) => {
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ error: 'userId required' });

    const user = getUser(userId, res);
    if (!user) return undefined;

    const sol = ensureSolanaUser(user);
    const prevWallet = sol.walletAddress;
    sol.walletAddress = null;
    sol.walletVerifiedAt = null;
    sol.pendingAuth = null;
    sol.tokenBalanceCached = '0';
    sol.lastTokenSyncAt = null;

    // Освобождаем SET NX-ключ привязки (только если владелец — этот профиль),
    // иначе кошелёк нельзя было бы привязать к другому профилю до TTL ключа.
    await releaseWalletLinkFn(prevWallet, userId);

    saveDataToDisk();
    return res.json({ ok: true, user: publicState(user), solana: publicSolanaState(user) });
  });
}

module.exports = {
  registerSolanaRoutes,
  authenticatedUserId,
  // Экспортировано для тестов (дедуп привязки кошелька).
  createWalletLinkClaim,
  claimWalletLink,
  releaseWalletLink,
  WALLET_LINK_CLAIM_PREFIX,
};
