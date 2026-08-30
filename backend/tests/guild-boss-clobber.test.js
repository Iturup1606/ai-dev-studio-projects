// Регрессия «неубиваемого босса» (прод, ролловер 23.08): прогресс рейда
// затирался при слиянии guild-blob'ов.
//
// Механика бага: resetAllianceProgress при смене сезона клал стаб
// `guild.boss = { level: 1 }` (без hp/maxHp/damageLog). При CAS-конфликте
// mergeGuildBoss считал отсутствующий hp локальной копии нулём:
// hp = max(0, 13.3M + (0 − 13.3M)) = 0, maxHp → undefined, damageLog → {}.
// В KV оставался труп { level: 1, hp: 0 } — босс не мог умереть персистентно,
// участники проваленного окна теряли даже частичную выплату.
//
// Фикс двойной:
// 1) resetAllianceProgress УДАЛЯЕТ босса (refreshRaidBoss заспавнит полного),
//    сохраняя маркер частичной выплаты за проваленное окно;
// 2) mergeGuildBoss не трогает поля, отсутствующие в локальной копии
//    («ключа нет» ≠ «0») — страховка от любых урезанных копий.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createGuildBlobStore } = require('../storage');
const alliance = require('../alliance');

const GUILDS_KEY = 'aob:guilds';

function makeFakeRedis() {
  const data = new Map();
  return {
    data,
    async get(k) {
      return data.has(k) ? data.get(k) : null;
    },
    async set(k, v) {
      data.set(k, v);
      return 'OK';
    },
    async eval(_script, keys, args) {
      const [dataKey, verKey] = keys;
      const [expected, payload] = args;
      const current = parseInt(data.get(verKey) ?? '0', 10) || 0;
      if (current !== Number(expected)) return 0;
      data.set(dataKey, payload);
      data.set(verKey, String(Number(expected) + 1));
      return 1;
    },
  };
}

function readBlob(redis) {
  const raw = redis.data.get(GUILDS_KEY);
  return raw ? JSON.parse(raw) : null;
}

// Босс, которого клан бил всё окно: 13.3M из 165M (числа кейса Dominion).
function foughtBoss() {
  return {
    level: 1,
    cycle: 5,
    maxHp: 165_000_000,
    hp: 13_300_000,
    scaledPower: 2_580_000,
    hpFormulaVersion: 4,
    damageLog: { u1: 8_000_000, u2: 5_300_000 },
    defeatedCount: 0,
  };
}

function guildWithBoss() {
  return {
    id: 'g1',
    members: ['u1', 'u2'],
    kicked: {},
    level: 3,
    gloryXp: 1000,
    treasury: { gold: 20000, wood: 0, stone: 0, iron: 0 },
    memberStats: { u1: { gloryDonated: 0, gloryEarned: 0, joinedAt: 1000 } },
    allianceSeasonId: 's1',
    boss: foughtBoss(),
  };
}

async function twoInstances(redis, seed) {
  const seeder = createGuildBlobStore(redis);
  await seeder.save({ g1: seed });
  const A = createGuildBlobStore(redis);
  const B = createGuildBlobStore(redis);
  await A.load();
  await B.load();
  return { A, B };
}

test('антидубль: два инстанса, отскейлившие одного босса, не складывают hp вдвое', async () => {
  // Прод 28.08: спавн с maxHp 80k, оба инстанса пересчитали от силы альянса
  // до 28 948 352. deltaCounter сложил замены: 28.9M + (28.9M − 80k) =
  // 57 816 704 при maxHp 28.9M — hp вдвое выше потолка, босс «неубиваемый».
  const redis = makeFakeRedis();
  const seed = guildWithBoss();
  seed.boss = { level: 1, cycle: 6, maxHp: 80_000, hp: 80_000, damageLog: {}, defeatedCount: 0 };
  const { A, B } = await twoInstances(redis, seed);

  const scaled = 28_948_352;
  const gA = guildWithBoss();
  gA.boss = { level: 1, cycle: 6, maxHp: scaled, hp: scaled, damageLog: {}, defeatedCount: 0 };
  await A.save({ g1: gA });

  const gB = guildWithBoss();
  gB.boss = { level: 1, cycle: 6, maxHp: scaled, hp: scaled, damageLog: {}, defeatedCount: 0 };
  await B.save({ g1: gB });

  const boss = readBlob(redis).g1.boss;
  assert.equal(boss.hp, scaled, `одинаковый скейл применяется один раз, получили ${boss.hp}`);
  assert.equal(boss.maxHp, scaled);
});

