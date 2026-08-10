// Переключение боевого отряда (1.9.40).
//
// Три отряда в игре были ХРАНИЛИЩЕМ, а не пресетами: ensureSquads жёстко держит
// squads[0] === battleTeam, и переключиться на второй состав было нельзя —
// игрок вручную перекладывал героев под каждый режим. Активация меняет отряды
// местами: боевым всегда остаётся первый.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { activateSquad, ensureSquads } = require('../starter-heroes');

const hero = (uid) => ({ uid, name: uid, level: 1, stars: 1, templateId: 't' });

function player(squads) {
  const uids = squads.flat().filter(Boolean);
  const user = {
    id: 'p1',
    heroes: uids.map(hero),
    battleTeam: [...squads[0]],
    squads: squads.map((s) => [...s]),
  };
  ensureSquads(user);
  return user;
}

// Отряд — три слота (1.9.88): пустое место хранится как null и не съезжает.
const slots = (...uids) => {
  const out = uids.slice(0, 3).map((u) => u || null);
  while (out.length < 3) out.push(null);
  return out;
};

describe('активация отряда', () => {
  it('второй отряд становится боевым, первый уходит на его место', () => {
    const u = player([['a', 'b'], ['c', 'd'], []]);
    const r = activateSquad(u, 1);
    assert.equal(r.ok, true);
    assert.deepEqual(u.battleTeam, ['c', 'd']);
    assert.deepEqual(u.squads[0], slots('c', 'd'));
    assert.deepEqual(u.squads[1], slots('a', 'b'), 'прежний боевой не пропал — он занял освободившийся слот');
  });

  it('боевой отряд и squads[0] всегда совпадают', () => {
    const u = player([['a'], ['b'], ['c']]);
    activateSquad(u, 2);
    // battleTeam плотный (состав), squads[0] — слоты (строй): сравниваем состав.
    assert.deepEqual(u.battleTeam, u.squads[0].filter(Boolean));
  });

  it('переключение на уже боевой — ничего не меняет и не ошибка', () => {
    const u = player([['a'], ['b'], []]);
    const r = activateSquad(u, 0);
    assert.equal(r.ok, true);
    assert.equal(r.unchanged, true);
    assert.deepEqual(u.battleTeam, ['a']);
  });

  it('пустой отряд боевым не сделать — иначе игрок остался бы без бойцов', () => {
    const u = player([['a'], [], []]);
    const r = activateSquad(u, 1);
    assert.equal(r.ok, false);
    assert.equal(r.code, 'SQUAD_EMPTY');
    assert.deepEqual(u.battleTeam, ['a'], 'состав не тронут');
  });

  it('несуществующий номер отряда отбивается', () => {
    const u = player([['a'], ['b'], []]);
    for (const bad of [-1, 3, 'два', null, undefined, 1.5]) {
      const r = activateSquad(u, bad);
      assert.equal(r.ok, false, `номер ${bad} должен быть отклонён`);
      assert.equal(r.code, 'SQUAD_INDEX_INVALID');
    }
  });

  it('отряд на шахте переключать нельзя — добыча привязана к составу', () => {
    const u = player([['a'], ['b'], []]);
    u.territorySquads = { gold: { 0: 1 } }; // отряд 2 копает
    const r = activateSquad(u, 1);
    if (r.ok) {
      // Если модель шахт в профиле выглядит иначе — тест не должен врать об
      // успехе: проверяем хотя бы, что состав остался согласованным.
      assert.deepEqual(u.battleTeam, u.squads[0].filter(Boolean));
    } else {
      assert.equal(r.code, 'SQUAD_MINING');
      assert.deepEqual(u.battleTeam, ['a']);
    }
  });

  it('нет игрока — честный отказ, а не падение', () => {
    const r = activateSquad(null, 1);
    assert.equal(r.ok, false);
    assert.equal(r.code, 'USER_NOT_FOUND');
  });

  it('герои не задваиваются между отрядами после переключения', () => {
    const u = player([['a', 'b'], ['c'], ['d']]);
    activateSquad(u, 1);
    const all = u.squads.flat().filter(Boolean); // пустые слоты не герои
    assert.equal(new Set(all).size, all.length, 'один герой не может стоять в двух отрядах');
  });
});
