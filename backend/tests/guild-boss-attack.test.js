// Релиз 1.4.7: атака гильд-босса — выбор отряда (squadIndex), battleMeta для
// BattleScene и спрайт/флаг босса в teamBResult. Харнес: реальный express +
// registerGuildRoutes на in-memory данных, simulateBattle — настоящий движок.
// Релиз 1.4.9: rewardAll через findUser (serverless), награда через ledger
// (ac.applyResourceChange) и replay-защита роута (withIdempotentResult).
// Релиз 1.4.9 (босс-полировка): HP босса масштабируется от суммарной мощи
// лучших отрядов членов альянса (powerPending при спавне), поражение отправляет
// отряд на восстановление (429 SQUAD_RECOVERING, попытка расходуется).
// Релиз 1.8.0: личная награда за удар (hitGold), kill-награда с топ-множителями
// (топ-1 +50%, топ-2-3 +25%, сундук топ-3), частичная выплата за проваленный
// цикл, HP только от активных членов, level-1 за пережитое окно, казна dmg/16.
const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const { registerGuildRoutes } = require('../routes/guild');
const { simulateBattle } = require('../combat-engine');
const { createRequestReplay } = require('../request-replay');
const { applyResourceChange } = require('../anti-cheat/resource-ledger');
const { ECON_SCALE } = require('../economy');
const { allianceXpForLevel, MAX_ALLIANCE_LEVEL } = require('../alliance-config');
const alliance = require('../alliance');

// Ожидаемые level/остаток gloryXp после начисления gain через addAllianceXp
// (логика backend/alliance.js — дублируем формулой конфига, а не вызовом,
// чтобы тест ловил расхождение реализации со спекой).
function xpAfterGain(startLevel, startXp, gain) {
  let level = startLevel;
  let xpLeft = startXp + gain;
  while (level < MAX_ALLIANCE_LEVEL) {
    const need = allianceXpForLevel(level + 1);
    if (xpLeft < need) break;
    xpLeft -= need;
    level += 1;
  }
  return { level, xpLeft };
}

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
    resources: { gold: 0, crystals: 0 },
    buildings: { kazarma: { level: 1 } },
    heroes: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((uid) => ({ uid, name: uid })),
    battleTeam: ['h1', 'h2', 'h3'],
    squads: [['h1', 'h2', 'h3'], ['h4', 'h5'], ['h6']],
    territory: {},
    guildId: 'g1',
    guildBossStats: { lastAt: 0, dailyCount: 0, dailyDate: '' },
    // 1.8.0: HP босса — только от активных членов (lastSeenAt за 7 дней).
    // По умолчанию тестовый игрок активен «сейчас» (Date замокан на FIXED_NOW).
    allianceActivity: { dayKey: '', stars: 0, kinds: {}, weekKey: '', weekStars: 0, lastSeenAt: Date.now() },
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
  // opts.users — общая карта пользователей (CAS-тесты откатывают профиль в ней).
  const users = opts.users || { [user.id]: user, ...(opts.extraUsers || {}) };
  const guilds = { [guild.id]: guild };
  // «KV» участников рейда, чьи запросы не попадали на этот инстанс (serverless):
  // in-memory users их не видит, findUser обязан подтянуть профиль отсюда.
  const kv = opts.kv || {};
  const saves = [];
  const publicState = (u) => ({ id: u.id });
  const withConflictRetry = opts.withConflictRetry || (async (id, fn) => fn(users[id]));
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
    saveDataToDisk: opts.saveDataToDisk || ((...ids) => { saves.push(ids); }),
    respondPersistError: (res, e) => res.status(500).json({ error: String(e && e.message || e) }),
    withConflictRetry,
    withIdempotentResult,
    findUser: opts.findUser || (async (uid) => {
      if (users[uid]) return users[uid];
      if (kv[uid]) { users[uid] = kv[uid]; return users[uid]; }
      return null;
    }),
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
    grantBossChestDrop: opts.grantBossChestDrop || (() => null),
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
  // 1.8.0: u2 — топ-1 по урону (5000 > урона добившего) → +50% к kill-награде.
  assert.equal(other.resources.gold - goldBefore, Math.round(body.rewardAll.gold * 1.5), 'rewardAll.gold ×1.5 топ-1 начислен участнику вне памяти');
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
  assert.equal(guild.boss.maxHp, Math.round(80000 * (1 + 2400 / 1250)), 'maxHp = base * (1 + totalPower / POWER_REF), REF=1250 (шкала 1.6.0)');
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
  // Калибровка 1.6.0 (единая боевая шкала): «типичный активный член» ~1000 мощи
  // ⇒ соло maxHp ≈ 1.8× базы, REF=1250.
  const soloApp = mkApp(solo, soloGuild, {}, { squadPowers: { u1: 1000 } });
  await attack(soloApp, {});
  const strong = mkUser();
  const strongGuild = mkFreshBossGuild(strong);
  const strongApp = mkApp(strong, strongGuild, {}, { squadPowers: { u1: 9000 } });
  await attack(strongApp, {});
  assert.equal(soloGuild.boss.maxHp, Math.round(80000 * (1 + 1000 / 1250)), 'соло ~1000 мощи — 1.8× базы HP');
  assert.equal(strongGuild.boss.maxHp, Math.round(80000 * (1 + 9000 / 1250)), 'сильный альянс — кратно больше');
  assert.ok(strongGuild.boss.maxHp > soloGuild.boss.maxHp * 3, 'HP растёт вместе с силой альянса');
});

