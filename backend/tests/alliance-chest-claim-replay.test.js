// Аудит 3-3: /api/alliance/chest/claim не был обёрнут в withIdempotentResult —
// повтор запроса с тем же requestId (сеть, ретрай клиента) или CAS-retry мог
// выдать награду повторно / потерять её (claimedBy в blob уже стоит, а профиль
// перечитан без выдачи). Фикс: replay-кэш результата + маркер наград в guild
// blob (readGuildProcessed/markGuildProcessed), как у соседних роутов.
// Run: node --test tests/alliance-chest-claim-replay.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const alliance = require('../alliance');
const { registerAllianceRoutes } = require('../routes/alliance');
const { createRequestReplay } = require('../request-replay');
const { createConflictRetry } = require('../save-retry');

function mockUser(id = 'u1') {
  return {
    id,
    firstName: 'Test',
    resources: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0 },
    guildId: 'g1',
  };
}

function mockGuild(ownerId = 'u1') {
  return {
    id: 'g1',
    name: 'Blood Legion',
    ownerId,
    members: [ownerId],
    level: 1,
    gloryXp: 0,
    buildings: { council_hall: 1, barracks: 2, treasury: 1, academy: 1 },
    tech: {},
    treasury: { gold: 0, wood: 0, stone: 0, iron: 0 },
    helpRequests: [],
    chat: [],
    chests: [],
    boss: { level: 1, hp: 1000, maxHp: 1000, name: 'Boss', icon: '👹', damageLog: {} },
    createdAt: Date.now(),
  };
}

// Харнес: реальный express + registerAllianceRoutes с replay-обёрткой.
// failFirstSave — первый saveDataToDisk падает STORAGE_CONFLICT: op повторяется
// на перечитанном pristine-профиле, а claimedBy в blob остаётся от 1-й попытки.
function mkApp(user, guild, { failFirstSave = false, pristine = null } = {}) {
  const users = { [user.id]: user };
  const publicState = (u) => ({ id: u.id, resources: u.resources });
  let withConflictRetry = async (id, fn) => fn(users[id]);
  if (failFirstSave) {
    const snap = pristine || user;
    withConflictRetry = createConflictRetry({
      users,
      storage: { async loadUser() { return JSON.parse(JSON.stringify(snap)); } },
      migratePlayerProfile: () => {},
    });
  }
  const withIdempotentResult = createRequestReplay({ withConflictRetry, publicState });

  let saveCalls = 0;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.securityContext = { requestId: req.headers['x-request-id'] || null };
    next();
  });
  registerAllianceRoutes(app, {
    users,
    guilds: { [guild.id]: guild },
    heroPower: () => 0,
    publicState,
    saveDataToDisk: () => {
      saveCalls += 1;
      if (failFirstSave && saveCalls === 1) {
        const err = new Error('save conflict');
        err.code = 'STORAGE_CONFLICT';
        throw err;
      }
    },
    respondPersistError: (res, e) => res.status(500).json({ error: String(e && e.message || e) }),
    withIdempotentResult,
  });
  app.locals.users = users;
  return app;
}

async function claim(app, chestId, headers = {}) {
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/alliance/chest/claim`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ userId: 'u1', chestId }),
    });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

test('повтор claim с тем же requestId — одна выдача (replay-кэш)', async () => {
  const user = mockUser('u1');
  const guild = alliance.ensureAllianceGuild(mockGuild('u1'));
  const chest = alliance.spawnAllianceChest(guild, 'test', { gold: 100, crystals: 5 });
  const app = mkApp(user, guild);

  const first = await claim(app, chest.id, { 'x-request-id': 'chest-r1' });
  assert.equal(first.status, 200);
  assert.equal(first.body.rewards.gold, 100);
  assert.equal(user.resources.gold, 100);
  assert.equal(user.resources.crystals, 5);

  const again = await claim(app, chest.id, { 'x-request-id': 'chest-r1' });
  assert.equal(again.status, 200, 'replay возвращает сохранённый ответ');
  assert.equal(again.body.rewards.gold, 100, 'тело ответа совпадает с первой попыткой');
  assert.equal(user.resources.gold, 100, 'золото не задвоилось');
  assert.equal(user.resources.crystals, 5, 'алмазы не задвоились');
  assert.equal(chest.claimedBy.filter((id) => id === 'u1').length, 1, 'claimedBy без дублей');
});

test('другой requestId на тот же сундук — честный 409, выдачи нет', async () => {
  const user = mockUser('u1');
  const guild = alliance.ensureAllianceGuild(mockGuild('u1'));
  const chest = alliance.spawnAllianceChest(guild, 'test', { gold: 100 });
  const app = mkApp(user, guild);

  const first = await claim(app, chest.id, { 'x-request-id': 'chest-a' });
  assert.equal(first.status, 200);
  const second = await claim(app, chest.id, { 'x-request-id': 'chest-b' });
  assert.equal(second.status, 409);
  assert.equal(second.body.code, 'ALREADY_CLAIMED');
  assert.equal(user.resources.gold, 100, 'повторной выдачи не было');
});

test('CAS-retry: сохранение упало после claimedBy — выдача восстанавливается из маркера ровно один раз', async () => {
  const pristine = mockUser('u1');
  const user = JSON.parse(JSON.stringify(pristine));
  const guild = alliance.ensureAllianceGuild(mockGuild('u1'));
  const chest = alliance.spawnAllianceChest(guild, 'test', { gold: 100, crystals: 5 });
  const app = mkApp(user, guild, { failFirstSave: true, pristine });

  // Первая попытка пушит claimedBy и считает награду, save падает → retry на
  // pristine-профиле. Без маркера claimAllianceChest вернул бы «Уже получено»
  // и игрок потерял бы награду; с маркером — ровно одна выдача.
  const res = await claim(app, chest.id, { 'x-request-id': 'chest-cas' });
  assert.equal(res.status, 200, 'retry завершился успехом, а не «Уже получено»');
  const finalUser = app.locals.users.u1;
  assert.equal(finalUser.resources.gold, 100, 'золото начислено один раз');
  assert.equal(finalUser.resources.crystals, 5, 'алмазы начислены один раз');
  assert.equal(chest.claimedBy.filter((id) => id === 'u1').length, 1, 'claimedBy не задвоен retry');
});
