const test = require('node:test');
const assert = require('node:assert/strict');
const { updateSquads, ensureSquads, updateBattleTeam } = require('../starter-heroes');

// Отряд — ТРИ СЛОТА, а не список (1.9.88): позиция значит строй, поэтому
// пустой слот хранится как null и остаётся на месте. Хелпер дополняет
// ожидания в тестах, чтобы читалось «a, b и пусто», а не [..., null].
const slots = (...uids) => {
  const out = uids.slice(0, 3).map((u) => u || null);
  while (out.length < 3) out.push(null);
  return out;
};

const mkUser = () => ({
  heroes: ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((uid) => ({ uid, name: uid })),
  battleTeam: ['a', 'b'],
});

test('три отряда по 3, отряд 1 = боевой', () => {
  const u = mkUser();
  const r = updateSquads(u, [['a', 'b', 'c'], ['d', 'e'], ['f']]);
  assert.equal(r.ok, true);
  assert.deepEqual(u.battleTeam, ['a', 'b', 'c']);
  assert.deepEqual(u.squads, [slots('a', 'b', 'c'), slots('d', 'e'), slots('f')]);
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
  assert.deepEqual(u.squads[0], slots('a', 'c'));
  assert.deepEqual(u.squads[1], slots(null, 'd'), 'герой c ушёл из отряда 2, слот d не сдвинулся');
  assert.deepEqual(u.squads[2], slots('e'));
});

test('ensureSquads чинит форму и дубликаты', () => {
  const u = mkUser();
  u.squads = [['a'], ['a', 'b', 'zzz'], ['b']];
  ensureSquads(u);
  assert.deepEqual(u.squads[0], slots('a', 'b'), 'отряд 1 зеркалит боевой');
  assert.deepEqual(u.squads[1], slots(), 'дубликаты и чужие uid вычищены');
  assert.deepEqual(u.squads[2], slots());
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
  assert.deepEqual(u.squads[1], slots('c', 'd'), 'состав занятого отряда не изменился');
  assert.deepEqual(u.squads[0], slots('a', 'b'), 'боевой отряд не изменился');
});

test('updateSquads: свободные отряды менять можно, занятый — без изменений', () => {
  const u = mkMiner();
  const r = updateSquads(u, [['a', 'b', 'f'], ['c', 'd'], ['e']]);
  assert.equal(r.ok, true);
  assert.deepEqual(u.squads[0], slots('a', 'b', 'f'));
  assert.deepEqual(u.squads[1], slots('c', 'd'));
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

// ── Строй: слот значит позицию (1.9.88, жалоба владельца) ─────────────────
// «Снял героя — место свободно, ничего не двигается». Раньше отряд хранился
// плотным списком: убрал танка из переднего слота — маг вставал под удар.

test('снятие переднего героя НЕ двигает остальных', () => {
  const u = mkUser();
  updateSquads(u, [['a', 'b', 'c'], [], []]);
  const r = updateSquads(u, [[null, 'b', 'c'], [], []]);
  assert.equal(r.ok, true);
  assert.deepEqual(u.squads[0], slots(null, 'b', 'c'), 'b и c остались на своих местах');
  assert.deepEqual(u.activeSquad, slots(null, 'b', 'c'), 'строй тот же и в боевом отряде');
  assert.deepEqual(u.battleTeam, ['b', 'c'], 'бою нужен состав, а не дырки');
});

test('дырка переживает перечитывание профиля', () => {
  // ensureSquads зовётся на каждом publicState — раньше он схлопывал слоты
  // обратно к началу, и строй «чинился» сам собой между запросами.
  const u = mkUser();
  updateSquads(u, [[null, 'b', null], [], []]);
  ensureSquads(u);
  ensureSquads(u);
  assert.deepEqual(u.squads[0], slots(null, 'b'), 'герой остался в тылу');
  assert.deepEqual(u.battleTeam, ['b']);
});

test('в освободившийся слот можно поставить другого героя', () => {
  const u = mkUser();
  updateSquads(u, [['a', 'b', 'c'], [], []]);
  updateSquads(u, [[null, 'b', 'c'], [], []]);
  const r = updateSquads(u, [['d', 'b', 'c'], [], []]);
  assert.equal(r.ok, true);
  assert.deepEqual(u.squads[0], slots('d', 'b', 'c'));
});

test('активация отряда сохраняет строй, а не только состав', () => {
  const { activateSquad } = require('../starter-heroes');
  const u = mkUser();
  updateSquads(u, [['a'], [null, 'd', 'e'], []]);
  const r = activateSquad(u, 1);
  assert.equal(r.ok, true);
  assert.deepEqual(u.squads[0], slots(null, 'd', 'e'), 'передний слот так и остался пустым');
  assert.deepEqual(u.battleTeam, ['d', 'e']);
});

test('перестановка внутри отряда на шахте разрешена — состав тот же', () => {
  // Шахте важно, КТО копает; строй на добычу не влияет, запрещать нечего.
  const u = mkUser();
  updateSquads(u, [['a', 'b'], ['c', 'd'], ['e']]);
  u.territory = { mine_1: { claimed: true, squadIndex: 1 } };
  const r = updateSquads(u, [['a', 'b'], ['d', 'c'], ['e']]);
  assert.equal(r.ok, true);
  assert.deepEqual(u.squads[1], slots('d', 'c'));
});
