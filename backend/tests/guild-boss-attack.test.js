// Релиз 1.4.7: атака гильд-босса — выбор отряда (squadIndex), battleMeta для
// BattleScene и спрайт/флаг босса в teamBResult. Харнес: реальный express +
// registerGuildRoutes на in-memory данных, simulateBattle — настоящий движок.
// Релиз 1.4.9: rewardAll через findUser (serverless), награда через ledger
// (ac.applyResourceChange) и replay-защита роута (withIdempotentResult).
// Релиз 1.4.9 (босс-полировка): HP босса масштабируется от суммарной мощи
// лучших отрядов членов альянса (powerPending при спавне), поражение отправляет
// отряд на восстановление (429 SQUAD_RECOVERING, попытка расходуется).
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { registerGuildRoutes } = require('../routes/guild');
const { simulateBattle } = require('../combat-engine');
const { createRequestReplay } = require('../request-replay');
const { applyResourceChange } = require('../anti-cheat/resource-ledger');
const alliance = require('../alliance');

const RAID_BOSS_CYCLE_MS = 7 * 24 * 60 * 60 * 1000;
const RAID_BOSS_ACTIVE_MS = 4 * 24 * 60 * 60 * 1000;
const RAID_BOSS_EPOCH = Date.UTC(2026, 6, 12);

// Детерминизм: босс активен только 4 дня из 7-дневного цикла, поэтому «сейчас»
// фиксируем внутри активного окна цикла 0 — иначе в 3 «мёртвых» дня недели роут
// честно отвечает 409 GUILD_BOSS_INACTIVE и тесты падают от календарной даты.
// Мокается только время; бой по-прежнему идёт через реальный роут и simulateBattle.
const FIXED_NOW = RAID_BOSS_EPOCH + 24 * 60 * 60 * 1000; // окно [EPOCH, EPOCH+4d)
const RealDate = Date;
class FixedDate extends RealDate {
  constructor(...args) { super(...(args.length ? args : [FIXED_NOW])); }
  static now() { return FIXED_NOW; }
}
global.Date = FixedDate;

function mkBoss(level = 3) {
  const cycle = Math.max(0, Math.floor((Date.now() - RAID_BOSS_EPOCH) / RAID_BOSS_CYCLE_MS));
  const startsAt = RAID_BOSS_EPOCH + cycle * RAID_BOSS_CYCLE_MS;
  return {
    level,
    name: 'Вархан, Кровавый Колосс',
    icon: '/images/alliance/boss/varkhan-battle.webp',
    cycle,
    startsAt,
    endsAt: startsAt + RAID_BOSS_ACTIVE_MS,
    maxHp: 10000000,
    hp: 10000000,
    damageLog: {},
    defeatedCount: 0,
  };
}

function mkUser() {
  return {
    id: 'u1',
    firstName: 'Tester',
    allianceGlory: 0,
    resources: { gold: 0, crystals: 0 },
    buildings: { kazarma: { level: 1 } },
    heroes: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((uid) => ({ uid, name: uid })),
    battleTeam: ['h1', 'h2', 'h3'],
    squads: [['h1', 'h2', 'h3'], ['h4', 'h5'], ['h6']],
    territory: {},
    guildId: 'g1',
    guildBossStats: { lastAt: 0, dailyCount: 0, dailyDate: '' },
  };
}

function mkGuild(user) {
  const guild = {
    id: 'g1',
    name: 'Test Guild',
    icon: '🛡️',
    ownerId: user.id,
    members: [user.id],
    createdAt: Date.now(),
    level: 1,
    gloryXp: 0,
    buildings: { council_hall: 1, barracks: 1, treasury: 1, academy: 1 },
    tech: {},
    memberRoles: { [user.id]: 'magister' },
    memberStats: { [user.id]: { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() } },
    applications: [],
    treasury: { gold: 0, wood: 0, stone: 0, iron: 0 },
    helpRequests: [],
    chests: [],
    activeWar: null,
    warHistory: [],
    boss: mkBoss(),
  };
  return alliance.ensureAllianceGuild(guild);
}

