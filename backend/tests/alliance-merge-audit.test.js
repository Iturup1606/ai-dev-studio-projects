// Аудит альянса 30.08 — фиксы merge и порядка сохранения.
//
// 1. saveGameData пишет гильд-блоб ПЕРВЫМ: иначе профиль с replay-кэшем
//    сохранялся при упавшей записи blob'а, и ретрай получал фейковый 200
//    «донат прошёл» при нулевой казне в KV.
// 2. progressSrc в mergeGuildStates берёт прогресс у стороны ТЕКУЩЕГО сезона,
//    а не слепо у remote (пинг-понг вайпов с инстансом на старой эпохе).
// 3. damageLog рейд-босса — дельта по игрокам (kill-награды не теряются).
// 4. mergeGuildActivity: свежая weekKey побеждает, клеймы сундуков — union.
// 5. mergeAllianceWorld: захват форта не клобберится, hp/вклады — дельта,
//    попытки осады — минимальный остаток.
const test = require('node:test');
const assert = require('node:assert/strict');

const { mergeGuildStates } = require('../storage');
const gameSeason = require('../game-season');

const CURRENT_SEASON = gameSeason.currentGameSeason().seasonId;
const OLD_SEASON = 'gs_ancient';

// mergeGuildStates работает по ОДНОМУ ключу blob'а: оборачиваем, чтобы
// тесты писали состояние целиком ({ g1: {...} }).
const merge = (l, r, s) => Object.fromEntries(
  [...new Set([...Object.keys(r || {}), ...Object.keys(l || {})])]
    .map((k) => [k, mergeGuildStates((l || {})[k], (r || {})[k], (s || {})[k], k)]),
);

test('сезоны разошлись: прогресс берётся у стороны ТЕКУЩЕГО сезона, даже если она local', () => {
  gameSeason.__setEpochResolvedForTests(true);
  const synced = { g1: { allianceSeasonId: OLD_SEASON, treasury: { gold: 1000 }, gloryXp: 100, level: 2 } };
  const remote = { g1: { allianceSeasonId: OLD_SEASON, treasury: { gold: 0 }, gloryXp: 0, level: 1 } }; // инстанс со старой эпохой
  const local = { g1: { allianceSeasonId: CURRENT_SEASON, treasury: { gold: 500 }, gloryXp: 40, level: 1 } }; // честный сброс + новые донаты
  const out = merge(local, remote, synced);
  assert.equal(out.g1.allianceSeasonId, CURRENT_SEASON, 'текущий сезон не воскрешает старый');
  assert.equal(out.g1.treasury.gold, 500, 'донаты текущего сезона не затираются нулями remote');
  assert.equal(out.g1.gloryXp, 40);
});

test('сезоны разошлись: remote текущий — прежнее поведение (remote)', () => {
  gameSeason.__setEpochResolvedForTests(true);
  const synced = { g1: { allianceSeasonId: OLD_SEASON, treasury: { gold: 1000 }, gloryXp: 100 } };
  const remote = { g1: { allianceSeasonId: CURRENT_SEASON, treasury: { gold: 700 }, gloryXp: 55 } };
  const local = { g1: { allianceSeasonId: OLD_SEASON, treasury: { gold: 3000 }, gloryXp: 300 } };
  const out = merge(local, remote, synced);
  assert.equal(out.g1.allianceSeasonId, CURRENT_SEASON);
  assert.equal(out.g1.treasury.gold, 700);
});

test('damageLog босса: атаки разных игроков с двух инстансов складываются', () => {
  const synced = { g1: { boss: { level: 3, hp: 1000, damageLog: { u1: 500 } } } };
  const remote = { g1: { boss: { level: 3, hp: 700, damageLog: { u1: 500, u2: 300 } } } }; // урон u2 с инстанса B
  const local = { g1: { boss: { level: 3, hp: 900, damageLog: { u1: 600 } } } };           // u1 добил +100 с инстанса A
  const out = merge(local, remote, synced);
  assert.equal(out.g1.boss.damageLog.u1, 600, 'дельта u1 применилась');
  assert.equal(out.g1.boss.damageLog.u2, 300, 'запись u2 не сгорела в скалярном merge');
});

