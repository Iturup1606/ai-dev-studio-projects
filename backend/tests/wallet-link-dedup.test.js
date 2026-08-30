const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const nacl = require('tweetnacl');
const { Keypair } = require('@solana/web3.js');

const bs58mod = require('bs58');
const bs58 = typeof bs58mod.decode === 'function' ? bs58mod : bs58mod.default;

// WAVE 2-2: дедуп привязки кошелька через KV SET NX.
// In-memory проверка дубля пуста на холодном serverless-инстансе, поэтому в
// гонке двух запросов один кошелёк мог быть привязан к двум профилям.
// Здесь SET NX эмулируется фейком на Map (семантика как у claimPaymentRef),
// подкинутым через deps.claimWalletLink — так же, как telegram-webhook.test.js
// подкидывает deps.claimPaymentRef.

const { registerSolanaRoutes, createWalletLinkClaim } = require('../solana-routes');
const { buildWalletLinkMessage } = require('../solana-service');

const SOLANA_ENV = ['SOLANA_RPC_URL', 'SOLANA_TOKEN_MINT', 'SOLANA_TREASURY_SECRET_KEY'];
const savedEnv = {};

function makeFakeRedis() {
  const map = new Map();
  return {
    map,
    failNextSet: false,
    async set(key, value, opts) {
      if (this.failNextSet) { this.failNextSet = false; throw new Error('ECONNRESET'); }
      if (opts?.nx && map.has(key)) return null;
      map.set(key, value);
      return 'OK';
    },
    async get(key) { return map.has(key) ? map.get(key) : null; },
    async del(key) { map.delete(key); },
  };
}

describe('createWalletLinkClaim — SET NX семантика', () => {
  it('первый claim побеждает, второй (другой userId) — конфликт', async () => {
    const redis = makeFakeRedis();
    const claim = createWalletLinkClaim(redis);
    const first = await claim('walletA', 'user_1');
    assert.deepEqual(first, { ok: true });
    const second = await claim('walletA', 'user_2');
    assert.equal(second.ok, false);
    assert.equal(second.conflict, true);
    assert.equal(second.ownerUserId, 'user_1');
  });

  it('повторный claim тем же userId безопасен (alreadyOurs)', async () => {
    const redis = makeFakeRedis();
    const claim = createWalletLinkClaim(redis);
    await claim('walletB', 'user_1');
    const again = await claim('walletB', 'user_1');
    assert.equal(again.ok, true);
    assert.equal(again.alreadyOurs, true);
  });

  it('ошибка Redis → fail-closed отказ', async () => {
    const redis = makeFakeRedis();
    redis.failNextSet = true;
    const claim = createWalletLinkClaim(redis);
    const r = await claim('walletC', 'user_1');
    assert.equal(r.ok, false);
    assert.equal(r.code, 'WALLET_LINK_STORAGE_UNAVAILABLE');
    assert.equal(redis.map.size, 0, 'при сбое ключ не должен остаться записанным');
  });
});

