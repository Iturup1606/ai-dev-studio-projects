// Защитный отряд PvP (1.9.40).
//
// При нападении защищался БОЕВОЙ отряд — тот самый, которым игрок сам ходит в
// атаку. Развести состав под урон и под оборону было нельзя, а перестановка
// отряда под подземелье молча меняла защиту города на всю ночь.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const d = require('../defense-squad');

const player = (uids = ['a', 'b', 'c', 'd']) => ({
  id: 'p1',
  heroes: uids.map((uid) => ({ uid })),
});

describe('назначение защитников', () => {
  it('состав сохраняется в выбранном порядке — строй работает и в обороне', () => {
    const u = player();
    const r = d.updateDefenseSquad(u, ['c', 'a']);
    assert.equal(r.ok, true);
    assert.deepEqual(u.defenseSquad, ['c', 'a']);
  });

  it('чужого героя в защиту не поставить', () => {
    const u = player();
    const r = d.updateDefenseSquad(u, ['a', 'чужой']);
    assert.equal(r.ok, false);
    assert.equal(r.code, 'DEFENSE_HERO_INVALID');
  });

  it('больше трёх героев не берём', () => {
    const u = player(['a', 'b', 'c', 'd']);
    const r = d.updateDefenseSquad(u, ['a', 'b', 'c', 'd']);
    assert.equal(r.ok, false);
    assert.equal(r.code, 'DEFENSE_MAX_SIZE');
  });

  it('повторы схлопываются', () => {
    const u = player();
    d.updateDefenseSquad(u, ['a', 'a', 'b']);
    assert.deepEqual(u.defenseSquad, ['a', 'b']);
  });

  it('пустой список — это сброс к боевому отряду, а не ошибка', () => {
    const u = player();
    d.updateDefenseSquad(u, ['a']);
    const r = d.updateDefenseSquad(u, []);
    assert.equal(r.ok, true);
    assert.deepEqual(u.defenseSquad, []);
  });

  it('не список — отказ', () => {
    assert.equal(d.updateDefenseSquad(player(), 'a').code, 'DEFENSE_SHAPE');
    assert.equal(d.updateDefenseSquad(null, []).code, 'USER_NOT_FOUND');
  });
});

describe('кто реально обороняет', () => {
  it('защитный отряд собран — обороняет он', () => {
    const u = player();
    d.updateDefenseSquad(u, ['c', 'd']);
    assert.deepEqual(d.resolveDefenders(u, ['a', 'b']), ['c', 'd']);
  });

  it('защитный отряд пуст — обороняет боевой, как было до 1.9.40', () => {
    // Ради этого правила выкладка ничего не ломает существующим игрокам.
    const u = player();
    assert.deepEqual(d.resolveDefenders(u, ['a', 'b']), ['a', 'b']);
  });

  it('герой может стоять И в бою, И в защите — оборона никого не занимает', () => {
    const u = player();
    d.updateDefenseSquad(u, ['a', 'b']);
    assert.deepEqual(d.resolveDefenders(u, ['a', 'b']), ['a', 'b']);
  });

  it('проданный герой выпадает из защиты сам', () => {
    const u = player();
    d.updateDefenseSquad(u, ['a', 'b']);
    u.heroes = u.heroes.filter((h) => h.uid !== 'a');
    assert.deepEqual(d.resolveDefenders(u, ['x']), ['b']);
  });

  it('в защите не осталось никого — обороняет боевой', () => {
    const u = player();
    d.updateDefenseSquad(u, ['a']);
    u.heroes = [];
    assert.deepEqual(d.resolveDefenders(u, ['z']), ['z']);
  });
});

describe('состояние для интерфейса', () => {
  it('показывает, свой ли состав в защите', () => {
    const u = player();
    assert.equal(d.publicDefenseSquad(u).custom, false);
    d.updateDefenseSquad(u, ['a']);
    assert.equal(d.publicDefenseSquad(u).custom, true);
    assert.equal(d.publicDefenseSquad(u).max, d.MAX_DEFENSE_SQUAD);
  });
});
