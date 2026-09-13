// Пулы боевой энергии (battle-energy.js) и защита роутов от чужих сессий:
// пустой пул → отказ spend, реген данжа +1 за 10 минут / башни +1 за 5 минут
// (с подменой Date.now), потолки 10/12/12, запуск таймера при трате из
// полного пула, кламп старых сейвов. Роуты: /api/battle/pve принимает только
// pve/map-сессии, /api/tower/fight — только tower (BATTLE_TYPE_MISMATCH),
// энергия башни не списывается при 400-проверках этажа, сессия не сгорает
// при пустой энергии.
const test = require('node:test');
const assert = require('node:assert/strict');
const { REGEN_MS, DUNGEON_REGEN_MS, pvpEnergy, dungeonEnergy, towerEnergy, BUY_BATTLES_COUNT, BUY_BATTLES_COST } = require('../battle-energy');
const { registerBattleRoutes } = require('../routes/battle');
const { createPveBattleSession, consumePveBattleSession, createPvpSession, consumePvpSession } = require('../anti-cheat/battle-sessions');
const { simulateBattle } = require('../combat-engine');

const USER_ID = 'u1';

// Подмена Date.now на время теста: advance(ms) двигает «текущее» время.
// startMs — опциональный фиксированный старт (например середина суток UTC,
// чтобы дневные пулы не зависели от реальной полуночи). Async fn поддерживается:
// мок снимается только после её завершения.
function withMockedNow(fn, startMs) {
  const realNow = Date.now;
  let current = startMs === undefined ? realNow() : startMs;
  Date.now = () => current;
  const restore = () => { Date.now = realNow; };
  try {
    const out = fn({ advance: (ms) => { current += ms; }, now: () => current });
    if (out && typeof out.then === 'function') {
      return out.then((v) => { restore(); return v; }, (e) => { restore(); throw e; });
    }
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

test('потолки пулов: PvP 10, подземелье 12, башня 12; новый игрок начинает с полным', () => {
  assert.equal(pvpEnergy.max, 10);
  assert.equal(dungeonEnergy.max, 12);
  assert.equal(towerEnergy.max, 12);
  assert.equal(pvpEnergy.get({}), 10);
  assert.equal(dungeonEnergy.get({}), 12);
  assert.equal(towerEnergy.get({}), 12);
});

test('пустой дневной пул PvP: spend=false, msUntilNext = время до полуночи UTC', () => {
  // PvP — дневной пул (сброс в полночь UTC), внутридневного регена нет.
  const today = Math.floor(Date.now() / 86400000);
  const user = { arenaEnergy: 0, arenaEnergyDay: today };
  assert.equal(pvpEnergy.get(user), 0);
  assert.equal(pvpEnergy.spend(user), false);
  assert.equal(user.arenaEnergy, 0);
  const ms = pvpEnergy.msUntilNext(user);
  assert.ok(ms > 0 && ms <= 86400000, `до сброса <= суток, получено ${ms}`);
});

test('новые сутки восстанавливают дневной пул PvP до максимума', () => {
  // Смена UTC-суток: бесплатный запас восстановлен, купленный overflow сгорает.
  assert.equal(pvpEnergy.get({ arenaEnergy: 0, arenaEnergyDay: -999 }), 10);
  assert.equal(pvpEnergy.get({ arenaEnergy: 25, arenaEnergyDay: -999 }), 10);
});

test('реген подземелья +1 за каждый полный интервал 10 минут', () => {
  withMockedNow(({ advance }) => {
    const user = { dungeonEnergy: 5, dungeonEnergyUpdatedAt: Date.now() };
    advance(DUNGEON_REGEN_MS - 1);
    assert.equal(dungeonEnergy.get(user), 5, 'неполный интервал не даёт регена');
    advance(1);
    assert.equal(dungeonEnergy.get(user), 6, '+1 за полный интервал');
    advance(2 * DUNGEON_REGEN_MS);
    assert.equal(dungeonEnergy.get(user), 8, '+2 за два интервала');
  });
});

test('подземелье: полные 12 боёв восстанавливаются за 2 часа, башня — за 1 час', () => {
  // Решение владельца: реген данжа 1 заряд / 10 минут (6/час).
  assert.equal(DUNGEON_REGEN_MS, 10 * 60 * 1000);
  assert.equal(dungeonEnergy.max * DUNGEON_REGEN_MS, 2 * 60 * 60 * 1000);
  withMockedNow(({ advance }) => {
    const user = { dungeonEnergy: 0, dungeonEnergyUpdatedAt: Date.now() };
    advance(2 * 60 * 60 * 1000);
    assert.equal(dungeonEnergy.get(user), 12, '12 зарядов за 2 часа');
    // Башня осталась на прежнем регене +1/5 минут.
    const tower = { towerEnergy: 0, towerEnergyUpdatedAt: Date.now() };
    advance(60 * 60 * 1000);
    assert.equal(towerEnergy.get(tower), 12, 'башня: 12 зарядов за час');
  });
});

test('реген не поднимает запас выше потолка', () => {
  withMockedNow(({ advance }) => {
    const user = { dungeonEnergy: 11, dungeonEnergyUpdatedAt: Date.now() };
    advance(10 * DUNGEON_REGEN_MS);
    assert.equal(dungeonEnergy.get(user), 12);
  });
});

test('spend из полного пула запускает таймер регена с момента траты', () => {
  withMockedNow(({ advance, now }) => {
    const user = {};
    assert.equal(dungeonEnergy.get(user), 12);
    advance(DUNGEON_REGEN_MS / 2);
    assert.equal(dungeonEnergy.spend(user), true);
    assert.equal(user.dungeonEnergy, 11);
    // Таймер перезапущен на момент траты, а не тикает с инициализации пула.
    assert.equal(user.dungeonEnergyUpdatedAt, now());
    assert.equal(dungeonEnergy.msUntilNext(user), DUNGEON_REGEN_MS);
    advance(DUNGEON_REGEN_MS / 2);
    assert.equal(dungeonEnergy.get(user), 11, 'полуинтервал после траты ещё не регенит');
    advance(DUNGEON_REGEN_MS / 2);
    assert.equal(dungeonEnergy.get(user), 12);
  });
});

test('докупленный запас выше потолка НЕ срезается — overflow сохраняется, реген стоит', () => {
  withMockedNow(({ advance }) => {
    const longAgo = Date.now() - 100 * DUNGEON_REGEN_MS;
    // Подземелье/башня: докуп сверх капа сохраняется, реген не тикает пока выше max.
    const dungeon = { dungeonEnergy: 99, dungeonEnergyUpdatedAt: longAgo };
    assert.equal(dungeonEnergy.get(dungeon), 99);
    advance(10 * DUNGEON_REGEN_MS);
    assert.equal(dungeonEnergy.get(dungeon), 99, 'реген не поднимает поверх overflow');
    assert.equal(towerEnergy.get({ towerEnergy: 15, towerEnergyUpdatedAt: longAgo }), 15);
  });
});

// --- Роуты: тип сессии и порядок списания энергии ---

// Боец в форме combat-engine (как в tower-fight.test.js).
function battler(name, stats, maxHp) {
  return { name, templateId: name, role: 'mage', level: 10, stats, maxHp, skills: [] };
}
const STRONG = () => battler('hero_1', { str: 500, int: 500, sta: 500, agi: 500, acc: 500 }, 50000);
const WEAK_MOB = () => battler('mob_1', { str: 1, int: 1, sta: 1, agi: 1, acc: 1 }, 50);

function freshUser(over = {}) {
  return {
    id: USER_ID,
    lordLevel: 6, // PvP-арена открыта с 6 ур. Лорда (см. PVP_MIN_LORD_LEVEL)
    towerFloor: 0,
    pveTier: 0,
    wins: 0,
    losses: 0,
    heroDust: 0,
    resources: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0 },
    ...over,
  };
}

function makeHarness() {
  const users = { [USER_ID]: freshUser() };
  const routes = {};
  const app = {
    get: (p, h) => { routes[`GET ${p}`] = h; },
    post: (p, h) => { routes[`POST ${p}`] = h; },
  };

  // Дедуп списаний по requestId — как resource-ledger.chargeResources.
  const chargedRequestIds = new Set();

  registerBattleRoutes(app, {
    users,
    ac: {
      assertActionAllowed: () => ({ ok: true }),
      // Настоящие боевые сессии: тестам нужны реальные типы и одноразовость.
      consumePveBattleSession: (user, battleId) => consumePveBattleSession(user, battleId),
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
      chargeResources: (user, cost, ctx = {}) => {
        if (ctx.requestId && chargedRequestIds.has(ctx.requestId)) {
          return { ok: true, idempotentReplay: true, requestId: ctx.requestId };
        }
        for (const [k, v] of Object.entries(cost)) {
          if ((user.resources[k] || 0) < v) return { ok: false, error: `Недостаточно ${k}` };
        }
        for (const [k, v] of Object.entries(cost)) user.resources[k] -= v;
        if (ctx.requestId) chargedRequestIds.add(ctx.requestId);
        return { ok: true };
      },
      recordClaim: () => {},
    },
    publicState: (u) => u,
    saveDataToDisk: () => {},
    // Стубы идемпотентной обёртки: replay-кэш проверен в request-replay.test.js,
    // здесь важна ветка charge.idempotentReplay внутри op.
    withIdempotentResult: (userId, requestId, op) => op(users[userId], () => {}),
    respondPersistError: (res) => res.status(503).json({ code: 'PERSISTENCE_FAILED' }),
    applyPassiveIncome: () => {},
    applyPvpSeasonOutcome: () => ({ ratingDelta: 0 }),
    currentSeasonCombatModifier: () => null,
    findUser: async () => null,
    pveDifficulty: () => 'normal',
    buildPveEnemies: () => [WEAK_MOB()],
    enemyPreviewFromTeam: () => [],
    battleBackgroundTheme: () => 'test',
    chestDropForFloor: () => null,
    chestTypeForFloor: () => null,
    chestDropChance: () => 0,
    CHEST_TYPES: {},
    requireServerBattleTeam: () => ({ ok: true }),
    buildPlayerBattleTeam: () => ({ ok: true, team: [STRONG()], heroUids: ['h1'] }),
    simulateBattle,
    applyBattleDmg: () => {},
    questProgress: () => {},
    addLordXpServer: () => {},
    LORD_XP_PER_BATTLE: 25,
    updateMapProgressOnWin: () => {},
    recordTokenEvent: () => {},
    scaleRewardsByAccountTalents: (reward) => reward,
    ensureAccountExpertise: (u) => { u.expertise ||= {}; },
    rollBloodRubyDrop: () => 0,
    addBloodRubies: () => {},
    resolvePveRubyContext: () => 'mob_normal',
    backpackAddItem: () => ({ ok: true }),
    capRewardCrystals: (u, v) => v,
    ensureUserMaterials: () => {},
    grantBossChestDrop: () => null,
    resolveBossTier: () => 'normal',
    appendBattleLog: () => {},
    buildCombatReport: () => ({}),
    buildBattleTeamSnapshot: () => ({}),
  });

  const call = (route, body, { requestId } = {}) => {
    const req = { body: { userId: USER_ID, ...body }, securityContext: { requestId } };
    const res = {
      statusCode: 200,
      body: null,
      status(code) { res.statusCode = code; return res; },
      json(b) { res.body = b; return res; },
    };
    return routes[route](req, res).then(() => res);
  };

  return { users, call };
}

test('/api/battle/pve: tower-сессия отклоняется с 400 BATTLE_TYPE_MISMATCH', async () => {
  const h = makeHarness();
  const user = h.users[USER_ID];
  const session = await createPveBattleSession(user, { type: 'tower', floor: 1, isBoss: false, difficulty: 'normal' });

  const res = await h.call('POST /api/battle/pve', { battleId: session.battleId, floor: 1 });

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'BATTLE_TYPE_MISMATCH');
  assert.equal(dungeonEnergy.get(user), dungeonEnergy.max, 'энергия подземелья не списана');
});

