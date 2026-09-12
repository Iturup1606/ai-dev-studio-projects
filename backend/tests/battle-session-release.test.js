// Сессия боя гасится до сохранения игрока. Если сейв не лёг из-за конфликта
// версии (STORAGE_CONFLICT), сессию возвращаем: автоповтор клиента играет тот же
// бой (тот же seed) вместо «Этот бой уже завершён». Прочие сбои сейва сессию не
// трогают — двойная награда хуже потерянного боя.
const test = require('node:test');
const assert = require('node:assert/strict');
const storage = require('../storage');
const {
  createPveBattleSession,
  consumePveBattleSession,
  releasePveBattleSession,
} = require('../anti-cheat/battle-sessions');
const { persistMiddleware, enqueueSave } = require('../request-persist');
const { registerBattleRoutes } = require('../routes/battle');

// Мок-redis: eval исполняет Lua consume синхронно (как в battle-session-race).
function makeFakeRedis() {
  const store = new Map();
  return {
    store,
    async get(key) { return store.has(key) ? store.get(key) : null; },
    async set(key, value) { store.set(key, typeof value === 'string' ? value : JSON.stringify(value)); },
    async del(key) { store.delete(key); },
    async eval(_script, [key], [nowMs]) {
      const raw = store.get(key);
      if (!raw) return [0, 'missing'];
      const session = JSON.parse(raw);
      if (session.consumed) return [0, 'consumed'];
      if (Number(session.expiresAt || 0) < Number(nowMs)) { store.delete(key); return [0, 'expired']; }
      session.consumed = true;
      session.consumedAt = Number(nowMs);
      const encoded = JSON.stringify(session);
      store.set(key, encoded);
      return [1, encoded];
    },
  };
}
function withRedis(fake, fn) {
  const original = storage.getRedis;
  storage.getRedis = () => fake;
  return Promise.resolve().then(fn).finally(() => { storage.getRedis = original; });
}
const newSession = (user) => createPveBattleSession(user, { type: 'pve', floor: 1, isBoss: false, difficulty: 'normal' });

test('возврат: погашенная сессия снова играется, seed тот же', async () => {
  await withRedis(makeFakeRedis(), async () => {
    const user = { id: 'release_user' };
    const s = await newSession(user);
    const first = await consumePveBattleSession(user, s.battleId);
    assert.equal(first.ok, true);
    assert.equal((await consumePveBattleSession(user, s.battleId)).code, 'BATTLE_ALREADY_PLAYED');

    assert.equal((await releasePveBattleSession(user, s.battleId)).ok, true);
    const again = await consumePveBattleSession(user, s.battleId);
    assert.equal(again.ok, true, 'после возврата бой играется снова');
    assert.equal(again.session.seed, first.session.seed, 'тот же seed — тот же бой');
  });
});

test('возврат: истёкшую и не погашенную сессию не трогаем', async () => {
  const fake = makeFakeRedis();
  await withRedis(fake, async () => {
    const user = { id: 'release_user_2' };
    const fresh = await newSession(user);
    assert.equal((await releasePveBattleSession(user, fresh.battleId)).ok, false, 'не погашена — возвращать нечего');

    const old = await newSession(user);
    await consumePveBattleSession(user, old.battleId);
    const key = `aob:battleSession:pve:${user.id}:${old.battleId}`;
    const stored = JSON.parse(fake.store.get(key));
    stored.expiresAt = Date.now() - 1;
    fake.store.set(key, JSON.stringify(stored));
    assert.equal((await releasePveBattleSession(user, old.battleId)).ok, false, 'истёкшую не воскрешаем');
  });
});

// Роут /api/battle/pve под persistMiddleware: сейв падает с разными кодами.
async function fightWithFailingSave(saveError) {
  const user = { id: `release_route_${saveError.code}`, lordLevel: 6, pveTier: 0, wins: 0, losses: 0 };
  const s = await newSession(user);
  const routes = {};
  const app = { get: (p, h) => { routes[`GET ${p}`] = h; }, post: (p, h) => { routes[`POST ${p}`] = h; } };
  registerBattleRoutes(app, {
    users: { [user.id]: user },
    ac: {
      assertActionAllowed: () => ({ ok: true }),
      consumePveBattleSession: (u, id) => consumePveBattleSession(u, id),
      releasePveBattleSession: (u, id) => releasePveBattleSession(u, id),
    },
    requireServerBattleTeam: () => ({ ok: true }),
  });
  const req = { method: 'POST', path: '/api/battle/pve', url: '/api/battle/pve', body: { userId: user.id, battleId: s.battleId, floor: 1 }, securityContext: {} };
  const result = await new Promise((resolve) => {
    const res = {
      headersSent: false,
      statusCode: 200,
      status(code) { this.statusCode = code; return this; },
      json(body) { resolve({ statusCode: this.statusCode, body }); return this; },
    };
    persistMiddleware(req, res, async () => {
      // Сейв этого запроса не ляжет. Полный бой роуту без всех зависимостей не
      // довести (он ответит или упадёт после consume) — важно лишь, что
      // возврат сессии «взведён» сразу после consume и сработает на сбое сейва.
      const failed = Promise.reject(saveError);
      failed.catch(() => {});
      enqueueSave(failed);
      try {
        await routes['POST /api/battle/pve'](req, res);
      } catch (_) {
        res.json({ ok: false });
      }
    });
  });
  return { user, s, result };
}

test('роут PvE: сейв упал с STORAGE_CONFLICT — сессия возвращена, повтор играет бой', async () => {
  await withRedis(makeFakeRedis(), async () => {
    const conflict = Object.assign(new Error('conflict'), { code: 'STORAGE_CONFLICT' });
    const { user, s, result } = await fightWithFailingSave(conflict);
    assert.equal(result.statusCode, 503);
    const retry = await consumePveBattleSession(user, s.battleId);
    assert.equal(retry.ok, true, `повтор после конфликта обязан сыграть бой: ${JSON.stringify(retry)}`);
  });
});

test('роут PvE: прочий сбой сейва — сессия остаётся погашенной (без двойной награды)', async () => {
  await withRedis(makeFakeRedis(), async () => {
    const failed = Object.assign(new Error('kv down'), { code: 'KV_DOWN' });
    const { user, s, result } = await fightWithFailingSave(failed);
    assert.equal(result.statusCode, 503);
    const retry = await consumePveBattleSession(user, s.battleId);
    assert.equal(retry.code, 'BATTLE_ALREADY_PLAYED');
  });
});