test('активность: параллельный ролловер недели — свежая weekKey побеждает', () => {
  const synced = { g1: { activity: { weekKey: '2026-W34', stars: 80, chestsClaimed: ['bronze'] } } };
  const remote = { g1: { activity: { weekKey: '2026-W35', stars: 12, chestsClaimed: [] } } };
  const local = { g1: { activity: { weekKey: '2026-W34', stars: 88, chestsClaimed: ['bronze', 'silver'] } } }; // старая неделя
  const out = merge(local, remote, synced);
  assert.equal(out.g1.activity.weekKey, '2026-W35', 'старая неделя не воскресает');
  assert.equal(out.g1.activity.stars, 12);
});

test('активность: клеймы сундуков с двух инстансов — union, двойного клейма нет', () => {
  const synced = { g1: { activity: { weekKey: '2026-W35', stars: 30, chestsClaimed: [] } } };
  const remote = { g1: { activity: { weekKey: '2026-W35', stars: 45, chestsClaimed: ['bronze'] } } };
  const local = { g1: { activity: { weekKey: '2026-W35', stars: 40, chestsClaimed: ['silver'] } } };
  const out = merge(local, remote, synced);
  assert.deepEqual(new Set(out.g1.activity.chestsClaimed), new Set(['bronze', 'silver']),
    'оба клейма действительны — без union локальный терялся и сундук забирался дважды');
  assert.equal(out.g1.activity.stars, 45 + (40 - 30), 'звёзды — дельта');
});

const fort = (id, over = {}) => ({
  id, ownerAllianceId: null, garrisonHp: 1000, garrisonMaxHp: 1000, rosterMaxHp: null,
  assaultCount: 0, contributions: {}, lastCapture: null, attackerAttempts: {},
  processedSiege: {}, processedDamage: {}, defense: [], ...over,
});

test('мир осад: захват форта с другого инстанса НЕ клобберится локальной копией', () => {
  const synced = { _allianceWorld: { seasonId: 's1', forts: [fort('f1')] } };
  // Инстанс B захватил форт (remote свежее), инстанс A просто «грязный» от чтения.
  const remote = {
    _allianceWorld: {
      seasonId: 's1',
      forts: [fort('f1', { ownerAllianceId: 'allyB', lastCapture: { at: 2000, allianceId: 'allyB' }, garrisonHp: 800, assaultCount: 2 })],
    },
  };
  const local = { _allianceWorld: { seasonId: 's1', forts: [fort('f1', { garrisonHp: 950 })] } }; // refreshFortState погонял реген
  const out = merge(local, remote, synced);
  const f = out._allianceWorld.forts.find((x) => x.id === 'f1');
  assert.equal(f.ownerAllianceId, 'allyB', 'владелец не откачен на null');
  assert.equal(f.assaultCount, 2 + (0 - 0), 'штурмы remote сохранены');
});

test('мир осад: урон гарнизону и вклады с двух инстансов — дельта', () => {
  const synced = { _allianceWorld: { seasonId: 's1', forts: [fort('f1', { garrisonHp: 1000, contributions: { u1: 100 } })] } };
  const remote = { _allianceWorld: { seasonId: 's1', forts: [fort('f1', { garrisonHp: 700, contributions: { u1: 100, u2: 250 } })] } };
  const local = { _allianceWorld: { seasonId: 's1', forts: [fort('f1', { garrisonHp: 900, contributions: { u1: 150 } })] } };
  const out = merge(local, remote, synced);
  const f = out._allianceWorld.forts.find((x) => x.id === 'f1');
  assert.equal(f.garrisonHp, 700 + (900 - 1000), 'урон A применился поверх remote');
  assert.equal(f.contributions.u1, 150, 'дельта u1');
  assert.equal(f.contributions.u2, 250, 'вклад u2 цел');
});

