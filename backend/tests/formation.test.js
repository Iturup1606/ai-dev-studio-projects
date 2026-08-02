// Строй отряда (1.9.40).
//
// Единственным вводом игрока за весь бой было имя цели для фокуса. Порядок
// героев не значил ничего по двум причинам сразу: он терялся по дороге в бой
// (команда собиралась filter-ом по коллекции, а не по слотам), а центр строя
// выбирался автоматически по роли. В итоге 53 героя с ролями и кольцо
// контр-классов простаивали — игрок ставил троих сильнейших и жал «В бой».
//
// Тесты держат три вещи: расстановка доезжает до боя, у неё есть цена и выгода
// (передний живучее, но бьёт слабее), и тыл НЕ является бесплатным укрытием.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const f = require('../formation');

const hero = (uid, over = {}) => ({ uid, name: uid, stats: { sta: 100, str: 50 }, maxHp: 1000, curHp: 1000, role: 'attacker', ...over });

describe('расстановка доезжает до боя', () => {
  it('порядок берётся у СЛОТОВ игрока, а не у коллекции', () => {
    // Коллекция в одном порядке, отряд игрока — в другом.
    const heroes = [hero('a'), hero('b'), hero('c')];
    const ordered = f.orderByFormation(heroes, ['c', 'a', 'b']);
    assert.deepEqual(ordered.map((h) => h.uid), ['c', 'a', 'b']);
  });

  it('лишние герои коллекции в отряд не попадают', () => {
    const heroes = [hero('a'), hero('b'), hero('c'), hero('d')];
    assert.deepEqual(f.orderByFormation(heroes, ['b', 'd']).map((h) => h.uid), ['b', 'd']);
  });

  it('неизвестный uid не роняет сборку отряда', () => {
    const heroes = [hero('a')];
    assert.deepEqual(f.orderByFormation(heroes, ['a', 'нет-такого']).map((h) => h.uid), ['a']);
  });

  it('пустой вход не роняет', () => {
    assert.deepEqual(f.orderByFormation(null, null), []);
    assert.deepEqual(f.orderByFormation([], ['a']), []);
  });
});

describe('у места в строю есть цена и выгода', () => {
  const team = f.applyFormation([hero('front'), hero('mid'), hero('back')]);

  it('слоты проставлены по порядку', () => {
    assert.deepEqual(team.map((x) => x.formationSlot), [0, 1, 2]);
    assert.equal(f.isFront(team[0]), true);
    assert.equal(f.isFront(team[1]), false);
  });

  it('передний живучее — прибавка к выносливости и HP', () => {
    assert.ok(team[0].stats.sta > 100, 'выносливость переднего должна вырасти');
    assert.ok(team[0].maxHp > 1000, 'HP переднего должно вырасти вслед за ней');
    assert.equal(team[0].curHp, team[0].maxHp, 'боец выходит в бой полным');
  });

  it('передний бьёт слабее, тыл сильнее — это и есть размен', () => {
    assert.ok(team[0].formationDamageMult < 1, 'передний занят обороной');
    assert.ok(team[1].formationDamageMult > 1, 'тыл бьёт спокойно');
    assert.equal(team[1].formationDamageMult, team[2].formationDamageMult);
  });

  it('тыл живучести НЕ получает — иначе строй был бы бесплатным', () => {
    assert.equal(team[1].stats.sta, 100);
    assert.equal(team[1].maxHp, 1000);
  });

  it('отряд в сумме не становится сильнее — сила перераспределяется', () => {
    const sum = team.reduce((s, x) => s + x.formationDamageMult, 0);
    assert.ok(Math.abs(sum - 3) < 0.35, `суммарный множитель урона ${sum.toFixed(2)} — строй не должен быть прибавкой к мощи`);
  });

  it('пустой отряд не роняет', () => {
    assert.deepEqual(f.applyFormation([]), []);
    assert.deepEqual(f.applyFormation(null), []);
  });
});

describe('кого бьют', () => {
  const front = { ...hero('front'), formationSlot: 0, curHp: 800 };
  const back1 = { ...hero('b1'), formationSlot: 1, curHp: 300 };
  const back2 = { ...hero('b2'), formationSlot: 2, curHp: 500 };
  const live = [front, back1, back2];

  it('обычный боец всегда бьёт переднего', () => {
    const attacker = { role: 'attacker' };
    for (let i = 0; i < 50; i += 1) {
      assert.equal(f.pickByFormation(attacker, live, () => 0.99), front);
    }
  });

  it('ассасин прорывается в тыл и добивает самого слабого', () => {
    const assassin = { role: 'assassin' };
    const target = f.pickByFormation(assassin, live, () => 0.01); // бросок ниже шанса
    assert.equal(target, back1, 'в тылу выбирается самый слабый по HP');
  });

  it('ассасин прорывается НЕ всегда — иначе передний бесполезен', () => {
    const assassin = { role: 'assassin' };
    assert.equal(f.pickByFormation(assassin, live, () => 0.99), front);
  });

  it('передний пал — строй смыкается, бьют ближайший слот', () => {
    const target = f.pickByFormation({ role: 'attacker' }, [back1, back2], () => 0.99);
    assert.equal(target, back1, 'место переднего занимает ближайший по слоту');
  });

  it('тыла нет — все удары в передних', () => {
    const front2 = { ...hero('f2'), formationSlot: 0, curHp: 900 };
    const target = f.pickByFormation({ role: 'assassin' }, [front, front2], () => 0.01);
    assert.equal(target, front2, 'из передних выбирается самый крепкий');
  });

  it('отряд БЕЗ разметки строя решение не принимает — старое правило центра', () => {
    // Враги PvE слотов не имеют: без этой ветки любой боец считался бы
    // передним и правило «бьют центр» сломалось бы.
    const plain = [hero('x'), hero('y')];
    assert.equal(f.pickByFormation({ role: 'attacker' }, plain, () => 0.5), null);
  });

  it('пустой список целей не роняет', () => {
    assert.equal(f.pickByFormation({ role: 'attacker' }, [], () => 0.5), null);
    assert.equal(f.pickByFormation({ role: 'attacker' }, null, () => 0.5), null);
  });
});