// 1.6.0: переход на единую боевую шкалу мощи (v2→v3); 1.8.0: v4 — HP только от
// активных членов. scaledPower старой шкалы
// переиспользовать нельзя — босс уходит на полный пересчёт от состава,
// % прогресса сохраняется.
test('миграция v2→v4: старый scaledPower отбрасывается, % прогресса сохранён', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  const other = { ...mkUser(), id: 'u2' };
  guild.members.push('u2');
  guild.boss = {
    ...mkBoss(1),
    maxHp: 200000,
    hp: 100000, // 50% прогресса
    scaledPower: 4600, // старая шкала — не должна попасть в новую формулу
    powerPending: false,
    hpFormulaVersion: 2,
  };
  const app = mkApp(user, guild, {}, { kv: { u2: other }, squadPowers: { u1: 1200, u2: 1200 } });
  const { status, body } = await attack(app, {});
  assert.equal(status, 200);
  assert.equal(guild.boss.hpFormulaVersion, 4, 'босс пересчитан текущей формулой');
  assert.equal(guild.boss.scaledPower, 2400, 'scaledPower пересчитан от состава в новой шкале');
  const expectedMax = Math.round(80000 * (1 + 2400 / 1250));
  assert.equal(guild.boss.maxHp, expectedMax);
  // hp = 50% нового maxHp минус урон этой атаки (пересчёт до боя).
  assert.equal(guild.boss.hp, Math.round(expectedMax * 0.5) - body.damageDealt, '% прогресса перенесён на новую шкалу');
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

// Универсальный POST-хелпер для не-боссовых роутов гильдии (leave/kick/create).
async function post(app, path, body, headers = {}) {
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: await res.json() };
  } finally {
    server.close();
  }
}

// Релиз 1.5.2: guildBossAttackOp помечает shared-мутации blob (урон/казна/слава)
// requestId — при CAS-retry они не применяются дважды.
// withConflictRetry с откатом профиля при STORAGE_CONFLICT — моделирует прод:
// guild blob (in-memory) хранит мутации первой попытки, профиль «перечитан свежим».
function mkCasHarness(user, usersMap) {
  const snapshot = JSON.parse(JSON.stringify(user));
  const cas = { calls: 0 };
  cas.saveDataToDisk = () => {
    cas.calls += 1;
    if (cas.calls === 1) {
      const e = new Error('conflict');
      e.code = 'STORAGE_CONFLICT';
      throw e;
    }
  };
  cas.withConflictRetry = async (id, fn) => {
    let lastErr = null;
    for (let i = 0; i < 3; i++) {
      try { return await fn(usersMap[id]); } catch (e) {
        if (e?.code !== 'STORAGE_CONFLICT') throw e;
        lastErr = e;
        usersMap[id] = JSON.parse(JSON.stringify(snapshot));
      }
    }
    throw lastErr;
  };
  return cas;
}