test('/api/tower/fight: pve-сессия отклоняется с 400 BATTLE_TYPE_MISMATCH', async () => {
  const h = makeHarness();
  const user = h.users[USER_ID];
  const session = await createPveBattleSession(user, { type: 'pve', floor: 1, isBoss: false, difficulty: 'normal' });

  const res = await h.call('POST /api/tower/fight', { battleId: session.battleId, floor: 1 });

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'BATTLE_TYPE_MISMATCH');
  assert.equal(towerEnergy.get(user), towerEnergy.max, 'энергия башни не списана');
});

test('/api/tower/fight: этаж не совпал с сессией — 400 BATTLE_FLOOR_MISMATCH, энергия НЕ списана', async () => {
  const h = makeHarness();
  const user = h.users[USER_ID];
  user.towerFloor = 1;
  // Превью было создано под этаж 3, а в теле прислали этаж 2.
  const session = await createPveBattleSession(user, { type: 'tower', floor: 3, isBoss: false, difficulty: 'normal' });

  const res = await h.call('POST /api/tower/fight', { battleId: session.battleId, floor: 2 });

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'BATTLE_FLOOR_MISMATCH');
  assert.equal(towerEnergy.get(user), towerEnergy.max, 'энергия башни не списана при 400');
});

test('/api/tower/fight: повтор пройденного этажа — 400, энергия НЕ списана', async () => {
  const h = makeHarness();
  const user = h.users[USER_ID];
  user.towerFloor = 1;
  const session = await createPveBattleSession(user, { type: 'tower', floor: 1, isBoss: false, difficulty: 'normal' });

  const res = await h.call('POST /api/tower/fight', { battleId: session.battleId, floor: 1 });

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'TOWER_FLOOR_COMPLETED');
  assert.equal(towerEnergy.get(user), towerEnergy.max, 'энергия башни не списана при 400');
});

