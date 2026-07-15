/**
 * Real-money shop API — Mainnet USDC/SOL, separate from BLOOD devnet.
 */
const { publicRealShopConfig, getRealShopConfig } = require('./shop-config');
const { listPublicCatalog, getRealShopProduct, isCryptoProduct } = require('./shop-catalog');
const {
  createOrder,
  getOrder,
  findOrderByTxSignature,
  markOrderConfirmed,
  markOrderFulfilled,
  markOrderFailed,
  listUserOrders,
  publicOrderPayload,
} = require('./shop-orders');
const { verifyMainnetPayment, verifyDryRunPayment, extractMemos } = require('./shop-payment-service');
const { parseMemoOrderId } = require('./shop-orders');
const {
  canPurchaseProduct, fulfillRealShopOrder, ensureRealShopUserFields, isOrderGranted,
  publicPurchaseHistory,
} = require('./shop-fulfillment');
const storage = require('./storage');
const { listUserOrderIds, scanShopOrderIds } = storage;
const { adminAuth } = require('./anti-cheat');
const { getBetaConfig } = require('./beta-config');
const { reserveDistributedClaim, releaseDistributedClaim } = require('./anti-cheat/distributed-claim');

/** First/last chars only — never a full signature/address in logs or payloads. */
function shortSig(sig) {
  const s = String(sig || '');
  return s.length >= 12 ? `${s.slice(0, 6)}…${s.slice(-6)}` : (s || '—');
}
function shortUser(id) {
  const s = String(id || '');
  return s.length >= 8 ? `${s.slice(0, 5)}…${s.slice(-3)}` : (s || '—');
}

const RESOURCE_KEYS = ['gold', 'wood', 'stone', 'iron', 'crystals', 'summonCards'];

/**
 * Grant → AWAIT persist → READ BACK from KV → prove the reward landed, and only
 * then report success so the caller can mark the order fulfilled.
 *
 * Root-cause fix: previously the profile save was fire-and-forget. On Vercel
 * serverless the function froze after responding, dropping the KV write (reward
 * AND notification live on the user object) while markOrderFulfilled — separately
 * awaited — still persisted. Result: money taken, order 'fulfilled', profile
 * unchanged. We now AWAIT saveDataToDisk and re-read the profile to confirm the
 * grant is durable before finalizing; otherwise we return reconciliation_required
 * and leave the order recoverable (never falsely fulfilled).
 */
async function grantPersistVerify(order, product, user, deps, log) {
  const { antiCheat: ac, saveDataToDisk } = deps;
  const userId = order.userId;
  const beforeRes = { ...(user.resources || {}) };
  if (log) log.grantStarted = true;

  const fulfill = fulfillRealShopOrder(user, order, product, ac, log?.requestId, deps.rewardDeps || {});
  if (!fulfill.ok) {
    if (log) log.grantResult = 'failed';
    return { ok: false, stage: 'granting', reason: fulfill.error };
  }
  if (log) {
    log.grantResult = fulfill.alreadyGranted ? 'already_granted' : 'granted';
    log.grantedItems = Object.keys(fulfill.granted || {});
  }
  try {
    const sig = order.txSignature || order.transactionSignature;
    if (sig) ac.recordClaim(user, 'real_shop', sig, {
      orderId: order.orderId, productId: order.productId, currency: order.currency, amount: order.amount,
    });
  } catch { /* ledger is advisory */ }

  // AWAIT the persist — do not treat a non-throwing call as a durable save.
  try {
    await saveDataToDisk(userId);
  } catch (e) {
    if (log) log.kvSaveResult = `error:${e.message}`;
    return { ok: false, stage: 'reconciliation_required', reason: `kv_save_failed:${e.message}`, granted: fulfill.granted };
  }

  // READ BACK from KV and prove this order's grant is durable. fulfilledOrderIds
  // is a universal proof (set inside fulfill, persisted with the whole profile).
  let persisted = null;
  if (storage.useKv) {
    try { persisted = await storage.loadUser(userId); } catch { /* treated as unverified */ }
    const proven = persisted
      && Array.isArray(persisted.fulfilledOrderIds)
      && persisted.fulfilledOrderIds.includes(order.orderId);
    if (log) {
      log.kvSaveResult = proven ? 'verified' : 'unverified';
      // Prove specific resource values actually changed in KV (safe numbers only).
      log.resourceCheck = RESOURCE_KEYS
        .filter((k) => (product.reward || {})[k])
        .map((k) => ({
          k,
          before: beforeRes[k] || 0,
          expected: (beforeRes[k] || 0) + (product.reward[k] || 0),
          after: (persisted?.resources || {})[k] || 0,
        }));
    }
    if (!proven) {
      return { ok: false, stage: 'reconciliation_required', reason: 'readback_missing', granted: fulfill.granted };
    }
  } else if (log) {
    log.kvSaveResult = 'local_no_kv';
  }

  return { ok: true, stage: 'fulfilled', granted: fulfill.granted, alreadyGranted: !!fulfill.alreadyGranted };
}

/** The sanitized success-notification for one order (for the modal). */
function noticeForOrder(user, orderId) {
  return publicPurchaseHistory(user).find((h) => h.orderId === orderId) || null;
}

/**
 * Reconcile a user's paid-but-unfulfilled orders (self-heal). Finds their orders
 * via the per-user KV index, plus a ONE-TIME bounded SCAN fallback for orders
 * created before the index existed, and grants any confirmed order whose reward
 * was never delivered. Idempotent — never double-grants.
 */