// Поднимает приложение с реальным роутом; возвращает helper для POST-атаки.
function mkApp(user, guild, spy = {}, opts = {}) {
  const users = { [user.id]: user };
  const guilds = { [guild.id]: guild };
  // «KV» участников рейда, чьи запросы не попадали на этот инстанс (serverless):
  // in-memory users их не видит, findUser обязан подтянуть профиль отсюда.
  const kv = opts.kv || {};
  const saves = [];
  const publicState = (u) => ({ id: u.id });
  const withConflictRetry = async (id, fn) => fn(users[id]);
  const withIdempotentResult = createRequestReplay({ withConflictRetry, publicState });
  const app = express();
  app.use(express.json());
  // requestId как в проде: auth-middleware кладёт его в req.securityContext.
  app.use((req, _res, next) => {
    req.securityContext = { requestId: req.headers['x-request-id'] || null };
    next();
  });
  registerGuildRoutes(app, {
    users,
    guilds,
    ac: {
      runAntiAbuseChecks: () => {},
      applyResourceChange: (u, deltas, ctx) => applyResourceChange(u, deltas, ctx || {}),
    },
    heroPower: () => 100,
    publicState,
    saveDataToDisk: (...ids) => { saves.push(ids); },
    respondPersistError: (res, e) => res.status(500).json({ error: String(e && e.message || e) }),
    withConflictRetry,
    withIdempotentResult,
    findUser: async (uid) => {
      if (users[uid]) return users[uid];
      if (kv[uid]) { users[uid] = kv[uid]; return users[uid]; }
      return null;
    },
    // Мощь отряда члена альянса — в проде squadPowerFor из server.js.
    squadPowerFor: (u) => opts.squadPowers?.[u.id] || 0,
    applyPassiveIncome: () => {},
    requireServerBattleTeam: (u) => {
      const uids = u.battleTeam || [];
      if (!uids.length) return { ok: false, status: 400, error: 'no team', code: 'TEAM_EMPTY' };
      return { ok: true, heroUids: [...uids] };
    },
    buildPlayerBattleTeam: (u, { heroUids } = {}) => {
      spy.heroUids = heroUids;
      const team = (heroUids || [])
        .map((uid) => u.heroes.find((h) => h.uid === uid))
        .filter(Boolean)
        .map((h) => ({
          name: h.name,
          stats: { str: opts.bigDamage ? 100000 : 60, int: 20, sta: 45, agi: 25, acc: 25 },
          maxHp: 800,
          role: 'warrior',
          level: 10,
          skills: [],
        }));
      if (!team.length) return { ok: false, status: 400, error: 'no heroes selected' };
      return { ok: true, team, heroUids };
    },
    simulateBattle,
    applyBattleDmg: () => {},
    grantBossChestDrop: () => null,
  });
  app.locals.saves = saves;
  return app;
}

async function attack(app, body, headers = {}) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/guild/boss/attack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify({ userId: 'u1', ...body }),
    });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

test('дефолт: бой идёт боевым отрядом, ответ содержит result + battleMeta', async () => {
  const user = mkUser();
  const spy = {};
  const app = mkApp(user, mkGuild(user), spy);
  const { status, body } = await attack(app, {});
  assert.equal(status, 200);
  assert.deepEqual(spy.heroUids, ['h1', 'h2', 'h3'], 'без squadIndex берётся боевой отряд');
  assert.ok(body.result?.log?.length > 0, 'simulateBattle вернул лог боя');
  assert.equal(body.battleMeta?.mode, 'guild_boss');
  assert.equal(body.battleMeta?.backgroundTheme, 'siege-throne');
  assert.equal(body.battleMeta?.enemies?.length, 1);
  const enemy = body.battleMeta.enemies[0];
  assert.equal(enemy.name, 'Вархан, Кровавый Колосс');
  assert.equal(enemy.image, '/images/alliance/boss/varkhan-battle-stance.webp', 'в бой уходит боевая стойка, не иконка карточки');
  assert.equal(enemy.icon, '/images/alliance/boss/varkhan-battle.webp', 'icon остаётся для карточки/панели');
  assert.equal(enemy.isBoss, true);
  assert.equal(enemy.level, 99);
});

test('teamBResult несёт боевую стойку и isBoss босса (спрайт в BattleScene)', async () => {
  const user = mkUser();
  const app = mkApp(user, mkGuild(user));
  const { status, body } = await attack(app, {});
  assert.equal(status, 200);
  const boss = body.result.teamBResult[0];
  assert.equal(boss.isBoss, true);
  assert.equal(boss.image, '/images/alliance/boss/varkhan-battle-stance.webp');
});

