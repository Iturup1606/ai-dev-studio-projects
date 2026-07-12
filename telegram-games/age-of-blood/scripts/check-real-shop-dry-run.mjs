#!/usr/bin/env node
/**
 * Проверка Real Shop в режиме DRY RUN после деплоя.
 *
 *   API_URL=https://ageofblood.net npm run check:real-shop
 *
 * Не отправляет реальные on-chain платежи — только catalog + dry-run confirm.
 */
const BASE = (process.env.API_URL || 'http://localhost:3001').replace(/\/$/, '');
const EXPECT_TREASURY = (process.env.REAL_SHOP_TREASURY_ADDRESS || '4XqqbZcxkmum9ppc6bpU3LMFoJL52cVSVpiRfza9kg2A').trim();
const PRODUCT_ID = process.env.REAL_SHOP_TEST_PRODUCT || 'starter_summon_10';
const CURRENCY = (process.env.REAL_SHOP_TEST_CURRENCY || 'USDC').toUpperCase();

const smokeUserId = `guest_rs_${Date.now()}`;
const smokeDeviceId = `rs-device-${Date.now()}`;
let sessionToken = null;
let guestSecret = null;

function fail(msg) {
  console.error(`❌ ${msg}`);
  process.exit(1);
}

function ok(msg) {
  console.log(`✅ ${msg}`);
}

async function jsonFetch(path, opts = {}) {
  const res = await fetch(`${BASE}${path}`, opts);
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text.slice(0, 200) }; }
  return { res, data };
}

async function ensureSession() {
  if (sessionToken) return sessionToken;
  const body = { userId: smokeUserId, profile: { first_name: 'RealShopCheck' }, deviceId: smokeDeviceId };
  if (guestSecret) body.guestSecret = guestSecret;
  const { res, data } = await jsonFetch('/api/init', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok || !data?.sessionToken) {
    fail(`init failed: ${res.status} ${JSON.stringify(data).slice(0, 160)}`);
  }
  sessionToken = data.sessionToken;
  if (data.guestSecret) guestSecret = data.guestSecret;
  return sessionToken;
}

async function authJson(path, body) {
  const token = await ensureSession();
  return jsonFetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
}

async function main() {
  console.log(`\n🛒 Real Shop DRY RUN check: ${BASE}\n`);

  const { res: healthRes, data: health } = await jsonFetch('/api/health');
  if (!healthRes.ok || !health?.ok) {
    fail(`health not ok: ${healthRes.status}`);
  }
  ok(`health ok (storage: ${health.storage?.mode || 'unknown'})`);

  const { res: catRes, data: catalog } = await jsonFetch('/api/real-shop/catalog');
  if (!catRes.ok) fail(`catalog HTTP ${catRes.status}`);

  if (!catalog.paymentsReady) {
    fail('Real Shop не готов — проверьте REAL_SHOP_* env на Vercel и redeploy');
  }
  ok('paymentsReady=true');

  if (catalog.dryRun !== true) {
    fail(`dryRun=${catalog.dryRun} — для безопасного теста нужен REAL_SHOP_DRY_RUN=1`);
  }
  ok('dryRun=true (реальные списания отключены)');

  if (catalog.network !== 'mainnet-beta') {
    fail(`network=${catalog.network}, ожидался mainnet-beta`);
  }
  ok('network=mainnet-beta');

  if (catalog.treasuryAddress !== EXPECT_TREASURY) {
    fail(`treasury mismatch: got ${catalog.treasuryAddress}, expected ${EXPECT_TREASURY}`);
  }
  ok(`treasury=${catalog.treasuryAddressShort || catalog.treasuryAddress}`);

  if (!Array.isArray(catalog.currencies) || !catalog.currencies.includes(CURRENCY)) {
    fail(`currency ${CURRENCY} недоступна: ${JSON.stringify(catalog.currencies)}`);
  }
  ok(`currency ${CURRENCY} доступна`);

  const { res: orderRes, data: orderData } = await authJson('/api/real-shop/orders', {
    userId: smokeUserId,
    productId: PRODUCT_ID,
    currency: CURRENCY,
  });
  if (!orderRes.ok || !orderData?.order?.orderId) {
    fail(`create order failed: ${orderRes.status} ${JSON.stringify(orderData).slice(0, 200)}`);
  }

  const orderId = orderData.order.orderId;
  ok(`order created: ${orderId}`);

  if (orderData.payment?.dryRun !== true) {
    fail('payment.dryRun !== true в ответе create order');
  }
  if (orderData.payment?.recipientAddress !== EXPECT_TREASURY) {
    fail(`order recipient != treasury (${orderData.payment?.recipientAddress})`);
  }
  ok('order payment targets treasury, dryRun flag set');

  const { res: confirmRes, data: confirmData } = await authJson(
    `/api/real-shop/orders/${orderId}/confirm`,
    {
      userId: smokeUserId,
      dryRun: true,
      walletAddress: 'DryRun1111111111111111111111111111111111',
    },
  );

  if (!confirmRes.ok || !confirmData?.ok) {
    fail(`dry-run confirm failed: ${confirmRes.status} ${JSON.stringify(confirmData).slice(0, 240)}`);
  }
  if (confirmData.dryRun !== true) {
    fail('confirm response dryRun !== true');
  }
  ok(`dry-run confirm ok, granted: ${JSON.stringify(confirmData.granted || {})}`);

  console.log('\n✅ Real Shop DRY RUN полностью прошёл проверку\n');
  console.log('REAL_SHOP_DRY_RUN=1 — реальные SOL/USDC не списывались.\n');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
