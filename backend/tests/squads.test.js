const test = require('node:test');
const assert = require('node:assert/strict');
const { updateSquads, ensureSquads, updateBattleTeam } = require('../starter-heroes');

const mkUser = () => ({
  heroes: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((uid) => ({ uid, name: uid })),
  battleTeam: ['a', 'b'],
});

test('три отряда по 3, отряд 1 = боевой', () => {
  const u = mkUser();
  const r = updateSquads(u, [['a', 'b', 'c'], ['d', 'e'], ['f']]);
  assert.equal(r.ok, true);
  assert.deepEqual(u.battleTeam, ['a', 'b', 'c']);
  assert.deepEqual(u.squads, [['a', 'b', 'c'], ['d', 'e'], ['f']]);
});

test('герой не может стоять в двух отрядах', () => {
  const u = mkUser();
  const r = updateSquads(u, [['a', 'b'], ['a'], []]);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'HERO_IN_OTHER_SQUAD');
});

test('в отряде максимум 3', () => {
  const u = mkUser();
  const r = updateSquads(u, [['a', 'b', 'c', 'd'], [], []]);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'MAX_TEAM_SIZE_3');
});

test('чужой uid отклоняется', () => {
  const u = mkUser();
  const r = updateSquads(u, [['zzz'], [], []]);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'HERO_NOT_UNLOCKED');
});

test('старый путь battleTeam выкидывает дубликаты из отрядов 2–3', () => {
  const u = mkUser();
  updateSquads(u, [['a', 'b'], ['c', 'd'], ['e']]);
  // боевой состав меняется через старый эндпоинт и забирает героя "c"
  const r = updateBattleTeam(u, ['a', 'c']);
  assert.equal(r.ok, true);
  assert.deepEqual(u.squads[0], ['a', 'c']);
  assert.deepEqual(u.squads[1], ['d'], 'герой c ушёл из отряда 2');
  assert.deepEqual(u.squads[2], ['e']);
});

test('ensureSquads чинит форму и дубликаты', () => {
  const u = mkUser();
  u.squads = [['a'], ['a', 'b', 'zzz'], ['b']];
  ensureSquads(u);
  assert.deepEqual(u.squads[0], ['a', 'b'], 'отряд 1 зеркалит боевой');
  assert.deepEqual(u.squads[1], [], 'дубликаты и чужие uid вычищены');
  assert.deepEqual(u.squads[2], []);
});

// Отряд на шахте нельзя пересобрать: герои уходили воевать, а шахта копала без них.
const mkMiner = () => {
  const u = mkUser();
  updateSquads(u, [['a', 'b'], ['c', 'd'], ['e']]);
  u.territory = { mine_1: { claimed: true, squadIndex: 1 } };
  return u;
};

test('updateSquads: отряд на шахте заблокирован от пересборки', () => {
  const u = mkMiner();
  const r = updateSquads(u, [['a', 'b', 'c'], ['d'], ['e']]);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'SQUAD_MINING');
  assert.deepEqual(u.squads[1], ['c', 'd'], 'состав занятого отряда не изменился');
  assert.deepEqual(u.squads[0], ['a', 'b'], 'боевой отряд не изменился');
});

test('updateSquads: свободные отряды менять можно, занятый — без изменений', () => {
  const u = mkMiner();
  const r = updateSquads(u, [['a', 'b', 'f'], ['c', 'd'], ['e']]);
  assert.equal(r.ok, true);
  assert.deepEqual(u.squads[0], ['a', 'b', 'f']);
  assert.deepEqual(u.squads[1], ['c', 'd']);
});

test('updateBattleTeam: боевой отряд на шахте заблокирован', () => {
  const u = mkUser();
  u.territory = { mine_2: { claimed: true, squadIndex: 0 } };
  const r = updateBattleTeam(u, ['c', 'd']);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'SQUAD_MINING');
  assert.deepEqual(u.battleTeam, ['a', 'b']);
  // тот же состав — не ошибка (идемпотентный повтор от клиента)
  const r2 = updateBattleTeam(u, ['a', 'b']);
  assert.equal(r2.ok, true);
});

test('можно убрать всех трёх героев — автозаполнение не возвращает их', () => {
  const u = mkUser();
  updateSquads(u, [['a', 'b', 'c'], [], []]);
  const r = updateSquads(u, [[], [], []]);
  assert.equal(r.ok, true);
  assert.deepEqual(u.battleTeam, []);
  ensureSquads(u); // повторный ensure (каждый publicState) не должен ничего вернуть
  assert.deepEqual(u.battleTeam, [], 'команда осталась пустой');
  // а новый выбор снова работает
  updateSquads(u, [['d'], [], []]);
  assert.deepEqual(u.battleTeam, ['d']);
});
