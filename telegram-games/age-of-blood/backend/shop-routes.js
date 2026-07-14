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

function registerRealShopRoutes(app, deps) {
  const { users, saveDataToDisk, publicState, antiCheat: ac, getVipProgress } = deps;

  app.get('/api/real-shop/catalog', (_req, res) => {
    const cfg = getRealShopConfig();
    const beta = getBetaConfig();
    res.json({
      ...publicRealShopConfig(),
      beta: {
        purchasesCarryOver: beta.purchasesCarryOver,
        battlePassCarryMode: beta.battlePassCarryMode,
        battlePassCarryModes: beta.battlePassCarryModes,
      },
      products: listPublicCatalog(cfg),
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