describe('POST /api/solana/wallet/link — дедуп в гонке двух запросов', () => {
  let server;
  let base;
  const realErr = console.error;

  const walletKp = Keypair.generate();
  const walletAddress = walletKp.publicKey.toBase58();

  const users = {
    user_a: { id: 'user_a' },
    user_b: { id: 'user_b' },
    user_c: { id: 'user_c' },
  };

  // SET NX на Map — эмуляция KV-ключа привязки.
  const linkClaims = new Map();
  let claimImpl = async (wallet, userId) => {
    const owner = linkClaims.get(wallet);
    if (owner === undefined) { linkClaims.set(wallet, String(userId)); return { ok: true }; }
    if (owner === String(userId)) return { ok: true, alreadyOurs: true };
    return { ok: false, conflict: true, ownerUserId: owner };
  };
  const releases = [];
  const fakeRelease = async (wallet, userId) => {
    releases.push({ wallet, userId });
    if (linkClaims.get(wallet) === String(userId)) linkClaims.delete(wallet);
  };

  function signLink(userId, kp = walletKp) {
    const ts = Date.now();
    const message = buildWalletLinkMessage({ userId, timestamp: ts });
    const sig = bs58.encode(nacl.sign.detached(new TextEncoder().encode(message), kp.secretKey));
    return { walletAddress: kp.publicKey.toBase58(), signature: sig, timestamp: ts };
  }

  async function postLink(userId, kp) {
    const resp = await fetch(`${base}/api/solana/wallet/link`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-user-id': userId },
      body: JSON.stringify(signLink(userId, kp)),
    });
    return { status: resp.status, body: await resp.json() };
  }

  before(async () => {
    console.error = () => {};
    for (const k of SOLANA_ENV) { savedEnv[k] = process.env[k]; delete process.env[k]; }

    const app = express();
    app.use(express.json());
    // authMiddleware в бою проставляет authenticatedUserId — здесь из заголовка.
    app.use((req, _res, next) => { req.authenticatedUserId = req.headers['x-user-id']; next(); });
    registerSolanaRoutes(app, {
      users,
      saveDataToDisk: async () => {},
      publicState: (u) => ({ id: u.id }),
      antiCheat: null,
      claimWalletLink: (...args) => claimImpl(...args),
      releaseWalletLink: fakeRelease,
    });
    await new Promise((r) => { server = app.listen(0, r); });
    base = `http://127.0.0.1:${server.address().port}`;
  });

  after(() => new Promise((r) => {
    console.error = realErr;
    for (const k of SOLANA_ENV) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    return server ? server.close(r) : r();
  }));

  it('гонка: один и тот же кошелёк двум профилям → ровно один успех', async () => {
    // Барьер в claim: первый запрос ждёт второго ВНУТРИ claim'а — так оба
    // запроса гарантированно проходят in-memory проверку дубля ДО того, как
    // кто-либо записал привязку (модель гонки двух serverless-инстансов).
    // Дедуп обязан отработать именно SET NX-claim'ом.
    const prevImpl = claimImpl;
    let releaseBarrier;
    const barrier = new Promise((r) => { releaseBarrier = r; });
    let claimCalls = 0;
    claimImpl = async (wallet, userId) => {
      claimCalls += 1;
      if (claimCalls === 1) await barrier;
      else releaseBarrier();
      const owner = linkClaims.get(wallet);
      if (owner === undefined) { linkClaims.set(wallet, String(userId)); return { ok: true }; }
      if (owner === String(userId)) return { ok: true, alreadyOurs: true };
      return { ok: false, conflict: true, ownerUserId: owner };
    };
    try {
      const [a, b] = await Promise.all([postLink('user_a'), postLink('user_b')]);
      const statuses = [a.status, b.status].sort();
      assert.deepEqual(statuses, [200, 409], `ожидали один 200 и один 409, получили ${JSON.stringify([a.body, b.body])}`);

      const linked = [users.user_a, users.user_b].filter(
        (u) => u.solana?.walletAddress === walletAddress && u.solana?.walletVerifiedAt,
      );
      assert.equal(linked.length, 1, 'кошелёк привязан ровно к одному профилю');
      assert.equal(linkClaims.get(walletAddress), linked[0].id, 'KV-ключ принадлежит победителю');
    } finally {
      claimImpl = prevImpl;
    }
  });

  it('повторная привязка того же кошелька тем же профилем — ok (alreadyOurs)', async () => {
    const winner = linkClaims.get(walletAddress);
    const r = await postLink(winner);
    assert.equal(r.status, 200);
    assert.equal(r.body.ok, true);
  });

  it('сбой хранилища claim → 503, привязка не записывается', async () => {
    // Отдельный кошелёк: иначе in-memory дедуп (кошелёк уже привязан к
    // победителю гонки выше) ответит 409 раньше, чем дойдёт до claim'а.
    const kp2 = Keypair.generate();
    const prevImpl = claimImpl;
    claimImpl = async () => ({ ok: false, code: 'WALLET_LINK_STORAGE_UNAVAILABLE' });
    try {
      const r = await postLink('user_c', kp2);
      assert.equal(r.status, 503);
      assert.equal(r.body.code, 'WALLET_LINK_STORAGE_UNAVAILABLE');
      assert.ok(!users.user_c.solana?.walletAddress, 'профиль не должен получить привязку');
    } finally {
      claimImpl = prevImpl;
    }
  });

  it('disconnect освобождает claim-ключ → кошелёк можно привязать к другому профилю', async () => {
    const winner = linkClaims.get(walletAddress);
    const loser = winner === 'user_a' ? 'user_b' : 'user_a';

    const resp = await fetch(`${base}/api/wallet/disconnect`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ userId: winner }),
    });
    assert.equal(resp.status, 200);
    assert.deepEqual(releases, [{ wallet: walletAddress, userId: winner }]);
    assert.equal(linkClaims.has(walletAddress), false, 'claim-ключ освобождён');

    const r = await postLink(loser);
    assert.equal(r.status, 200, 'после disconnect кошелёк свободен для другого профиля');
    assert.equal(linkClaims.get(walletAddress), loser);
  });
});
