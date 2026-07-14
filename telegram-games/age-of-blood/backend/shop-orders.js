/**
 * Real shop order persistence — separate from BLOOD devnet.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { getRealShopConfig } = require('./shop-config');
const { getRealShopProduct, isCryptoProduct } = require('./shop-catalog');
const { currentSeasonInfo } = require('./pvp-season');
const { loadShopOrder, saveShopOrder } = require('./storage');

const ORDERS_FILE = path.join(__dirname, 'shop-orders-data.json');
const ordersById = new Map();
let loaded = false;

function buildOrderMemo(orderId) {
  return `Age of Blood|order:${orderId}`;
}

function parseMemoOrderId(memo) {
  if (!memo || typeof memo !== 'string') return null;
  const match = memo.match(/order:([a-zA-Z0-9_-]+)/);
  return match ? match[1] : null;
}

function usdcToRaw(amount, decimals = 6) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) return '0';
  return BigInt(Math.round(n * 10 ** decimals)).toString();
}

function solToLamports(sol) {
  const n = Number(sol);
  if (!Number.isFinite(n) || n <= 0) return '0';
  return BigInt(Math.round(n * 1e9)).toString();
}

function createOrderId() {
  return `ord_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
}

function loadOrdersFromDisk() {
  if (loaded) return;
  loaded = true;
  try {
    if (!fs.existsSync(ORDERS_FILE)) return;
    const parsed = JSON.parse(fs.readFileSync(ORDERS_FILE, 'utf8'));
    const list = parsed?.orders || [];
    list.forEach((o) => { if (o?.orderId) ordersById.set(o.orderId, o); });
  } catch (e) {
    console.warn('[shop-orders] load failed:', e.message);
  }
}

function persistOrdersToDisk() {
  try {
    const orders = [...ordersById.values()].slice(-5000);
    fs.writeFileSync(ORDERS_FILE, JSON.stringify({ orders, savedAt: Date.now() }, null, 0));
  } catch (e) {
    console.warn('[shop-orders] save failed:', e.message);
  }
}

async function getOrder(orderId) {
  loadOrdersFromDisk();
  if (ordersById.has(orderId)) return ordersById.get(orderId);
  // Cross-instance / cold-start recovery: orders live in KV (one key per order).
  const kvOrder = await loadShopOrder(orderId);
  if (kvOrder) {
    ordersById.set(orderId, kvOrder);
    return kvOrder;
  }
  return null;
}

function findOrderByTxSignature(signature) {
  loadOrdersFromDisk();
  for (const o of ordersById.values()) {
    if (o.txSignature === signature) return o;
  }
  return null;
}

async function createOrder({ userId, productId, currency }) {
  loadOrdersFromDisk();
  const cfg = getRealShopConfig();
  if (!cfg.paymentsReady) {
    return { ok: false, error: 'Real shop не настроен на сервере', code: 'REAL_SHOP_DISABLED' };
  }
  // Guard before creating an order (single source of truth = REAL_SHOP_TREASURY_ADDRESS):
  // payments only on mainnet-beta, never devnet, and treasury must be a valid pubkey.
  if (cfg.network !== 'mainnet-beta') {
    return { ok: false, error: 'Оплата доступна только в сети mainnet-beta', code: 'REAL_SHOP_NETWORK_INVALID' };
  }
  if (!cfg.treasuryValid || !cfg.treasuryAddress) {
    return { ok: false, error: 'Treasury-адрес магазина не настроен', code: 'REAL_SHOP_TREASURY_INVALID' };
  }

  const product = getRealShopProduct(productId);
  if (!product) return { ok: false, error: 'Товар не найден' };
  if (!isCryptoProduct(product)) {
    return { ok: false, error: 'Товар покупается за алмазы' };
  }

  const price = product.prices[currency];
  if (price == null) return { ok: false, error: `Валюта ${currency} недоступна для этого товара` };
  if (!cfg.usdcEnabled && currency === 'USDC') return { ok: false, error: 'USDC отключён' };
  if (!cfg.solEnabled && currency === 'SOL') return { ok: false, error: 'SOL отключён' };

  const orderId = createOrderId();
  const now = Date.now();
  // expectedAmount is computed server-side from the catalog price for this
  // orderId — never taken from the frontend.
  const expectedAmount = currency === 'USDC'
    ? usdcToRaw(price, cfg.usdcDecimals)
    : solToLamports(price);
  const order = {
    orderId,
    userId,
    productId,
    productName: product.name,
    category: product.category,
    // Payment provider is always Solana for real-money orders.
    provider: 'solana',
    currency,
    network: cfg.network,
    amount: price,
    // Explicit audit fields. amountRaw/recipientAddress/txSignature are kept as
    // internal aliases used by the payment verifier and the frontend payload.
    expectedAmount,
    amountRaw: expectedAmount,
    receivedAmount: null,
    treasuryAddress: cfg.treasuryAddress,
    recipientAddress: cfg.treasuryAddress,
    transactionSignature: null,
    txSignature: null,
    // Buyer wallet is captured from the verified on-chain transaction.
    buyerWallet: null,
    seasonId: currentSeasonInfo().seasonId,
    usdcMint: currency === 'USDC' ? cfg.usdcMint : null,
    memo: buildOrderMemo(orderId),
    status: 'pending',
    walletAddress: null,
    createdAt: now,
    expiresAt: now + cfg.orderTtlMs,
    confirmedAt: null,
    fulfilledAt: null,
    reward: product.reward,
    oneTime: !!product.oneTime,
  };

  ordersById.set(orderId, order);
  persistOrdersToDisk();
  await saveShopOrder(order);
  return { ok: true, order };
}

async function markOrderConfirmed(orderId, { txSignature, walletAddress, receivedAmount }) {
  const order = await getOrder(orderId);
  if (!order) return { ok: false, error: 'Заказ не найден' };
  if (order.status === 'confirmed') return { ok: true, order, alreadyConfirmed: true };
  if (order.status !== 'pending') return { ok: false, error: `Заказ в статусе ${order.status}` };
  if (Date.now() > order.expiresAt) {
    order.status = 'expired';
    persistOrdersToDisk();
    await saveShopOrder(order);
    return { ok: false, error: 'Срок заказа истёк — создайте новый' };
  }

  order.status = 'confirmed';
  order.txSignature = txSignature;
  order.transactionSignature = txSignature;
  // receivedAmount is the amount actually observed on the Mainnet transaction,
  // not a value supplied by the client.
  order.receivedAmount = receivedAmount != null ? String(receivedAmount) : order.expectedAmount;
  order.walletAddress = walletAddress;
  order.buyerWallet = walletAddress;
  order.confirmedAt = Date.now();
  ordersById.set(orderId, order);
  persistOrdersToDisk();
  await saveShopOrder(order);
  return { ok: true, order };
}

async function markOrderFulfilled(orderId) {
  const order = await getOrder(orderId);
  if (!order) return;
  order.status = 'fulfilled';
  order.fulfilledAt = Date.now();
  ordersById.set(orderId, order);
  persistOrdersToDisk();
  await saveShopOrder(order);
}

async function markOrderFailed(orderId, reason) {
  const order = await getOrder(orderId);
  if (!order) return;
  order.status = 'failed';
  order.failReason = reason;
  ordersById.set(orderId, order);
  persistOrdersToDisk();
  await saveShopOrder(order);
}

function listUserOrders(userId, limit = 20) {
  loadOrdersFromDisk();
  return [...ordersById.values()]
    .filter((o) => o.userId === userId)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, limit)
    .map((o) => ({
      orderId: o.orderId,
      productId: o.productId,
      productName: o.productName,
      currency: o.currency,
      amount: o.amount,
      status: o.status,
      createdAt: o.createdAt,
      txSignature: o.txSignature,
    }));
}

function publicOrderPayload(order) {
  return {
    orderId: order.orderId,
    productId: order.productId,
    productName: order.productName,
    provider: order.provider || 'solana',
    currency: order.currency,
    network: order.network,
    amount: order.amount,
    expectedAmount: order.expectedAmount,
    receivedAmount: order.receivedAmount,
    amountRaw: order.amountRaw,
    treasuryAddress: order.treasuryAddress,
    recipientAddress: order.recipientAddress,
    buyerWallet: order.buyerWallet,
    seasonId: order.seasonId,
    usdcMint: order.usdcMint,
    memo: order.memo,
    status: order.status,
    transactionSignature: order.transactionSignature,
    expiresAt: order.expiresAt,
    createdAt: order.createdAt,
    confirmedAt: order.confirmedAt,
    fulfilledAt: order.fulfilledAt,
  };
}

module.exports = {
  buildOrderMemo,
  parseMemoOrderId,
  usdcToRaw,
  solToLamports,
  createOrder,
  getOrder,
  findOrderByTxSignature,
  markOrderConfirmed,
  markOrderFulfilled,
  markOrderFailed,
  listUserOrders,
  publicOrderPayload,
};
