// Слияние ради звёзд: правила и защита героев (2.0.21, ТЗ владельца).
//
// Звезда теперь стоит два компонента: дубликаты И «любых других» героев. Первая
// звезда просит одного такого же и одного ЛЕГЕНДАРНОГО, вторая — двоих
// одинаковых и двоих любых.
//
// Главное в этом файле — не формула, а защита. Слияние сжигает героев
// безвозвратно, и по требованию владельца в жертвы годится только тот, кого
// игрок заведомо не растил: без звёзд, без прокачки, без вещей и не в отряде.
// Сжечь легендарку, которую человек выбивал неделю, нельзя — откатить нечем.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const f = require('../hero-fusion');

const clean = (extra = {}) => ({ uid: 'h1', templateId: 'tpl', name: 'Рекрут', stars: 1, level: 1, ...extra });
const user = (extra = {}) => ({ heroes: [], battleTeam: [], activeSquad: [], ...extra });

describe('цена звезды', () => {
  it('первая звезда: один такой же и один той же редкости', () => {
    const r = f.fusionRequirements(1, 'legendary');
    assert.equal(r.sameHeroes, 1);
    assert.equal(r.otherHeroes, 1);
    assert.equal(r.otherRarity, 'legendary');
  });

  it('вторая звезда: двое одинаковых и двое той же редкости', () => {
    const r = f.fusionRequirements(2, 'epic');
    assert.equal(r.sameHeroes, 2);
    assert.equal(r.otherHeroes, 2);
    // 2.0.21 (замечание владельца): требование редкости действует на ВСЕХ
    // звёздах, а не только на первой. Иначе легендарка растёт за счёт обычных
    // новичков, которых у игрока десятки, и звезда ничего не стоит.
    assert.equal(r.otherRarity, 'epic', 'у эпика жертвы должны быть эпическими');
  });

  it('редкость жертвы всегда равна редкости улучшаемого героя', () => {
    for (const rarity of ['legendary', 'epic', 'rare', 'common']) {
      assert.equal(f.fusionRequirements(3, rarity).otherRarity, rarity);
    }
  });

  it('лестница растёт вместе со звездой', () => {
    assert.equal(f.fusionRequirements(3).sameHeroes, 3);
    assert.equal(f.fusionRequirements(4).otherHeroes, 4);
  });
});

describe('кого можно отдать в слияние', () => {
  it('чистого новичка — можно', () => {
    assert.equal(f.canSacrifice(clean(), user()).ok, true);
  });

  it('героя со звёздами — нельзя', () => {
    assert.equal(f.canSacrifice(clean({ stars: 2 }), user()).reason, 'HAS_STARS');
  });

  it('прокачанного по уровню — нельзя', () => {
    assert.equal(f.canSacrifice(clean({ level: 12 }), user()).reason, 'HAS_LEVELS');
  });

  it('с купленными характеристиками — нельзя', () => {
    const hero = clean({ statLevels: { attack: 7 } });
    assert.equal(f.canSacrifice(hero, user()).reason, 'HAS_UPGRADES');
  });

  it('с надетой вещью — нельзя', () => {
    assert.equal(f.canSacrifice(clean({ gear: { weapon: 'eq_1' } }), user()).reason, 'HAS_GEAR');
  });

  it('стоящего в боевом отряде — нельзя', () => {
    assert.equal(f.canSacrifice(clean(), user({ battleTeam: ['h1'] })).reason, 'IN_SQUAD');
  });

  it('самого улучшаемого героя — нельзя', () => {
    // Иначе игрок сожжёт того, кого пытается улучшить.
    assert.equal(f.canSacrifice(clean(), user(), { targetUid: 'h1' }).reason, 'SAME_HERO');
  });

  it('у каждой причины отказа есть текст для игрока', () => {
    // «Нельзя» без объяснения читается как поломка игры.
    for (const reason of ['HAS_STARS', 'HAS_LEVELS', 'HAS_UPGRADES', 'HAS_GEAR', 'IN_SQUAD', 'SAME_HERO']) {
      assert.ok(f.SACRIFICE_REASONS[reason], `нет текста для ${reason}`);
    }
  });
});

describe('списки для окна выбора', () => {
  it('дубликаты и остальные идут раздельно, растившиеся не попадают никуда', () => {
    const target = { uid: 'target', templateId: 'tpl' };
    const u = user({
      heroes: [
        { uid: 'a', templateId: 'tpl', stars: 1, level: 1 },              // дубликат, чистый
        { uid: 'b', templateId: 'other', stars: 1, level: 1 },            // другой, чистый
        { uid: 'c', templateId: 'tpl', stars: 3, level: 1 },              // дубликат со звёздами
        { uid: 'd', templateId: 'other', level: 20 },                     // прокачанный
        { uid: 'e', templateId: 'other', stars: 1, level: 1, gear: { weapon: 'x' } }, // со шмоткой
      ],
      battleTeam: [],
    });
    const { same, others } = f.fusionCandidates(u, target);
    assert.deepEqual(same.map((h) => h.uid), ['a']);
    assert.deepEqual(others.map((h) => h.uid), ['b']);
  });
});
