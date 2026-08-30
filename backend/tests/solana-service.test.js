const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const nacl = require('tweetnacl');
const { Keypair } = require('@solana/web3.js');

const bs58mod = require('bs58');
const bs58 = typeof bs58mod.decode === 'function' ? bs58mod : bs58mod.default;

// 1-6: тесты solana-service (и верификации платежа shop-payment-service) без
// реальной сети — JSON-RPC стаб на 127.0.0.1 отвечает на getParsedTransaction
// поддельной parsed-tx (паттерн как в shop-payment-verify.test.js).
//
// Покрывает:
//  - verifyWalletSignature: валидная/невалидная подпись, чужой pubkey;
//  - verifySolTransfer: сумма, получатель, возраст tx, blockTime edge case;
//  - verifyMainnetPayment: memo, сумма, получатель, mint (USDC);
//  - commitment, запрашиваемый у RPC при подтверждении транзакции.

const TREASURY = Keypair.generate().publicKey.toBase58(); // on-curve — иначе не выводится USDC ATA
const BUYER = Keypair.generate().publicKey.toBase58();
const STRANGER = Keypair.generate().publicKey.toBase58();
const USDC_MINT = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const OTHER_MINT = Keypair.generate().publicKey.toBase58();
const MEMO_PID = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';

const ENV_KEYS = [
  'SOLANA_RPC_URL',
  'REAL_SHOP_ENABLED', 'REAL_SHOP_NETWORK', 'REAL_SHOP_RPC_URL',
  'REAL_SHOP_TREASURY_ADDRESS', 'REAL_SHOP_HALT', 'REAL_SHOP_DRY_RUN',
  'REAL_SHOP_SOL_ENABLED', 'REAL_SHOP_USDC_ENABLED', 'REAL_SHOP_USDC_MINT',
];

let rpcTx = null;
let lastRpcParams = null;
let rpcServer = null;
const savedEnv = {};

// Полный формат ParsedTransactionWithMeta — web3.js валидирует ответ RPC по
// схеме, минимального { meta, transaction } недостаточно.
function txFor(instructions, { blockTime = Math.floor(Date.now() / 1000) } = {}) {
  return {
    slot: 250000000,
    blockTime,
    version: 'legacy',
    transaction: {
      signatures: ['sigStub'],
      message: {
        accountKeys: [],
        instructions,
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

function solTransferIx({ source = BUYER, destination = TREASURY, lamports }) {
  return {
    program: 'system',
    programId: '11111111111111111111111111111111',
    parsed: { type: 'transfer', info: { source, destination, lamports: String(lamports) } },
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
      lastRpcParams = { method: parsed.method, params: parsed.params };
      res.setHeader('content-type', 'application/json');
      // web3.js createRpcResult требует строковый id — echo как строку.
      res.end(JSON.stringify({ jsonrpc: '2.0', id: String(parsed.id ?? '1'), result: rpcTx }));
    });
  });
  await new Promise((r) => { rpcServer.listen(0, '127.0.0.1', r); });
  const rpcUrl = `http://127.0.0.1:${rpcServer.address().port}`;

  // solana-service (BLOOD) и shop-payment-service (Real Shop) смотрят в разные
  // env — направляем оба на один стаб.
  process.env.SOLANA_RPC_URL = rpcUrl;
  process.env.REAL_SHOP_ENABLED = '1';
  process.env.REAL_SHOP_NETWORK = 'mainnet-beta';
  process.env.REAL_SHOP_RPC_URL = rpcUrl;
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
  return rpcServer ? rpcServer.close(r) : r();
}));

