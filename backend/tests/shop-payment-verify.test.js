const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const express = require('express');
const fs = require('fs');
const path = require('path');
const { Keypair } = require('@solana/web3.js');

// 1.5.2: проверка on-chain верификации платежей и confirm-пути без реальной
// сети — JSON-RPC стаб отвечает на getParsedTransaction поддельной parsed-tx.
//
// Покрывает:
//  - переплата (SOL/USDC) принимается, недоплата отклоняется;
//  - оплаченный заказ, подтвердившийся после expiresAt, НЕ уходит в 'expired'
//    (Path B подтверждает с force после успешной верификации);
//  - dry-run confirm на mainnet-beta отклоняется кодом DRY_RUN_ON_MAINNET.

const TREASURY = Keypair.generate().publicKey.toBase58(); // on-curve — иначе не выводится USDC ATA
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const MEMO_PID = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';
const BUYER = Keypair.generate().publicKey.toBase58();
const ORDERS_FILE = path.join(__dirname, '..', 'shop-orders-data.json');

const ENV_KEYS = [
  'REAL_SHOP_ENABLED', 'REAL_SHOP_NETWORK', 'REAL_SHOP_RPC_URL',
  'REAL_SHOP_TREASURY_ADDRESS', 'REAL_SHOP_HALT', 'REAL_SHOP_DRY_RUN',
  'REAL_SHOP_SOL_ENABLED', 'REAL_SHOP_USDC_ENABLED', 'REAL_SHOP_USDC_MINT',
];

let rpcTx = null;
let rpcServer = null;
let rpcPort = null;
const savedEnv = {};

// Полный формат ParsedTransactionWithMeta — web3.js валидирует ответ RPC по
// схеме, минимального { meta, transaction } недостаточно.
function txFor(order, transferIx) {
  return {
    slot: 250000000,
    blockTime: Math.floor(Date.now() / 1000),
    version: 'legacy',
    transaction: {
      signatures: ['sigStub'],
      message: {
        accountKeys: [],
        instructions: [
          { program: 'spl-memo', programId: MEMO_PID, parsed: order.memo },
          transferIx,
        ],
        recentBlockhash: '11111111111111111111111111111111',
      },
    },
    meta: {
      err: null,
      fee: 5000,
      preBalances: [1000000000, 0],
      postBalances: [939995000, 60000000],
      innerInstructions: [],
      logMessages: [],
      preTokenBalances: [],
      postTokenBalances: [],
      loadedAddresses: { writable: [], readonly: [] },
      computeUnitsConsumed: 1000,
    },
  };
}

function solTransfer(lamports) {
  return {
    program: 'system',
    programId: '11111111111111111111111111111111',
    parsed: { type: 'transfer', info: { source: BUYER, destination: TREASURY, lamports: String(lamports) } },
  };
}

before(async () => {
  for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
  rpcServer = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let parsed = {};
      try { parsed = JSON.parse(body); } catch { /* ignore */ }
      res.setHeader('content-type', 'application/json');
      // web3.js createRpcResult требует строковый id — echo как строку.
      res.end(JSON.stringify({ jsonrpc: '2.0', id: String(parsed.id ?? '1'), result: rpcTx }));
    });
  });
  await new Promise((r) => { rpcServer.listen(0, '127.0.0.1', r); });
  rpcPort = rpcServer.address().port;

  process.env.REAL_SHOP_ENABLED = '1';
  process.env.REAL_SHOP_NETWORK = 'mainnet-beta';
  process.env.REAL_SHOP_RPC_URL = `http://127.0.0.1:${rpcPort}`;
  process.env.REAL_SHOP_TREASURY_ADDRESS = TREASURY;
  process.env.REAL_SHOP_HALT = '0';
  delete process.env.REAL_SHOP_DRY_RUN;
  delete process.env.REAL_SHOP_USDC_MINT; // дефолтный mainnet mint
  process.env.REAL_SHOP_SOL_ENABLED = '1';
  process.env.REAL_SHOP_USDC_ENABLED = '1';
});

