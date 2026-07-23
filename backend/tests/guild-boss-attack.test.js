// Релиз 1.4.7: атака гильд-босса — выбор отряда (squadIndex), battleMeta для
// BattleScene и спрайт/флаг босса в teamBResult. Харнес: реальный express +
// registerGuildRoutes на in-memory данных, simulateBattle — настоящий движок.
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { registerGuildRoutes } = require('../routes/guild');
const { simulateBattle } = require('../combat-engine');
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
  const app = express();
  app.use(express.json());
  registerGuildRoutes(app, {
    users,
    guilds,
    ac: { runAntiAbuseChecks: () => {} },
    heroPower: () => 100,
    publicState: (u) => ({ id: u.id }),
    saveDataToDisk: () => {},
    respondPersistError: (res, e) => res.status(500).json({ error: String(e && e.message || e) }),
    withConflictRetry: async (_id, fn) => fn(users[_id]),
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
  return app;
}

async function attack(app, body) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/guild/boss/attack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
    const { status, body } = await attack(app, {});
    assert.equal(status, 200, `атака ${i + 1} должна пройти`);
    assert.equal(body.attacksRemaining, expected[i], `после атаки ${i + 1}`);
    assert.equal(body.guild.boss.attacksRemaining, expected[i], 'остаток дублируется в guild.boss');
  }
  user.guildBossStats.lastAt = 0;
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
