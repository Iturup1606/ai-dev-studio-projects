// Fallback-ветка /api/battle/pvp (протухшие uids отрядов защитника): раньше
// собирала команду ручным обходом (heroToBattler + здания + шмот + крафт +
// синергия) и ОТСТАВАЛА от основного пайплайна — защитник терял витрину,
// бонус одностихийного отряда, ослабление мификов и строй. Теперь ветка
// повторно зовёт buildPlayerBattleTeam с первыми героями — один пайплайн,
// расходиться нечему. Тест фиксирует контракт: первая попытка по сохранённым
// uids, вторая — по первым трём героям, и в бой идёт команда именно из
// buildPlayerBattleTeam.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerBattleRoutes } = require('../routes/battle');
const { createPvpSession, consumePvpSession } = require('../anti-cheat/battle-sessions');

const USER_ID = 'u1';
const OPP_ID = 'u2';

function battler(name, extra = {}) {
  return {
    name, templateId: name, role: 'mage', level: 10,
    stats: { str: 500, int: 500, sta: 500, agi: 500, acc: 500 }, maxHp: 50000,
    skills: [], ...extra,
  };
}

function freshUser(id, over = {}) {
  return {
    id,
    lordLevel: 6,
    firstName: id,
    wins: 0,
    losses: 0,
    heroDust: 0,
    resources: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0 },
    ...over,
  };
}

function makeHarness({ defender, winner = 'A' }) {
  const users = { [USER_ID]: freshUser(USER_ID), [OPP_ID]: defender };
  const routes = {};
  const app = {
    get: (p, h) => { routes[`GET ${p}`] = h; },
    post: (p, h) => { routes[`POST ${p}`] = h; },
  };

  const buildCalls = [];
  let capturedEnemyTeam = null;
  const focusArgs = [];
  const outcomeCalls = [];

  registerBattleRoutes(app, {
    users,
    ac: {
      assertActionAllowed: () => ({ ok: true }),
      consumePvpSession: (user, pvpSessionId) => consumePvpSession(user, pvpSessionId),
      canStartPvp: () => ({ ok: true }),
      recordPvpBattle: () => {},
      runAntiAbuseChecks: () => {},
      applyResourceChange: (user, deltas) => {
        for (const [k, v] of Object.entries(deltas)) {
          user.resources[k] = (user.resources[k] || 0) + v;
        }
        return { ok: true };
      },
      recordClaim: () => {},
    },
    publicState: (u) => u,
    saveDataToDisk: () => {},
    respondPersistError: (res) => res.status(503).json({ code: 'PERSISTENCE_FAILED' }),
    withIdempotentResult: (userId, requestId, op) => op(users[userId], () => {}),
    applyPassiveIncome: () => {},
    applyPvpSeasonOutcome: (u, o) => { outcomeCalls.push({ userId: u.id, won: o.won }); return { ratingDelta: 0 }; },
    currentSeasonCombatModifier: () => null,
    findUser: async (id) => users[id] || null,
    requireServerBattleTeam: () => ({ ok: true, heroUids: ['a1'] }),
    // У защитника в сохранении лежат протухшие uids (героев уже нет).
    resolveBattleTeamUids: (u) => (u.id === OPP_ID ? ['gone1', 'gone2', 'gone3'] : ['a1']),
    buildPlayerBattleTeam: (u, opts = {}) => {
      const heroUids = opts.heroUids ?? null;
      buildCalls.push({ userId: u.id, heroUids, isPvp: opts.isPvp });
      if (u.id === USER_ID) return { ok: true, team: [battler('attacker')], heroUids: ['a1'] };
      if (heroUids && heroUids.includes('gone1')) {
        return { ok: false, status: 400, error: 'no heroes selected' };
      }
      if (heroUids && heroUids.includes('d1')) {
        return { ok: true, team: [battler('defender', { viaPipeline: true })], heroUids };
      }
      return { ok: false, status: 400, error: 'no heroes selected' };
    },
    simulateBattle: (teamA, teamB, focus) => {
      capturedEnemyTeam = teamB;
      focusArgs.push(focus);
      return { winner, powerA: 100, powerB: 50, log: [] };
    },
    applyBattleDmg: () => {},
    questProgress: () => {},
    addLordXpServer: () => {},
    LORD_XP_PER_BATTLE: 25,
    recordTokenEvent: () => {},
    appendBattleLog: () => {},
    buildCombatReport: () => ({}),
    buildBattleTeamSnapshot: () => ({}),
    enemyPreviewFromTeam: () => [],
    battleBackgroundTheme: () => 'test',
    capRewardCrystals: (u, v) => v,
    ensureUserMaterials: () => {},
    awardAllianceActivity: () => {},
    spawnAllianceChest: () => {},
  });

  const call = (route, body) => {
    const req = { body: { userId: USER_ID, ...body }, securityContext: {} };
    const res = {
      statusCode: 200,
      body: null,
      status(code) { res.statusCode = code; return res; },
      json(b) { res.body = b; return res; },
    };
    return routes[route](req, res).then(() => res);
  };

  return { users, call, buildCalls, focusArgs, outcomeCalls, enemyTeam: () => capturedEnemyTeam };
}