test('/api/tower/fight: успешный бой списывает ровно одну попытку башни', async () => {
  const h = makeHarness();
  const user = h.users[USER_ID];
  const session = await createPveBattleSession(user, { type: 'tower', floor: 1, isBoss: false, difficulty: 'normal' });

  const res = await h.call('POST /api/tower/fight', { battleId: session.battleId, floor: 1 });

  assert.equal(res.statusCode, 200);
  assert.equal(user.towerFloor, 1);
  assert.equal(towerEnergy.get(user), towerEnergy.max - 1, 'списана одна попытка');
});

test('/api/battle/pve: пустая энергия подземелья — 400, сессия НЕ сгорает', async () => {
  const h = makeHarness();
  const user = h.users[USER_ID];
  user.dungeonEnergy = 0;
  user.dungeonEnergyUpdatedAt = Date.now();
  const session = await createPveBattleSession(user, { type: 'pve', floor: 1, isBoss: false, difficulty: 'normal' });

  const res = await h.call('POST /api/battle/pve', { battleId: session.battleId, floor: 1 });

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'DUNGEON_ENERGY_EMPTY');
  assert.equal(user.security.battleSessions[session.battleId].consumed, false, 'сессия не поглощена');

  // После восстановления энергии та же сессия доигрывается нормально.
  dungeonEnergy.refill(user);
  const retry = await h.call('POST /api/battle/pve', { battleId: session.battleId, floor: 1 });
  assert.equal(retry.statusCode, 200);
  assert.equal(retry.body.result.winner, 'A');
  assert.equal(dungeonEnergy.get(user), dungeonEnergy.max - 1, 'списана одна попытка');
});