test('CAS-retry: урон по боссу, казна и слава не дублируются при конфликте сохранения', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  const usersMap = { u1: user };
  const cas = mkCasHarness(user, usersMap);
  const app = mkApp(user, guild, {}, { users: usersMap, withConflictRetry: cas.withConflictRetry, saveDataToDisk: cas.saveDataToDisk, bigDamage: true });
  const { status, body } = await attack(app, {}, { 'x-request-id': 'req-cas-1' });
  assert.equal(status, 200);
  assert.equal(cas.calls, 2, 'первая попытка упала на сохранении, retry сохранил');
  const dmg = body.damageDealt;
  assert.ok(dmg > 0);
  assert.equal(guild.boss.hp, 10000000 - dmg, 'урон применён ровно один раз');
  assert.equal(guild.boss.damageLog.u1, dmg, 'damageLog без дубля');
  const treasuryCap = alliance.treasuryCapacity(guild);
  assert.equal(guild.treasury.gold, Math.min(treasuryCap, Math.round(dmg / 16) * ECON_SCALE), 'казна пополнена один раз (actualDmg/16, 1.8.0)');
  const glory = Math.max(1, Math.round(dmg / 200));
  // 1.8.2: слава идёт через addAllianceXp — часть уходит в повышение уровня.
  const { level: expectedLevel, xpLeft: expectedXp } = xpAfterGain(1, 0, glory);
  assert.equal(guild.level, expectedLevel, 'уровень пересчитан сразу после удара');
  assert.equal(guild.gloryXp, expectedXp, 'слава альянса начислена один раз (остаток после ап.levelов)');
  const fresh = usersMap.u1;
  assert.equal(fresh.guildBossStats.dailyCount, 1, 'попытка списана один раз (user-side)');
  // 1.9.32: личной «славы прокачки» больше нет — удар отмечает недельную
  // активность, и она тоже не должна задваиваться при CAS-retry.
  assert.equal(fresh.allianceGlory, undefined, 'старая валюта славы не воскресает');
  assert.equal(fresh.allianceActivity.stars, 1, 'звезда за удар начислена один раз');
  assert.ok(alliance.readGuildProcessed(guild, 'req-cas-1'), 'маркер shared-мутации стоит в blob');
});

// Релиз 1.5.2: босс убит в попытке 1, сохранение упало — retry раньше отвечал
// 409 «босс повержен» и атакующий терял rewardAll. Теперь итог берётся из маркера.
// 1.8.0: атакующий — единственный в damageLog → топ-1 (+50%), плюс личная
// награда за удар hitGold (восстанавливается из маркера той же суммой).
test('CAS-retry при убийстве босса: retry возвращает 200 и rewardAll атакующего', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  guild.boss.hp = 10; // добиваем одним ударом
  const usersMap = { u1: user };
  const cas = mkCasHarness(user, usersMap);
  const app = mkApp(user, guild, {}, { users: usersMap, withConflictRetry: cas.withConflictRetry, saveDataToDisk: cas.saveDataToDisk, bigDamage: true });
  const { status, body } = await attack(app, {}, { 'x-request-id': 'req-cas-kill' });
  assert.equal(status, 200, 'retry после убийства — не 409');
  assert.equal(body.defeated, true);
  assert.ok(body.rewardAll, 'rewardAll не потерян на retry');
  const fresh = usersMap.u1;
  const expectedGold = body.reward.gold + Math.round(body.rewardAll.gold * 1.5); // hitGold + топ-1 ×1.5
  assert.equal(fresh.resources.gold, expectedGold, 'hitGold + rewardAll ×1.5 начислены ровно один раз');
  assert.equal(guild.boss.defeatedCount, 1, 'убийство засчитано один раз');
  assert.equal(guild.boss.hp, 0, 'урон не применён повторно');
  assert.equal(guild.boss.damageLog.u1, body.damageDealt, 'damageLog без дубля');
});