async function reconcileUserOrders(user, userId, deps) {
  const { saveDataToDisk } = deps;
  ensureRealShopUserFields(user);
  const indexIds = await listUserOrderIds(userId);
  const ids = new Set(indexIds);

  // Legacy recovery: scan ALL order keys once per user for pre-index orders.
  // Gated by a version flag so every player re-scans exactly once after this
  // deploy (to recover orders lost before the index existed), then never again —
  // bounding the cost of the full SCAN.
  let scanCount = -1;
  if (!user.shopReconcileScanV2) {
    const all = await scanShopOrderIds({ max: 5000 });
    scanCount = all.length;
    for (const id of all) {
      const o = await getOrder(id);
      if (o && o.userId === userId) ids.add(id);
    }
    user.shopReconcileScanV2 = Date.now();
    user.shopReconcileScannedAt = Date.now();
  }

  // Safe diagnostic snapshot — short ids only, no signatures/wallets/secrets.
  const seen = [];
  const reconciled = [];
  for (const orderId of ids) {
    const order = await getOrder(orderId);
    if (!order || order.userId !== userId) continue;
    const alreadyGranted = isOrderGranted(user, orderId);
    const paid = !!(order.txSignature || order.transactionSignature) || order.status === 'confirmed';
    seen.push({
      o: shortSig(orderId),
      st: order.status,
      pid: order.productId,
      usd: order.finalPriceUsd ?? order.priceUsd ?? null,
      cur: order.currency,
      paid,
      granted: alreadyGranted,
    });
    // Only paid orders can be granted here (pending/never-verified need on-chain proof).
    if (!paid) continue;

    // Reward already present → just make sure the order is flagged fulfilled.
    if (alreadyGranted) {
      if (order.status !== 'fulfilled') {
        await markOrderFulfilled(orderId);
        reconciled.push({ orderId, productId: order.productId, result: 'finalized' });
      }
      continue;
    }
    // Paid but reward NOT actually in the profile — this includes orders the old
    // fire-and-forget save falsely marked 'fulfilled'. Re-grant idempotently.
    const product = getRealShopProduct(order.productId);
    if (!product) { await markOrderFailed(orderId, 'product_missing'); continue; }

    const olog = {};
    const done = await grantPersistVerify(order, product, user, deps, olog);
    if (!done.ok) {
      reconciled.push({ orderId, productId: order.productId, result: 'reconcile_pending', reason: done.reason });
      continue;
    }
    await markOrderFulfilled(orderId); // only after proven-persisted grant
    reconciled.push({
      orderId, productId: order.productId, result: 'granted',
      granted: done.granted,
      // Proof: exact resource values before → expected → after (from KV read-back).
      resourceCheck: olog.resourceCheck || null,
      kvSaveResult: olog.kvSaveResult || null,
    });
  }

  console.log('[shop-reconcile]', JSON.stringify({
    userIdShort: shortUser(userId),
    indexCount: indexIds.length,
    scanCount,
    userOrders: seen,
    grantedCount: reconciled.filter((r) => r.result === 'granted').length,
    finalizedCount: reconciled.filter((r) => r.result === 'finalized').length,
    // Per-restored-order proof: productId, gold/wood before→expected→after (KV read-back).
    restored: reconciled
      .filter((r) => r.result === 'granted')
      .map((r) => ({ o: shortSig(r.orderId), pid: r.productId, resourceCheck: r.resourceCheck, kv: r.kvSaveResult })),
  }));
  return reconciled;
}

/**
 * Find the on-chain signature that paid a pending order — the treasury's recent
 * transactions are searched for one carrying this order's memo, time-windowed
 * around the order's creation so only a handful of txs are fetched. Recovers the
 * case where the player paid but /confirm never completed (mobile redirect /
 * quote expiry), leaving the order 'pending' with no signature.
 */
async function findTreasuryPaymentSignature(order, cfg) {
  if (!cfg.rpcUrl || !order?.recipientAddress) return null;
  const { Connection, PublicKey } = require('@solana/web3.js');
  const conn = new Connection(cfg.rpcUrl, 'confirmed');
  const treasury = new PublicKey(order.recipientAddress);
  const sigInfos = await conn.getSignaturesForAddress(treasury, { limit: 200 });
  const created = Math.floor((order.createdAt || Date.now()) / 1000);
  const lo = created - 300;      // 5 min before order creation
  const hi = created + 6 * 3600; // up to 6h after (generous)
  const candidates = sigInfos
    .filter((s) => !s.err && (!s.blockTime || (s.blockTime >= lo && s.blockTime <= hi)))
    .slice(0, 48);
  const txs = await parseTxsInBatches(conn, candidates.map((s) => s.signature));
  for (let i = 0; i < txs.length; i += 1) {
    if (!txs[i]) continue;
    const oid = extractMemos(txs[i]).map(parseMemoOrderId).find(Boolean);
    if (oid === order.orderId) return candidates[i].signature;
  }
  return null;
}

/**
 * Diagnostic: list recent shop payments actually landing on the treasury (by
 * memo), cross-referenced with KV order records. Reveals payments bound to a
 * DIFFERENT userId (guest changed after a Phantom redirect). On-chain data is
 * public; we log only short ids + amounts, never wallets/signatures in full.
 */
