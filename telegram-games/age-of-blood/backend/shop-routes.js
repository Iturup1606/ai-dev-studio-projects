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
const { verifyMainnetPayment, verifyDryRunPayment } = require('./shop-payment-service');
const { canPurchaseProduct, fulfillRealShopOrder, ensureRealShopUserFields } = require('./shop-fulfillment');
const { getBetaConfig } = require('./beta-config');
const { reserveDistributedClaim, releaseDistributedClaim } = require('./anti-cheat/distributed-claim');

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
    res.json({
      permanentPurchases: user.permanentPurchases,
      purchaseHistory: user.purchaseHistory,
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

    const result = await createOrder({ userId, productId, currency: cur });
    if (!result.ok) return res.status(400).json(result);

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
    // Free (dry-run) fulfillment is only ever allowed on a non-production,
    // non-mainnet-beta box that itself has dry-run enabled. A client sending
    // dryRun:true can never, on its own, trigger free fulfillment.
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

    if (order.status === 'fulfilled') {
      return res.json({
        ok: true,
        alreadyFulfilled: true,
        orderId,
        user: publicState(user),
        vip: getVipProgress(user),
      });
    }

    const requestId = req.securityContext?.requestId;

    const userClaim = ac.assertNotClaimed(user, 'real_shop', sig);
    if (!userClaim.ok) return res.status(400).json(userClaim);

    const globalReservation = await reserveDistributedClaim('real_shop_tx', '_global', sig, { ttlSec: 90 * 24 * 60 * 60 });
    if (!globalReservation.ok) {
      return res.status(400).json({ error: 'Транзакция уже обработана', code: globalReservation.code });
    }

    let verified;
    try {
      if (order.status === 'pending') {
        verified = useDryRun
          ? dryRunPreview
          : await verifyMainnetPayment(order, sig);
        if (!verified.ok) {
          await releaseDistributedClaim(globalReservation);
          return res.status(400).json({ error: verified.error });
        }

        const confirm = await markOrderConfirmed(orderId, {
          txSignature: sig,
          walletAddress: walletAddress || verified.payerAddress,
          receivedAmount: verified.receivedRaw,
        });
        if (!confirm.ok) {
          await releaseDistributedClaim(globalReservation);
          return res.status(400).json({ error: confirm.error });
        }
      } else if (order.status === 'confirmed') {
        verified = { payerAddress: order.walletAddress };
      } else {
        await releaseDistributedClaim(globalReservation);
        return res.status(400).json({ error: `Заказ в статусе ${order.status}` });
      }

      const product = getRealShopProduct(order.productId);
      if (!product) {
        await markOrderFailed(orderId, 'product_missing');
        await releaseDistributedClaim(globalReservation);
        return res.status(500).json({ error: 'Товар каталога не найден' });
      }

      const fulfill = fulfillRealShopOrder(user, order, product, ac, requestId, deps.rewardDeps || {});
      if (!fulfill.ok) {
        await markOrderFailed(orderId, fulfill.error);
        await releaseDistributedClaim(globalReservation);
        return res.status(400).json({ error: fulfill.error });
      }

      ac.recordClaim(user, 'real_shop', sig, {
        orderId,
        productId: order.productId,
        currency: order.currency,
        amount: order.amount,
      });

      await markOrderFulfilled(orderId);
      saveDataToDisk(userId);

      res.json({
        ok: true,
        orderId,
        txSignature: sig,
        dryRun: !!useDryRun,
        granted: fulfill.granted,
        user: publicState(user),
        vip: getVipProgress(user),
      });
    } catch (e) {
      await releaseDistributedClaim(globalReservation);
      await markOrderFailed(orderId, e.message);
      res.status(500).json({ error: e.message || 'Ошибка обработки оплаты' });
    }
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

module.exports = { registerRealShopRoutes };