// Релиз 1.5.2: уровень босса растёт при убийстве — следующий цикл спавнит сильнее.
test('убийство босса поднимает его уровень; новый цикл спавнит босса выросшего уровня', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  guild.boss.hp = 10;
  const app = mkApp(user, guild, {}, { bigDamage: true });
  const { status, body } = await attack(app, {});
  assert.equal(status, 200);
  assert.equal(body.defeated, true);
  assert.equal(guild.boss.level, 4, 'уровень вырос сразу при убийстве (был 3)');
  // Награда посчитана по старому уровню (3), а не по новому (формула 1.8.0).
  assert.equal(body.rewardAll.gold, (2000 + 3 * 800) * ECON_SCALE);
  // Имитация нового цикла: у сохранённого босса другой номер цикла → refreshRaidBoss
  // пересоздаёт его через newRaidBoss(guild.boss.level).
  guild.boss.cycle = -1;
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/guild/mine/u1`);
    const data = await res.json();
    assert.equal(data.guild.boss.level, 4, 'новый рейд — босс 4 уровня');
    assert.ok(data.guild.boss.maxHp > Math.round(80000 * Math.pow(1.35, 2)), 'HP выросло от уровня');
  } finally {
    server.close();
  }
});

// Релиз 1.5.2: HP босса считается по полному списку members (был срез slice(0, 20)).
test('HP босса масштабируется по всем членам альянса, не по первым 20', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  const kv = {};
  const squadPowers = { u1: 100 };
  for (let i = 2; i <= 25; i++) {
    kv[`u${i}`] = { ...mkUser(), id: `u${i}` };
    squadPowers[`u${i}`] = 100;
    guild.members.push(`u${i}`);
  }
  guild.boss = { ...mkBoss(1), maxHp: 80000, hp: 80000, scaledPower: 0, powerPending: true };
  const app = mkApp(user, guild, {}, { kv, squadPowers });
  const { status } = await attack(app, {});
  assert.equal(status, 200);
  assert.equal(guild.boss.scaledPower, 2500, 'учтены все 25 членов, не первые 20');
  assert.equal(guild.boss.maxHp, Math.round(80000 * (1 + 2500 / 1250)));
});

// Релиз 1.5.2: параллельный пересчёт HP идёт один раз — синхронный флаг
// boss._scaling до первого await; поздний вызов ждёт тот же промис и не
// перезаписывает boss.hp = maxHp (хил до full) после чужих ударов.
test('параллельные /api/guild/mine пересчитывают HP босса один раз', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  const other = { ...mkUser(), id: 'u2' };
  guild.members.push('u2');
  guild.boss = { ...mkBoss(1), maxHp: 80000, hp: 80000, scaledPower: 0, powerPending: true };
  let findUserCalls = 0;
  const findUser = async (uid) => {
    findUserCalls += 1;
    await new Promise((r) => setTimeout(r, 20)); // медленный KV — окно для гонки
    return uid === 'u2' ? other : user;
  };
  const app = mkApp(user, guild, {}, { findUser, squadPowers: { u1: 1200, u2: 1200 } });
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  try {
    const port = server.address().port;
    const [r1, r2] = await Promise.all([
      fetch(`http://127.0.0.1:${port}/api/guild/mine/u1`),
      fetch(`http://127.0.0.1:${port}/api/guild/mine/u1`),
    ]);
    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    // Предзагрузка ростера кешируется в users + троттлинг, а члены читаются
    // батчем (аудит 1-9), поэтому число findUser варьируется от гонки (1–4):
    // 1 на HP-пересчёт (u2; u1 уже в users) + 0–2 на подгрузку ростера
    // (мог найти u2 уже в кеше или пропустить по троттлу). Главный инвариант —
    // дедуп самого пересчёта HP (powerPending=false, scaledPower=2400) —
    // проверяем ниже.
    assert.ok(findUserCalls >= 1 && findUserCalls <= 4, `ожидалось 1–4 findUser, было ${findUserCalls}`);
    assert.equal(guild.boss.powerPending, false);
    assert.equal(guild.boss.scaledPower, 2400);
  } finally {
    server.close();
  }
});