test('merge: атаки с двух инстансов по-прежнему складываются (дельта вниз)', async () => {
  const redis = makeFakeRedis();
  const seed = guildWithBoss();
  seed.boss = { ...foughtBoss(), hp: 165_000_000 }; // полный босс, synced 165M
  const { A, B } = await twoInstances(redis, seed);

  // A: урон 65M (165M → 100M), B: урон 85M (165M → 80M) — обе атаки должны
  // примениться: 165M − 65M − 85M = 15M.
  const gA = guildWithBoss();
  gA.boss = { ...foughtBoss(), hp: 100_000_000 };
  await A.save({ g1: gA });

  const gB = guildWithBoss();
  gB.boss = { ...foughtBoss(), hp: 80_000_000 };
  await B.save({ g1: gB });

  assert.equal(readBlob(redis).g1.boss.hp, 15_000_000, 'атаки обеих сторон компонуются');
});

test('антиклоббер: урезанный стаб босса НЕ затирает убитый прогресс при merge', async () => {
  const redis = makeFakeRedis();
  const { A, B } = await twoInstances(redis, guildWithBoss());

  // A — безобидная мутация (донат славы), босса не трогает.
  const gA = guildWithBoss();
  gA.gloryXp = 1600;
  await A.save({ g1: gA });

  // B — stale-инстанс со СТАБОМ босса (старая схема resetAllianceProgress /
  // старый blob): полей hp/maxHp/damageLog в его копии нет вовсе.
  const gB = guildWithBoss();
  gB.boss = { level: 1 };
  gB.gloryXp = 1050;
  const rB = await B.save({ g1: gB });
  assert.equal(rB.ok, true);

  const boss = readBlob(redis).g1.boss;
  assert.equal(boss.hp, 13_300_000, 'hp убитого босса не должен обнуляться стабом');
  assert.equal(boss.maxHp, 165_000_000, 'maxHp не должен исчезать');
  assert.deepEqual(boss.damageLog, { u1: 8_000_000, u2: 5_300_000 }, 'damageLog не должен стираться');
  assert.equal(boss.level, 1);
  assert.equal(readBlob(redis).g1.gloryXp, 1650, 'донаты обеих сторон по-прежнему мержатся');
});

test('merge: локальное удаление босса — легитимно и побеждает', async () => {
  const redis = makeFakeRedis();
  const { A, B } = await twoInstances(redis, guildWithBoss());

  const gA = guildWithBoss();
  gA.gloryXp = 1600;
  await A.save({ g1: gA });

  // B удалил босса целиком (напр. будущий код очистки) — удаление
  // персистится, а не превращается в труп-стаб.
  const gB = guildWithBoss();
  delete gB.boss;
  await B.save({ g1: gB });

  assert.equal(readBlob(redis).g1.boss, undefined, 'удаление персистится');
});

test('resetAllianceProgress: сезон босса НЕ трогает — у него свой 7-дневный цикл', () => {
  // С 30.08 сезонный сброс откладывается, пока эпоха не разрешена чтением
  // maintenance-блоба (BUG-1: вайп казны/XP на холодном старте). В проде флаг
  // ставит loadDataFromDisk; здесь разрешаем явно тестовым хуком.
  require('../game-season').__setEpochResolvedForTests(true);
  const guild = {
    id: 'g1',
    _allianceV2: true,
    allianceSeasonId: 'gs_outdated', // ≠ текущему сезону → reset
    members: ['u1'],
    memberStats: { u1: { gloryDonated: 10, gloryEarned: 5, joinedAt: 1000 } },
    boss: foughtBoss(),
  };
  alliance.ensureAllianceGuild(guild);

  assert.ok(guild.boss, 'босс остаётся на месте');
  assert.equal(guild.boss.hp, 13_300_000, 'hp не тронут');
  assert.equal(guild.boss.maxHp, 165_000_000, 'maxHp не тронут');
  assert.deepEqual(guild.boss.damageLog, { u1: 8_000_000, u2: 5_300_000 }, 'damageLog не тронут');
  assert.notEqual(guild.allianceSeasonId, 'gs_outdated', 'сезон обновлён');
  // Сезонный прогресс при этом сброшен, как и положено.
  assert.equal(guild.level, 1);
  assert.equal(guild.gloryXp, 0);
});

test('resetAllianceProgress при рассинхроне seasonId не убивает босса (пинг-понг инстансов)', () => {
  // Инстанс с устаревшей эпохой считает другой seasonId → reset на КАЖДОМ
  // обращении. Раньше такой инстанс удалял живого босса снова и снова
  // (мигание null→босс→null на проде после деплоя).
  const guild = {
    id: 'g1',
    _allianceV2: true,
    allianceSeasonId: 'gs_outdated',
    members: ['u1'],
    memberStats: {},
    boss: foughtBoss(),
  };
  for (let i = 0; i < 3; i++) {
    guild.allianceSeasonId = 'gs_outdated'; // имитируем откат поля чужим merge
    alliance.ensureAllianceGuild(guild);
    assert.ok(guild.boss && guild.boss.hp === 13_300_000, `босс жив после reset #${i + 1}`);
  }
});