// --- 1.5.2: PvP — энергия проверяется ДО consume сессии ---

test('/api/battle/pvp: пустая дневная энергия — 400, сессия НЕ сгорает', async () => {
  // Время заморожено в середине суток UTC: дневной пул арены сбрасывается в
  // полночь UTC, и с реальным Date.now полночь могла проскочить между сетапом
  // и обработкой запроса — пул восстанавливался, тест ловил 200 вместо 400
  // (флак в CI, лечился ретраем).
  await withMockedNow(async ({ now }) => {
    const h = makeHarness();
    const user = h.users[USER_ID];
    user.arenaEnergy = 0;
    user.arenaEnergyDay = Math.floor(now() / 86400000);
    const session = await createPvpSession(user, {
      opponentId: null, opponentName: 'Бот', opponentRating: 1000, userRating: 1000, power: 100,
    });
    // Seed сессии — из crypto, и исход доигранного боя был случайным: в ~10%
    // прогонов сильный герой проигрывал боту, и тест флакал на winner === 'A'
    // (проверка про энергию и сессию, а не про исход). Фиксируем seed.
    user.security.pvpSessions[session.pvpSessionId].seed = 'battle-energy-pvp-fixed';

    const res = await h.call('POST /api/battle/pvp', { pvpSessionId: session.pvpSessionId });

    assert.equal(res.statusCode, 400);
    assert.equal(res.body.code, 'PVP_ENERGY_EMPTY');
    assert.equal(user.security.pvpSessions[session.pvpSessionId].consumed, false, 'сессия не поглощена');

    // На новые сутки пул восстановлен — та же сессия доигрывается нормально.
    pvpEnergy.refill(user);
    const retry = await h.call('POST /api/battle/pvp', { pvpSessionId: session.pvpSessionId });
    assert.equal(retry.statusCode, 200);
    // Тест про энергию и сессию, а не про исход: бой доигран до победителя.
    // Проверка «победил A» по закреплённому seed ломалась от каждой правки
    // баланса (2026-09-13: ульта от ярости перевернула этот бой).
    assert.ok(['A', 'B'].includes(retry.body.result.winner), `бой доигран: ${retry.body.result.winner}`);
    assert.equal(pvpEnergy.get(user), pvpEnergy.max - 1, 'списана одна попытка');
  }, Date.UTC(2026, 5, 15, 12, 0, 0)); // полдень UTC — далеко от границы суток
});