// Релиз 1.5.2: золото за удар в казну капается вместимостью (как donateTreasury).
// 1.8.2: кап вместимости масштабирован ×ECON_SCALE (как donateTreasury 1.8.1).
test('золото за удар не переполняет казну сверх капа вместимости', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  const cap = alliance.treasuryCapacity(guild);
  guild.treasury.gold = cap - 10;
  const app = mkApp(user, guild, {}, { bigDamage: true });
  const { status, body } = await attack(app, {});
  assert.equal(status, 200);
  assert.ok(body.reward.treasuryGold > 10, 'награда больше остатка вместимости');
  assert.equal(guild.treasury.gold, cap, 'казна капнута вместимостью');
});

// Релиз 1.5.2: урон по боссу — по стороне боя (targetSide 'B'), не по имени цели.
test('герой-тёзка босса не завышает урон: считается только сторона B', async () => {
  const user = mkUser();
  user.heroes[0].name = 'Вархан, Кровавый Колосс';
  user.battleTeam = ['h1']; // один герой — босс гарантированно бьёт его
  const guild = mkGuild(user);
  const app = mkApp(user, guild);
  const { status, body } = await attack(app, {});
  assert.equal(status, 200);
  const bossHitsOnHero = body.result.log.filter((e) => e.targetSide === 'A' && e.target === 'Вархан, Кровавый Колосс');
  assert.ok(bossHitsOnHero.length > 0, 'босс бил героя-тёзку — старый фильтр по имени завысил бы урон');
  const sideBDmg = body.result.log
    .filter((e) => e.targetSide === 'B')
    .reduce((s, e) => s + e.damage, 0);
  const expected = Math.min(sideBDmg, Math.ceil(guild.boss.maxHp * 0.2));
  assert.equal(body.damageDealt, expected, 'урон — только удары по боссу (сторона B)');
});

// Релиз 1.5.2: leave/kick снимают игрока с гарнизона фортов.
test('leave снимает игрока с защиты фортов', async () => {
  const user = mkUser();
  const other = { ...mkUser(), id: 'u2', guildId: 'g1' };
  const guild = mkGuild(user);
  guild.members.push('u2');
  guild.memberStats.u2 = { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() };
  alliance.loadAllianceWorld(null);
  const fort = alliance.getAllianceWorld().forts[0];
  fort.defense = [{ userId: 'u1', maxHp: 100, hp: 100, availableAt: 0 }];
  const app = mkApp(user, guild, {}, { extraUsers: { u2: other } });
  const { status } = await post(app, '/api/guild/leave', { userId: 'u1' });
  assert.equal(status, 200);
  assert.equal(fort.defense.length, 0, 'вышедший убран из гарнизона');
});

test('kick снимает исключённого с защиты фортов', async () => {
  const user = mkUser();
  const other = { ...mkUser(), id: 'u2', guildId: 'g1' };
  const guild = mkGuild(user);
  guild.members.push('u2');
  guild.memberStats.u2 = { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() };
  guild.memberRoles.u2 = 'recruit';
  alliance.loadAllianceWorld(null);
  const fort = alliance.getAllianceWorld().forts[0];
  fort.defense = [{ userId: 'u2', maxHp: 100, hp: 100, availableAt: 0 }];
  const app = mkApp(user, guild, {}, { extraUsers: { u2: other } });
  const { status } = await post(app, '/api/guild/kick', { userId: 'u1', targetUserId: 'u2' });
  assert.equal(status, 200);
  assert.equal(fort.defense.length, 0, 'исключённый убран из гарнизона');
});