async function parseTxsInBatches(conn, signatures, batch = 8) {
  const out = [];
  for (let i = 0; i < signatures.length; i += batch) {
    const slice = signatures.slice(i, i + batch);
    /* eslint-disable no-await-in-loop */
    const parsed = await Promise.all(slice.map((sig) =>
      conn.getParsedTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' }).catch(() => null)));
    out.push(...parsed);
  }
  return out;
}

async function logTreasuryShopMemos(cfg, contextUserShort, max = 50, addressOverride = null) {
  try {
    const addr = addressOverride || cfg.treasuryAddress;
    if (!cfg.rpcUrl || !addr) return [];
    const { Connection, PublicKey } = require('@solana/web3.js');
    const conn = new Connection(cfg.rpcUrl, 'confirmed');
    const treasury = new PublicKey(addr);
    const sigInfos = (await conn.getSignaturesForAddress(treasury, { limit: max })).filter((s) => !s.err);
    const txs = await parseTxsInBatches(conn, sigInfos.map((s) => s.signature));
    const found = [];
    for (let i = 0; i < txs.length; i += 1) {
      const tx = txs[i];
      if (!tx) continue;
      const oid = extractMemos(tx).map(parseMemoOrderId).find(Boolean);
      if (!oid) continue;
      const order = await getOrder(oid);
      found.push({
        o: shortSig(oid),
        tx: shortSig(sigInfos[i].signature),
        t: sigInfos[i].blockTime || null,
        inKv: !!order,
        st: order?.status || null,
        u: order ? shortUser(order.userId) : null,
        mine: order ? (shortUser(order.userId) === contextUserShort) : null,
      });
    }
    console.log('[shop-treasury-scan]', JSON.stringify({
      context: contextUserShort, sigCount: sigInfos.length, memoCount: found.length, payments: found,
    }));
    found.sigCount = sigInfos.length;
    return found;
  } catch (e) {
    console.error('[shop-treasury-scan] error', e.message);
    const empty = [];
    empty.sigCount = -1;
    return empty;
  }
}

/** Treasury SOL balance + recent tx count — proves whether any money arrived. */
async function treasuryBalanceInfo(cfg, addressOverride = null) {
  try {
    const addr = addressOverride || cfg.treasuryAddress;
    if (!cfg.rpcUrl || !addr) return null;
    const { Connection, PublicKey } = require('@solana/web3.js');
    const conn = new Connection(cfg.rpcUrl, 'confirmed');
    const treasury = new PublicKey(addr);
    const [lamports, sigs] = await Promise.all([
      conn.getBalance(treasury),
      conn.getSignaturesForAddress(treasury, { limit: 1000 }),
    ]);
    return { solBalance: lamports / 1e9, recentTxCount: sigs.length, oldestBlockTime: sigs.length ? sigs[sigs.length - 1].blockTime : null };
  } catch (e) {
    return { error: e.message };
  }
}

/**
 * Recover a user's PAID-but-'pending' orders (no stored signature) by locating
 * the on-chain payment and running the verified grant pipeline. Idempotent and
 * never re-charges. Returns a safe summary for logging/response.
 */
async function recoverPendingOrders(user, userId, deps) {
  const cfg = getRealShopConfig();
  if (cfg.network !== 'mainnet-beta' || !cfg.rpcUrl) return [];
  const ids = new Set(await listUserOrderIds(userId));
  const out = [];
  for (const orderId of ids) {
    const order = await getOrder(orderId);
    if (!order || order.userId !== userId) continue;
    if (order.status !== 'pending') continue;               // only stuck-pending
    if (order.txSignature || order.transactionSignature) continue;
    const product = getRealShopProduct(order.productId);
    if (!product) continue;

    order.reconcileAttempts = (order.reconcileAttempts || 0) + 1;
    let sig = null;
    try {
      sig = await findTreasuryPaymentSignature(order, cfg);
    } catch (e) {
      out.push({ o: shortSig(orderId), pid: order.productId, result: 'search_error', reason: e.message });
      continue;
    }
    if (!sig) { out.push({ o: shortSig(orderId), pid: order.productId, result: 'no_onchain_payment' }); continue; }

    // A signature already tied to a different order must never be reused.
    const existingByTx = findOrderByTxSignature(sig);
    if (existingByTx && existingByTx.orderId !== orderId) {
      out.push({ o: shortSig(orderId), pid: order.productId, result: 'sig_used_by_other' });
      continue;
    }
    const verified = await verifyMainnetPayment(order, sig, { skipAgeCheck: true });
    if (!verified.ok) { out.push({ o: shortSig(orderId), pid: order.productId, result: 'verify_failed', reason: verified.error }); continue; }

    const reservation = await reserveDistributedClaim('real_shop_tx', '_global', sig, { ttlSec: 90 * 24 * 60 * 60 });
    // If reservation fails but no other order owns the sig, it's our own prior
    // attempt — proceed. Otherwise skip to avoid double-processing.
    if (!reservation.ok && existingByTx && existingByTx.orderId !== orderId) {
      out.push({ o: shortSig(orderId), pid: order.productId, result: 'claim_conflict' });
      continue;
    }
    await markOrderConfirmed(orderId, {
      txSignature: sig,
      walletAddress: verified.payerAddress,
      receivedAmount: verified.receivedRaw,
      force: true,
    });
    const confirmed = await getOrder(orderId);
    const olog = {};
    const done = await grantPersistVerify(confirmed || order, product, user, deps, olog);
    if (!done.ok) {
      out.push({ o: shortSig(orderId), pid: order.productId, result: 'grant_pending', reason: done.reason });
      continue;
    }
    await markOrderFulfilled(orderId);
    out.push({
      orderId, o: shortSig(orderId), pid: order.productId, result: 'recovered',
      txShort: shortSig(sig), resourceCheck: olog.resourceCheck || null, kv: olog.kvSaveResult || null,
    });
  }
  if (out.length) {
    console.log('[shop-recover-onchain]', JSON.stringify({ userIdShort: shortUser(userId), results: out }));
  }
  // If a pending order had no matching payment, scan the treasury so we can see
  // where the real payments actually went (e.g. a different guest userId).
  if (out.some((r) => r.result === 'no_onchain_payment')) {
    const cfg2 = getRealShopConfig();
    await logTreasuryShopMemos(cfg2, shortUser(userId));
  }
  return out;
}

function shortWallet(addr) {
  const s = String(addr || '');
  return s.length >= 8 ? `${s.slice(0, 4)}…${s.slice(-4)}` : (s || '—');
}

// Provider label only — never the RPC URL or its API key.
function rpcProviderName(rpcUrl) {
  const u = String(rpcUrl || '').toLowerCase();
  if (u.includes('helius')) return 'helius';
  if (u.includes('quicknode')) return 'quicknode';
  if (u.includes('alchemy')) return 'alchemy';
  if (u.includes('triton') || u.includes('rpcpool')) return 'triton';
  if (u.includes('api.mainnet-beta.solana.com')) return 'solana-public';
  return u ? 'custom' : 'none';
}

/** Map a raw simulation result to a precise, safe player-facing message. */
function mapSimulationError(value, currency) {
  const logs = (Array.isArray(value?.logs) ? value.logs : []).join(' ').toLowerCase();
  const errStr = JSON.stringify(value?.err || '').toLowerCase();
  if (errStr.includes('blockhashnotfound') || logs.includes('blockhash not found')) {
    return 'Не удалось получить актуальный blockhash. Попробуйте снова.';
  }
  if (errStr.includes('insufficientfundsforrent')
    || errStr.includes('accountnotfound') // fee payer never funded → no SOL
    || logs.includes('insufficient lamports')
    || logs.includes('insufficient funds for fee')
    || logs.includes('attempt to debit an account but found no record of a prior credit')) {
    return 'Недостаточно SOL для покупки и комиссии.';
  }
  if (logs.includes('insufficient funds')) {
    return currency === 'USDC' ? 'Недостаточно USDC.' : 'Недостаточно SOL для покупки и комиссии.';
  }
  return 'Транзакция не прошла проверку. Проверьте баланс и сеть (Solana Mainnet).';
}

// Raw JSON-RPC simulate: sigVerify:false (unsigned) + replaceRecentBlockhash:true
// (a slightly stale client blockhash must not fail the pre-flight check).
async function rpcSimulateTransaction(rpcUrl, base64Tx) {
  const resp = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'simulateTransaction',
      params: [base64Tx, { sigVerify: false, replaceRecentBlockhash: true, encoding: 'base64', commitment: 'confirmed' }],
    }),
  });
  return resp.json();
}