test('squadIndex=2: бой идёт третьим отрядом', async () => {
  const user = mkUser();
  const spy = {};
  const app = mkApp(user, mkGuild(user), spy);
  const { status, body } = await attack(app, { squadIndex: 2 });
  assert.equal(status, 200);
  assert.deepEqual(spy.heroUids, ['h6'], 'uids взяты из отряда 3');
  assert.ok(body.result);
});

test('некорректный squadIndex → 400 SQUAD_INDEX_INVALID', async () => {
  const user = mkUser();
  const app = mkApp(user, mkGuild(user));
  for (const bad of [3, -1, 1.5, 'x']) {
    const { status, body } = await attack(app, { squadIndex: bad });
    assert.equal(status, 400, `squadIndex=${bad}`);
    assert.equal(body.code, 'SQUAD_INDEX_INVALID');
  }
});

test('отряд на шахте → 400 SQUAD_MINING', async () => {
  const user = mkUser();
  user.territory = { gold_0: { claimed: true, resType: 'gold', squadIndex: 1 } };
  const app = mkApp(user, mkGuild(user));
  const { status, body } = await attack(app, { squadIndex: 1 });
  assert.equal(status, 400);
  assert.equal(body.code, 'SQUAD_MINING');
  assert.match(body.error, /Отряд 2 добывает ресурсы/);
});

test('пустой отряд → 400 SQUAD_EMPTY', async () => {
  const user = mkUser();
  user.squads[2] = [];
  const app = mkApp(user, mkGuild(user));
  const { status, body } = await attack(app, { squadIndex: 2 });
  assert.equal(status, 400);
  assert.equal(body.code, 'SQUAD_EMPTY');
});

test('попытки: доступно 5 ударов в день, 6-й → 429 GUILD_BOSS_DAILY_LIMIT', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  const app = mkApp(user, guild);
  const expected = [4, 3, 2, 1, 0];
  for (let i = 0; i < 5; i++) {
    user.guildBossStats.lastAt = 0; // обходим 60-сек кулдаун — проверяем дневной лимит
    user.guildBossStats.recoverUntil = 0; // обходим восстановление после поражения
    const { status, body } = await attack(app, {});
    assert.equal(status, 200, `атака ${i + 1} должна пройти`);
    assert.equal(body.attacksRemaining, expected[i], `после атаки ${i + 1}`);
    assert.equal(body.guild.boss.attacksRemaining, expected[i], 'остаток дублируется в guild.boss');
  }
  user.guildBossStats.lastAt = 0;
  user.guildBossStats.recoverUntil = 0;
  const { status, body } = await attack(app, {});
  assert.equal(status, 429);
  assert.equal(body.code, 'GUILD_BOSS_DAILY_LIMIT');
});

test('остаток попыток отдаётся в /api/guild/mine (переживает перезагрузку фронта)', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  const app = mkApp(user, guild);
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  try {
    const port = server.address().port;
    // До атак — полный баланс 5.
    let res = await fetch(`http://127.0.0.1:${port}/api/guild/mine/u1`);
    let data = await res.json();
    assert.equal(data.guild.boss.attacksRemaining, 5);
    // Тратим 2 попытки — mine должен показать 3.
    await attack(app, {});
    user.guildBossStats.lastAt = 0;
    user.guildBossStats.recoverUntil = 0;
    await attack(app, {});
    res = await fetch(`http://127.0.0.1:${port}/api/guild/mine/u1`);
    data = await res.json();
    assert.equal(data.guild.boss.attacksRemaining, 3);
  } finally {
    server.close();
  }
});

test('кап урона: одна атака снимает не больше 20% maxHp — рейд не кончается первым ударом', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  // HP как у реального босса 1 уровня (80k) — без капа сильный отряд убивал его одной атакой.
  guild.boss.maxHp = 80000;
  guild.boss.hp = 80000;
  const bossMaxHp = guild.boss.maxHp;
  const app = mkApp(user, guild, {}, { bigDamage: true });
  const { status, body } = await attack(app, {});
  assert.equal(status, 200);
  const expectedDmg = Math.ceil(bossMaxHp * 0.2);
  assert.equal(body.damageDealt, expectedDmg, 'урон обрезан капом');
  assert.equal(body.defeated, false, 'босс пережил первый удар');
  assert.equal(guild.boss.hp, bossMaxHp - expectedDmg);
  assert.equal(body.guild.boss.active, true, 'рейд остаётся активным — попытки можно тратить дальше');
});