// --- 1.5.2: buy-energy — повтор requestId не выдаёт бои повторно ---

test('/api/battle/buy-energy: повтор requestId — ответ без grant, энергия не растёт', async () => {
  const h = makeHarness();
  const user = h.users[USER_ID];
  user.resources.crystals = 1000;

  const first = await h.call('POST /api/battle/buy-energy', { mode: 'dungeon' }, { requestId: 'R-buy-1' });
  assert.equal(first.statusCode, 200);
  assert.equal(first.body.granted, BUY_BATTLES_COUNT);
  assert.equal(dungeonEnergy.get(user), dungeonEnergy.max + BUY_BATTLES_COUNT);
  assert.equal(user.resources.crystals, 1000 - BUY_BATTLES_COST);

  // Потерянный ответ → клиент повторяет с тем же requestId: chargeResources
  // дедупит списание (idempotentReplay), но раньше grant всё равно выполнялся.
  const replay = await h.call('POST /api/battle/buy-energy', { mode: 'dungeon' }, { requestId: 'R-buy-1' });
  assert.equal(replay.statusCode, 200);
  assert.equal(replay.body.granted, 0, 'повтор не выдаёт бои');
  assert.equal(dungeonEnergy.get(user), dungeonEnergy.max + BUY_BATTLES_COUNT, 'энергия не удвоена');
  assert.equal(user.resources.crystals, 1000 - BUY_BATTLES_COST, 'кристаллы не списаны дважды');
});

