/**
 * Real-money shop API — Mainnet USDC/SOL, separate from BLOOD devnet.
 */
const { publicRealShopConfig, getRealShopConfig } = require('./shop-config');
const { createRpcProxyHandler } = require('./rpc-proxy');
const {
  listPublicCatalog, listStarsCatalog, getRealShopProduct, isCryptoProduct, supportsStars, CATALOG_VERSION,
} = require('./shop-catalog');
const {
  createOrder,
  createStarsOrder,
  getOrder,
  findOrderIdByTxSignature,
  noteRecoveryAttempt,
  isRecoveryDue,
  markOrderConfirmed,
  markOrderFulfilled,
  markOrderFailed,
  listUserOrders,
  publicOrderPayload,
  parseMemoOrderId,
  markPlayerClaimed,
} = require('./shop-orders');
const { verifyMainnetPayment, verifyDryRunPayment, extractMemos } = require('./shop-payment-service');
const { createStarsInvoiceLink } = require('./telegram-stars');
const { publicMyOrder, checkRecheckCooldown } = require('./shop-my-orders');
const {
  canPurchaseProduct, fulfillRealShopOrder, ensureRealShopUserFields, isOrderGranted,
  publicPurchaseHistory, battlePassState, isPassUpgrade,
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
 * Идемпотентное начисление реф-комиссии: маркер по orderId в журнале на
 * профиле реферера. CAS-retry (saveSecondaryUser) накладывает мутацию на
 * свежую копию профиля — без маркера бонус задваивался бы. Журнал ограничен
 * последними 200 заказами (окно reconcile ≤3 заказов, запас огромный).
 */
function applyReferralCommission(referrer, orderId, bonus) {
  if (!referrer || !orderId || !(bonus > 0)) return false;
  const ledger = referrer.referralCommissionLedger = referrer.referralCommissionLedger || {};
  if (ledger[orderId]) return false;
  referrer.resources = referrer.resources || {};
  referrer.resources.crystals = (referrer.resources.crystals || 0) + bonus;
  ledger[orderId] = bonus;
  const keys = Object.keys(ledger);
  if (keys.length > 200) for (const k of keys.slice(0, keys.length - 200)) delete ledger[k];
  return true;
}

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
    // Заказ несёт пометки частичной выдачи (partialGrant) — сохраняем их, чтобы
    // после cold start ретрай добил ТОЛЬКО остаток, а не выдал награду заново.
    //
    // Тот же класс бага, что noteRecoveryAttempt/markPlayerClaimed
    // (fix/order-consistency-guards): это полная перезапись объекта заказа, а
    // `order` сюда мог прийти из НЕfresh-чтения вызывающего кода (например,
    // reconcileUserOrders — лёгкий путь на /api/init читает заказы через
    // getOrder(id) без {fresh:true}). Перечитываем актуальную копию из KV перед
    // записью и переносим на неё ТОЛЬКО partialGrant (единственное, что реально
    // изменил fulfillRealShopOrder выше) — так более свежий статус, записанный
    // другим инстансом/запросом, не затирается устаревшей локальной копией.
    try {
      const current = await getOrder(order.orderId, { fresh: true });
      if (current) {
        current.partialGrant = order.partialGrant;
        await storage.saveShopOrder(current);
        Object.assign(order, current);
      } else {
        await storage.saveShopOrder(order);
      }
    } catch { /* best-effort */ }
    return { ok: false, stage: 'granting', reason: fulfill.error, code: fulfill.code || null };
  }
  if (log) {
    log.grantResult = fulfill.alreadyGranted ? 'already_granted' : 'granted';
    log.grantedItems = Object.keys(fulfill.granted || {});
  }

  // Реф-комиссия 5% АЛМАЗАМИ: за реальную покупку приглашённого игрока кредитуем
  // рефереру. Один раз на заказ (order.commissionPaid), реферера сохраняем ниже.
  let commissionReferrerId = null;
  if (!fulfill.alreadyGranted && !order.commissionPaid && user.referredBy && deps.users) {
    // 1.9.4: реферер догружается из KV, если его нет в памяти инстанса. На
    // serverless это ОСНОВНОЙ путь (профиль реферера почти никогда не в памяти
    // того инстанса, что обрабатывает покупку) — без догрузки комиссия молча
    // не начислялась (баг тестера «5% не приходят»).
    let referrer = deps.users[user.referredBy] || null;
    if (!referrer) {
      try {
        referrer = await storage.loadUser(user.referredBy);
        if (referrer) deps.users[referrer.id] = referrer;
      } catch { /* комиссия best-effort: не должна ронять выдачу заказа */ }
    }
    // 1.6.0: комиссия — от ФАКТИЧЕСКИ оплаченной цены (апгрейд пасса платит
    // только разницу), а не от базового priceUsd каталога.
    const priceUsd = Number(order.finalPriceUsd ?? product.priceUsd ?? 0);
    if (referrer && referrer.id !== user.id && priceUsd > 0) {
      const bonus = require('./limited-offer').referralCommissionCrystals(priceUsd);
      if (bonus > 0 && applyReferralCommission(referrer, order.orderId, bonus)) {
        order.commissionPaid = bonus;
        commissionReferrerId = referrer.id;
        if (log) log.referralCommission = bonus;
      }
    }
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
  // Персистим реферера отдельно (его профиль не входит в save покупателя).
  // CAS-безопасно: saveSecondaryUser при конфликте перечитает свежую копию и
  // наложит комиссию заново через идемпотентный applyReferralCommission —
  // прогресс реферера не откатывается stale-копией и бонус не задваивается.
  if (commissionReferrerId) {
    try {
      if (typeof deps.saveSecondaryUser === 'function') {
        await deps.saveSecondaryUser(commissionReferrerId,
          (fresh) => applyReferralCommission(fresh, order.orderId, order.commissionPaid));
      } else {
        await saveDataToDisk(commissionReferrerId);
      }
    } catch { /* best-effort */ }
  }

  // READ BACK from KV and prove this order's grant is durable. fulfilledOrderIds
  // is a universal proof (set inside fulfill, persisted with the whole profile).
  let persisted = null;
  if (storage.useKv) {
    try { persisted = await storage.loadUser(userId); } catch (readErr) {
      // Read-back не удался — заказ уйдёт в штатный reconcile, но всплеск
      // таких ошибок (проблемы с KV) должен быть виден в логах.
      console.error('⚠️  real-shop: read-back после выдачи не удался', {
        userId, orderId: order.orderId, error: readErr.message,
      });
    }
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

/** Hard limits — the light path runs on every login and must stay cheap. */
const LIGHT_RECONCILE_MAX_ORDERS = 3;
// Базовое окно лёгкого reconcile: столько ПОДРЯД «чистых» заказов (не
// требующих работы) завершает скан индекса. Оплаченный, но невыданный заказ
// сбрасывает счётчик — окно продлевается, пока есть что добивать. Полный обход
// per-user индекса на аккаунте с сотнями заказов по-прежнему исключён:
// неоплаченные/завершённые заказы быстро останавливают скан.
const LIGHT_RECONCILE_SCAN_LIMIT = 10;

/** Timestamp, зашитый в orderId (`ord_<base36-ms>_<rand>`); 0 для легаси-форматов. */
function orderIdTimestamp(orderId) {
  const m = /^ord_([0-9a-z]+)_/i.exec(String(orderId || ''));
  return m ? parseInt(m[1], 36) || 0 : 0;
}

/**
 * LIGHT reconcile — safe for the login hot path. KV reads ONLY: no RPC, no
 * treasury scan, no getSignaturesForAddress. It grants orders that are already
 * paid (they carry a txSignature, or are 'confirmed') but whose reward never
 * landed in the profile. Bounded to LIGHT_RECONCILE_MAX_ORDERS per call, so
 * /api/init returns fast even with 100 pending orders.
 *
 * Orders that are pending WITHOUT a signature need an on-chain lookup — that is
 * the HEAVY path (recoverPendingOrders), reported here via `recoveryPending` so
 * the client can trigger it in the background.
 *
 * @returns {Promise<{reconciled: object[], recoveryPending: boolean, pendingCount: number}>}
 */
async function reconcileUserOrders(user, userId, deps, { now = Date.now() } = {}) {
  ensureRealShopUserFields(user);
  const allIds = await listUserOrderIds(userId);
  // Сканируем от самых свежих заказов (по timestamp в orderId). Базовое окно —
  // LIGHT_RECONCILE_SCAN_LIMIT ПОДРЯД «чистых» заказов (не требующих работы).
  // Оплаченный, но невыданный заказ сбрасывает счётчик и продлевает скан, так
  // confirmed-but-ungranted заказ глубже первых 10 позиций всё равно добивается
  // (каждый лишний заказ — один KV-read, копеечный трафик).
  const sortedIds = allIds
    .map((id) => ({ id, at: orderIdTimestamp(id) }))
    .sort((a, b) => b.at - a.at)
    .map((x) => x.id);

  const reconciled = [];
  let recoveryPending = false;
  let pendingCount = 0;
  let processed = 0;
  let scanned = 0;
  let cleanStreak = 0;

  for (const orderId of sortedIds) {
    scanned += 1;
    const order = await getOrder(orderId);
    if (!order || order.userId !== userId) {
      cleanStreak += 1;
      if (cleanStreak >= LIGHT_RECONCILE_SCAN_LIMIT) break;
      continue;
    }

    const alreadyGranted = isOrderGranted(user, orderId);
    const paid = !!(order.txSignature || order.transactionSignature) || order.status === 'confirmed';

    if (!paid) {
      // Stuck-pending: only the heavy on-chain path can resolve it. Never do that
      // work here — just report that a background recovery is worth running.
      // Для продления окна неоплаченный заказ — «чистый»: лёгкий путь с ним
      // всё равно ничего не делает.
      if (order.status === 'pending') {
        pendingCount += 1;
        if (isRecoveryDue(order, now)) recoveryPending = true;
      }
      cleanStreak += 1;
      if (cleanStreak >= LIGHT_RECONCILE_SCAN_LIMIT) break;
      continue;
    }

    if (alreadyGranted) {
      if (order.status !== 'fulfilled') {
        await markOrderFulfilled(orderId);
        reconciled.push({ orderId, productId: order.productId, result: 'finalized' });
      }
      cleanStreak += 1;
      if (cleanStreak >= LIGHT_RECONCILE_SCAN_LIMIT) break;
      continue;
    }

    // Оплачен, но награды в профиле нет — «грязный» заказ: продлеваем скан.
    cleanStreak = 0;

    if (processed >= LIGHT_RECONCILE_MAX_ORDERS) {
      // More paid work remains; the next call picks it up.
      recoveryPending = true;
      break;
    }
    processed += 1;

    // Paid but the reward is NOT actually in the profile — re-grant idempotently.
    const product = getRealShopProduct(order.productId);
    if (!product) { await markOrderFailed(orderId, 'product_missing'); continue; }

    const olog = {};
    const done = await grantPersistVerify(order, product, user, deps, olog);
    if (!done.ok) {
      reconciled.push({ orderId, productId: order.productId, result: 'reconcile_pending', reason: done.reason, code: done.code || null });
      continue;
    }
    await markOrderFulfilled(orderId); // only after a proven-persisted grant
    reconciled.push({
      orderId, productId: order.productId, result: 'granted',
      granted: done.granted,
      resourceCheck: olog.resourceCheck || null,
      kvSaveResult: olog.kvSaveResult || null,
    });
  }

  if (reconciled.length || recoveryPending) {
    console.log('[shop-reconcile-light]', JSON.stringify({
      userIdShort: shortUser(userId),
      indexCount: allIds.length,
      scannedCount: scanned,
      pendingCount,
      recoveryPending,
      grantedCount: reconciled.filter((r) => r.result === 'granted').length,
      finalizedCount: reconciled.filter((r) => r.result === 'finalized').length,
      restored: reconciled
        .filter((r) => r.result === 'granted')
        .map((r) => ({ o: shortSig(r.orderId), pid: r.productId, resourceCheck: r.resourceCheck, kv: r.kvSaveResult })),
    }));
  }
  return { reconciled, recoveryPending, pendingCount };
}

// --- HEAVY recovery limits (never runs on the login hot path) ---
const HEAVY_MAX_ORDERS = 3;        // orders examined per automatic call
const HEAVY_MAX_SIGNATURES = 200;  // ONE getSignaturesForAddress per call
const HEAVY_MAX_TX_PARSE = 40;     // getParsedTransaction budget per call
const HEAVY_RPC_CONCURRENCY = 8;
const HEAVY_DEADLINE_MS = 12_000;

/**
 * Build a memo→signature index for the treasury ONCE per recovery call, covering
 * the union of the candidate orders' time windows. Replaces the old per-order
 * search that re-fetched the same 200 signatures for every order (17 orders → 17
 * identical RPC calls → /api/init timeout).
 *
 * @returns {Promise<{ index: Map<string,string>, sigCount: number, parsed: number }>}
 */
async function buildTreasuryMemoIndex(conn, treasuryAddress, orders, { deadline } = {}) {
  const { PublicKey } = require('@solana/web3.js');
  const treasury = new PublicKey(treasuryAddress);
  const sigInfos = await conn.getSignaturesForAddress(treasury, { limit: HEAVY_MAX_SIGNATURES });

  // Union of every candidate's window — one pass over the shared signature list.
  const windows = orders.map((o) => {
    const created = Math.floor((o.createdAt || Date.now()) / 1000);
    return { lo: created - 300, hi: created + 6 * 3600 };
  });
  const inAnyWindow = (t) => !t || windows.some((w) => t >= w.lo && t <= w.hi);

  const candidates = sigInfos
    .filter((s) => !s.err && inAnyWindow(s.blockTime))
    .slice(0, HEAVY_MAX_TX_PARSE);

  const index = new Map();
  let parsed = 0;
  for (let i = 0; i < candidates.length; i += HEAVY_RPC_CONCURRENCY) {
    if (deadline && Date.now() > deadline) break;
    const slice = candidates.slice(i, i + HEAVY_RPC_CONCURRENCY);
    /* eslint-disable no-await-in-loop */
    const txs = await Promise.all(slice.map((s) => conn
      .getParsedTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: 'confirmed' })
      .catch(() => null)));
    for (let j = 0; j < txs.length; j += 1) {
      parsed += 1;
      if (!txs[j]) continue;
      const oid = extractMemos(txs[j]).map(parseMemoOrderId).find(Boolean);
      if (oid && !index.has(oid)) index.set(oid, slice[j].signature);
    }
  }
  return { index, sigCount: sigInfos.length, parsed };
}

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
    // Explicit shape — a property hung off an Array is dropped by JSON.stringify.
    return { payments: found, sigCount: sigInfos.length };
  } catch (e) {
    console.error('[shop-treasury-scan] error', e.message);
    return { payments: [], sigCount: -1, error: e.message };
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
 * HEAVY recovery — never call from the login hot path. Locates the on-chain
 * payment for a user's stuck-'pending' orders (paid, but the wallet never
 * returned a signature) and runs the verified grant pipeline.
 *
 * Strict budget per call: at most HEAVY_MAX_ORDERS orders, exactly ONE
 * getSignaturesForAddress (shared memo index), at most HEAVY_MAX_TX_PARSE parsed
 * transactions, HEAVY_RPC_CONCURRENCY in flight, and a HEAVY_DEADLINE_MS deadline.
 * Failed attempts are persisted with backoff (1m → 5m → 30m); after
 * RECOVERY_MAX_AUTO_ATTEMPTS the order becomes `needs_review` and stops being
 * retried automatically — it is NOT lost (admin recovery still works, and a
 * payment that IS found is always granted regardless of the attempt count).
 *
 * Idempotent, never re-charges.
 */
