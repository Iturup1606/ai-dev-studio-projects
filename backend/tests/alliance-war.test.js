/**
 * Войны Альянсов v2 (1.8.0) — state-machine alliance-war.js + routes/alliance-war.js.
 * Покрытие спеки: фазы (preparing 6ч → active 24ч → resolved), ≥5 членов,
 * стоимость из казны и возврат, победа по суммарному урону (ничья = обе
 * проиграли), ротация целей со сбросом цикла, лимит 10 боёв/час (скользящее
 * окно), групповой бонус 10 мин, союзники (3 на сторону), findUser для цели,
 * идемпотентность (replay + CAS-retry маркер).
 * Run: node --test tests/alliance-war.test.js
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const alliance = require('../alliance');
const war2 = require('../alliance-war');
const config = require('../alliance-config');
const { createRequestReplay } = require('../request-replay');
const { registerAllianceWarRoutes } = require('../routes/alliance-war');

function mockUser(id = 'u1') {
  return {
    id,
    firstName: `Lord ${id}`,
    allianceGlory: 500,
    allianceGloryDonated: 0,
    resources: { gold: 1000, wood: 500, stone: 500, iron: 100 },
  };
}

// Клан с n членами (memberIds = [owner, ...]) и казной.
function mockGuild(id, memberIds, { treasuryGold = 0 } = {}) {
  return alliance.ensureAllianceGuild({
    id,
    name: `Clan ${id}`,
    tag: id.toUpperCase().slice(0, 3),
    ownerId: memberIds[0],
    members: [...memberIds],
    level: 1,
    gloryXp: 0,
    buildings: { council_hall: 1, barracks: 1, treasury: 1, academy: 1 },
    tech: {},
    treasury: { gold: treasuryGold, wood: 0, stone: 0, iron: 0 },
    helpRequests: [],
    chat: [],
    createdAt: Date.now(),
  });
}

function ids(prefix, n) {
  return Array.from({ length: n }, (_, i) => `${prefix}${i + 1}`);
}

// Пара кланов по 5 членов, у инициатора хватает казны на объявление.
function mkWarPair({ treasuryGold = config.WAR_DECLARE_COST_GOLD } = {}) {
  const g1 = mockGuild('g1', ids('a', 5), { treasuryGold });
  const g2 = mockGuild('g2', ids('b', 5));
  const guilds = { g1, g2 };
  return { g1, g2, guilds };
}

// Война сразу в фазе active (подготовка «уже прошла»).
function mkActiveWar(g1, g2, overrides = {}) {
  const now = Date.now();
  const war = {
    id: 'w_test',
    attackerId: g1.id,
    defenderId: g2.id,
    declaredAt: now - 7 * 3600e3,
    startedAt: now - 7 * 3600e3,
    prepEndsAt: now - 3600e3,
    endsAt: now + 23 * 3600e3,
    declaredCost: config.WAR_DECLARE_COST_GOLD,
    damage: { [g1.id]: 0, [g2.id]: 0 },
    warProgress: {},
    battleLimits: {},
    recentAttackers: { [g1.id]: {}, [g2.id]: {} },
    allies: [],
    battles: [],
    ...overrides,
  };
  g1.activeWar = war;
  g2.activeWar = war;
  return war;
}

async function listen(app) {
  return new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
}

// Route-сервер с моками боя: simulateBattle отдаёт фиксированный урон по B.
async function makeWarServer({ battleDamage = 1000, winner = 'A', heroPower = () => 100 } = {}) {
  const users = {};
  for (const id of [...ids('a', 5), ...ids('b', 5), 'ally1', 'ally2', 'ally3', 'ally4']) {
    users[id] = mockUser(id);
  }
  ids('a', 5).forEach((id) => { users[id].guildId = 'g1'; });
  ids('b', 5).forEach((id) => { users[id].guildId = 'g2'; });
  ['ally1', 'ally2', 'ally3', 'ally4'].forEach((id) => { users[id].guildId = 'g3'; });
  const g1 = mockGuild('g1', ids('a', 5), { treasuryGold: 50000 });
  const g2 = mockGuild('g2', ids('b', 5));
  const g3 = mockGuild('g3', ['ally1', 'ally2', 'ally3', 'ally4']);
  const guilds = { g1, g2, g3 };
  const publicState = (u) => ({ id: u.id });
  const withConflictRetry = async (id, fn) => fn(users[id]);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.securityContext = { requestId: req.headers['x-request-id'] || null };
    next();
  });
  registerAllianceWarRoutes(app, {
    users,
    guilds,
    heroPower,
    publicState,
    saveDataToDisk: async () => ({ ok: true }),
    withIdempotentResult: createRequestReplay({ withConflictRetry, publicState }),
    respondPersistError: (res, e) => res.status(500).json({ error: String(e?.message || e) }),
    findUser: async (id) => users[id] || null,
    requireServerBattleTeam: () => ({ ok: true, heroUids: ['h1'] }),
    buildPlayerBattleTeam: (u) => ({ ok: true, team: [{ name: u.id, stats: {}, maxHp: 100 }], heroUids: ['h1'] }),
    simulateBattle: () => ({
      winner,
      powerA: 6000,
      powerB: 100,
      log: [{ targetSide: 'B', damage: battleDamage }, { targetSide: 'B', damage: -50 }, { targetSide: 'A', damage: 300 }],
    }),
    applyBattleDmg: () => {},
  });
  const server = await listen(app);
  const port = server.address().port;
  const post = (path, body, requestId) => fetch(`http://127.0.0.1:${port}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(requestId ? { 'x-request-id': requestId } : {}) },
    body: JSON.stringify(body),
  }).then(async (res) => ({ status: res.status, body: await res.json() }));
  const get = (path) => fetch(`http://127.0.0.1:${port}${path}`).then(async (res) => ({ status: res.status, body: await res.json() }));
  return { server, users, guilds, g1, g2, g3, post, get };
}

// ── Объявление ──

describe('war v2 — объявление (≥5 членов, казна, занятость)', () => {
  it('объявляет войну: стоимость списана, фаза preparing, тайминги 6ч+24ч', () => {
    const { g1, g2, guilds } = mkWarPair();
    const before = Date.now();
    const result = war2.declareWar(g1, 'g2', guilds);
    assert.equal(result.ok, true);
    assert.equal(g1.treasury.gold, 0, 'стоимость списана из казны');
    assert.equal(g2.activeWar.id, g1.activeWar.id, 'война раздана обоим blob');
    assert.equal(war2.warPhase(g1.activeWar), 'preparing');
    assert.ok(g1.activeWar.prepEndsAt - before >= config.WAR_PREP_MS - 1000);
    assert.ok(g1.activeWar.endsAt - g1.activeWar.prepEndsAt >= config.WAR_ACTIVE_MS - 1000);
    assert.deepEqual(g1.activeWar.damage, { g1: 0, g2: 0 });
  });

  it('отклоняет: свой клан <5 членов', () => {
    const g1 = mockGuild('g1', ids('a', 4), { treasuryGold: 99999 });
    const g2 = mockGuild('g2', ids('b', 5));
    const result = war2.declareWar(g1, 'g2', { g1, g2 });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'WAR_NOT_ENOUGH_MEMBERS');
    assert.equal(g1.activeWar, null);
  });

  it('отклоняет: у цели <5 членов', () => {
    const g1 = mockGuild('g1', ids('a', 5), { treasuryGold: 99999 });
    const g2 = mockGuild('g2', ids('b', 3));
    const result = war2.declareWar(g1, 'g2', { g1, g2 });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'WAR_TARGET_TOO_SMALL');
  });

  it('отклоняет: недостаточно золота в казне', () => {
    const { g1, g2, guilds } = mkWarPair({ treasuryGold: config.WAR_DECLARE_COST_GOLD - 1 });
    const result = war2.declareWar(g1, 'g2', guilds);
    assert.equal(result.ok, false);
    assert.equal(result.code, 'WAR_NO_GOLD');
  });

  it('отклоняет: своя активная война и война цели', () => {
    const { g1, g2, guilds } = mkWarPair({ treasuryGold: 99999 });
    const g3 = mockGuild('g3', ids('c', 5), { treasuryGold: 99999 });
    guilds.g3 = g3;
    assert.equal(war2.declareWar(g1, 'g2', guilds).ok, true);
    const self = war2.declareWar(g1, 'g3', guilds);
    assert.equal(self.code, 'WAR_ALREADY_ACTIVE');
    const target = war2.declareWar(g3, 'g2', guilds);
    assert.equal(target.code, 'WAR_TARGET_BUSY');
  });

  it('лениво резолвит протухшую войну цели перед объявлением', () => {
    const { g1, g2, guilds } = mkWarPair({ treasuryGold: 99999 });
    g2.activeWar = { id: 'w_old', attackerId: 'g9', defenderId: 'g2', endsAt: Date.now() - 1000, points: {} };
    const result = war2.declareWar(g1, 'g2', guilds);
    assert.equal(result.ok, true, result.error);
    assert.equal(g2.activeWar.attackerId, 'g1');
    assert.equal(g2.warHistory.at(-1).id, 'w_old', 'старая война в истории');
  });
});

// ── Фазы ──

describe('war v2 — фазы', () => {
  it('preparing → active → ended', () => {
    const { g1, g2, guilds } = mkWarPair();
    war2.declareWar(g1, 'g2', guilds);
    const war = g1.activeWar;
    const now = Date.now();
    assert.equal(war2.warPhase(war, now), 'preparing');
    assert.equal(war2.warPhase(war, war.prepEndsAt + 1), 'active');
    assert.equal(war2.warPhase(war, war.endsAt), 'ended');
    // Легаси-война без prepEndsAt — сразу active.
    assert.equal(war2.warPhase({ endsAt: now + 1000, points: {} }, now), 'active');
  });

  it('атака в preparing → 400 WAR_PREPARING, после endsAt → 400 WAR_ENDED с резолвом', async () => {
    const { server, g1, g2, post } = await makeWarServer();
    try {
      const war = mkActiveWar(g1, g2, { prepEndsAt: Date.now() + 3600e3 });
      const prep = await post('/api/alliance/war/attack', { userId: 'a1', targetUserId: 'b1' });
      assert.equal(prep.status, 400);
      assert.equal(prep.body.code, 'WAR_PREPARING');
      assert.ok(prep.body.prepEndsAt > Date.now());
      assert.equal(war.damage.g1, 0, 'урон не записан');

      war.prepEndsAt = Date.now() - 1000;
      war.endsAt = Date.now() - 1;
      const ended = await post('/api/alliance/war/attack', { userId: 'a1', targetUserId: 'b1' });
      assert.equal(ended.status, 400);
      assert.equal(ended.body.code, 'WAR_ENDED');
      assert.equal(g1.activeWar, null, 'война лениво резолвнута');
      assert.equal(g2.activeWar, null);
    } finally {
      server.close();
    }
  });
});

// ── Урон, победа, ничья ──

describe('war v2 — победа по суммарному урону', () => {
  it('больший урон побеждает; награды и возврат стоимости победителю-инициатору', () => {
    const { g1, g2, guilds } = mkWarPair({ treasuryGold: 50000 });
    war2.declareWar(g1, 'g2', guilds);
    const war = g1.activeWar;
    war.endsAt = Date.now() - 1;
    war.damage = { g1: 120000, g2: 40000 };
    const result = war2.resolveWarIfEnded(g1, guilds);
    assert.equal(result.winnerId, 'g1');
    assert.equal(g1.gloryXp, config.WAR_WIN_GLORY, 'слава 300 победителю');
    const victoryChest = g1.chests.find((c) => c.reason === 'war_victory');
    assert.ok(victoryChest, 'сундук war_victory');
    // 120К урона → +20% к ресурсам сундука (шаг 50К), алмазы плоско.
    assert.equal(victoryChest.rewards.gold, Math.round(config.WAR_WIN_CHEST.gold * 1.2));
    assert.equal(victoryChest.rewards.crystals, config.WAR_WIN_CHEST.crystals);
    assert.ok(g2.chests.some((c) => c.reason === 'war_defeat'), 'проигравшему war_defeat');
    assert.equal(g1.treasury.gold, 40000 + config.WAR_DECLARE_COST_GOLD, 'стоимость возвращена в казну');
    assert.equal(g2.treasury.gold, 0, 'проигравшему возврата нет');
  });

  // 1.8.2: кап казны при возврате declaredCost масштабирован ×ECON_SCALE —
  // раньше min(65000, 190000+cost) схлопывал казну победителя до 65 000.
  it('возврат стоимости не схлопывает казну выше немасштабированного капа', () => {
    const { g1, g2, guilds } = mkWarPair({ treasuryGold: 200000 });
    war2.declareWar(g1, 'g2', guilds);
    assert.equal(g1.treasury.gold, 200000 - config.WAR_DECLARE_COST_GOLD, 'стоимость объявления списана');
    g1.activeWar.endsAt = Date.now() - 1;
    g1.activeWar.damage = { g1: 120000, g2: 40000 };
    const result = war2.resolveWarIfEnded(g1, guilds);
    assert.equal(result.winnerId, 'g1');
    assert.equal(g1.treasury.gold, 200000, 'казна восстановлена до 200 000, без схлопывания до 65 000');
  });

  it('победитель-защитник получает награды, но без возврата стоимости', () => {
    const { g1, g2, guilds } = mkWarPair({ treasuryGold: 50000 });
    war2.declareWar(g1, 'g2', guilds);
    g1.activeWar.endsAt = Date.now() - 1;
    g1.activeWar.damage = { g1: 100, g2: 500 };
    const result = war2.resolveWarIfEnded(g1, guilds);
    assert.equal(result.winnerId, 'g2');
    assert.ok(g2.chests.some((c) => c.reason === 'war_victory'));
    assert.equal(g2.treasury.gold, 0, 'возврат только инициатору');
    assert.equal(g1.treasury.gold, 40000, 'стоимость сгорела');
  });

  it('ничья (включая 0:0) = поражение обеих сторон', () => {
    for (const damage of [{ g1: 0, g2: 0 }, { g1: 7000, g2: 7000 }]) {
      const { g1, g2, guilds } = mkWarPair({ treasuryGold: 50000 });
      war2.declareWar(g1, 'g2', guilds);
      g1.activeWar.endsAt = Date.now() - 1;
      g1.activeWar.damage = damage;
      const result = war2.resolveWarIfEnded(g1, guilds);
      assert.equal(result.winnerId, null, `ничья ${JSON.stringify(damage)}`);
      assert.ok(g1.chests.every((c) => c.reason === 'war_defeat'), 'g1 только defeat');
      assert.ok(g2.chests.every((c) => c.reason === 'war_defeat'), 'g2 только defeat');
      assert.equal(g1.gloryXp, 0, 'славы за ничью нет');
      assert.equal(g1.treasury.gold, 40000, 'возврата при ничьей нет');
    }
  });

  it('повторный резолв не дублирует награды и историю', () => {
    const { g1, g2, guilds } = mkWarPair();
    war2.declareWar(g1, 'g2', guilds);
    const war = g1.activeWar;
    war.endsAt = Date.now() - 1;
    war.damage = { g1: 10, g2: 0 };
    war2.resolveWarIfEnded(g1, guilds);
    const chests = g1.chests.length;
    const glory = g1.gloryXp;
    // stale-копия войны на «другом инстансе»
    g1.activeWar = war;
    g2.activeWar = war;
    war2.resolveWarIfEnded(g2, guilds);
    assert.equal(g1.chests.length, chests);
    assert.equal(g1.gloryXp, glory);
    assert.equal(g1.warHistory.filter((w) => w.id === war.id).length, 1);
  });

  it('warRewardScale: +10% за 50К урона, кап ×2', () => {
    assert.equal(war2.warRewardScale(0), 1);
    assert.equal(war2.warRewardScale(49999), 1);
    assert.equal(war2.warRewardScale(50000), 1.1);
    assert.equal(war2.warRewardScale(500000), 2);
    assert.equal(war2.warRewardScale(10 ** 9), 2);
  });
});

// ── Ротация целей ──

describe('war v2 — ротация целей и сброс цикла', () => {
  it('побил всех из списка → cycle+1, список заново', () => {
    const { g1, g2 } = mkWarPair();
    const war = mkActiveWar(g1, g2);
    const enemyIds = g2.members;
    for (const uid of enemyIds) {
      war2.ensureCycle(war, 'a1', enemyIds);
      war2.recordWarBattle(war, { side: 'g1', userId: 'a1', targetUserId: uid, damage: 100, won: true });
    }
    let progress = war.warProgress.a1;
    assert.equal(progress.beatenIds.length, 5);
    assert.equal(progress.cycle, 0);
    // Все побиты → следующая проверка сбрасывает цикл.
    progress = war2.ensureCycle(war, 'a1', enemyIds);
    assert.equal(progress.cycle, 1);
    assert.deepEqual(progress.beatenIds, []);
  });

  it('поражение в бою цель не закрывает, урон копится', () => {
    const { g1, g2 } = mkWarPair();
    const war = mkActiveWar(g1, g2);
    war2.recordWarBattle(war, { side: 'g1', userId: 'a1', targetUserId: 'b1', damage: 300, won: false });
    assert.equal(war.damage.g1, 300, 'урон записан и при поражении');
    assert.deepEqual(war.warProgress.a1?.beatenIds || [], [], 'цель не побита');
  });

  it('побитую цель бить нельзя, после полного цикла — снова можно', async () => {
    const { server, g1, g2, post } = await makeWarServer();
    try {
      mkActiveWar(g1, g2);
      for (const uid of g2.members) {
        const r = await post('/api/alliance/war/attack', { userId: 'a1', targetUserId: uid }, `rot-${uid}`);
        assert.equal(r.status, 200, `цель ${uid}`);
      }
      // Все побиты → цикл сброшен автоматически на следующей атаке.
      const again = await post('/api/alliance/war/attack', { userId: 'a1', targetUserId: 'b1' }, 'rot-again');
      assert.equal(again.status, 200, 'после сброса цикла цель снова доступна');
      assert.equal(again.body.myProgress.cycle, 1);
      // А вот побитую в НОВОМ цикле — нельзя.
      const dup = await post('/api/alliance/war/attack', { userId: 'a1', targetUserId: 'b1' }, 'rot-dup');
      assert.equal(dup.status, 400);
      assert.equal(dup.body.code, 'WAR_TARGET_BEATEN');
    } finally {
      server.close();
    }
  });

  it('чужой клан и свои — не цели', async () => {
    const { server, g1, g2, post } = await makeWarServer();
    try {
      mkActiveWar(g1, g2);
      const own = await post('/api/alliance/war/attack', { userId: 'a1', targetUserId: 'a2' });
      assert.equal(own.status, 400);
      assert.equal(own.body.code, 'WAR_BAD_TARGET');
      const third = await post('/api/alliance/war/attack', { userId: 'a1', targetUserId: 'ally1' });
      assert.equal(third.status, 400);
      assert.equal(third.body.code, 'WAR_BAD_TARGET');
    } finally {
      server.close();
    }
  });
});

// ── Лимит 10 боёв/час ──

describe('war v2 — лимит 10 боёв/час (скользящее окно)', () => {
  it('10 боёв ок, 11-й отклонён; через час окно сбрасывается', () => {
    const { g1, g2 } = mkWarPair();
    const war = mkActiveWar(g1, g2);
    const t0 = Date.now();
    for (let i = 0; i < 10; i += 1) {
      assert.equal(war2.consumeBattle(war, 'a1', t0 + i * 1000), true, `бой ${i + 1}`);
    }
    assert.equal(war2.consumeBattle(war, 'a1', t0 + 11000), false, '11-й бой за час запрещён');
    const budget = war2.battleBudget(war, 'a1', t0 + 11000);
    assert.equal(budget.left, 0);
    assert.equal(budget.resetsAt, t0 + config.WAR_BATTLE_WINDOW_MS);
    // Другой игрок — свой лимит.
    assert.equal(war2.battleBudget(war, 'a2', t0 + 11000).left, 10);
    // После часа — снова 10.
    assert.equal(war2.consumeBattle(war, 'a1', t0 + config.WAR_BATTLE_WINDOW_MS + 1), true);
  });

  it('route: 11-й бой → 429 WAR_HOURLY_LIMIT с hourResetsAt', async () => {
    const { server, g1, g2, post } = await makeWarServer();
    try {
      const war = mkActiveWar(g1, g2);
      // 10 боёв: 5 целей × 2 круга не нужно — бьём по кругу через сброс цикла.
      for (let i = 0; i < 10; i += 1) {
        const target = g2.members[i % g2.members.length];
        const r = await post('/api/alliance/war/attack', { userId: 'a1', targetUserId: target }, `lim-${i}`);
        assert.equal(r.status, 200, `бой ${i + 1}: ${JSON.stringify(r.body)}`);
      }
      assert.equal(war.battleLimits.a1.count, 10);
      const over = await post('/api/alliance/war/attack', { userId: 'a1', targetUserId: 'b1' }, 'lim-11');
      assert.equal(over.status, 429);
      assert.equal(over.body.code, 'WAR_HOURLY_LIMIT');
      assert.ok(over.body.hourResetsAt > Date.now());
    } finally {
      server.close();
    }
  });
});

// ── Групповой бонус ──

describe('war v2 — групповой бонус (окно 10 минут)', () => {
  it('+5% за уникального атакующего, кап +25%, затухание окна', () => {
    const { g1, g2 } = mkWarPair();
    const war = mkActiveWar(g1, g2);
    const t0 = Date.now();
    war2.touchAttacker(war, 'g1', 'a1', t0);
    assert.equal(war2.groupBonusInfo(war, 'g1', t0).mult, 0.05);
    war2.touchAttacker(war, 'g1', 'a2', t0 + 1000);
    war2.touchAttacker(war, 'g1', 'a3', t0 + 2000);
    war2.touchAttacker(war, 'g1', 'a4', t0 + 3000);
    war2.touchAttacker(war, 'g1', 'a5', t0 + 4000);
    const capped = war2.groupBonusInfo(war, 'g1', t0 + 4000);
    assert.equal(capped.attackers, 5);
    assert.equal(capped.mult, 0.25, 'кап +25%');
    assert.ok(capped.expiresAt > t0);
    // Повторный удар того же игрока не увеличивает счётчик.
    war2.touchAttacker(war, 'g1', 'a1', t0 + 5000);
    assert.equal(war2.groupBonusInfo(war, 'g1', t0 + 5000).attackers, 5);
    // После окна — бонус тает.
    const after = war2.groupBonusInfo(war, 'g1', t0 + config.WAR_GROUP_WINDOW_MS + 5000);
    assert.equal(after.attackers, 0);
    assert.equal(after.mult, 0);
    // Стороны независимы.
    assert.equal(war2.groupBonusInfo(war, 'g2', t0).attackers, 0);
  });

  it('route: урон второго атакующего усилен бонусом окна', async () => {
    const { server, g1, g2, post } = await makeWarServer({ battleDamage: 1000 });
    try {
      mkActiveWar(g1, g2);
      const first = await post('/api/alliance/war/attack', { userId: 'a1', targetUserId: 'b1' }, 'gb-1');
      assert.equal(first.body.damage, 1050, 'соло-удар: +5% (текущий атакующий в окне)');
      assert.equal(first.body.groupBonus.attackers, 1);
      const second = await post('/api/alliance/war/attack', { userId: 'a2', targetUserId: 'b1' }, 'gb-2');
      assert.equal(second.body.groupBonus.attackers, 2);
      assert.equal(second.body.damage, 1100, 'двое в окне: +10%');
    } finally {
      server.close();
    }
  });
});

// ── Союзники ──

describe('war v2 — союзники (до 3 на сторону из других кланов)', () => {
  it('3 союзника ок, 4-й отклонён; дубль и член войны отклонены', () => {
    const { g1, g2 } = mkWarPair();
    const war = mkActiveWar(g1, g2);
    const mk = (id, guildId) => ({ id, guildId });
    assert.equal(war2.joinWarAssist(war, mk('x1', 'g3'), 'g1').ok, true);
    assert.equal(war2.joinWarAssist(war, mk('x2', 'g3'), 'g1').ok, true);
    assert.equal(war2.joinWarAssist(war, mk('x3', 'g4'), 'g1').ok, true);
    const fourth = war2.joinWarAssist(war, mk('x4', 'g4'), 'g1');
    assert.equal(fourth.code, 'WAR_ASSIST_FULL');
    // На другую сторону лимит свой.
    assert.equal(war2.joinWarAssist(war, mk('x4', 'g4'), 'g2').ok, true);
    const dup = war2.joinWarAssist(war, mk('x1', 'g3'), 'g2');
    assert.equal(dup.code, 'WAR_ASSIST_DUP');
    const ownWar = war2.joinWarAssist(war, mk('a1', 'g1'), 'g2');
    assert.equal(ownWar.code, 'WAR_ASSIST_OWN_WAR');
    const noGuild = war2.joinWarAssist(war, mk('solo', null), 'g1');
    assert.equal(noGuild.code, 'WAR_ASSIST_NO_GUILD');
  });

  it('route: союзник бьёт по тем же правилам, урон идёт стороне', async () => {
    const { server, users, g1, g2, g3, post } = await makeWarServer({ battleDamage: 800 });
    try {
      const war = mkActiveWar(g1, g2);
      const join = await post('/api/alliance/war/assist', { userId: 'ally1', warId: war.id, side: 'g1' }, 'as-1');
      assert.equal(join.status, 200, JSON.stringify(join.body));
      assert.equal(join.body.allies.length, 1);
      const attack = await post('/api/alliance/war/attack', { userId: 'ally1', targetUserId: 'b1' }, 'as-2');
      assert.equal(attack.status, 200, JSON.stringify(attack.body));
      assert.equal(war.damage.g1, Math.round(800 * 1.05), 'урон союзника — в damage стороны g1');
      assert.ok(war.battleLimits.ally1, 'свой лимит 10/час у союзника');
      // Слава союзнику — в ЕГО клан (g3), не в воюющий.
      assert.ok(g3.memberStats.ally1.gloryEarned > 0, 'слава в клан союзника');
      assert.equal(g1.memberStats.ally1, undefined);
      // Союзник не может бить «своих» по войне (цель из g1 для стороны g1).
      const badTarget = await post('/api/alliance/war/attack', { userId: 'ally1', targetUserId: 'a2' }, 'as-3');
      assert.equal(badTarget.status, 400);
      assert.equal(badTarget.body.code, 'WAR_BAD_TARGET');
      assert.ok(users.ally1.allianceGlory > 500, 'слава начислена союзнику');
    } finally {
      server.close();
    }
  });

  it('route assist: 4-й союзник → WAR_ASSIST_FULL, идемпотентность по requestId', async () => {
    const { server, g1, g2, post } = await makeWarServer();
    try {
      const war = mkActiveWar(g1, g2);
      for (const [i, ally] of ['ally1', 'ally2', 'ally3'].entries()) {
        const r = await post('/api/alliance/war/assist', { userId: ally, warId: war.id, side: 'g1' }, `asf-${i}`);
        assert.equal(r.status, 200);
      }
      const full = await post('/api/alliance/war/assist', { userId: 'ally4', warId: war.id, side: 'g1' }, 'asf-4');
      assert.equal(full.status, 400);
      assert.equal(full.body.code, 'WAR_ASSIST_FULL');
      // Повтор requestId — replay без дубля.
      const replay = await post('/api/alliance/war/assist', { userId: 'ally1', warId: war.id, side: 'g1' }, 'asf-0');
      assert.equal(replay.status, 200);
      assert.equal(war.allies.filter((a) => a.userId === 'ally1').length, 1);
    } finally {
      server.close();
    }
  });
});

// ── Бой: полный контракт ответа ──

describe('war v2 — атака: battleResult + battleMeta + итог', () => {
  it('возвращает полный result, battleMeta, урон, бонус, цель; урон по стороне B', async () => {
    const { server, g1, g2, post } = await makeWarServer({ battleDamage: 1234 });
    try {
      const war = mkActiveWar(g1, g2);
      const r = await post('/api/alliance/war/attack', { userId: 'a1', targetUserId: 'b3' }, 'atk-1');
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.won, true);
      assert.ok(r.body.result.winner, 'полный battleResult');
      assert.ok(r.body.battleLogHash);
      assert.equal(r.body.battleMeta.mode, 'alliance_war');
      assert.equal(r.body.battleMeta.warId, war.id);
      assert.ok(r.body.battleMeta.backgroundTheme);
      assert.ok(Array.isArray(r.body.battleMeta.enemies));
      assert.equal(r.body.baseDamage, 1234, 'отрицательный урон (хил) не считается');
      assert.equal(r.body.damage, Math.round(1234 * 1.05), 'бонус окна применён');
      assert.equal(r.body.target.userId, 'b3');
      assert.equal(r.body.target.beaten, true);
      assert.deepEqual(r.body.war.damage, { ours: r.body.damage, theirs: 0 });
      assert.equal(r.body.myProgress.beatenCount, 1);
      assert.equal(r.body.myProgress.totalTargets, 5);
      assert.equal(r.body.myProgress.battlesLeft, 9);
      assert.equal(war.damage.g1, r.body.damage, 'урон накоплен в войне');
    } finally {
      server.close();
    }
  });

  it('replay requestId не дублирует урон войны', async () => {
    const { server, g1, g2, post } = await makeWarServer({ battleDamage: 1000 });
    try {
      const war = mkActiveWar(g1, g2);
      const first = await post('/api/alliance/war/attack', { userId: 'a1', targetUserId: 'b1' }, 'idem-1');
      assert.equal(first.status, 200);
      const dmgAfter = war.damage.g1;
      const second = await post('/api/alliance/war/attack', { userId: 'a1', targetUserId: 'b1' }, 'idem-1');
      assert.equal(second.status, 200);
      assert.equal(war.damage.g1, dmgAfter, 'урон не продублирован');
      assert.equal(war.battleLimits.a1.count, 1, 'лимит не списан дважды');
      assert.equal(war.warProgress.a1.beatenIds.length, 1);
    } finally {
      server.close();
    }
  });

  it('declare: replay requestId не списывает казну дважды', async () => {
    const { server, g1, g2, post } = await makeWarServer();
    try {
      const first = await post('/api/alliance/war/declare', { userId: 'a1', targetAllianceId: 'g2' }, 'dec-1');
      assert.equal(first.status, 200, JSON.stringify(first.body));
      assert.equal(g1.treasury.gold, 50000 - config.WAR_DECLARE_COST_GOLD);
      const second = await post('/api/alliance/war/declare', { userId: 'a1', targetAllianceId: 'g2' }, 'dec-1');
      assert.equal(second.status, 200);
      assert.equal(g1.treasury.gold, 50000 - config.WAR_DECLARE_COST_GOLD, 'казна без двойного списания');
      assert.equal(g2.activeWar.id, first.body.war.id);
    } finally {
      server.close();
    }
  });

  it('declare по route: гейты роли и состава клана', async () => {
    const { server, post } = await makeWarServer();
    try {
      // Рекрут (a2) не может объявлять — только офицер/Магистр.
      const forbidden = await post('/api/alliance/war/declare', { userId: 'a2', targetAllianceId: 'g2' }, 'dec-role');
      assert.equal(forbidden.status, 403);
      // Клан <5 членов: ally1 — Магистр g3 (4 члена).
      const small = await post('/api/alliance/war/declare', { userId: 'ally1', targetAllianceId: 'g2' }, 'dec-small');
      assert.equal(small.status, 400);
      assert.equal(small.body.code, 'WAR_NOT_ENOUGH_MEMBERS');
    } finally {
      server.close();
    }
  });
});

// ── GET state: контракт для фронта ──

describe('war v2 — GET /api/alliance/war/state/:userId', () => {
  it('вне войны: phase none + canDeclare', async () => {
    const { server, get } = await makeWarServer();
    try {
      const r = await get('/api/alliance/war/state/a1');
      assert.equal(r.status, 200);
      assert.equal(r.body.phase, 'none');
      assert.equal(r.body.war, null);
      assert.equal(r.body.canDeclare, true, 'клан ≥5, без войны, Магистр');
      const recruit = await get('/api/alliance/war/state/a2');
      assert.equal(recruit.body.canDeclare, false, 'рекрут не объявляет');
    } finally {
      server.close();
    }
  });

  it('в войне: полный контракт (opponent, damage, targets, myProgress, groupBonus, allies)', async () => {
    const { server, g1, g2, post, get } = await makeWarServer({ battleDamage: 500 });
    try {
      const war = mkActiveWar(g1, g2);
      war.allies.push({ userId: 'ally1', side: 'g1', at: Date.now() });
      await post('/api/alliance/war/attack', { userId: 'a1', targetUserId: 'b1' }, 'st-1');
      const r = await get('/api/alliance/war/state/a1');
      assert.equal(r.status, 200);
      assert.equal(r.body.phase, 'active');
      const w = r.body.war;
      assert.equal(w.id, war.id);
      assert.deepEqual(w.opponent, {
        id: 'g2', name: g2.name, tag: g2.tag, emblem: g2.emblem,
      });
      assert.ok(w.prepEndsAt && w.endsAt);
      assert.deepEqual(w.damage, { ours: Math.round(500 * 1.05), theirs: 0 });
      assert.equal(w.targets.length, 5);
      assert.equal(w.targets[0].userId, 'b1');
      assert.equal(w.targets.find((t) => t.userId === 'b1').beaten, true);
      assert.equal(w.targets.find((t) => t.userId === 'b2').beaten, false);
      assert.ok(w.targets.every((t) => t.nick && typeof t.power === 'number'));
      assert.equal(w.myProgress.beatenCount, 1);
      assert.equal(w.myProgress.totalTargets, 5);
      assert.equal(w.myProgress.battlesLeft, 9);
      assert.ok(w.myProgress.hourResetsAt > Date.now());
      assert.deepEqual(w.groupBonus.attackers, 1);
      assert.equal(w.groupBonus.mult, 0.05);
      assert.ok(w.groupBonus.expiresAt > Date.now());
      assert.deepEqual(w.allies, [{ userId: 'ally1', nick: 'Lord ally1', side: 'g1' }]);
      assert.equal(w.canDeclare, false, 'в активной войне объявлять нельзя');
    } finally {
      server.close();
    }
  });

  it('state для союзника: сторона и цели видны как своим', async () => {
    const { server, g1, g2, get } = await makeWarServer();
    try {
      const war = mkActiveWar(g1, g2);
      war.allies.push({ userId: 'ally1', side: 'g2', at: Date.now() });
      const r = await get('/api/alliance/war/state/ally1');
      assert.equal(r.status, 200);
      assert.equal(r.body.phase, 'active');
      assert.equal(r.body.war.side, 'g2');
      assert.equal(r.body.war.opponent.id, 'g1');
      assert.equal(r.body.war.targets.length, 5);
      assert.equal(r.body.canDeclare, false, 'клан союзника из 4 членов < 5');
    } finally {
      server.close();
    }
  });

  it('цели сортируются по убыванию мощи (heroPower)', async () => {
    const { server, users, g1, g2, get } = await makeWarServer({
      heroPower: (u) => ({ b1: 100, b2: 900, b3: 300, b4: 700, b5: 500 }[u.id] || 0),
    });
    try {
      mkActiveWar(g1, g2);
      const r = await get('/api/alliance/war/state/a1');
      const powers = r.body.war.targets.map((t) => t.power);
      assert.deepEqual(powers, [900, 700, 500, 300, 100]);
    } finally {
      server.close();
    }
  });

  it('после endsAt state резолвит войну и отдаёт phase none', async () => {
    const { server, g1, g2, get } = await makeWarServer();
    try {
      const war = mkActiveWar(g1, g2, { endsAt: Date.now() - 1 });
      war.damage = { g1: 100, g2: 0 };
      const r = await get('/api/alliance/war/state/a1');
      assert.equal(r.body.phase, 'none');
      assert.equal(g1.activeWar, null);
      assert.equal(g1.warHistory.at(-1).winnerId, 'g1');
    } finally {
      server.close();
    }
  });

  it('лидерборд: одна строка на войну, обе стороны, по суммарному урону', async () => {
    const { server, g1, g2, get } = await makeWarServer();
    try {
      const war = mkActiveWar(g1, g2);
      war.damage = { g1: 300, g2: 100 };
      const r = await get('/api/alliance/war/leaderboard');
      assert.equal(r.status, 200);
      assert.equal(r.body.wars.length, 1, 'одна строка на войну (не две)');
      assert.equal(r.body.wars[0].warId, war.id);
      assert.equal(r.body.wars[0].attacker.damage, 300);
      assert.equal(r.body.wars[0].defender.damage, 100);
      assert.equal(r.body.wars[0].phase, 'active');
    } finally {
      server.close();
    }
  });
});

// ── Урон по игрокам (contributors, 1.8.1) ──

describe('war v2 — урон по игрокам (contributors)', () => {
  it('recordWarBattle копит war.damageByUser по атакующему', () => {
    const war = { damage: {}, battles: [] };
    war2.recordWarBattle(war, { side: 'g1', userId: 'a1', targetUserId: 'b1', damage: 500, won: true });
    war2.recordWarBattle(war, { side: 'g1', userId: 'a1', targetUserId: 'b2', damage: 300.4, won: false });
    war2.recordWarBattle(war, { side: 'g2', userId: 'b1', targetUserId: 'a1', damage: 700, won: true });
    assert.equal(war.damageByUser.a1, 800, 'сумма боёв игрока, округление');
    assert.equal(war.damageByUser.b1, 700);
    assert.deepEqual(war.damage, { g1: 800, g2: 700 }, 'урон сторон не изменился');
  });

  it('GET state отдаёт war.contributors: ours/theirs, урон, ник, isAlly, сортировка', async () => {
    const { server, g1, g2, post, get } = await makeWarServer({ battleDamage: 1000 });
    try {
      const war = mkActiveWar(g1, g2, {
        allies: [{ userId: 'ally1', side: 'g1', at: Date.now() }],
      });
      // Атаки: a1 и a2 — члены g1, ally1 — союзник стороны g1, b1 — враг (g2).
      assert.equal((await post('/api/alliance/war/attack', { userId: 'a1', targetUserId: 'b1' }, 'c-1')).status, 200);
      assert.equal((await post('/api/alliance/war/attack', { userId: 'a2', targetUserId: 'b2' }, 'c-2')).status, 200);
      assert.equal((await post('/api/alliance/war/attack', { userId: 'ally1', targetUserId: 'b3' }, 'c-3')).status, 200);
      assert.equal((await post('/api/alliance/war/attack', { userId: 'b1', targetUserId: 'a1' }, 'c-4')).status, 200);

      const r = await get('/api/alliance/war/state/a1');
      assert.equal(r.status, 200);
      const contributors = r.body.war.contributors;
      assert.ok(contributors, 'contributors отданы в state');
      // ours: три атакующих стороны g1, по убыванию урона (групповой бонус
      // растёт с каждым атакующим в окне → поздние удары сильнее).
      assert.equal(contributors.ours.length, 3);
      assert.deepEqual(
        contributors.ours.map((c) => c.userId),
        ['ally1', 'a2', 'a1'],
        'сортировка по убыванию урона',
      );
      const a1row = contributors.ours.find((c) => c.userId === 'a1');
      assert.equal(a1row.damage, Math.round(1000 * 1.05), 'урон a1 = база × групповой бонус');
      assert.equal(a1row.isAlly, false, 'a1 — член клана, не союзник');
      assert.equal(contributors.ours.find((c) => c.userId === 'ally1').isAlly, true);
      assert.ok(a1row.nick && typeof a1row.nick === 'string', 'ник через displayLordName');
      // theirs: один вражеский атакующий.
      assert.deepEqual(
        contributors.theirs.map((c) => ({ userId: c.userId, isAlly: c.isAlly })),
        [{ userId: 'b1', isAlly: false }],
      );
      assert.equal(contributors.theirs[0].damage, Math.round(1000 * 1.05));
      // Сумма contributors стороны = счёт войны стороны.
      const oursSum = contributors.ours.reduce((s, c) => s + c.damage, 0);
      assert.equal(oursSum, r.body.war.damage.ours);
    } finally {
      server.close();
    }
  });

  it('contributors для игрока стороны g2: ours/theirs зеркалятся', async () => {
    const { server, g1, g2, post, get } = await makeWarServer({ battleDamage: 500 });
    try {
      mkActiveWar(g1, g2);
      await post('/api/alliance/war/attack', { userId: 'a1', targetUserId: 'b1' }, 'm-1');
      await post('/api/alliance/war/attack', { userId: 'b1', targetUserId: 'a1' }, 'm-2');
      const r = await get('/api/alliance/war/state/b1');
      assert.equal(r.status, 200);
      assert.deepEqual(r.body.war.contributors.ours.map((c) => c.userId), ['b1']);
      assert.deepEqual(r.body.war.contributors.theirs.map((c) => c.userId), ['a1']);
    } finally {
      server.close();
    }
  });
});
