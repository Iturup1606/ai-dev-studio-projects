// БАГ 8: осада территорий — урон сбрасывался, попытки возвращались,
// а merge двух инстансов давал альянсу 3 обычных замка при лимите 2
// («один альянс занял 3 территории без центральной»).
//
// Здесь три инварианта:
// 1. Dirty-гейт мира: несохранённые мутации (урон, потраченные попытки)
//    refresh blob'а НЕ затирает — syncAllianceWorldFromRemote отказывает.
// 2. После сохранения refresh принимается, вклады обеих сторон живут.
// 3. Лимит владения (2 обычных + трон) держится и после merge, и на
//    загрузке старого blob (самозалечивание).
const test = require('node:test');
const assert = require('node:assert/strict');

const alliance = require('../alliance');
const { mergeGuildStates } = require('../storage');

const GUILD = { id: 'ally_a', name: 'A', ownerId: 'u1', members: ['u1'] };
const FORT = 'blood_crossroads';

const clone = (x) => JSON.parse(JSON.stringify(x));
const fortOf = (world, id) => world.forts.find((f) => f.id === id);
const ownedBy = (world, allianceId) => world.forts.filter((f) => f.ownerAllianceId === allianceId && !f.throne);

function ownFort(world, id, allianceId, at) {
  const f = fortOf(world, id);
  f.ownerAllianceId = allianceId;
  f.lastCapture = { at, winnerAllianceId: allianceId, ranking: [] };
}

test('атака территории → урон и потраченная попытка переживают refresh blob', () => {
  alliance.loadAllianceWorld(null);
  const staleBlob = clone(alliance.exportAllianceWorld()); // blob ДО атаки

  const start = alliance.startFortAttack(alliance.ensureAllianceGuild({ ...GUILD }), FORT, 'u1');
  assert.equal(start.ok, true, start.error);
  const dealt = alliance.applyFortDamage(FORT, 'ally_a', 'u1', 500, { successful: true });
  assert.ok(dealt.damage > 0, 'урон применён');

  const after = fortOf(alliance.exportAllianceWorld(), FORT);
  const hpAfterAttack = after.garrisonHp;
  const attemptsAfterAttack = after.attackerAttempts?.u1?.count;
  assert.ok(attemptsAfterAttack < 5, 'попытка списана');

  // Refresh со СТАРЫМ blob (другой инстанс записал версию без нашей атаки):
  // раньше затирал урон и возвращал попытку — цикл «бить можно, прогресса нет».
  const synced = alliance.syncAllianceWorldFromRemote(staleBlob);
  assert.equal(synced, false, 'грязный мир refresh не затирает');
  const kept = fortOf(alliance.exportAllianceWorld(), FORT);
  assert.equal(kept.garrisonHp, hpAfterAttack, 'урон сохранён после refresh');
  assert.equal(kept.attackerAttempts?.u1?.count, attemptsAfterAttack, 'потраченная попытка не вернулась');
});

test('после сохранения refresh принимается, вклады обеих сторон живут', () => {
  alliance.loadAllianceWorld(null);
  const g = alliance.ensureAllianceGuild({ ...GUILD });
  alliance.startFortAttack(g, FORT, 'u1');
  alliance.applyFortDamage(FORT, 'ally_a', 'u1', 500, { successful: true });
  const exported = clone(alliance.exportAllianceWorld());

  // «Сохранили»: мир перезагружен из экспортированного blob — он синхронный.
  alliance.loadAllianceWorld(exported);

  // Remote: тот же мир + вклад другого альянса (записан соседним инстансом).
  const remote = clone(exported);
  const rf = fortOf(remote, FORT);
  rf.contributions.ally_b = { hpDamage: 300, successfulAssaults: 1 };
  rf.garrisonHp -= 300;

  assert.equal(alliance.syncAllianceWorldFromRemote(remote), true, 'чистый мир принимает refresh');
  const world = fortOf(alliance.exportAllianceWorld(), FORT);
  assert.equal(world.contributions.ally_b.hpDamage, 300, 'чужой вклад доехал');
  assert.ok(world.contributions.ally_a?.hpDamage > 0, 'наш вклад не потерян');
});

test('merge двух инстансов не даёт альянсу 3 обычных замка (лимит 2 + трон)', () => {
  alliance.loadAllianceWorld(null);
  const base = clone(alliance.exportAllianceWorld());

  // Инстанс A захватил frost_spire и ash_bastion; инстанс B (со своей копии)
  // — frost_spire и violet_pagoda. По отдельности кап везде соблюдён,
  // а вместе — 3 обычных замка: жалоба «заняли 3 территории без центральной».
  const worldA = clone(base);
  const worldB = clone(base);
  ownFort(worldA, 'frost_spire', 'ally_a', 1_000_000);
  ownFort(worldA, 'ash_bastion', 'ally_a', 1_001_000);
  ownFort(worldB, 'frost_spire', 'ally_a', 1_000_000);
  ownFort(worldB, 'violet_pagoda', 'ally_a', 1_001_000);

  const merged = mergeGuildStates(worldA, worldB, base, '_allianceWorld');
  const owned = ownedBy(merged, 'ally_a');
  assert.ok(owned.length <= 2, `после merge не больше 2 обычных замков, а не ${owned.length}`);
});

test('blob с 3 обычными замками лечится при загрузке мира', () => {
  alliance.loadAllianceWorld(null);
  const blob = clone(alliance.exportAllianceWorld());
  ownFort(blob, 'frost_spire', 'ally_a', 1_000_000);
  ownFort(blob, 'ash_bastion', 'ally_a', 1_001_000);
  ownFort(blob, 'violet_pagoda', 'ally_a', 1_002_000);

  alliance.loadAllianceWorld(blob);
  const world = alliance.exportAllianceWorld();
  const owned = ownedBy(world, 'ally_a');
  assert.equal(owned.length, 2, 'инвариант восстановлен — 2 обычных замка');
  assert.equal(fortOf(world, 'frost_spire').ownerAllianceId, null,
    'отпущен самый старый по времени захвата');
});
