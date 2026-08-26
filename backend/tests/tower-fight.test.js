// Исполняемый прогон башни (в дополнение к regex-пинам tower-gate.test.js —
// здесь гоняется сам эндпоинт /api/tower/fight через харнесс, как
// building-upgrade-persistence.test.js): победа на этаже начисляет награды
// (золото/дерево/кристаллы/пыль) и открывает следующий этаж, повтор пройденного
// этажа — 400, поражение — без наград и без прогресса, гейт уровня Лорда — 403.
const test = require('node:test');
const assert = require('node:assert/strict');
const { registerBattleRoutes } = require('../routes/battle');
const { simulateBattle } = require('../combat-engine');
const { ECON_SCALE } = require('../economy');

const USER_ID = 'u1';
// Награда ×3 за активный бой — константа routes/battle.js (ACTIVE_REWARD_MULTIPLIER).
const ACTIVE = 3;

// Боец в форме combat-engine (как battlerFromConfig в combat-roles.test.js).
function battler(name, stats, maxHp) {
  return { name, templateId: name, role: 'mage', level: 10, stats, maxHp, skills: [] };
}

const STRONG = () => battler('hero_1', { str: 500, int: 500, sta: 500, agi: 500, acc: 500 }, 50000);
const WEAK_MOB = () => battler('mob_1', { str: 1, int: 1, sta: 1, agi: 1, acc: 1 }, 50);
const STRONG_MOB = () => battler('mob_boss', { str: 99999, int: 99999, sta: 99999, agi: 99999, acc: 99999 }, 1e7);

function freshUser(over = {}) {
  return {
    id: USER_ID,
    lordLevel: 5,
    towerFloor: 0,
    wins: 0,
    losses: 0,
    heroDust: 0,
    resources: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0 },
    ...over,
  };
}

const questCalls = [];
function makeHarness({ enemyFactory = WEAK_MOB, tokenEvents = [] } = {}) {
  questCalls.length = 0;
  const users = { [USER_ID]: freshUser() };
  const routes = {};
  const app = {
    get: (p, h) => { routes[`GET ${p}`] = h; },
    post: (p, h) => { routes[`POST ${p}`] = h; },
  };

  registerBattleRoutes(app, {
    users,
    // 2.0.27: башня теперь засчитывает бой в дневное задание — раньше счётчик
    // звали только pve и pvp, и 12 боёв превращались в 9. Заглушка обязана
    // быть здесь: без неё роут падает на вызове, и она же ведёт учёт для теста.
    questProgress: (u, key) => questCalls.push(key),
    ac: {
      assertActionAllowed: () => ({ ok: true }),
      // Сессия превью боя: floor не фиксируем (null), сид нужен симулятору.
      // type обязателен: роут башни отклоняет сессии других типов (BATTLE_TYPE_MISMATCH).
      consumePveBattleSession: async () => ({ ok: true, session: { seed: 'tower-test', floor: null, type: 'tower' } }),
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
    applyPassiveIncome: () => {},
    pveDifficulty: () => 'normal',
    buildPveEnemies: () => [enemyFactory()],
    enemyPreviewFromTeam: () => [],
    battleBackgroundTheme: () => 'test',
    requireServerBattleTeam: () => ({ ok: true }),
    buildPlayerBattleTeam: () => ({ ok: true, team: [STRONG()], heroUids: ['h1'] }),
    simulateBattle,
    applyBattleDmg: () => {},
    addLordXpServer: () => {},
    LORD_XP_PER_BATTLE: 25,
    recordTokenEvent: (...args) => { tokenEvents.push(args); },
    scaleRewardsByAccountTalents: (reward) => reward,
    ensureAccountExpertise: (u) => { u.expertise ||= {}; },
    rollBloodRubyDrop: () => 0,
    addBloodRubies: () => {},
    capRewardCrystals: (u, v) => v,
    ensureUserMaterials: () => {},
    grantBossChestDrop: () => null,
    appendBattleLog: () => {},
    buildCombatReport: () => ({}),
    buildBattleTeamSnapshot: () => ({}),
  });

  const fight = (floor) => {
    const req = { body: { userId: USER_ID, floor, battleId: `battle-${floor}` }, securityContext: {} };
    const res = {
      statusCode: 200,
      body: null,
      status(code) { res.statusCode = code; return res; },
      json(b) { res.body = b; return res; },
    };
    return routes['POST /api/tower/fight'](req, res).then(() => res);
  };

  return { users, fight, tokenEvents, routes };
}

test('победа на этаже 1: награды начислены, этаж открыт, wins +1', async () => {
  const h = makeHarness();
  const res = await h.fight(1);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.result.winner, 'A');
  assert.equal(res.body.isNewFloor, true);

  const user = h.users[USER_ID];
  assert.equal(user.towerFloor, 1, 'этаж засчитан');
  assert.equal(user.wins, 1);
  assert.equal(user.losses, 0);
  assert.equal(user.heroDust, 3, 'пыль за победу');

  // Точные числа по формуле роута: avg=10 (один боец 10 уровня), этаж 1, не босс.
  // 1.9.38: башня даёт ТОЛЬКО золото (валюта героев), дерево и железо уехали
  // в подземелье. Золото поднято ×1.4, чтобы ценность этажа не упала.
  // 2.0.22: ресурсные награды за бои подняты на 50% (RESOURCE_REWARD_BOOST) —
  // в паре с уменьшением пассивного дохода зданий вдвое.
  assert.equal(user.resources.gold, Math.round((70 + 1 * 15 + 40) * 1.4 * ECON_SCALE * ACTIVE * 1.5));
  assert.equal(user.resources.wood, 0, 'дерева в башне больше нет');
  assert.equal(user.resources.iron, 0, 'железа в башне больше нет');
  assert.equal(user.resources.crystals, 5, 'новый небоссовый этаж — 5 кристаллов');
});