describe('verifyWalletSignature', () => {
  const { verifyWalletSignature } = require('../solana-service');
  const kp = Keypair.generate();
  const message = 'Age of Blood wallet link\nuserId: guest_1\ntimestamp: 1700000000000';
  const messageBytes = new TextEncoder().encode(message);
  const signatureB58 = bs58.encode(nacl.sign.detached(messageBytes, kp.secretKey));

  it('валидная подпись принимается', () => {
    assert.equal(verifyWalletSignature(message, signatureB58, kp.publicKey.toBase58()), true);
  });

  it('подпись от чужого pubkey отклоняется', () => {
    const other = Keypair.generate();
    assert.equal(verifyWalletSignature(message, signatureB58, other.publicKey.toBase58()), false);
  });

  it('подпись другого сообщения отклоняется', () => {
    assert.equal(verifyWalletSignature(`${message}\nextra`, signatureB58, kp.publicKey.toBase58()), false);
  });

  it('битая base58-подпись отклоняется без исключения', () => {
    assert.equal(verifyWalletSignature(message, '!!!not-base58!!!', kp.publicKey.toBase58()), false);
  });

  it('невалидный адрес кошелька отклоняется', () => {
    assert.equal(verifyWalletSignature(message, signatureB58, 'not-a-pubkey'), false);
  });

  it('пустые параметры отклоняются', () => {
    assert.equal(verifyWalletSignature('', signatureB58, kp.publicKey.toBase58()), false);
    assert.equal(verifyWalletSignature(message, '', kp.publicKey.toBase58()), false);
    assert.equal(verifyWalletSignature(message, signatureB58, ''), false);
  });
});

describe('verifySolTransfer — сумма, получатель, возраст', () => {
  const { verifySolTransfer } = require('../solana-service');
  const base = { signature: 'sigSol', expectedFrom: BUYER, expectedTo: TREASURY, minLamports: 50000000 };

  it('перевод нужной суммы нужному получателю принимается', async () => {
    rpcTx = txFor([solTransferIx({ lamports: 50000000 })]);
    const r = await verifySolTransfer(base);
    assert.equal(r.ok, true);
    assert.equal(r.lamports, '50000000');
  });

  it('переплата принимается, lamports — фактическая сумма', async () => {
    rpcTx = txFor([solTransferIx({ lamports: 60000000 })]);
    const r = await verifySolTransfer(base);
    assert.equal(r.ok, true);
    assert.equal(r.lamports, '60000000');
  });

  it('недоплата отклоняется', async () => {
    rpcTx = txFor([solTransferIx({ lamports: 49999999 })]);
    const r = await verifySolTransfer(base);
    assert.equal(r.ok, false);
    assert.match(r.error, /Сумма перевода/);
  });

  it('перевод другому получателю не засчитывается', async () => {
    rpcTx = txFor([solTransferIx({ destination: STRANGER, lamports: 50000000 })]);
    const r = await verifySolTransfer(base);
    assert.equal(r.ok, false);
    assert.match(r.error, /Сумма перевода/);
  });

  it('перевод от чужого отправителя не засчитывается', async () => {
    rpcTx = txFor([solTransferIx({ source: STRANGER, lamports: 50000000 })]);
    const r = await verifySolTransfer(base);
    assert.equal(r.ok, false);
  });

  it('несколько переводов получателю суммируются', async () => {
    rpcTx = txFor([
      solTransferIx({ lamports: 30000000 }),
      solTransferIx({ lamports: 20000000 }),
    ]);
    const r = await verifySolTransfer(base);
    assert.equal(r.ok, true);
    assert.equal(r.lamports, '50000000');
  });

  it('отклонённая сетью транзакция отклоняется', async () => {
    rpcTx = txFor([solTransferIx({ lamports: 50000000 })]);
    rpcTx.meta.err = { InstructionError: [0, 'Custom'] };
    const r = await verifySolTransfer(base);
    assert.equal(r.ok, false);
    assert.match(r.error, /отклонена сетью/);
  });

  it('транзакция не найдена — понятная ошибка', async () => {
    rpcTx = null;
    const r = await verifySolTransfer(base);
    assert.equal(r.ok, false);
    assert.match(r.error, /не найдена/);
  });

  it('слишком старая транзакция отклоняется', async () => {
    const hourAgo = Math.floor(Date.now() / 1000) - 3600;
    rpcTx = txFor([solTransferIx({ lamports: 50000000 })], { blockTime: hourAgo });
    const r = await verifySolTransfer(base);
    assert.equal(r.ok, false);
    assert.match(r.error, /слишком старая/);
  });

  it('tx без blockTime отклоняется (WAVE 2-2)', async () => {
    // Подстановка Date.now() вместо отсутствующего blockTime позволяла подсунуть
    // неподтверждённую по времени tx как свежую — теперь это отказ.
    rpcTx = txFor([solTransferIx({ lamports: 50000000 })], { blockTime: null });
    const r = await verifySolTransfer(base);
    assert.equal(r.ok, false);
    assert.match(r.error, /blockTime/);
  });

  it('у RPC запрашивается jsonParsed с maxSupportedTransactionVersion', async () => {
    rpcTx = txFor([solTransferIx({ lamports: 50000000 })]);
    await verifySolTransfer(base);
    // Новые версии web3.js шлют getTransaction с encoding jsonParsed вместо
    // легаси getParsedTransaction — принимаем оба варианта.
    assert.ok(
      ['getParsedTransaction', 'getTransaction'].includes(lastRpcParams.method),
      `неожиданный RPC method: ${lastRpcParams.method}`,
    );
    const opts = lastRpcParams.params[1];
    assert.equal(opts.encoding, 'jsonParsed');
    assert.equal(opts.maxSupportedTransactionVersion, 0);
    // Платёж подтверждается только по finalized (WAVE 2-2): confirmed-блок
    // ещё может быть откачен сетью.
    assert.equal(opts.commitment, 'finalized');
  });
});