test('/api/battle/buy-energy: новый requestId — честная повторная покупка', async () => {
  const h = makeHarness();
  const user = h.users[USER_ID];
  user.resources.crystals = 1000;

  await h.call('POST /api/battle/buy-energy', { mode: 'pvp' }, { requestId: 'R-buy-2' });
  const second = await h.call('POST /api/battle/buy-energy', { mode: 'pvp' }, { requestId: 'R-buy-3' });

  assert.equal(second.statusCode, 200);
  assert.equal(second.body.granted, BUY_BATTLES_COUNT);
  assert.equal(pvpEnergy.get(user), pvpEnergy.max + 2 * BUY_BATTLES_COUNT);
  assert.equal(user.resources.crystals, 1000 - 2 * BUY_BATTLES_COST);
});

test('/api/battle/buy-energy: нехватка кристаллов — 400, энергия не выдана', async () => {
  const h = makeHarness();
  const user = h.users[USER_ID];
  user.resources.crystals = 50;

  const res = await h.call('POST /api/battle/buy-energy', { mode: 'tower' }, { requestId: 'R-buy-4' });
  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'NOT_ENOUGH_CRYSTALS');
  assert.equal(towerEnergy.get(user), towerEnergy.max);
});

// --- 1.7.0: рефарм пройденных этажей подземелья + лестница наград ---

const { dungeonGoldForFloor } = require('../routes/battle');

test('лестница золота подземелья: 10К до F200, 15К F200–299, 20К F300–399, 25К с F400', () => {
  assert.equal(dungeonGoldForFloor(1), 10000);
  assert.equal(dungeonGoldForFloor(150), 10000);
  assert.equal(dungeonGoldForFloor(199), 10000);
  assert.equal(dungeonGoldForFloor(200), 15000);
  assert.equal(dungeonGoldForFloor(250), 15000);
  assert.equal(dungeonGoldForFloor(299), 15000);
  assert.equal(dungeonGoldForFloor(300), 20000);
  assert.equal(dungeonGoldForFloor(399), 20000);
  assert.equal(dungeonGoldForFloor(400), 25000);
  assert.equal(dungeonGoldForFloor(450), 25000);
});

test('/api/battle/pve: рефарм пройденного этажа разрешён — 200, тир не растёт, награда по этажу', async () => {
  const h = makeHarness();
  const user = h.users[USER_ID];
  user.pveTier = 5;
  const session = await createPveBattleSession(user, { type: 'pve', floor: 3, isBoss: false, difficulty: 'normal' });

  const res = await h.call('POST /api/battle/pve', { battleId: session.battleId, floor: 3 });

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.result.winner, 'A');
  assert.equal(res.body.isNewFloor, false, 'пройденный этаж — не новый');
  assert.equal(user.pveTier, 5, 'тир не вырос на рефарме');
  // 1.9.38: подземелье платит тремя ресурсами стройки, золота нет.
  // 1.9.70 (решение владельца): за ПОВТОРНОЕ прохождение мягкие ресурсы вдвое
  // меньше, а алмазов нет вовсе — фарм пройденного перестаёт быть равноценным
  // продвижению вперёд. Первое прохождение не изменилось.
  // 2.0.22: ресурсные награды за бои подняты на 50% (RESOURCE_REWARD_BOOST).
  const each = Math.round(Math.round(10000 * 0.7 * 1.5) * 0.5);
  assert.equal(res.body.reward.gold, undefined, 'золота в подземелье нет');
  assert.equal(res.body.reward.wood, each, 'дерево по лестнице этажа F3, вдвое за повтор');
  assert.equal(res.body.reward.stone, each, 'камень наравне с деревом');
  assert.equal(res.body.reward.iron, each, 'железо наравне с деревом');
  assert.equal(res.body.reward.crystals, 0, 'повторный этаж — алмазов нет');
  assert.equal(dungeonEnergy.get(user), dungeonEnergy.max - 1, 'списана одна попытка');
});