// Релиз 1.5.2: фильтр <> в названии гильдии (по образцу lord-name).
test('создание гильдии с <> в названии → 400 GUILD_NAME_INVALID', async () => {
  const user = { ...mkUser(), guildId: null, lordLevel: 15 }; // 15+ — создание бесплатно
  const guild = mkGuild(user);
  const app = mkApp(user, guild);
  const { status, body } = await post(app, '/api/guild/create', { userId: 'u1', name: '<b>Злой</b>' });
  assert.equal(status, 400);
  assert.equal(body.code, 'GUILD_NAME_INVALID');
});

test('создание гильдии с обычным названием по-прежнему работает', async () => {
  const user = { ...mkUser(), guildId: null, lordLevel: 15 };
  const guild = mkGuild(user);
  const app = mkApp(user, guild);
  const { status, body } = await post(app, '/api/guild/create', { userId: 'u1', name: 'Кровавый Легион' });
  assert.equal(status, 200);
  assert.equal(body.guild.name, 'Кровавый Легион');
});

// ── Релиз 1.8.0: награды босса ──

test('личная награда за удар: hitGold = (300 + 100*level) * ECON_SCALE игроку', async () => {
  const user = mkUser();
  const guild = mkGuild(user); // босс 3 уровня
  const app = mkApp(user, guild);
  const { status, body } = await attack(app, {});
  assert.equal(status, 200);
  const expected = (300 + 100 * 3) * ECON_SCALE;
  assert.equal(body.reward.gold, expected, 'reward.gold — личная награда за удар');
  assert.equal(user.resources.gold, expected, 'золото начислено игроку');
  assert.ok(body.reward.treasuryGold > 0, 'казна по-прежнему получает долю урона');
  assert.equal(body.reward.toAlliance, true);
});

test('казна за удар: actualDmg/16 * ECON_SCALE (было /8)', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  const app = mkApp(user, guild, {}, { bigDamage: true });
  const { status, body } = await attack(app, {});
  assert.equal(status, 200);
  assert.equal(body.reward.treasuryGold, Math.round(body.damageDealt / 16) * ECON_SCALE);
  // В казну попадает награда с капом вместимости (alliance.treasuryCapacity, 1.9.35).
  const treasuryCap = alliance.treasuryCapacity(guild);
  assert.equal(guild.treasury.gold, Math.min(treasuryCap, body.reward.treasuryGold));
});

test('kill-награда: топ-1 +50%, топ-2-3 +25%, усиленный сундук — топ-3 (не добившему)', async () => {
  const user = mkUser();
  const guild = mkGuild(user); // босс 3 уровня
  guild.boss.hp = 10; // u1 добивает, но его урон (10) — минимальный в damageLog
  guild.boss.damageLog = { u2: 5000, u3: 3000, u4: 1000 };
  guild.members.push('u2', 'u3', 'u4');
  const kv = {
    u2: { ...mkUser(), id: 'u2' },
    u3: { ...mkUser(), id: 'u3' },
    u4: { ...mkUser(), id: 'u4' },
  };
  const chestGrants = [];
  const app = mkApp(user, guild, {}, {
    kv,
    bigDamage: true,
    grantBossChestDrop: (u, kind) => { chestGrants.push({ userId: u.id, kind }); return { kind }; },
  });
  const { status, body } = await attack(app, {});
  assert.equal(status, 200);
  assert.equal(body.defeated, true);
  const base = { gold: (2000 + 3 * 800) * ECON_SCALE, crystals: 15 + 3 * 3, bloodRubies: 20 + 3 * 5 };
  assert.deepEqual(body.rewardAll, base, 'базовая kill-награда по формуле 1.8.0');
  assert.equal(kv.u2.resources.gold, Math.round(base.gold * 1.5), 'топ-1: +50%');
  assert.equal(kv.u3.resources.gold, Math.round(base.gold * 1.25), 'топ-2: +25%');
  assert.equal(kv.u4.resources.gold, Math.round(base.gold * 1.25), 'топ-3: +25%');
  // Добивший (u1) — 4-й по урону: базовая награда, без сундука.
  assert.equal(user.resources.gold, body.reward.gold + base.gold, 'добивший вне топ-3: hitGold + база');
  assert.deepEqual(
    chestGrants.map((g) => g.userId).sort(),
    ['u2', 'u3', 'u4'],
    'усиленный сундук — топ-3 по урону, а не добившему',
  );
  assert.equal(body.bossChestDrop, null, 'добивший вне топ-3 — сундука в ответе нет');
});