test('убийство босса: rewardAll достаётся участнику damageLog вне памяти (findUser) и сохраняется', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  // Второй участник рейда: его запросы шли на другой инстанс serverless —
  // в in-memory users его нет, только в «KV». Раньше он терял rewardAll навсегда.
  const other = { ...mkUser(), id: 'u2' };
  guild.members.push('u2');
  guild.boss.hp = 10; // добиваем одним ударом (урон капнут по maxHp, сам hp маленький)
  guild.boss.damageLog = { u2: 5000 };
  const app = mkApp(user, guild, {}, { kv: { u2: other }, bigDamage: true });
  const goldBefore = other.resources.gold;
  const crystalsBefore = other.resources.crystals;
  const rubiesBefore = other.bloodRubies || 0;
  const { status, body } = await attack(app, {});
  assert.equal(status, 200);
  assert.equal(body.defeated, true, 'босс добит');
  assert.ok(body.rewardAll, ' rewardAll посчитан');
  assert.equal(other.resources.gold - goldBefore, body.rewardAll.gold, 'rewardAll.gold начислен участнику вне памяти');
  assert.ok(other.resources.crystals - crystalsBefore > 0, 'rewardAll.crystals начислены');
  assert.ok((other.bloodRubies || 0) - rubiesBefore > 0, 'bloodRubies начислены');
  const lastSave = app.locals.saves.at(-1) || [];
  assert.ok(lastSave.includes('u1'), 'атакующий сохранён');
  assert.ok(lastSave.includes('u2'), 'участник damageLog сохранён вместе с наградой');
});

test('replay: повтор с тем же requestId возвращает кэш без двойного урона и награды', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  const app = mkApp(user, guild);
  const first = await attack(app, {}, { 'x-request-id': 'req-boss-1' });
  assert.equal(first.status, 200);
  assert.ok(user.processedRequests?.['req-boss-1'], 'ответ закэширован в processedRequests');
  const hpAfterFirst = guild.boss.hp;
  const goldAfterFirst = user.resources.gold;
  const countAfterFirst = user.guildBossStats.dailyCount;
  const second = await attack(app, {}, { 'x-request-id': 'req-boss-1' });
  assert.equal(second.status, 200);
  assert.equal(second.body.bossAttackId, first.body.bossAttackId, 'вернулся кэшированный ответ');
  assert.equal(guild.boss.hp, hpAfterFirst, 'двойного урона по боссу нет');
  assert.equal(user.resources.gold, goldAfterFirst, 'двойной награды нет');
  assert.equal(user.guildBossStats.dailyCount, countAfterFirst, 'попытка не списана повторно');
});

test('HP босса масштабируется от суммарной силы альянса (powerPending при спавне)', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  // Второй член — только в «KV» (его запросы шли на другой инстанс serverless),
  // третий недоступен вовсе — findUser вернёт null, он пропускается.
  const other = { ...mkUser(), id: 'u2' };
  guild.members.push('u2', 'u3');
  // Свежий босс 1 уровня: спавнится с базовым HP и флагом powerPending —
  // пересчёт от силы альянса лениво выполнит первая атака.
  guild.boss = { ...mkBoss(1), maxHp: 80000, hp: 80000, scaledPower: 0, powerPending: true };
  const app = mkApp(user, guild, {}, { kv: { u2: other }, squadPowers: { u1: 1200, u2: 1200 } });
  const { status, body } = await attack(app, {});
  assert.equal(status, 200);
  assert.equal(guild.boss.scaledPower, 2400, 'недоступный член u3 не учтён');
  assert.equal(guild.boss.maxHp, Math.round(80000 * (1 + 2400 / 1500)), 'maxHp = base * (1 + totalPower / POWER_REF)');
  // hp перед боем был поднят до нового maxHp; после боя снят только урон этой атаки.
  assert.equal(guild.boss.hp, guild.boss.maxHp - body.damageDealt, 'hp пересчитан вместе с maxHp');
  assert.equal(guild.boss.powerPending, false, 'пересчёт одноразовый');
});