test('/api/battle/pve: этаж выше тира+1 по-прежнему закрыт — 400 PVE_FLOOR_INVALID', async () => {
  const h = makeHarness();
  const user = h.users[USER_ID];
  user.pveTier = 5;
  // Сессию на закрытый этаж превью бы не выдало, но роут обязан проверять сам.
  const session = await createPveBattleSession(user, { type: 'pve', floor: 7, isBoss: false, difficulty: 'normal' });

  const res = await h.call('POST /api/battle/pve', { battleId: session.battleId, floor: 7 });

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'PVE_FLOOR_INVALID');
  assert.equal(dungeonEnergy.get(user), dungeonEnergy.max, 'энергия не списана при 400');
});

// 1.9.38 (решение владельца): подземелье платит ТРЕМЯ РЕСУРСАМИ СТРОЙКИ и не
// даёт золота — золото зарабатывается в башне. Каждый ресурс = 70% лестницы,
// босс-этаж ×1.25.
test('/api/battle/pve: этажи платят деревом, камнем и железом, золота нет', async () => {
  const run = async (pveTier, floor, ladder, isBossFloor, crystals) => {
    const h = makeHarness();
    const user = h.users[USER_ID];
    user.pveTier = pveTier;
    const isBoss = floor % 10 === 0;
    const session = await createPveBattleSession(user, { type: 'pve', floor, isBoss, difficulty: 'normal' });
    const res = await h.call('POST /api/battle/pve', { battleId: session.battleId, floor });
    assert.equal(res.statusCode, 200, `F${floor}: бой прошёл`);
    assert.equal(res.body.isNewFloor, true, `F${floor}: новый этаж`);
    const each = Math.round(Math.round(ladder * 0.7 * 1.5) * (isBossFloor ? 1.25 : 1));
    assert.equal(res.body.reward.gold, undefined, `F${floor}: золота в подземелье нет`);
    assert.equal(res.body.reward.wood, each, `F${floor}: дерево`);
    assert.equal(res.body.reward.stone, each, `F${floor}: камень`);
    assert.equal(res.body.reward.iron, each, `F${floor}: железо`);
    assert.equal(res.body.reward.crystals, crystals, `F${floor}: кристаллы`);
  };

  await run(149, 150, 10000, true, 15); // босс F150
  await run(250, 251, 15000, false, 5);
  await run(299, 300, 20000, true, 15); // босс F300
  await run(449, 450, 25000, true, 15); // босс F450
});

test('/api/battle/pve: рефарм с затуханием за гринд — мягкие ресурсы урезаны, кристаллы нет', async () => {
  const h = makeHarness();
  const user = h.users[USER_ID];
  user.pveTier = 5;
  // 25 боёв за день уже сделано → коэффициент 0.35 (см. farm-limits.js).
  user.farmCounters = { day: new Date().toISOString().slice(0, 10), pve: 25 };
  const session = await createPveBattleSession(user, { type: 'pve', floor: 3, isBoss: false, difficulty: 'normal' });

  const res = await h.call('POST /api/battle/pve', { battleId: session.battleId, floor: 3 });

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.reward.gold, undefined, '1.9.38: золота в подземелье нет');
  assert.equal(res.body.reward.wood, Math.floor(Math.round(Math.round(10000 * 0.7 * 1.5) * 0.5) * 0.35), 'дерево: половина за повтор, затем затухание 0.35');
  assert.equal(res.body.reward.stone, Math.floor(Math.round(Math.round(10000 * 0.7 * 1.5) * 0.5) * 0.35), 'камень с затуханием 0.35');
  // 1.9.70: за повтор алмазов нет вовсе (было 2), поэтому и затухать нечему.
  assert.equal(res.body.reward.crystals, 0, 'за повторный этаж алмазов нет');
});