test('/api/battle/pvp fallback: повтор через buildPlayerBattleTeam с первыми героями защитника', async () => {
  const defender = freshUser(OPP_ID, {
    heroes: [
      { uid: 'd1', templateId: 't1', name: 'D1' },
      { uid: 'd2', templateId: 't2', name: 'D2' },
      { uid: 'd3', templateId: 't3', name: 'D3' },
      { uid: 'd4', templateId: 't4', name: 'D4' },
    ],
    battleTeam: ['gone1', 'gone2', 'gone3'],
  });
  const h = makeHarness({ defender });
  const session = await createPvpSession(h.users[USER_ID], {
    opponentId: OPP_ID, opponentName: 'D', opponentRating: 1000, userRating: 1000, power: 100,
  });

  const res = await h.call('POST /api/battle/pvp', { pvpSessionId: session.pvpSessionId });

  assert.equal(res.statusCode, 200);
  const oppCalls = h.buildCalls.filter((c) => c.userId === OPP_ID);
  assert.equal(oppCalls.length, 2, 'две попытки собрать команду защитника');
  // 1-я — по сохранённым (протухшим) uids защитного/боевого отряда.
  assert.deepEqual(oppCalls[0].heroUids, ['gone1', 'gone2', 'gone3']);
  // 2-я — фолбэк: первые три героя, тот же боевой пайплайн, isPvp сохранён.
  assert.deepEqual(oppCalls[1].heroUids, ['d1', 'd2', 'd3']);
  assert.equal(oppCalls[1].isPvp, true);
  // В бой ушла команда ИЗ ПАЙПЛАЙНА (с маркером), а не ручная сборка.
  assert.equal(h.enemyTeam()[0].viaPipeline, true);
});

test('/api/battle/pvp fallback: защитник без героев — пустая команда, бой не падает', async () => {
  const defender = freshUser(OPP_ID, { heroes: [], battleTeam: [] });
  const h = makeHarness({ defender });
  const session = await createPvpSession(h.users[USER_ID], {
    opponentId: OPP_ID, opponentName: 'D', opponentRating: 1000, userRating: 1000, power: 100,
  });

  const res = await h.call('POST /api/battle/pvp', { pvpSessionId: session.pvpSessionId });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(h.enemyTeam(), [], 'пустая команда защитника — без мусорных бойцов');
});

// Аудит боя 13.09: ручной фокус из тела запроса на арене — подделка (клиент его
// не шлёт), он обходил танка защитника; ничья отдавалась защитнику победой.
const defenderWithHero = () => freshUser(OPP_ID, {
  heroes: [{ uid: 'd1', templateId: 't1', name: 'D1' }],
  battleTeam: ['gone1'],
});

test('/api/battle/pvp: ручной фокус из запроса в бой арены не попадает', async () => {
  const h = makeHarness({ defender: defenderWithHero() });
  const session = await createPvpSession(h.users[USER_ID], {
    opponentId: OPP_ID, opponentName: 'D', opponentRating: 1000, userRating: 1000, power: 100,
  });

  const res = await h.call('POST /api/battle/pvp', { pvpSessionId: session.pvpSessionId, focusTargetName: 'defender' });

  assert.equal(res.statusCode, 200);
  assert.ok(h.focusArgs.length > 0);
  assert.ok(h.focusArgs.every((f) => f == null), `фокус ушёл в бой: ${JSON.stringify(h.focusArgs)}`);
});

test('/api/battle/pvp: ничья не меняет рейтинг и не пишет поражение', async () => {
  const h = makeHarness({ defender: defenderWithHero(), winner: 'draw' });
  const session = await createPvpSession(h.users[USER_ID], {
    opponentId: OPP_ID, opponentName: 'D', opponentRating: 1000, userRating: 1000, power: 100,
  });

  const res = await h.call('POST /api/battle/pvp', { pvpSessionId: session.pvpSessionId });

  assert.equal(res.statusCode, 200);
  assert.deepEqual(h.outcomeCalls, [], 'ни атакующему, ни защитнику рейтинг не пересчитывается');
  assert.equal(h.users[USER_ID].losses, 0);
  assert.equal(h.users[USER_ID].wins, 0);
});