describe('verifyMainnetPayment — memo, получатель, mint (USDC)', () => {
  const { verifyMainnetPayment, resolveTreasuryUsdcAta } = require('../shop-payment-service');
  const { buildOrderMemo } = require('../shop-orders');

  function usdcOrder(amountRaw, orderId = 'ord_svc_usdc') {
    return {
      orderId,
      network: 'mainnet-beta',
      recipientAddress: TREASURY,
      currency: 'USDC',
      amountRaw,
      expectedAmount: amountRaw,
      usdcMint: USDC_MINT,
      memo: buildOrderMemo(orderId),
    };
  }

  async function usdcTransferIx({ destination, mint = USDC_MINT, amount, authority = BUYER }) {
    return {
      program: 'spl-token',
      programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA',
      parsed: { type: 'transferChecked', info: { destination, mint, amount: String(amount), authority } },
    };
  }

  it('корректная оплата USDC принимается (memo + получатель + mint + сумма)', async () => {
    const order = usdcOrder('10000000');
    const ata = (await resolveTreasuryUsdcAta(TREASURY, USDC_MINT)).toBase58();
    rpcTx = txFor([
      { program: 'spl-memo', programId: MEMO_PID, parsed: order.memo },
      await usdcTransferIx({ destination: ata, amount: 10000000 }),
    ]);
    const r = await verifyMainnetPayment(order, 'sigUsdcOk');
    assert.equal(r.ok, true);
    assert.equal(r.receivedRaw, '10000000');
    assert.equal(r.payerAddress, BUYER);
  });

  it('memo с другим orderId отклоняется (MEMO_ORDER_MISMATCH)', async () => {
    const order = usdcOrder('10000000');
    const ata = (await resolveTreasuryUsdcAta(TREASURY, USDC_MINT)).toBase58();
    rpcTx = txFor([
      { program: 'spl-memo', programId: MEMO_PID, parsed: buildOrderMemo('ord_other') },
      await usdcTransferIx({ destination: ata, amount: 10000000 }),
    ]);
    const r = await verifyMainnetPayment(order, 'sigMemoMismatch');
    assert.equal(r.ok, false);
    assert.equal(r.code, 'MEMO_ORDER_MISMATCH');
  });

  it('tx без memo отклоняется (MEMO_MISSING)', async () => {
    const order = usdcOrder('10000000');
    const ata = (await resolveTreasuryUsdcAta(TREASURY, USDC_MINT)).toBase58();
    rpcTx = txFor([await usdcTransferIx({ destination: ata, amount: 10000000 })]);
    const r = await verifyMainnetPayment(order, 'sigNoMemo');
    assert.equal(r.ok, false);
    assert.equal(r.code, 'MEMO_MISSING');
  });

  it('перевод в чужом mint не засчитывается', async () => {
    const order = usdcOrder('10000000');
    const ata = (await resolveTreasuryUsdcAta(TREASURY, USDC_MINT)).toBase58();
    rpcTx = txFor([
      { program: 'spl-memo', programId: MEMO_PID, parsed: order.memo },
      await usdcTransferIx({ destination: ata, mint: OTHER_MINT, amount: 10000000 }),
    ]);
    const r = await verifyMainnetPayment(order, 'sigWrongMint');
    assert.equal(r.ok, false);
    assert.match(r.error, /USDC/);
  });

  it('перевод на чужой ATA не засчитывается', async () => {
    const order = usdcOrder('10000000');
    const strangerAta = (await resolveTreasuryUsdcAta(STRANGER, USDC_MINT)).toBase58();
    rpcTx = txFor([
      { program: 'spl-memo', programId: MEMO_PID, parsed: order.memo },
      await usdcTransferIx({ destination: strangerAta, amount: 10000000 }),
    ]);
    const r = await verifyMainnetPayment(order, 'sigWrongAta');
    assert.equal(r.ok, false);
    assert.match(r.error, /USDC/);
  });

  it('недоплата USDC отклоняется', async () => {
    const order = usdcOrder('10000000');
    const ata = (await resolveTreasuryUsdcAta(TREASURY, USDC_MINT)).toBase58();
    rpcTx = txFor([
      { program: 'spl-memo', programId: MEMO_PID, parsed: order.memo },
      await usdcTransferIx({ destination: ata, amount: 9999999 }),
    ]);
    const r = await verifyMainnetPayment(order, 'sigUsdcUnder');
    assert.equal(r.ok, false);
    assert.match(r.error, /USDC/);
  });

  it('заказ с recipientAddress не treasury отклоняется до обращения к RPC', async () => {
    const order = { ...usdcOrder('10000000'), recipientAddress: STRANGER };
    lastRpcParams = null;
    const r = await verifyMainnetPayment(order, 'sigWrongTreasury');
    assert.equal(r.ok, false);
    assert.match(r.error, /treasury/);
    assert.equal(lastRpcParams, null, 'RPC не должен вызываться при неверном получателе заказа');
  });

  it('tx без blockTime отклоняется (WAVE 2-2)', async () => {
    const order = usdcOrder('10000000');
    const ata = (await resolveTreasuryUsdcAta(TREASURY, USDC_MINT)).toBase58();
    rpcTx = txFor([
      { program: 'spl-memo', programId: MEMO_PID, parsed: order.memo },
      await usdcTransferIx({ destination: ata, amount: 10000000 }),
    ], { blockTime: null });
    const r = await verifyMainnetPayment(order, 'sigNoBlockTime');
    assert.equal(r.ok, false);
    assert.match(r.error, /blockTime/);
  });

  it('подтверждение платежа запрашивает у RPC commitment finalized', async () => {
    const order = usdcOrder('10000000');
    const ata = (await resolveTreasuryUsdcAta(TREASURY, USDC_MINT)).toBase58();
    rpcTx = txFor([
      { program: 'spl-memo', programId: MEMO_PID, parsed: order.memo },
      await usdcTransferIx({ destination: ata, amount: 10000000 }),
    ]);
    await verifyMainnetPayment(order, 'sigCommitment');
    const opts = lastRpcParams.params[1];
    assert.equal(opts.commitment, 'finalized');
  });
});