test('победа на этаже 2 открывается после этажа 1', async () => {
  const h = makeHarness();
  await h.fight(1);
  const res = await h.fight(2);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.isNewFloor, true);
  const user = h.users[USER_ID];
  assert.equal(user.towerFloor, 2);
  assert.equal(user.wins, 2);
});

test('повтор пройденного этажа — 400 TOWER_FLOOR_COMPLETED', async () => {
  const h = makeHarness();
  await h.fight(1);
  const res = await h.fight(1);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.code, 'TOWER_FLOOR_COMPLETED');
  assert.equal(h.users[USER_ID].towerFloor, 1);
});

test('поражение: без наград и прогресса, losses +1', async () => {
  const h = makeHarness({ enemyFactory: STRONG_MOB });
  const res = await h.fight(1);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.result.winner, 'B');
  assert.equal(res.body.isNewFloor, false);
  const user = h.users[USER_ID];
  assert.equal(user.towerFloor, 0, 'этаж не засчитан');
  assert.equal(user.losses, 1);
  assert.equal(user.heroDust, 0);
  assert.equal(user.resources.gold, 0, 'поражение не даёт наград');
  assert.equal(user.resources.crystals, 0);
});

test('босс-этаж 10: железо и 15 кристаллов, milestone-событие записано', async () => {
  const tokenEvents = [];
  const h = makeHarness({ tokenEvents });
  h.users[USER_ID].towerFloor = 9;
  const res = await h.fight(10);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.isBoss, true);
  const user = h.users[USER_ID];
  assert.equal(user.towerFloor, 10);
  assert.equal(user.resources.iron, 0, '1.9.38: железа в башне нет даже на босс-этаже');
  assert.equal(user.resources.crystals, 15, 'босс-этаж — 15 кристаллов');
  assert.deepEqual(tokenEvents.map(([, event, key]) => [event, key]), [
    ['tower_milestone', 'tower_10'],
  ]);
});

test('гейт уровня Лорда: Лорд 1 уровня получает 403 TOWER_LOCKED_LORD_LEVEL', async () => {
  const h = makeHarness();
  h.users[USER_ID].lordLevel = 1;
  const res = await h.fight(1);

  assert.equal(res.statusCode, 403);
  assert.equal(res.body.code, 'TOWER_LOCKED_LORD_LEVEL');
  assert.equal(res.body.minLordLevel, 2);
  assert.equal(h.users[USER_ID].towerFloor, 0);
});

test('tower/status: закрытая башня сообщает unlocked=false и minLordLevel', async () => {
  const h = makeHarness();
  h.users[USER_ID].lordLevel = 1;
  const res = {
    statusCode: 200,
    body: null,
    status(code) { res.statusCode = code; return res; },
    json(b) { res.body = b; return res; },
  };
  await h.routes['GET /api/tower/status/:userId']({ params: { userId: USER_ID } }, res);
  assert.equal(res.body.unlocked, false);
  assert.equal(res.body.minLordLevel, 2);
});


/**
 * Бой в башне обязан считаться дневным заданием (2.0.27).
 *
 * Счётчик questProgress(user,'battles') вызывался только в /api/battle/pve и
 * /api/battle/pvp, а башню пропускал. Жалоба владельца: «провёл 12 боёв, а
 * засчиталось 9» — ровно бои из башни и терялись.
 */
test('бой в башне засчитывается в задание «Проведи N боёв»', async () => {
  const h = makeHarness();
  await h.fight(1);
  assert.ok(
    questCalls.includes('battles'),
    'башня не позвала счётчик боёв — задание снова будет отставать',
  );
});

/**
 * Деревянные и железные сундуки обязаны выпадать (2.0.27).
 *
 * В 2.0.22 дроп сузили до каждого 10-го этажа. Но тип сундука зависит от
 * этажа: боссовый → золотой, каждый пятый → железный, остальные → деревянный.
 * Отсечка «только каждый десятый» совпала ровно с боссовыми этажами, и два
 * типа сундуков перестали выпадать ВООБЩЕ. Жалоба владельца: «деревянный и
 * железный не падают, хотя написано что должны».
 *
 * Тест держит связку правила и типов: если снова введут отсечку по этажам,
 * не проверив chestTypeForFloor, он упадёт.
 */
test('сундук может выпасть на любом этаже, а не только на рубеже', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');

  const chance = src.slice(src.indexOf('function chestDropChance'), src.indexOf('function chestDropChance') + 260);
  assert.ok(!/isChestMilestoneFloor|% *10 *=== *0/.test(chance),
    'отсечка по рубежным этажам вернулась — деревянные и железные снова не выпадут');

  // Типы по этажам: 5-й железный, 3-й деревянный — оба должны быть достижимы.
  const types = src.slice(src.indexOf('function chestTypeForFloor'), src.indexOf('function chestTypeForFloor') + 200);
  assert.match(types, /floor % 5 === 0/, 'железный сундук привязан к каждому 5-му этажу');
  assert.match(types, /return 'wood'/, 'деревянный — сундук по умолчанию');
});
