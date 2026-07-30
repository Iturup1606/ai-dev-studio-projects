#!/usr/bin/env node
/**
 * Проверка Real Shop после деплоя.
 *
 *   API_URL=https://ageofblood.net npm run check:real-shop
 *
 * Не отправляет реальные on-chain платежи. Синхронизирован с реальным гейтом:
 * dry-run confirm на сети mainnet-beta отклоняется ВСЕГДА (см. shop-routes.js,
 * код DRY_RUN_ON_MAINNET), а createOrder работает только на mainnet-beta —
 * поэтому «полный dry-run прогон» структурно невозможен, и скрипт проверяет:
 *   1) конфиг (paymentsReady, network, treasury, валюты);
 *   2) что приватный rpcUrl НЕ утекает в payment payload заказа;
 *   3) что dry-run confirm на mainnet отклоняется (ожидаемое поведение
 *      безопасности), а не выдаёт товар бесплатно.
 */
const BASE = (process.env.API_URL || 'http://localhost:3001').replace(/\/$/, '');
// Ожидаемый адрес казны берётся ТОЛЬКО из env. Раньше здесь стоял дефолт
// ...9kg2A — валидный base58, но OFF-CURVE адрес (без ключевой пары): проверка
// с таким дефолтом «подтверждала» битую казну, а реальные платежи ушли бы в
// невосстановимое никуда. Никаких вкомпилированных адресов в money-path.
const EXPECT_TREASURY = (process.env.REAL_SHOP_TREASURY_ADDRESS || '').trim();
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

function note(msg) {
  console.log(`ℹ️  ${msg}`);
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
  // Новый гость создаётся только явным createGuest:true (см. /api/init в
  // server.js) — без него сервер отвечает 401 AUTH_REQUIRED.
  const body = {
    userId: smokeUserId,
    profile: { first_name: 'RealShopCheck' },
    deviceId: smokeDeviceId,
    createGuest: !guestSecret,
  };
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
  console.log(`\n🛒 Real Shop check (config + safety gate): ${BASE}\n`);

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

  if (catalog.network !== 'mainnet-beta') {
    fail(`network=${catalog.network}, ожидался mainnet-beta`);
  }
  ok('network=mainnet-beta');

  // dryRun — информационно. В production NODE_ENV принудительно выключает его
  // (shop-config.js); на mainnet-beta dry-run confirm отклоняется гейтом в
  // любом случае — это проверяется ниже как ОЖИДАЕМОЕ поведение.
  note(`dryRun=${catalog.dryRun} (на mainnet-beta dry-run confirm всё равно отклоняется)`);

  if (!catalog.treasuryAddress) {
    fail('в каталоге нет treasuryAddress — казна не настроена на сервере');
  }
  const treasuryLabel = catalog.treasuryAddressShort || catalog.treasuryAddress;
  if (EXPECT_TREASURY) {
    if (catalog.treasuryAddress !== EXPECT_TREASURY) {
      fail(`treasury mismatch: got ${catalog.treasuryAddress}, expected ${EXPECT_TREASURY}`);
    }
    ok(`treasury=${treasuryLabel} (совпал с REAL_SHOP_TREASURY_ADDRESS)`);
  } else {
    note(`treasury=${treasuryLabel} — точную сверку пропускаем: задайте REAL_SHOP_TREASURY_ADDRESS, чтобы проверить адрес казны`);
  }
  // Дальше сверяем получателя заказа с казной каталога: даже без env-ожидания
  // расхождение «заказ платит не туда, куда указывает каталог» обязано падать.
  const expectedRecipient = EXPECT_TREASURY || catalog.treasuryAddress;

  if (!Array.isArray(catalog.currencies) || !catalog.currencies.includes(CURRENCY)) {
    fail(`currency ${CURRENCY} недоступна: ${JSON.stringify(catalog.currencies)}`);
  }
  ok(`currency ${CURRENCY} доступна`);

  const { res: orderRes, data: orderData } = await authJson('/api/real-shop/orders', {
    userId: smokeUserId,
    productId: PRODUCT_ID,
    currency: CURRENCY,
  });

  if (orderData?.code === 'SHOP_LEVEL_REQUIRED') {
    // Свежий гость ниже минимального уровня — гейт работает как задумано;
    // проверки уровня оплаты на этом аккаунте невозможны, это норма.
    ok(`level gate работает: создание заказа отклонено (нужен уровень ${orderData.requiredLevel})`);
    console.log('\n✅ Real Shop config-check прошёл (payment-проверки пропущены: level gate)\n');
    return;
  }

  if (!orderRes.ok || !orderData?.order?.orderId) {
    fail(`create order failed: ${orderRes.status} ${JSON.stringify(orderData).slice(0, 200)}`);
  }

  const orderId = orderData.order.orderId;
  ok(`order created: ${orderId}`);

  if (!orderData.payment) {
    fail('в ответе create order нет payment payload');
  }
  if ('rpcUrl' in orderData.payment) {
    fail('payment.rpcUrl утёк клиенту — приватный RPC (ключ Helius) не должен покидать сервер');
  }
  ok('payment payload без rpcUrl (приватный RPC не отдаётся)');
  if (orderData.payment.recipientAddress !== expectedRecipient) {
    fail(`order recipient != treasury (${orderData.payment.recipientAddress})`);
  }
  ok('order payment targets treasury');

  // Гейт безопасности: dry-run confirm на mainnet-beta обязан быть отклонён.
  // Успех здесь означал бы бесплатную выдачу на денежном сервере.
  const { res: confirmRes, data: confirmData } = await authJson(
    `/api/real-shop/orders/${orderId}/confirm`,
    {
      userId: smokeUserId,
      dryRun: true,
      walletAddress: 'DryRun1111111111111111111111111111111111',
    },
  );

  if (confirmRes.ok && confirmData?.ok) {
    fail('dry-run confirm ПРОШЁЛ на mainnet — бесплатная выдача возможна, это критическая уязвимость');
  }
  if (confirmData?.code !== 'DRY_RUN_ON_MAINNET') {
    fail(`dry-run confirm отклонён неожиданным кодом: ${confirmRes.status} ${JSON.stringify(confirmData).slice(0, 240)}`);
  }
  ok('dry-run confirm на mainnet отклонён (DRY_RUN_ON_MAINNET) — ожидаемое поведение');

  console.log('\n✅ Real Shop config + safety gate проверены\n');
  console.log('Реальные SOL/USDC не списывались. Dry-run на mainnet невозможен by design.\n');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