test('частичная выплата: цикл без убийства — 50% kill-награды пропорционально доле урона, level-1', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  // Прошлый цикл: босс 3 уровня пережил окно, урон был у u1 (75%) и u2 (25%).
  guild.boss = {
    ...mkBoss(3),
    cycle: -1, // истёкший цикл → refreshRaidBoss пересоздаст босса
    hp: 500, // пережил окно
    damageLog: { u1: 3000, u2: 1000 },
  };
  const other = { ...mkUser(), id: 'u2' };
  guild.members.push('u2');
  const app = mkApp(user, guild, {}, { kv: { u2: other }, squadPowers: { u1: 1000, u2: 1000 } });
  const { status, body } = await attack(app, {});
  assert.equal(status, 200);
  // Респавн: босс пережил окно → уровень -1.
  assert.equal(guild.boss.level, 2, 'босс пережил окно — level -1');
  const killReward = { gold: (2000 + 3 * 800) * ECON_SCALE, crystals: 15 + 3 * 3, bloodRubies: 20 + 3 * 5 };
  const hitGold = (300 + 100 * 2) * ECON_SCALE; // удар по новому боссу 2 уровня
  const u1Partial = Math.round(killReward.gold * 0.5 * 0.75);
  assert.equal(user.resources.gold, hitGold + u1Partial, 'u1: hitGold + 50% × доля 75%');
  assert.equal(other.resources.gold, Math.round(killReward.gold * 0.5 * 0.25), 'u2: 50% × доля 25%');
  assert.ok((other.bloodRubies || 0) > 0, 'рубины частичной выплаты начислены');
  assert.equal(guild.bossPartialPayout, undefined, 'маркер выплаты снят');
  // Получатель вне памяти сохранён вместе с выплатой.
  const lastSave = app.locals.saves.at(-1) || [];
  assert.ok(lastSave.includes('u2'), 'u2 сохранён в saveDataToDisk');
  // Повторная атака — выплата не дублируется.
  user.guildBossStats.lastAt = 0;
  user.guildBossStats.recoverUntil = 0;
  const u2Gold = other.resources.gold;
  await attack(app, {});
  assert.equal(other.resources.gold, u2Gold, 'частичная выплата одноразовая');
});

test('частичная выплата не положена после убитого босса (hp = 0)', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  guild.boss = {
    ...mkBoss(3),
    cycle: -1,
    hp: 0, // босс был убит в прошлом цикле — уровень уже поднят при убийстве
    damageLog: { u1: 3000 },
  };
  const app = mkApp(user, guild, {}, { squadPowers: { u1: 1000 } });
  const { status, body } = await attack(app, {});
  assert.equal(status, 200);
  assert.equal(guild.boss.level, 3, 'уровень сохранён (уже вырос при убийстве)');
  assert.equal(guild.bossPartialPayout, undefined, 'маркера частичной выплаты нет');
  assert.equal(body.defeated, false);
});

test('HP босса: неактивные члены (lastSeenAt > 7 дней) не раздувают HP', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  const inactive = { ...mkUser(), id: 'u2' };
  inactive.allianceActivity.lastSeenAt = Date.now() - 8 * 24 * 60 * 60 * 1000; // 8 дней назад
  guild.members.push('u2');
  guild.boss = { ...mkBoss(1), maxHp: 80000, hp: 80000, scaledPower: 0, powerPending: true };
  const app = mkApp(user, guild, {}, { kv: { u2: inactive }, squadPowers: { u1: 1000, u2: 9000 } });
  const { status } = await attack(app, {});
  assert.equal(status, 200);
  assert.equal(guild.boss.scaledPower, 1000, 'учтён только активный член');
  assert.equal(guild.boss.maxHp, Math.round(80000 * (1 + 1000 / 1250)));
});

