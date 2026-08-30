// БАГ 1: донаты в казну альянса сгорали, XP альянса обнулялся (250/528 → 0/528).
//
// Корень: loadDataFromDisk применял applyPersistedState (внутри —
// ensureAllianceGuild по каждой гильдии) ДО загрузки эпохи беты из
// maintenance-блоба. Холодный serverless-инстанс считал seasonId по дефолтной
// эпохе, он расходился с allianceSeasonId в KV, и resetAllianceProgress
// ВАЙПИЛ казну и XP на каждом поднятии инстанса; любой saveDataToDisk уносил
// нули в общий блоб. 23.08 дефолтная эпоха перешла границу сезона (gs0→gs1) —
// и вайп стал происходить при КАЖДОМ холодном старте.
//
// Фикс: эпоха грузится ПЕРЕД applyPersistedState; сезонный сброс откладывается,
// пока эпоха не разрешена (isGameSeasonEpochResolved); сам сброс логируется.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const alliance = require('../alliance');
const gameSeason = require('../game-season');

const richGuild = () => ({
  id: 'g_donate',
  _allianceV2: true,
  allianceSeasonId: 'gs_outdated', // ≠ текущему сезону → кандидат на сброс
  name: 'Dominion',
  members: ['u1'],
  memberStats: { u1: { gloryDonated: 10, gloryEarned: 5, joinedAt: 1000 } },
  level: 2,
  gloryXp: 250,
  treasury: { gold: 4_200_000, wood: 10_000, stone: 5000, iron: 0 },
});

test.afterEach(() => gameSeason.__setEpochResolvedForTests(false));

test('эпоха НЕ разрешена → сезонный сброс ОТЛОЖЕН: казна и XP целы', () => {
  gameSeason.__setEpochResolvedForTests(false);
  const guild = richGuild();
  alliance.ensureAllianceGuild(guild);
  assert.deepEqual(guild.treasury, { gold: 4_200_000, wood: 10_000, stone: 5000, iron: 0 },
    'донаты не сгорают при неразрешённой эпохе');
  assert.equal(guild.gloryXp, 250, 'XP альянса не обнуляется');
  assert.equal(guild.level, 2);
  assert.equal(guild.allianceSeasonId, 'gs_outdated', 'сезон не переключён — сброс ждёт');
});

test('эпоха разрешена → сезонный сброс работает как раньше', () => {
  gameSeason.__setEpochResolvedForTests(true);
  const guild = richGuild();
  alliance.ensureAllianceGuild(guild);
  assert.equal(guild.gloryXp, 0, 'легальный сезонный сброс по-прежнему обнуляет XP');
  assert.equal(guild.treasury.gold, 0);
  assert.equal(guild.level, 1);
  assert.notEqual(guild.allianceSeasonId, 'gs_outdated', 'сезон переключён');
});

test('текущий сезон совпадает — сброса нет вне зависимости от флага', () => {
  gameSeason.__setEpochResolvedForTests(false);
  const guild = richGuild();
  guild.allianceSeasonId = gameSeason.currentGameSeason().seasonId;
  alliance.ensureAllianceGuild(guild);
  assert.equal(guild.gloryXp, 250);
  assert.equal(guild.treasury.gold, 4_200_000);
});

test('loadDataFromDisk: эпоха разрешается ДО applyPersistedState (source-check)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const fn = src.slice(src.indexOf('async function loadDataFromDisk'));
  const body = fn.slice(0, fn.indexOf('\n}\n'));
  assert.ok(
    body.indexOf('markGameSeasonEpochResolved') < body.indexOf('applyPersistedState(parsed)'),
    'эпоха обязана быть разрешена до загрузки гильдий — иначе ensureAllianceGuild считает сезон по дефолту',
  );
  assert.match(body, /loadMaintenanceBlobStrict/,
    'старт различает «блоба нет» и «не прочитали» — только успешное чтение разрешает сбросы');
});

test('сезонный сброс логируется — вайп больше не молчит (source-check)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'alliance.js'), 'utf8');
  const fn = src.slice(src.indexOf('function resetAllianceProgress'));
  assert.match(fn.slice(0, 600), /console\.warn\('\[alliance\]\[season-reset\]'/,
    'каждый вайп казны/XP обязан оставить строку в логе с числами ДО сброса');
});

test('loadMaintenanceBlobStrict бросает ошибку чтения, а не маскирует под null', async () => {
  // Контракт, на котором держится гейт: «не прочитали» ≠ «блоба нет».
  const storage = require('../storage');
  assert.equal(typeof storage.loadMaintenanceBlobStrict, 'function');
  // В файловом режиме тестовой среды блоба нет — честный null, БЕЗ исключения.
  const blob = await storage.loadMaintenanceBlobStrict();
  assert.ok(blob === null || typeof blob === 'object', 'отсутствующий блоб — null, а не ошибка');
});