after(() => new Promise((r) => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
  // Тестовые заказы — временный gitignored файл, не оставляем за собой.
  try { fs.rmSync(ORDERS_FILE, { force: true }); } catch { /* ignore */ }
  return rpcServer ? rpcServer.close(r) : r();
}));

describe('verifyMainnetPayment — переплата принимается, недоплата отклоняется', () => {
  const { verifyMainnetPayment, resolveTreasuryUsdcAta } = require('../shop-payment-service');
  const { buildOrderMemo } = require('../shop-orders');

  function solOrder(amountRaw) {
    return {
      orderId: 'ord_verify_sol',
      network: 'mainnet-beta',
      recipientAddress: TREASURY,
      currency: 'SOL',
      amountRaw,
      expectedAmount: amountRaw,
      memo: buildOrderMemo('ord_verify_sol'),
    };
  }

  function usdcOrder(amountRaw) {
    return {
      orderId: 'ord_verify_usdc',
      network: 'mainnet-beta',
      recipientAddress: TREASURY,
      currency: 'USDC',
      amountRaw,
      expectedAmount: amountRaw,
      usdcMint: USDC_MINT,
      memo: buildOrderMemo('ord_verify_usdc'),
    };
  }

  it('SOL: переплата принимается, receivedRaw — фактическая сумма', async () => {
    const order = solOrder('50000000');
    rpcTx = txFor(order, solTransfer(60000000));
    const r = await verifyMainnetPayment(order, 'sigOverpaySol');
    assert.equal(r.ok, true);
    assert.equal(r.receivedRaw, '60000000');
    assert.equal(r.payerAddress, BUYER);
  });

  it('SOL: недоплата отклоняется', async () => {
    const order = solOrder('50000000');
    rpcTx = txFor(order, solTransfer(49999999));
    const r = await verifyMainnetPayment(order, 'sigUnderpaySol');
    assert.equal(r.ok, false);
    assert.match(r.error, /SOL/);
  });

  it('SOL: точная сумма по-прежнему проходит', async () => {
    const order = solOrder('50000000');
    rpcTx = txFor(order, solTransfer(50000000));
    const r = await verifyMainnetPayment(order, 'sigExactSol');
    assert.equal(r.ok, true);
    assert.equal(r.receivedRaw, '50000000');
  });

  it('USDC: переплата принимается', async () => {
    const order = usdcOrder('10000000');
    const ata = (await resolveTreasuryUsdcAta(TREASURY, USDC_MINT)).toBase58();
    rpcTx = txFor(order, {
      program: 'spl-token',
      programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
      parsed: { type: 'transferChecked', info: { destination: ata, mint: USDC_MINT, amount: '12000000', authority: BUYER } },
    });
    const r = await verifyMainnetPayment(order, 'sigOverpayUsdc');
    assert.equal(r.ok, true);
    assert.equal(r.receivedRaw, '12000000');
  });

  it('USDC: недоплата отклоняется', async () => {
    const order = usdcOrder('10000000');
    const ata = (await resolveTreasuryUsdcAta(TREASURY, USDC_MINT)).toBase58();
    rpcTx = txFor(order, {
      program: 'spl-token',
      programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
      parsed: { type: 'transferChecked', info: { destination: ata, mint: USDC_MINT, amount: '9999999', authority: BUYER } },
    });
    const r = await verifyMainnetPayment(order, 'sigUnderpayUsdc');
    assert.equal(r.ok, false);
    assert.match(r.error, /USDC/);
  });
});