test('сила альянса влияет на HP: слабый соло-игрок vs сильный альянс', async () => {
  const mkFreshBossGuild = (user) => {
    const guild = mkGuild(user);
    guild.boss = { ...mkBoss(1), maxHp: 80000, hp: 80000, scaledPower: 0, powerPending: true };
    return guild;
  };
  const solo = mkUser();
  const soloGuild = mkFreshBossGuild(solo);
  const soloApp = mkApp(solo, soloGuild, {}, { squadPowers: { u1: 600 } });
  await attack(soloApp, {});
  const strong = mkUser();
  const strongGuild = mkFreshBossGuild(strong);
  const strongApp = mkApp(strong, strongGuild, {}, { squadPowers: { u1: 9000 } });
  await attack(strongApp, {});
  assert.equal(soloGuild.boss.maxHp, Math.round(80000 * (1 + 600 / 1500)), 'слабый соло-игрок — почти базовое HP');
  assert.equal(strongGuild.boss.maxHp, Math.round(80000 * (1 + 9000 / 1500)), 'сильный альянс — кратно больше');
  assert.ok(strongGuild.boss.maxHp > soloGuild.boss.maxHp * 3, 'HP растёт вместе с силой альянса');
});

test('поражение: recoverUntil выставлен, попытка списана, повтор → 429 SQUAD_RECOVERING', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  const app = mkApp(user, guild);
  // Слабый отряд против босса с 10M HP — бой проигран.
  const first = await attack(app, {});
  assert.equal(first.status, 200);
  assert.notEqual(first.body.result.winner, 'A', 'отряд проиграл бой');
  assert.equal(user.guildBossStats.recoverUntil, FIXED_NOW + 10 * 60 * 1000, 'восстановление 10 минут');
  assert.equal(first.body.recoverUntil, user.guildBossStats.recoverUntil, 'recoverUntil отдан в ответе');
  assert.equal(first.body.guild.boss.recoverUntil, user.guildBossStats.recoverUntil, 'recoverUntil дублируется в guild.boss');
  assert.equal(user.guildBossStats.dailyCount, 1, 'попытка при поражении расходуется');
  assert.equal(first.body.attacksRemaining, 4);
  user.guildBossStats.lastAt = 0; // обходим 60-сек кулдаун — проверяем именно восстановление
  const second = await attack(app, {});
  assert.equal(second.status, 429);
  assert.equal(second.body.code, 'SQUAD_RECOVERING');
  assert.ok(second.body.waitSec > 0 && second.body.waitSec <= 600, 'waitSec в пределах 10 минут');
  assert.equal(user.guildBossStats.dailyCount, 1, 'попытка под восстановлением не тратится');
});

test('после истечения recoverUntil атака снова доступна', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  const app = mkApp(user, guild);
  const first = await attack(app, {});
  assert.equal(first.status, 200);
  assert.ok(user.guildBossStats.recoverUntil > FIXED_NOW, 'отряд на восстановлении');
  user.guildBossStats.lastAt = 0;
  user.guildBossStats.recoverUntil = FIXED_NOW - 1; // таймер истёк
  const second = await attack(app, {});
  assert.equal(second.status, 200, 'атака снова доступна');
});

test('победа не отправляет отряд на восстановление', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  guild.boss.maxHp = 80000;
  guild.boss.hp = 80000;
  const app = mkApp(user, guild, {}, { bigDamage: true });
  const { status, body } = await attack(app, {});
  assert.equal(status, 200);
  assert.equal(body.result.winner, 'A', 'сильный отряд выиграл');
  assert.equal(body.recoverUntil, 0);
  assert.equal(user.guildBossStats.recoverUntil, 0);
});

test('/api/guild/mine отдаёт recoverUntil для таймера на фронте', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  user.guildBossStats.recoverUntil = FIXED_NOW + 5 * 60 * 1000;
  const app = mkApp(user, guild);
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/guild/mine/u1`);
    const data = await res.json();
    assert.equal(data.guild.boss.recoverUntil, FIXED_NOW + 5 * 60 * 1000);
  } finally {
    server.close();
  }
});