test('мир осад: вклады одного альянса с двух инстансов — дельта по полям объекта', () => {
  // Реальная форма вклада — { hpDamage, successfulAssaults } (не число, как в
  // старом фикстурном тесте выше): голый deltaCounter над объектом давал
  // Number(obj)=NaN→0, и вклад альянса, бившего форт с двух инстансов,
  // обнулялся целиком (БАГ 8: «урон частично теряется»).
  const synced = { _allianceWorld: { seasonId: 's1', forts: [fort('f1')] } };
  const remote = {
    _allianceWorld: {
      seasonId: 's1',
      forts: [fort('f1', { garrisonHp: 800, contributions: { allyX: { hpDamage: 200, successfulAssaults: 1 } } })],
    },
  };
  const local = {
    _allianceWorld: {
      seasonId: 's1',
      forts: [fort('f1', { garrisonHp: 900, contributions: { allyX: { hpDamage: 100, successfulAssaults: 1 } } })],
    },
  };
  const out = merge(local, remote, synced);
  const f = out._allianceWorld.forts.find((x) => x.id === 'f1');
  assert.deepEqual(f.contributions.allyX, { hpDamage: 300, successfulAssaults: 2 },
    'вклады двух инстансов сложились, а не обнулились');
  assert.equal(f.garrisonHp, 800 + (900 - 1000), 'HP форта — дельта обеих атак');
});

test('мир осад: попытки осады — минимальный остаток (больше потрачено)', () => {
  const synced = { _allianceWorld: { seasonId: 's1', forts: [fort('f1')] } };
  const remote = { _allianceWorld: { seasonId: 's1', forts: [fort('f1', { attackerAttempts: { u1: { count: 5, regenAt: 9000 } } })] } };
  const local = { _allianceWorld: { seasonId: 's1', forts: [fort('f1', { attackerAttempts: { u1: { count: 3, regenAt: 8000 } } })] } };
  const out = merge(local, remote, synced);
  const f = out._allianceWorld.forts.find((x) => x.id === 'f1');
  assert.equal(f.attackerAttempts.u1.count, 3, 'потраченные попытки не возвращаются');
  assert.equal(f.attackerAttempts.u1.regenAt, 8000);
});

test('мир осад: журналы идемпотентности — union по requestId', () => {
  const synced = { _allianceWorld: { seasonId: 's1', forts: [fort('f1')] } };
  const remote = { _allianceWorld: { seasonId: 's1', forts: [fort('f1', { processedSiege: { req_b: { ok: true } } })] } };
  const local = { _allianceWorld: { seasonId: 's1', forts: [fort('f1', { processedSiege: { req_a: { ok: true } } })] } };
  const out = merge(local, remote, synced);
  const f = out._allianceWorld.forts.find((x) => x.id === 'f1');
  assert.deepEqual(Object.keys(f.processedSiege).sort(), ['req_a', 'req_b']);
});

test('saveGameData: гильд-блоб пишется ДО профилей, провал blob не даёт записать профиль', async () => {
  // Контракт, закрывающий фейковый 200 доната: профиль с replay-кэшем НЕ
  // должен пережить упавшую запись blob'а.
  const fs = require('node:fs');
  const src = fs.readFileSync(require.resolve('../storage.js'), 'utf8');
  const fn = src.slice(src.indexOf('async function saveGameData'));
  const body = fn.slice(0, fn.indexOf('\n}\n'));
  const blobIdx = body.indexOf('await saveGuildsBlob(guilds');
  const usersIdx = body.indexOf('saves.push(saveUser(id, u))');
  assert.ok(blobIdx > 0 && usersIdx > 0, 'обе записи на месте');
  assert.ok(blobIdx < usersIdx, 'блоб первым — replay-кэш профиля не переживёт GUILD_BLOB_SAVE_FAILED');
  assert.match(body.slice(blobIdx, usersIdx), /GUILD_BLOB_SAVE_FAILED/);
});