describe('confirm — expired-заказ с валидной оплатой подтверждается, dry-run отклонён', () => {
  const { createOrder, getOrder, markOrderConfirmed } = require('../shop-orders');
  const { registerRealShopRoutes } = require('../shop-routes');
  const { resolveTreasuryUsdcAta } = require('../shop-payment-service');

  let server; let base;
  const users = {
    guest_x: { id: 'guest_x', lordLevel: 10, resources: {} },
  };
  const realLog = console.log;
  const realErr = console.error;

  before(async () => {
    console.log = () => {};
    console.error = () => {};
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      const u = users[req.headers['x-test-user']] || null;
      if (u) req.authenticatedUserId = u.id;
      next();
    });
    registerRealShopRoutes(app, {
      users,
      saveDataToDisk: async () => {},
      publicState: (u) => ({ id: u.id }),
      antiCheat: {
        applyResourceChange(u, d) { for (const [k, v] of Object.entries(d)) u[k] = (u[k] || 0) + v; },
        recordClaim() {},
        assertNotClaimed() { return { ok: true }; },
      },
      getVipProgress: () => null,
    });
    await new Promise((r) => { server = app.listen(0, r); });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => new Promise((r) => {
    console.log = realLog;
    console.error = realErr;
    return server ? server.close(r) : r();
  }));

  const post = (p, body, asUser) => fetch(`${base}${p}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(asUser ? { 'x-test-user': asUser } : {}) },
    body: JSON.stringify(body || {}),
  }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => ({})) }));

  it('оплата после expiresAt: заказ подтверждается и выдаётся, а не уходит в expired', async () => {
    const created = await createOrder({
      userId: 'guest_x', productId: 'diamonds_1000', currency: 'USDC', lordLevel: 10,
    });
    assert.equal(created.ok, true);
    const order = await getOrder(created.order.orderId);
    // Игрок оплатил в последнюю минуту, кошелёк вернулся уже после expiresAt.
    order.expiresAt = Date.now() - 1000;

    const ata = (await resolveTreasuryUsdcAta(TREASURY, USDC_MINT)).toBase58();
    rpcTx = txFor(order, {
      program: 'spl-token',
      programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
      parsed: { type: 'transferChecked', info: { destination: ata, mint: USDC_MINT, amount: order.amountRaw, authority: BUYER } },
    });

    const { status, body } = await post(
      `/api/real-shop/orders/${order.orderId}/confirm`,
      { userId: 'guest_x', txSignature: 'sigExpiredButPaid', walletAddress: BUYER },
      'guest_x',
    );
    assert.equal(status, 200, JSON.stringify(body).slice(0, 240));
    assert.equal(body.ok, true);
    assert.equal(body.order.status, 'fulfilled');
    assert.equal(users.guest_x.crystals, 1000, 'алмазы выданы по оплаченному заказу');

    const afterOrder = await getOrder(order.orderId);
    assert.equal(afterOrder.status, 'fulfilled');
    assert.notEqual(afterOrder.status, 'expired');
  });

  it('markOrderConfirmed без force по-прежнему хоронит просроченный заказ (гейт не ослаблен)', async () => {
    const created = await createOrder({
      userId: 'guest_x', productId: 'diamonds_1000', currency: 'USDC', lordLevel: 10,
    });
    const order = await getOrder(created.order.orderId);
    order.expiresAt = Date.now() - 1000;
    const r = await markOrderConfirmed(order.orderId, { txSignature: 'sigNoForce' });
    assert.equal(r.ok, false);
    assert.equal((await getOrder(order.orderId)).status, 'expired');
  });

  it('dry-run confirm на mainnet-beta отклоняется кодом DRY_RUN_ON_MAINNET', async () => {
    const created = await createOrder({
      userId: 'guest_x', productId: 'diamonds_1000', currency: 'USDC', lordLevel: 10,
    });
    const { status, body } = await post(
      `/api/real-shop/orders/${created.order.orderId}/confirm`,
      { userId: 'guest_x', dryRun: true, walletAddress: BUYER },
      'guest_x',
    );
    assert.equal(status, 400);
    assert.equal(body.code, 'DRY_RUN_ON_MAINNET');
  });
});