function registerRealShopRoutes(app, deps) {
  const { users, saveDataToDisk, publicState, antiCheat: ac, getVipProgress } = deps;

  app.get('/api/real-shop/catalog', async (_req, res) => {
    const cfg = getRealShopConfig();
    const beta = getBetaConfig();
    // Indicative SOL/USD rate so the UI can preview "≈ X SOL". The AUTHORITATIVE
    // rate is fetched and locked per-order in createOrder — this is display only,
    // so a failure here must never block the catalog.
    let solUsdPrice = null;
    if (cfg.solEnabled) {
      try {
        const { getSolUsdPrice } = require('./sol-price-service');
        solUsdPrice = (await getSolUsdPrice()).price;
      } catch { /* display-only; ignore */ }
    }
    res.json({
      ...publicRealShopConfig(),
      solUsdPrice,
      beta: {
        purchasesCarryOver: beta.purchasesCarryOver,
        battlePassCarryMode: beta.battlePassCarryMode,
        battlePassCarryModes: beta.battlePassCarryModes,
      },
      products: listPublicCatalog(),
      categories: [
        { id: 'special_offers', label: 'Специальные предложения' },
        { id: 'starter', label: 'Стартовые наборы' },
        { id: 'diamonds', label: 'Алмазы' },
        { id: 'season_pass', label: 'Сезонные пропуски' },
        { id: 'battle_pass', label: 'Боевой пропуск' },
        { id: 'hero_packs', label: 'Наборы героев' },
        { id: 'chests', label: 'Сундуки' },
        { id: 'resources', label: 'Ресурсы' },
        { id: 'cosmetics', label: 'Косметика' },
        { id: 'vip', label: 'VIP' },
        { id: 'founder', label: 'Founder Pack' },
      ],
    });
  });

  // Lightweight live SOL/USD rate for the storefront to poll so the displayed
  // "≈ X SOL" stays current. Display-only and best-effort: the AUTHORITATIVE rate
  // is always fetched fresh and locked per-order in createOrder.
  app.get('/api/real-shop/sol-price', async (_req, res) => {
    const cfg = getRealShopConfig();
    if (!cfg.solEnabled) return res.json({ solUsdPrice: null, updatedAt: null });
    try {
      const { getSolUsdPrice } = require('./sol-price-service');
      const r = await getSolUsdPrice();
      res.json({ solUsdPrice: r.price, updatedAt: r.at });
    } catch {
      res.json({ solUsdPrice: null, updatedAt: null });
    }
  });

  // Order status — for mobile deeplink polling after wallet confirmation.
  // Scoped by order ownership: a player may only read their own orders.
  app.get('/api/real-shop/order/:orderId', async (req, res) => {
    const order = await getOrder(req.params.orderId);
    if (!order) return res.status(404).json({ error: 'Заказ не найден' });
    if (order.userId !== req.authenticatedUserId) {
      return res.status(403).json({ error: 'Заказ принадлежит другому игроку' });
    }
    res.json({ order: publicOrderPayload(order) });
  });

  // Permanent purchase registry — survives refresh, redeploy and season migration.
  app.get('/api/real-shop/purchases/:userId', (req, res) => {
    const user = users[req.params.userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    ensureRealShopUserFields(user);
    const history = publicPurchaseHistory(user);
    res.json({
      permanentPurchases: user.permanentPurchases,
      // Sanitized, player-safe history for the profile "История покупок" section.
      history,
      // Not-yet-shown success notifications (persisted across reload/re-login).
      pendingNotices: history.filter((h) => !h.notified),
      purchasedDiamonds: user.purchasedDiamonds,
      battlePassOwnership: user.battlePassOwnership,
      purchasedCosmetics: user.purchasedCosmetics,
      purchasedBundles: user.purchasedBundles,
    });
  });

  app.get('/api/real-shop/orders/:userId', (req, res) => {
    const user = users[req.params.userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    res.json({ orders: listUserOrders(req.params.userId) });
  });

  app.post('/api/real-shop/orders', async (req, res) => {
    const { userId, productId, currency } = req.body;
    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });

    const cfg = getRealShopConfig();
    if (!cfg.paymentsReady) {
      return res.status(503).json({
        error: 'Real shop не настроен',
        code: 'REAL_SHOP_DISABLED',
        hint: 'Задайте REAL_SHOP_ENABLED=1, REAL_SHOP_RPC_URL, REAL_SHOP_TREASURY_ADDRESS',
      });
    }

    const product = getRealShopProduct(productId);
    if (!product) return res.status(400).json({ error: 'Товар не найден' });

    if (!isCryptoProduct(product)) {
      return res.status(400).json({ error: 'Этот товар покупается за алмазы в игре' });
    }

    const eligible = canPurchaseProduct(user, product);
    if (!eligible.ok) return res.status(400).json({ error: eligible.error });

    const cur = String(currency || 'USDC').toUpperCase();
    if (!['USDC', 'SOL'].includes(cur)) {
      return res.status(400).json({ error: 'Поддерживаются USDC и SOL' });
    }

    // Lord level comes from the SERVER-SIDE persisted profile (KV), never the
    // request body — a client cannot spoof it. No order is created below the gate.
    const lordLevel = user.lordLevel || 1;
    const result = await createOrder({ userId, productId, currency: cur, lordLevel });
    if (!result.ok) {
      if (result.code === 'SHOP_LEVEL_REQUIRED') return res.status(403).json(result);
      return res.status(400).json(result);
    }

    res.json({
      order: publicOrderPayload(result.order),
      payment: {
        recipientAddress: result.order.recipientAddress,
        amount: result.order.amount,
        amountRaw: result.order.amountRaw,
        currency: result.order.currency,
        usdcMint: result.order.usdcMint,
        memo: result.order.memo,
        network: result.order.network,
        rpcUrl: cfg.rpcUrl,
        dryRun: cfg.dryRun,
      },
    });
  });

  // Pre-flight RPC simulation. The frontend MUST call this and receive
  // { ok: true } before opening the wallet. We never hand a transaction that
  // would fail on-chain to Phantom/Backpack/Solflare — a failing simulation is
  // exactly what trips wallet security scanners ("this dApp may be malicious").
  app.post('/api/real-shop/simulate', async (req, res) => {
    // Note: no walletAddress in the body — the anti-cheat client guard forbids it
    // on this route; the buyer wallet is read from the transaction fee payer below.
    const { userId, orderId, transaction } = req.body || {};
    const user = users[userId];
    if (!user) return res.status(404).json({ ok: false, error: 'not found' });

    const order = await getOrder(orderId);
    if (!order) return res.status(404).json({ ok: false, error: 'Заказ не найден. Обновите магазин и попробуйте снова.' });
    if (order.userId !== userId) return res.status(403).json({ ok: false, error: 'Заказ принадлежит другому игроку' });

    const cfg = getRealShopConfig();
    // (1) mainnet-beta only, (2) recipient exactly the configured treasury,
    // (3-5) RPC comes only from REAL_SHOP_RPC_URL (Helius) — no public fallback, no devnet.
    if (cfg.network !== 'mainnet-beta' || order.network !== 'mainnet-beta') {
      return res.status(400).json({ ok: false, error: 'Оплата доступна только в сети Solana Mainnet.' });
    }
    if (!cfg.treasuryValid || !cfg.treasuryAddress || order.recipientAddress !== cfg.treasuryAddress) {
      return res.status(400).json({ ok: false, error: 'Платёжный сервис временно недоступен.' });
    }
    if (!cfg.rpcUrl) {
      console.error('[shop-simulate] REAL_SHOP_RPC_URL not configured');
      return res.status(400).json({ ok: false, error: 'Платёжный сервис временно недоступен.' });
    }
    if (!transaction || typeof transaction !== 'string') {
      return res.status(400).json({ ok: false, error: 'Не удалось подготовить платёж. Попробуйте снова.' });
    }

    // Safe structured log for the shop purchase (never RPC URL, API key or secrets).
    const log = {
      componentName: 'RealShopPanel',
      productId: order.productId,
      orderId,
      buyerWalletShort: '—',
      currency: order.currency,
      expectedAmount: order.expectedAmount,
      treasuryShort: cfg.treasuryAddressShort,
      network: cfg.network,
      rpcProvider: rpcProviderName(cfg.rpcUrl),
      transactionSize: 0,
    };

    try {
      const { Transaction } = require('@solana/web3.js');
      const raw = Buffer.from(transaction, 'base64');
      log.transactionSize = raw.length;
      const tx = Transaction.from(raw);
      log.feePayerSet = !!tx.feePayer;
      log.buyerWalletShort = tx.feePayer ? shortWallet(tx.feePayer.toBase58()) : '—';
      log.blockhashReceived = !!tx.recentBlockhash;
      log.signerCount = (tx.signatures || []).length;
      log.instructionProgram = (tx.instructions || []).map((i) => i.programId.toBase58().slice(0, 6)).join(',');

      // The orderId MUST travel in the transaction memo. A missing/mismatched memo
      // is a payment PREPARATION failure — refuse here, before the wallet opens,
      // instead of taking money and failing at /confirm.
      const MEMO_PID = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
      const memoIx = (tx.instructions || []).find((i) => i.programId.toBase58() === MEMO_PID);
      const memoText = memoIx ? Buffer.from(memoIx.data).toString('utf8') : '';
      const builtOrderId = parseMemoOrderId(memoText);
      log.memoPresent = !!memoIx;
      log.memoOrderId = builtOrderId || null;
      if (!memoIx || builtOrderId !== orderId) {
        log.expectedOrderId = orderId;
        log.expectedMemo = order.memo;
        console.error('[shop-simulate][memo-missing]', JSON.stringify(log));
        return res.status(400).json({
          ok: false,
          code: 'MEMO_MISSING_AT_BUILD',
          error: 'Не удалось подготовить платёж: в транзакции нет идентификатора заказа. Обновите страницу и попробуйте снова.',
        });
      }

      const rpcJson = await rpcSimulateTransaction(cfg.rpcUrl, transaction);
      const value = rpcJson?.result?.value;
      if (rpcJson?.error) {
        log.simulationOk = false;
        log.simulationErrorCode = 'rpc_error';
        console.error('[shop-simulate]', JSON.stringify(log), 'rpc:', JSON.stringify(rpcJson.error).slice(0, 300));
        return res.status(400).json({ ok: false, error: 'Платёжный сервис временно недоступен.' });
      }
      if (value?.err) {
        log.simulationOk = false;
        log.simulationErrorCode = typeof value.err === 'string' ? value.err : JSON.stringify(value.err);
        log.simulationLogs = (value.logs || []).slice(-8);
        console.error('[shop-simulate]', JSON.stringify(log));
        return res.status(400).json({ ok: false, error: mapSimulationError(value, order.currency) });
      }
      log.simulationOk = true;
      console.log('[shop-simulate] ok', JSON.stringify({
        orderId, currency: order.currency, size: log.transactionSize, buyerWallet: log.buyerWalletShort, rpcProvider: log.rpcProvider,
      }));
      return res.json({ ok: true });
    } catch (e) {
      log.simulationOk = false;
      log.simulationErrorCode = 'exception';
      console.error('[shop-simulate]', JSON.stringify(log), 'exception:', e.message);
      return res.status(400).json({ ok: false, error: 'Не удалось подготовить платёж. Попробуйте снова.' });
    }
  });

  app.post('/api/real-shop/orders/:orderId/confirm', async (req, res) => {
    const { orderId } = req.params;
    const { userId, txSignature, walletAddress, dryRun: dryRunRequested } = req.body;

    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });

    const order = await getOrder(orderId);
    if (!order) return res.status(404).json({ error: 'Заказ не найден' });
    if (order.userId !== userId) return res.status(403).json({ error: 'Заказ принадлежит другому игроку' });

    const cfg = getRealShopConfig();
    const requestId = req.securityContext?.requestId;
    const product = getRealShopProduct(order.productId);

    // Safe structured log — short ids only, never secrets/full signatures.
    const log = {
      componentName: 'RealShopConfirm',
      orderId,
      userIdShort: shortUser(userId),
      productId: order.productId,
      productType: order.category,
      txSignatureShort: shortSig(txSignature || order.txSignature),
      txConfirmed: false,
      rewardMappingFound: !!product,
      grantStarted: false,
      grantResult: null,
      kvSaveResult: null,
      fulfilled: false,
      grantedItems: null,
      reconcileAttempt: false,
      requestId,
    };

    // Truly fulfilled AND the reward is durably in the profile → idempotent success.
    const rewardInProfile = isOrderGranted(user, orderId);
    if (order.status === 'fulfilled' && rewardInProfile) {
      log.fulfilled = true;
      console.log('[shop-confirm]', JSON.stringify(log));
      return res.json({
        ok: true, alreadyFulfilled: true, orderId,
        statusMessage: 'Товар начислен', stage: 'fulfilled',
        notice: noticeForOrder(user, orderId),
        order: publicOrderPayload(order), user: publicState(user), vip: getVipProgress(user),
      });
    }

    if (!product) {
      await markOrderFailed(orderId, 'product_missing');
      console.error('[shop-confirm]', JSON.stringify(log));
      return res.status(500).json({ error: 'Товар каталога не найден' });
    }

    // PATH A — a PAID order whose reward is not durably in the profile: 'confirmed'
    // not yet granted, OR falsely-'fulfilled'/'failed' from the old fire-and-forget
    // save. Grant → AWAIT save → read-back verify → fulfill. No re-verify/re-charge.
    const alreadyPaid = order.status === 'confirmed'
      || ((order.status === 'fulfilled' || order.status === 'failed') && !!(order.txSignature || order.transactionSignature));
    if (alreadyPaid) {
      log.reconcileAttempt = true;
      log.txConfirmed = true;
      const done = await grantPersistVerify(order, product, user, deps, log);
      if (!done.ok) {
        console.error('[shop-confirm]', JSON.stringify(log));
        return res.status(202).json({
          ok: false, orderId, stage: done.stage,
          statusMessage: 'Платёж подтверждён. Покупка будет восстановлена автоматически',
        });
      }
      await markOrderFulfilled(orderId); // only after proven-persisted grant
      log.fulfilled = true;
      console.log('[shop-confirm]', JSON.stringify(log));
      const fresh = await getOrder(orderId);
      return res.json({
        ok: true, orderId, statusMessage: 'Товар начислен', stage: 'fulfilled',
        granted: done.granted, notice: noticeForOrder(user, orderId),
        order: publicOrderPayload(fresh || order),
        user: publicState(user), vip: getVipProgress(user),
      });
    }

    // PATH B — order 'pending': verify the on-chain payment first.
    const dryRunAllowed = cfg.dryRun
      && process.env.NODE_ENV !== 'production'
      && cfg.network !== 'mainnet-beta';
    const useDryRun = dryRunAllowed && dryRunRequested === true;

    let sig = String(txSignature || '').trim();
    let dryRunPreview = null;
    if (useDryRun) {
      dryRunPreview = verifyDryRunPayment(order, { walletAddress });
      if (!dryRunPreview.ok) return res.status(400).json({ error: dryRunPreview.error });
      sig = dryRunPreview.txSignature;
    } else if (!sig) {
      return res.status(400).json({ error: 'Не указана транзакция' });
    } else if (cfg.dryRun) {
      return res.status(400).json({
        error: 'Real Shop в режиме DRY RUN — реальная оплата отключена',
        code: 'REAL_SHOP_DRY_RUN',
      });
    }

    const existingByTx = findOrderByTxSignature(sig);
    if (existingByTx && existingByTx.orderId !== orderId) {
      return res.status(400).json({ error: 'Транзакция уже использована для другого заказа' });
    }

    const userClaim = ac.assertNotClaimed(user, 'real_shop', sig);
    if (!userClaim.ok) return res.status(400).json(userClaim);

    const globalReservation = await reserveDistributedClaim('real_shop_tx', '_global', sig, { ttlSec: 90 * 24 * 60 * 60 });
    if (!globalReservation.ok) {
      return res.status(400).json({ error: 'Транзакция уже обработана', code: globalReservation.code });
    }

    try {
      const verified = useDryRun ? dryRunPreview : await verifyMainnetPayment(order, sig);
      if (!verified.ok) {
        // Full trace of where the orderId was lost — expected memo vs what the
        // transaction actually carried. Short ids only, no secrets.
        log.verifyFailed = verified.code || 'verify_failed';
        log.verifyError = verified.error;
        log.expectedMemo = order.memo;
        log.expectedOrderId = order.orderId;
        log.memosFound = verified.memosFound || [];
        log.memoOrderIdFound = verified.memoOrderIdFound || null;
        log.walletShort = shortWallet(walletAddress);
        log.expectedAmount = order.expectedAmount;
        log.recipientShort = shortWallet(order.recipientAddress);
        console.error('[shop-confirm][verify-failed]', JSON.stringify(log));
        await releaseDistributedClaim(globalReservation);
        return res.status(400).json({ error: verified.error, code: verified.code || null });
      }
      log.txConfirmed = true;

      const confirm = await markOrderConfirmed(orderId, {
        txSignature: sig,
        walletAddress: walletAddress || verified.payerAddress,
        receivedAmount: verified.receivedRaw,
      });
      if (!confirm.ok) {
        await releaseDistributedClaim(globalReservation);
        return res.status(400).json({ error: confirm.error });
      }
      // Use the confirmed order (has txSignature) for the grant + claim ledger.
      const confirmedOrder = confirm.order || order;

      const done = await grantPersistVerify(confirmedOrder, product, user, deps, log);
      if (!done.ok) {
        // Payment is confirmed on-chain but the grant isn't durably persisted.
        // The order stays 'confirmed' (NOT fulfilled) so the self-heal reconcile
        // completes it. We do NOT release the global claim — the signature is
        // legitimately spent on this order and must not be reused.
        console.error('[shop-confirm]', JSON.stringify(log));
        return res.status(202).json({
          ok: false, orderId, stage: done.stage,
          statusMessage: 'Платёж подтверждён. Покупка будет восстановлена автоматически',
        });
      }
      log.fulfilled = true;
      await markOrderFulfilled(orderId); // only after proven-persisted grant
      console.log('[shop-confirm]', JSON.stringify(log));

      const fresh = await getOrder(orderId);
      res.json({
        ok: true, orderId, txSignature: sig, dryRun: !!useDryRun,
        statusMessage: 'Товар начислен', stage: 'fulfilled',
        granted: done.granted, notice: noticeForOrder(user, orderId),
        order: publicOrderPayload(fresh || confirmedOrder),
        user: publicState(user), vip: getVipProgress(user),
      });
    } catch (e) {
      await releaseDistributedClaim(globalReservation);
      await markOrderFailed(orderId, e.message);
      log.grantResult = 'exception';
      console.error('[shop-confirm]', JSON.stringify(log), 'exception:', e.message);
      res.status(500).json({ error: e.message || 'Ошибка обработки оплаты' });
    }
  });

  // Self-heal: reconcile a player's paid-but-unfulfilled orders. Called by the
  // storefront on load so a purchase interrupted after payment is recovered and
  // the success notification appears — no re-charge, never double-grants.
  app.post('/api/real-shop/reconcile', async (req, res) => {
    const { userId } = req.body || {};
    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    if (userId !== req.authenticatedUserId) {
      return res.status(403).json({ error: 'Можно восстановить только свои покупки' });
    }
    try {
      const reconciled = await reconcileUserOrders(user, userId, deps);
      // Recover paid-but-'pending' orders via on-chain lookup (mobile redirect /
      // quote-expiry cases where /confirm never completed). Best-effort.
      let recovered = [];
      try { recovered = await recoverPendingOrders(user, userId, deps); } catch (e) { console.error('[shop-recover]', e.message); }
      // Always AWAIT the save (persists granted rewards + the scan-version flag).
      await saveDataToDisk(userId);
      const grantedOrderIds = [
        ...reconciled.filter((r) => r.result === 'granted' || r.result === 'finalized').map((r) => r.orderId),
        ...recovered.filter((r) => r.result === 'recovered').map((r) => r.orderId),
      ];
      const notices = grantedOrderIds.map((id) => noticeForOrder(user, id)).filter(Boolean);
      const total = grantedOrderIds.length;
      res.json({
        ok: true,
        reconciled,
        recovered,
        count: total,
        notices,
        statusMessage: total ? 'Восстановлены оплаченные покупки' : 'Незавершённых покупок нет',
        user: publicState(user),
        vip: getVipProgress(user),
      });
    } catch (e) {
      console.error('[shop-reconcile]', shortUser(userId), e.message);
      res.status(500).json({ error: 'Не удалось проверить покупки' });
    }
  });

  // Mark a purchase-success notification as seen (so it shows exactly once).
  app.post('/api/real-shop/notice-seen', async (req, res) => {
    const { userId, orderId } = req.body || {};
    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    if (userId !== req.authenticatedUserId) return res.status(403).json({ error: 'forbidden' });
    ensureRealShopUserFields(user);
    let changed = false;
    for (const p of user.purchaseHistory) {
      if ((!orderId || p.orderId === orderId) && p.notified === false) {
        p.notified = true;
        changed = true;
      }
    }
    if (changed) await saveDataToDisk(userId);
    res.json({ ok: true });
  });

  // Deployment/version proof (safe — no secrets). Lets us confirm the player is
  // on the latest build and see the real-purchase safety state.
  app.get('/api/real-shop/version', (_req, res) => {
    const cfg = getRealShopConfig();
    res.json({
      commit: (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 8) || 'local',
      branch: process.env.VERCEL_GIT_COMMIT_REF || null,
      region: process.env.VERCEL_REGION || null,
      purchasesHalted: cfg.halted,
      paymentsReady: cfg.paymentsReady,
      dryRun: cfg.dryRun,
      minLordLevel: cfg.minLordLevel,
      kv: storage.useKv,
    });
  });

  // Admin: run the REAL grant pipeline against a fake, already-paid order — no
  // money, same fulfill → await-save → read-back → fulfilled path. Proves the
  // pipeline in production without a live payment.
  app.post('/api/admin/real-shop/test-grant', adminAuth, async (req, res) => {
    const { userId, productId } = req.body || {};
    const product = getRealShopProduct(productId);
    if (!product) return res.status(400).json({ error: 'unknown productId' });
    let user = users[userId] || await storage.loadUser(userId);
    if (!user) return res.status(404).json({ error: 'user not found' });
    users[userId] = user;
    ensureRealShopUserFields(user);
    const before = { ...(user.resources || {}) };
    const fakeOrder = {
      orderId: `admintest_${productId}_${before.gold || 0}`,
      userId,
      provider: 'solana',
      currency: 'USDC',
      productId,
      productName: product.name,
      category: product.category,
      amount: 0,
      priceUsd: product.priceUsd,
      status: 'confirmed',
      transactionSignature: 'ADMINTEST',
      confirmedAt: Date.now(),
      reward: product.reward,
    };
    const done = await grantPersistVerify(fakeOrder, product, user, deps, {});
    const persisted = storage.useKv ? await storage.loadUser(userId) : user;
    res.json({
      ok: done.ok,
      stage: done.stage,
      reason: done.reason || null,
      granted: done.granted || null,
      before: RESOURCE_KEYS.reduce((a, k) => { a[k] = before[k] || 0; return a; }, {}),
      after: RESOURCE_KEYS.reduce((a, k) => { a[k] = (persisted?.resources || {})[k] || 0; return a; }, {}),
      fulfilledOrderIdsHasIt: !!persisted?.fulfilledOrderIds?.includes(fakeOrder.orderId),
      noticeCreated: !!(persisted?.purchaseHistory || []).find((p) => p.orderId === fakeOrder.orderId),
    });
  });

  // --- Admin recovery (x-admin-key) — read-only scan + targeted reconcile. ---
  // Safe output only: short ids, no full signatures, no wallets, no secrets.
  app.get('/api/admin/real-shop/orders-scan', adminAuth, async (req, res) => {
    const status = req.query.status ? String(req.query.status) : null;
    const ids = await scanShopOrderIds({ max: 5000 });
    const rows = [];
    for (const id of ids) {
      const o = await getOrder(id);
      if (!o) continue;
      if (status && o.status !== status) continue;
      rows.push({
        orderId: o.orderId,
        userIdShort: shortUser(o.userId),
        productId: o.productId,
        category: o.category,
        currency: o.currency,
        amount: o.amount,
        priceUsd: o.priceUsd ?? null,
        status: o.status,
        recipientShort: o.recipientAddress ? `${o.recipientAddress.slice(0, 4)}…${o.recipientAddress.slice(-4)}` : null,
        createdAt: o.createdAt || null,
        confirmedAt: o.confirmedAt || null,
        fulfilledAt: o.fulfilledAt || null,
        txSignatureShort: shortSig(o.txSignature),
      });
    }
    rows.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    res.json({ ok: true, count: rows.length, orders: rows });
  });

  // Admin: does ANY payment actually reach the treasury on-chain? Returns the
  // recent treasury transactions that carry a shop memo (safe: short ids only).
  app.get('/api/admin/real-shop/treasury-scan', adminAuth, async (req, res) => {
    const cfg = getRealShopConfig();
    const limit = Math.min(parseInt(req.query.limit, 10) || 60, 200);
    const address = req.query.address ? String(req.query.address) : null;
    const [payments, balance] = await Promise.all([
      logTreasuryShopMemos(cfg, 'admin', limit, address),
      treasuryBalanceInfo(cfg, address),
    ]);
    res.json({
      ok: true,
      scannedAddress: address ? `${address.slice(0, 4)}…${address.slice(-4)}` : cfg.treasuryAddressShort,
      network: cfg.network,
      rpcProvider: rpcProviderName(cfg.rpcUrl),
      balance,
      scannedTx: payments.sigCount,
      memoCount: payments.length,
      payments,
    });
  });

  // Admin: recover a specific order by locating its on-chain payment (memo),
  // verifying it, and running the grant pipeline. For stuck-'pending' orders.
  app.post('/api/admin/real-shop/recover-order-onchain', adminAuth, async (req, res) => {
    const { orderId } = req.body || {};
    const order = await getOrder(orderId);
    if (!order) return res.status(404).json({ error: 'order not found' });
    const product = getRealShopProduct(order.productId);
    if (!product) return res.status(400).json({ error: 'product missing' });
    let user = users[order.userId] || await storage.loadUser(order.userId);
    if (!user) return res.status(404).json({ error: 'order owner not found' });
    users[order.userId] = user;
    const shopDeps = { antiCheat: ac, saveDataToDisk, rewardDeps: deps.rewardDeps || {} };
    const results = await recoverPendingOrders(user, order.userId, shopDeps);
    await saveDataToDisk(order.userId);
    const persisted = storage.useKv ? await storage.loadUser(order.userId) : user;
    res.json({
      ok: true,
      orderId,
      userIdShort: shortUser(order.userId),
      results,
      resourcesAfter: RESOURCE_KEYS.reduce((a, k) => { a[k] = (persisted?.resources || {})[k] || 0; return a; }, {}),
      fulfilledHasIt: !!persisted?.fulfilledOrderIds?.includes(orderId),
    });
  });

  // Admin (owner-authorized) manual fulfillment of a specific order — same grant
  // pipeline (grant → await save → KV read-back → fulfilled), idempotent. Used to
  // deliver goods for an order the owner decides to honour. Requires confirm:true.
  app.post('/api/admin/real-shop/force-grant', adminAuth, async (req, res) => {
    const { orderId, confirm } = req.body || {};
    if (confirm !== true) return res.status(400).json({ error: 'set confirm:true to force-grant' });
    const order = await getOrder(orderId);
    if (!order) return res.status(404).json({ error: 'order not found' });
    const product = getRealShopProduct(order.productId);
    if (!product) return res.status(400).json({ error: 'product missing' });
    let user = users[order.userId] || await storage.loadUser(order.userId);
    if (!user) return res.status(404).json({ error: 'order owner not found' });
    users[order.userId] = user;
    ensureRealShopUserFields(user);

    const before = RESOURCE_KEYS.reduce((a, k) => { a[k] = (user.resources || {})[k] || 0; return a; }, {});
    if (isOrderGranted(user, orderId)) {
      await markOrderFulfilled(orderId);
      return res.json({ ok: true, alreadyGranted: true, orderId, userIdShort: shortUser(order.userId), before, after: before });
    }
    // pending → confirmed (manual marker) → grant → fulfilled
    await markOrderConfirmed(orderId, { txSignature: `MANUAL_ADMIN_${orderId}`, walletAddress: null, receivedAmount: order.expectedAmount, force: true });
    const confirmed = await getOrder(orderId);
    const olog = {};
    const done = await grantPersistVerify(confirmed || order, product, user, deps, olog);
    if (!done.ok) return res.status(202).json({ ok: false, stage: done.stage, reason: done.reason, orderId });
    await markOrderFulfilled(orderId);

    const persisted = storage.useKv ? await storage.loadUser(order.userId) : user;
    res.json({
      ok: true,
      orderId,
      userIdShort: shortUser(order.userId),
      productId: order.productId,
      granted: done.granted,
      before,
      after: RESOURCE_KEYS.reduce((a, k) => { a[k] = (persisted?.resources || {})[k] || 0; return a; }, {}),
      resourceCheck: olog.resourceCheck || null,
      kvReadBack: olog.kvSaveResult || null,
      fulfilledHasIt: !!persisted?.fulfilledOrderIds?.includes(orderId),
      noticeCreated: !!(persisted?.purchaseHistory || []).find((p) => p.orderId === orderId),
    });
  });

  app.post('/api/admin/real-shop/reconcile-order', adminAuth, async (req, res) => {
    const { orderId } = req.body || {};
    if (!orderId) return res.status(400).json({ error: 'orderId required' });
    const order = await getOrder(orderId);
    if (!order) return res.status(404).json({ error: 'order not found' });
    if (order.status === 'fulfilled') {
      return res.json({ ok: true, alreadyFulfilled: true, orderId });
    }
    const paid = order.status === 'confirmed' || !!(order.txSignature || order.transactionSignature);
    if (!paid) {
      return res.status(400).json({ error: `order status '${order.status}' is not paid — cannot grant` });
    }
    const product = getRealShopProduct(order.productId);
    if (!product) return res.status(400).json({ error: 'catalog product missing' });

    // Load the owner (server-side), grant idempotently with read-back proof.
    let user = users[order.userId] || await storage.loadUser(order.userId);
    if (!user) return res.status(404).json({ error: 'order owner not found' });
    users[order.userId] = user;

    if (isOrderGranted(user, orderId)) {
      await markOrderFulfilled(orderId);
      return res.json({ ok: true, finalized: true, orderId, userIdShort: shortUser(order.userId) });
    }
    const done = await grantPersistVerify(order, product, user, deps, {});
    if (!done.ok) return res.status(202).json({ ok: false, stage: done.stage, reason: done.reason, orderId });
    await markOrderFulfilled(orderId);
    res.json({ ok: true, orderId, userIdShort: shortUser(order.userId), granted: done.granted });
  });

  app.post('/api/real-shop/buy-crystals', (req, res) => {
    const { userId, productId } = req.body;
    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });

    const product = getRealShopProduct(productId);
    if (!product) return res.status(400).json({ error: 'Товар не найден' });

    if (isCryptoProduct(product)) {
      return res.status(400).json({ error: 'Этот товар покупается за USDC/SOL' });
    }

    const price = product.crystalPrice;
    if (!price || price <= 0) {
      return res.status(400).json({ error: 'Цена в алмазах не задана' });
    }

    const eligible = canPurchaseProduct(user, product);
    if (!eligible.ok) return res.status(400).json({ error: eligible.error });

    const requestId = req.securityContext?.requestId;
    const charge = ac.chargeResources(user, { crystals: price }, {
      actionType: 'real_shop_crystals',
      requestId,
      meta: { productId },
    });
    if (!charge.ok) {
      return res.status(400).json({ error: charge.error || 'Недостаточно алмазов' });
    }

    const pseudoOrder = {
      orderId: `crystals_${Date.now().toString(36)}_${productId}`,
      userId,
      productId,
      currency: 'CRYSTALS',
      amount: price,
    };

    const fulfill = fulfillRealShopOrder(user, pseudoOrder, product, ac, requestId, deps.rewardDeps || {});
    if (!fulfill.ok) {
      ac.applyResourceChange(user, { crystals: price }, {
        actionType: 'real_shop_crystals_refund',
        requestId,
        meta: { productId },
      });
      return res.status(400).json({ error: fulfill.error });
    }

    saveDataToDisk(userId);

    res.json({
      ok: true,
      productId,
      paidCrystals: price,
      granted: fulfill.granted,
      user: publicState(user),
      vip: getVipProgress(user),
    });
  });
}

module.exports = { registerRealShopRoutes, reconcileUserOrders, recoverPendingOrders };