test('HP босса: пол 1 активный член — без активных HP от сильнейшего', async () => {
  const user = mkUser();
  user.allianceActivity.lastSeenAt = Date.now() - 8 * 24 * 60 * 60 * 1000; // сам неактивен
  const guild = mkGuild(user);
  const inactive = { ...mkUser(), id: 'u2' };
  inactive.allianceActivity.lastSeenAt = Date.now() - 8 * 24 * 60 * 60 * 1000;
  guild.members.push('u2');
  guild.boss = { ...mkBoss(1), maxHp: 80000, hp: 80000, scaledPower: 0, powerPending: true };
  const app = mkApp(user, guild, {}, { kv: { u2: inactive }, squadPowers: { u1: 1000, u2: 9000 } });
  const { status } = await attack(app, {});
  assert.equal(status, 200);
  assert.equal(guild.boss.scaledPower, 9000, 'пол 1 член — HP от сильнейшего члена альянса');
  assert.equal(guild.boss.maxHp, Math.round(80000 * (1 + 9000 / 1250)));
});

// ── Релиз 1.8.2: кап казны ×ECON_SCALE и мгновенный пересчёт уровня ──

// Баг аудита: кап казны при ударе был без ECON_SCALE — min(65000, current+gain)
// СХЛОПЫВАЛ казну выше 65 000 (642750 → 65000). Теперь кап как в donateTreasury.
test('казна выше немасштабированного капа не схлопывается при ударе по боссу', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  const scaledCap = alliance.treasuryCapacity(guild); // 1.9.35: 2 500 000 на 1 уровне
  // Ставим казну почти под потолок: удар должен докапать ровно в него.
  guild.treasury.gold = scaledCap - 1000;
  const app = mkApp(user, guild, {}, { bigDamage: true });
  const { status, body } = await attack(app, {});
  assert.equal(status, 200);
  assert.ok(body.reward.treasuryGold > 0);
  assert.equal(guild.treasury.gold, scaledCap, 'казна докапана до масштабированного потолка, а не схлопнута до 65 000');
  assert.ok(guild.treasury.gold > 65000, 'регресс: казна схлопнулась немасштабированным капом');
});

// Докап не в потолок: накопление выше 65 000 работает и без достижения капа.
test('удар по боссу доначисляет золото поверх казны выше 65 000', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  guild.treasury.gold = 100000;
  const app = mkApp(user, guild); // слабый отряд — награда в казну маленькая, потолок не достигается
  const { status, body } = await attack(app, {});
  assert.equal(status, 200);
  assert.equal(guild.treasury.gold, 100000 + body.reward.treasuryGold, 'казна выросла на долю урона, без схлопывания');
});

// Баг аудита: слава с ударов копилась в gloryXp, а уровень пересчитывался
// только при следующем донате. Теперь удар сразу гоняет addAllianceXp.
test('уровень альянса пересчитывается сразу после удара по боссу', async () => {
  const user = mkUser();
  const guild = mkGuild(user);
  const app = mkApp(user, guild, {}, { bigDamage: true });
  const { status, body } = await attack(app, {});
  assert.equal(status, 200);
  const glory = Math.max(1, Math.round(body.damageDealt / 200));
  const expected = xpAfterGain(1, 0, glory);
  assert.ok(expected.level > 1, 'тестовый урон даёт славы на несколько уровней');
  assert.equal(guild.level, expected.level, 'уровень поднят сразу, без доната');
  assert.equal(guild.gloryXp, expected.xpLeft, 'остаток XP после ап.levelов');
  assert.equal(body.guild.level, expected.level, 'новый уровень отдан в ответе');
});