async function recoverPendingOrders(user, userId, deps, { now = Date.now(), force = false, onlyOrderId = null } = {}) {
  const cfg = getRealShopConfig();
  if (cfg.network !== 'mainnet-beta' || !cfg.rpcUrl) return [];
  const deadline = now + HEAVY_DEADLINE_MS;
  const ids = await listUserOrderIds(userId);

  // Pick a bounded batch of orders that are actually due.
  const candidates = [];
  for (const orderId of ids) {
    // Ручная перепроверка одного заказа (recheck) — смотрим только его.
    if (onlyOrderId && orderId !== onlyOrderId) continue;
    const order = await getOrder(orderId);
    if (!order || order.userId !== userId) continue;
    if (order.status !== 'pending') continue;
    if (order.txSignature || order.transactionSignature) continue;
    if (!getRealShopProduct(order.productId)) continue;
    if (!force && !isRecoveryDue(order, now)) continue;
    candidates.push(order);
    if (candidates.length >= HEAVY_MAX_ORDERS) break;
  }
  if (!candidates.length) return [];

  const { Connection } = require('@solana/web3.js');
  const conn = new Connection(cfg.rpcUrl, 'confirmed');
  const treasuryAddress = candidates[0].recipientAddress || cfg.treasuryAddress;

  // ONE signature fetch + ONE parsed-tx budget shared by the whole batch.
  let memoIndex;
  try {
    memoIndex = await buildTreasuryMemoIndex(conn, treasuryAddress, candidates, { deadline });
  } catch (e) {
    const code = /429|rate/i.test(e.message) ? 'RPC_RATE_LIMITED'
      : /403|forbidden/i.test(e.message) ? 'RPC_FORBIDDEN' : 'RPC_SIGNATURES_FAILED';
    for (const order of candidates) await noteRecoveryAttempt(order, code, now);
    console.error('[shop-recover]', JSON.stringify({ userIdShort: shortUser(userId), code, orders: candidates.length }));
    return candidates.map((o) => ({ o: shortSig(o.orderId), pid: o.productId, result: 'search_error', reason: code }));
  }

  const out = [];
  for (const order of candidates) {
    const orderId = order.orderId;
    const product = getRealShopProduct(order.productId);
    const sig = memoIndex.index.get(orderId) || null;

    if (!sig) {
      await noteRecoveryAttempt(order, 'NO_ONCHAIN_PAYMENT', now);
      out.push({
        o: shortSig(orderId), pid: order.productId, result: 'no_onchain_payment',
        attempts: order.reconcileAttempts, recoveryStatus: order.recoveryStatus,
      });
      continue;
    }

    // A signature already bound to a DIFFERENT order must never be reused (KV
    // index — survives cold starts).
    const owner = await findOrderIdByTxSignature(sig);
    if (owner && owner !== orderId) {
      await noteRecoveryAttempt(order, 'SIG_USED_BY_OTHER', now);
      out.push({ o: shortSig(orderId), pid: order.productId, result: 'sig_used_by_other' });
      continue;
    }

    const verified = await verifyMainnetPayment(order, sig, { skipAgeCheck: true });
    if (!verified.ok) {
      await noteRecoveryAttempt(order, verified.code || 'VERIFY_FAILED', now);
      out.push({ o: shortSig(orderId), pid: order.productId, result: 'verify_failed', reason: verified.error });
      continue;
    }

    const reservation = await reserveDistributedClaim('real_shop_tx', '_global', sig, { ttlSec: 90 * 24 * 60 * 60 });
    if (!reservation.ok && owner && owner !== orderId) {
      out.push({ o: shortSig(orderId), pid: order.productId, result: 'claim_conflict' });
      continue;
    }

    const confirm = await markOrderConfirmed(orderId, {
      txSignature: sig,
      walletAddress: verified.payerAddress,
      receivedAmount: verified.receivedRaw,
      force: true,
    });
    if (!confirm.ok) {
      await noteRecoveryAttempt(order, confirm.code || 'CONFIRM_FAILED', now);
      out.push({ o: shortSig(orderId), pid: order.productId, result: 'confirm_failed', reason: confirm.error });
      continue;
    }

    const olog = {};
    const done = await grantPersistVerify(confirm.order || order, product, user, deps, olog);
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

  console.log('[shop-recover]', JSON.stringify({
    userIdShort: shortUser(userId),
    batch: candidates.length,
    rpc: { signatureCalls: 1, sigCount: memoIndex.sigCount, txParsed: memoIndex.parsed },
    results: out,
  }));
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

/**
 * Map a raw simulation result to a precise, safe player-facing message + a CODE.
 *
 * Почему код, а не только текст: самый частый срыв оплаты — у покупателя нет
 * USDC-аккаунта (ATA), симуляция падает с InvalidAccountData, и раньше это
 * уходило в фолбэк «проверьте баланс и сеть» — тупик для игрока. Теперь клиент
 * по коду показывает рабочую альтернативу (кнопку «Оплатить в SOL»), а метрики
 * считают такие срывы отдельно (см. BUYER_USDC_ATA_MISSING в /simulate).
 * `alternative` — валюта, которой этот игрок может заплатить вместо текущей.
 */
const SIM_ERROR = {
  BLOCKHASH_STALE: 'BLOCKHASH_STALE',
  BUYER_USDC_ATA_MISSING: 'BUYER_USDC_ATA_MISSING',
  INSUFFICIENT_USDC: 'INSUFFICIENT_USDC',
  INSUFFICIENT_SOL: 'INSUFFICIENT_SOL',
  SIMULATION_FAILED: 'SIMULATION_FAILED',
};

function mapSimulationError(value, currency) {
  const logs = (Array.isArray(value?.logs) ? value.logs : []).join(' ').toLowerCase();
  const errStr = JSON.stringify(value?.err || '').toLowerCase();
  const isUsdc = currency === 'USDC';
  if (errStr.includes('blockhashnotfound') || logs.includes('blockhash not found')) {
    return {
      code: SIM_ERROR.BLOCKHASH_STALE,
      error: 'Не удалось получить актуальный blockhash. Попробуйте снова.',
      alternative: null,
    };
  }
  // Нет token-аккаунта покупателя: Token Program не может прочитать источник
  // перевода. Создавать ATA покупателю бессмысленно — он был бы пустым, поэтому
  // единственные рабочие выходы: пополнить USDC или заплатить в SOL.
  if (isUsdc && (errStr.includes('invalidaccountdata') || logs.includes('invalidaccountdata'))) {
    return {
      code: SIM_ERROR.BUYER_USDC_ATA_MISSING,
      error: 'На кошельке нет USDC-аккаунта, поэтому оплатить в USDC не получится. Пополните кошелёк USDC или оплатите в SOL.',
      alternative: 'SOL',
    };
  }
  if (errStr.includes('insufficientfundsforrent')
    || errStr.includes('accountnotfound') // fee payer never funded → no SOL
    || logs.includes('insufficient lamports')
    || logs.includes('insufficient funds for fee')
    || logs.includes('attempt to debit an account but found no record of a prior credit')) {
    return {
      code: SIM_ERROR.INSUFFICIENT_SOL,
      error: 'Недостаточно SOL для покупки и комиссии.',
      alternative: null,
    };
  }
  if (logs.includes('insufficient funds')) {
    return isUsdc
      ? {
        code: SIM_ERROR.INSUFFICIENT_USDC,
        error: 'Недостаточно USDC на кошельке. Пополните USDC или оплатите в SOL.',
        alternative: 'SOL',
      }
      : {
        code: SIM_ERROR.INSUFFICIENT_SOL,
        error: 'Недостаточно SOL для покупки и комиссии.',
        alternative: null,
      };
  }
  return {
    code: SIM_ERROR.SIMULATION_FAILED,
    error: 'Транзакция не прошла проверку. Проверьте баланс и сеть (Solana Mainnet).',
    alternative: null,
  };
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
  const { users, saveDataToDisk, publicState, antiCheat: ac, getVipProgress, withIdempotentResult, respondPersistError } = deps;
  // Точка инъекции для тестов: по умолчанию — реальный Bot API.
  const invoiceLink = deps.createInvoiceLink || createStarsInvoiceLink;

  // Серверный JSON-RPC прокси: браузерный web3.js Connection ходит сюда за
  // blockhash/getAccountInfo/sendTransaction/confirm. Форвардит в приватный
  // Helius с ключом на сервере (ключ во фронт не попадает), whitelist методов
  // + rate-limit (см. anti-cheat/rate-limiter ROUTE_LIMITS). Публичный путь
  // (auth/middleware PUBLIC_API_PATHS): web3.js не шлёт наши auth-заголовки.
  app.post('/api/real-shop/rpc', createRpcProxyHandler({
    getRpcUrl: () => {
      const cfg = getRealShopConfig();
      return cfg.enabled ? cfg.rpcUrl : '';
    },
  }));

  app.get('/api/real-shop/catalog', async (req, res) => {
    const cfg = getRealShopConfig();
    const beta = getBetaConfig();
    // Battle-pass state drives the effective price (elite upgrade) — computed
    // server-side from the player's profile, never trusted from the client.
    const catalogUser = users[req.authenticatedUserId] || null;
    const passState = catalogUser ? battlePassState(catalogUser) : 'pass_not_owned';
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
    // Effective price per product: an elite-pass upgrade costs only the difference.
    const products = listPublicCatalog().map((p) => {
      const full = getRealShopProduct(p.productId);
      const upgrade = catalogUser ? isPassUpgrade(catalogUser, full) : false;
      return upgrade
        ? { ...p, finalPriceUsd: full.upgradePriceUsd, isUpgrade: true }
        : { ...p, isUpgrade: false };
    });

    res.json({
      ...publicRealShopConfig(),
      solUsdPrice,
      catalogVersion: CATALOG_VERSION,
      battlePassState: passState,
      beta: {
        purchasesCarryOver: beta.purchasesCarryOver,
        battlePassCarryMode: beta.battlePassCarryMode,
        battlePassCarryModes: beta.battlePassCarryModes,
      },
      products,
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

  // Telegram Stars storefront — separate from /catalog: includes starsOnly
  // products (hidden from the crypto listing) and never the crypto-only ones.
  app.get('/api/real-shop/catalog/stars', async (_req, res) => {
    res.json({
      catalogVersion: CATALOG_VERSION,
      products: listStarsCatalog(),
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

  // Здесь был GET /api/real-shop/orders/:userId — ровесник my-orders (1.4.2),
  // который никто ни разу не вызвал: UI ходит только в my-orders, в логах
  // обращений нет. Дырой он не был (центральный гард app.param('userId') в
  // server.js отдаёт 403 FORBIDDEN_USER_MISMATCH по чужому id), но живой роут,
  // читающий заказы по id из пути, — лишняя поверхность на денежном контуре.

  // «Мои заказы» — история заказов текущего игрока. userId берётся только из
  // сессии (никаких query/body/params) — IDOR исключён по построению.
  app.get('/api/real-shop/my-orders', async (req, res) => {
    const userId = req.authenticatedUserId;
    if (!userId) return res.status(401).json({ error: 'Требуется авторизация' });
    try {
      // KV-индекс — единственный надёжный источник после cold start; in-memory
      // список — fallback для локального режима без KV.
      const kvIds = await listUserOrderIds(userId);
      const memIds = listUserOrders(userId, 100).map((o) => o.orderId);
      const ids = [...new Set([...kvIds, ...memIds])];
      const orders = [];
      for (const id of ids) {
        const order = await getOrder(id);
        if (order && order.userId === userId) orders.push(order);
      }
      orders.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      res.json({ orders: orders.slice(0, 20).map((o) => publicMyOrder(o)) });
    } catch (e) {
      console.error('[shop-my-orders]', shortUser(userId), e.message);
      res.status(500).json({ error: 'Не удалось загрузить заказы' });
    }
  });

  // Ручная перепроверка одного заказа игрока. Переиспользует существующие
  // reconcile-пути без изменения их бюджетов; cooldown 60 сек на игрока.
  app.post('/api/real-shop/my-orders/:orderId/recheck', async (req, res) => {
    const userId = req.authenticatedUserId;
    if (!userId) return res.status(401).json({ error: 'Требуется авторизация' });
    const order = await getOrder(req.params.orderId);
    if (!order) return res.status(404).json({ error: 'Заказ не найден' });
    if (order.userId !== userId) {
      return res.status(403).json({ error: 'Заказ принадлежит другому игроку' });
    }
    // Уже выдан — проверять нечего, просто отдаём актуальный статус.
    if (order.status === 'fulfilled') {
      return res.json({ ok: true, skipped: 'fulfilled', order: publicMyOrder(order) });
    }
    const cooldown = await checkRecheckCooldown(userId);
    if (!cooldown.ok) {
      return res.status(429).json({
        error: 'Проверка уже запускалась — подождите минуту',
        code: 'RECHECK_COOLDOWN',
        retryAfter: Math.ceil(cooldown.retryAfterMs / 1000),
        retryAfterMs: cooldown.retryAfterMs,
      });
    }
    const user = users[userId] || await storage.loadUser(userId);
    if (!user) return res.status(404).json({ error: 'not found' });
    users[userId] = user;
    try {
      // Light-путь добивает оплаченные, но невыданные заказы (KV-only, дёшево).
      const light = await reconcileUserOrders(user, userId, deps);
      // Заказ всё ещё pending без подписи — тяжёлый on-chain поиск только по
      // этому заказу (те же бюджеты RPC, что у фонового reconcile).
      let recovered = [];
      const fresh = await getOrder(order.orderId);
      if (fresh && fresh.status === 'pending' && !(fresh.txSignature || fresh.transactionSignature)) {
        // Игрок сам пришёл за этим заказом — только теперь он «спорный», а не
        // брошенная корзина. Отметка нужна админ-панели, см. markPlayerClaimed.
        await markPlayerClaimed(fresh);
        recovered = await recoverPendingOrders(user, userId, deps, { force: true, onlyOrderId: order.orderId });
      }
      await saveDataToDisk(userId);
      const after = await getOrder(order.orderId);
      res.json({
        ok: true,
        order: publicMyOrder(after || order),
        reconciled: light.reconciled.filter((r) => r.orderId === order.orderId),
        recovered,
        user: publicState(user),
      });
    } catch (e) {
      console.error('[shop-recheck]', shortUser(userId), e.message);
      res.status(500).json({ error: 'Не удалось проверить заказ' });
    }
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

    // Lord level and upgrade eligibility come from the SERVER-SIDE persisted
    // profile (KV), never the request body — a client cannot spoof either, and
    // cannot ask for the cheaper upgrade price it hasn't earned.
    const lordLevel = user.lordLevel || 1;
    const isUpgrade = isPassUpgrade(user, product);
    const result = await createOrder({
      userId, productId, currency: cur, lordLevel, isUpgrade,
    });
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
        // Приватный RPC (ключ Helius в REAL_SHOP_RPC_URL) клиенту НЕ отдаём —
        // payload заказа доступен любому авторизованному игроку. Фронт собирает
        // и отправляет транзакцию через публичный mainnet RPC (solanaPay.js),
        // а серверная верификация/симуляция ходит через приватный RPC.
        dryRun: cfg.dryRun,
      },
    });
  });

  // Telegram Stars: создать заказ + invoice link. Сумма — только из каталога
  // (starsPrice), клиент цену не присылает; связь платёж↔заказ — invoicePayload
  // (= orderId), аналог memo в крипто-контуре. Вебхук — отдельный шаг.
  app.post('/api/real-shop/orders/stars', async (req, res) => {
    try {
      const { userId, productId } = req.body || {};
      const user = users[userId];
      if (!user) return res.status(404).json({ error: 'not found' });

      const product = getRealShopProduct(productId);
      if (!product) return res.status(400).json({ error: 'Товар не найден' });
      if (!supportsStars(product)) {
        return res.status(400).json({ error: 'Товар не продаётся за Telegram Stars', code: 'NOT_STARS_PRODUCT' });
      }

      const eligible = canPurchaseProduct(user, product);
      if (!eligible.ok) return res.status(400).json({ error: eligible.error });

      const botToken = process.env.TELEGRAM_BOT_TOKEN || '';
      if (!botToken) {
        return res.status(503).json({ error: 'Telegram Stars не настроены на сервере', code: 'STARS_NOT_CONFIGURED' });
      }

      const created = await createStarsOrder({ userId, productId, user });
      if (!created.ok) return res.status(400).json(created);
      const order = created.order;

      const inv = await invoiceLink({
        botToken,
        title: product.name,
        description: product.desc || product.name,
        payload: order.orderId,
        starsPrice: order.amount,
      });
      if (!inv.ok) {
        await markOrderFailed(order.orderId, inv.code || 'STARS_INVOICE_FAILED');
        return res.status(502).json({ error: 'Не удалось создать инвойс Telegram', code: 'STARS_INVOICE_FAILED' });
      }

      res.json({ ok: true, orderId: order.orderId, invoiceLink: inv.link });
    } catch (e) {
      respondPersistError(res, e);
    }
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
        const mapped = mapSimulationError(value, order.currency);
        log.simulationOk = false;
        log.simulationErrorCode = typeof value.err === 'string' ? value.err : JSON.stringify(value.err);
        log.failureCode = mapped.code;
        log.simulationLogs = (value.logs || []).slice(-8);
        // Отдельная метка для метрик: «у покупателя нет USDC-аккаунта» — это не
        // сбой платёжки, а самая частая причина нулевой конверсии. Считаем её
        // по отдельному тегу, а не выискивая InvalidAccountData в общем логе.
        if (mapped.code === SIM_ERROR.BUYER_USDC_ATA_MISSING) {
          console.error('[shop-simulate][buyer-usdc-ata-missing]', JSON.stringify(log));
        } else {
          console.error('[shop-simulate]', JSON.stringify(log));
        }
        return res.status(400).json({
          ok: false,
          code: mapped.code,
          error: mapped.error,
          alternative: mapped.alternative,
        });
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
          ok: false, orderId, stage: done.stage, code: done.code || null,
          statusMessage: done.code === 'BACKPACK_FULL'
            ? 'Рюкзак полон — освободите слоты, покупка будет выдана автоматически'
            : 'Платёж подтверждён. Покупка будет восстановлена автоматически',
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
    } else if (dryRunRequested === true) {
      // Dry-run запрошен, но гейт не пропустил (сеть mainnet-beta и/или
      // production): бесплатная выдача на денежном сервере невозможна by
      // design — отвечаем явным кодом, а не «Не указана транзакция».
      return res.status(400).json({
        error: 'Dry-run недоступен: на mainnet оплата проверяется только on-chain',
        code: 'DRY_RUN_ON_MAINNET',
      });
    } else if (!sig) {
      return res.status(400).json({ error: 'Не указана транзакция' });
    } else if (cfg.dryRun) {
      return res.status(400).json({
        error: 'Real Shop в режиме DRY RUN — реальная оплата отключена',
        code: 'REAL_SHOP_DRY_RUN',
      });
    }

    // KV-backed — survives cold starts, unlike the old in-memory scan.
    const sigOwner = await findOrderIdByTxSignature(sig);
    if (sigOwner && sigOwner !== orderId) {
      return res.status(400).json({ error: 'Транзакция уже использована для другого заказа', code: 'TX_SIGNATURE_TAKEN' });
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
        // Оплата УЖЕ проверена on-chain (memo + сумма + получатель + возраст
        // tx): истёкший expiresAt не должен хоронить реально оплаченный заказ.
        // Без force такой заказ помечался 'expired' и становился невосстановим.
        force: true,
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
          ok: false, orderId, stage: done.stage, code: done.code || null,
          statusMessage: done.code === 'BACKPACK_FULL'
            ? 'Рюкзак полон — освободите слоты, покупка будет выдана автоматически'
            : 'Платёж подтверждён. Покупка будет восстановлена автоматически',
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
      const light = await reconcileUserOrders(user, userId, deps);
      // HEAVY on-chain lookup lives here (background call after the game loads /
      // on shop open) — never on the login path. Strictly budgeted; best-effort.
      let recovered = [];
      try {
        recovered = await recoverPendingOrders(user, userId, deps);
      } catch (e) {
        console.error('[shop-recover]', shortUser(userId), e.message);
      }
      await saveDataToDisk(userId);

      const grantedOrderIds = [
        ...light.reconciled.filter((r) => r.result === 'granted' || r.result === 'finalized').map((r) => r.orderId),
        ...recovered.filter((r) => r.result === 'recovered').map((r) => r.orderId),
      ];
      const notices = grantedOrderIds.map((id) => noticeForOrder(user, id)).filter(Boolean);
      const total = grantedOrderIds.length;
      // Player-facing state — never raw RPC errors.
      const needsReview = recovered.some((r) => r.recoveryStatus === 'needs_review');
      const stillSearching = recovered.some((r) => r.result === 'no_onchain_payment' || r.result === 'search_error');
      // needs_review значит, что платёж искали и НЕ нашли. Прежний текст
      // утверждал обратное («Платёж найден…») — и игрок, который просто не
      // довёл оплату до конца, получал подтверждение, что деньги ушли. Отсюда
      // обращения «кошелёк снял, а товар не пришёл» при пустой казне.
      const statusMessage = total
        ? 'Платёж подтверждён. Начисляем покупку.'
        : needsReview
          ? 'Платёж по этому заказу мы не нашли. Если деньги списались — пришлите хеш транзакции в поддержку.'
          : stillSearching
            ? 'Проверяем статус одной из ваших покупок. Игрой можно пользоваться.'
            : 'Незавершённых покупок нет';

      res.json({
        ok: true,
        reconciled: light.reconciled,
        recovered,
        count: total,
        notices,
        recoveryPending: light.recoveryPending || stillSearching,
        needsReview,
        statusMessage,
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
    const [scan, balance] = await Promise.all([
      logTreasuryShopMemos(cfg, 'admin', limit, address),
      treasuryBalanceInfo(cfg, address),
    ]);
    res.json({
      ok: true,
      scannedAddress: address ? `${address.slice(0, 4)}…${address.slice(-4)}` : cfg.treasuryAddressShort,
      network: cfg.network,
      rpcProvider: rpcProviderName(cfg.rpcUrl),
      balance,
      scannedTx: scan.sigCount,
      memoCount: scan.payments.length,
      payments: scan.payments,
    });
  });

  // Admin-only diagnostic treasury scan (the heavy memo sweep). Deliberately NOT
  // reachable from any player flow — it used to run on login and blew the timeout.
  app.post('/api/admin/real-shop/recovery-scan', adminAuth, async (req, res) => {
    const { userId, address, limit } = req.body || {};
    const cfg = getRealShopConfig();
    const max = Math.min(parseInt(limit, 10) || 60, 200);
    const scan = await logTreasuryShopMemos(cfg, 'admin', max, address || null);

    let forced = null;
    if (userId) {
      const user = users[userId] || await storage.loadUser(userId);
      if (!user) return res.status(404).json({ error: 'user not found' });
      users[userId] = user;
      const shopDeps = { antiCheat: ac, saveDataToDisk, rewardDeps: deps.rewardDeps || {} };
      forced = await recoverPendingOrders(user, userId, shopDeps, { force: true });
      await saveDataToDisk(userId);
    }
    res.json({
      ok: true,
      scannedAddress: address ? `${address.slice(0, 4)}…${address.slice(-4)}` : cfg.treasuryAddressShort,
      scannedTx: scan.sigCount,
      memoCount: scan.payments.length,
      payments: scan.payments,
      forcedRecovery: forced,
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
    // force: admin recovery ignores backoff/needs_review — attempts must never be
    // a reason to withhold goods for a payment that exists on-chain.
    const results = await recoverPendingOrders(user, order.userId, shopDeps, { force: true });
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

  app.post('/api/real-shop/buy-crystals', async (req, res) => {
    try {
      // Идемпотентность по шаблону /api/summon: повтор с тем же
      // requestId возвращает сохранённый ответ БЕЗ повторного списания/выдачи
      // (зона денег — replay-кэш пишется в том же сохранении, что и выдача).
      const { status, body } = await withIdempotentResult(req.body?.userId, req.securityContext?.requestId, async (user, markResult) => {
        const { userId, productId } = req.body;
        if (!user) return { status: 404, body: { error: 'not found' } };

        const product = getRealShopProduct(productId);
        if (!product) return { status: 400, body: { error: 'Товар не найден' } };

        if (isCryptoProduct(product)) {
          return { status: 400, body: { error: 'Этот товар покупается за USDC/SOL' } };
        }

        const price = product.crystalPrice;
        if (!price || price <= 0) {
          return { status: 400, body: { error: 'Цена в алмазах не задана' } };
        }

        const eligible = canPurchaseProduct(user, product);
        if (!eligible.ok) return { status: 400, body: { error: eligible.error } };

        const requestId = req.securityContext?.requestId;
        // Баланс покупных алмазов ДО списания: chargeResources тратит сначала
        // заработанные, потом покупные (spendResource). Нужно, чтобы refund
        // вернул paid-часть именно как покупные, а не как заработанные.
        const paidBefore = Math.max(0, user.purchasedCrystalsBalance || 0);
        const charge = ac.chargeResources(user, { crystals: price }, {
          actionType: 'real_shop_crystals',
          requestId,
          meta: { productId },
        });
        if (!charge.ok) {
          return { status: 400, body: { error: charge.error || 'Недостаточно алмазов' } };
        }
        // Повтор requestId при вытесненном replay-кэше: списание задедуплено,
        // fulfillRealShopOrder ниже отказал бы (заказ уже fulfilled) — и
        // сработал refund: игрок получал алмазы за воздух. Поэтому replay
        // завершаем успехом ДО fulfill/refund, без повторной выдачи.
        if (charge.idempotentReplay) {
          return {
            status: 200,
            body: {
              ok: true,
              productId,
              paidCrystals: 0,
              granted: {},
              user: publicState(user),
              vip: getVipProgress(user),
              idempotentReplay: true,
            },
          };
        }

        // orderId детерминирован по requestId: если replay-кэш вытеснен,
        // fulfillRealShopOrder всё равно дедупит выдачу по fulfilledOrderIds.
        const pseudoOrder = {
          orderId: requestId
            ? `crystals_${requestId}_${productId}`
            : `crystals_${Date.now().toString(36)}_${productId}`,
          userId,
          productId,
          currency: 'CRYSTALS',
          amount: price,
        };

        const fulfill = fulfillRealShopOrder(user, pseudoOrder, product, ac, requestId, deps.rewardDeps || {});
        if (!fulfill.ok) {
          // Refund: часть списания могла уйти из покупных алмазов
          // (purchasedCrystalsBalance) — её возвращаем как покупные
          // (флаг paidCrystals → grantPurchasedCrystals), остальное — как
          // заработанные. Иначе покупные алмазы «обесценивались» в фармленые.
          const paidSpent = Math.min(price, Math.max(0, paidBefore - Math.max(0, user.purchasedCrystalsBalance || 0)));
          if (paidSpent > 0) {
            ac.applyResourceChange(user, { crystals: paidSpent }, {
              actionType: 'real_shop_crystals_refund',
              requestId,
              meta: { productId, paidCrystals: true },
            });
          }
          if (price - paidSpent > 0) {
            ac.applyResourceChange(user, { crystals: price - paidSpent }, {
              actionType: 'real_shop_crystals_refund',
              requestId,
              meta: { productId },
            });
          }
          return { status: 400, body: { error: fulfill.error } };
        }

        const result = {
          status: 200,
          body: {
            ok: true,
            productId,
            paidCrystals: price,
            granted: fulfill.granted,
            user: publicState(user),
            vip: getVipProgress(user),
          },
        };
        markResult(result);
        await saveDataToDisk(userId);
        return result;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });
}

module.exports = {
  registerRealShopRoutes,
  reconcileUserOrders,
  recoverPendingOrders,
  grantPersistVerify,
  applyReferralCommission,
  // Экспортируется для тестов: коридор «сырая ошибка симуляции → код + текст».
  mapSimulationError,
  SIM_ERROR,
};
