// Сброс прокачки героя (1.9.87, постановка владельца).
//
// Зачем он вообще: на рынок пускаем только чистых героев, значит нужен откат,
// иначе прокачал — потерял возможность продать навсегда.
//
// Тесты стерегут ДЕНЬГИ и валюту. Ошибка в ставке возврата или в валюте — это
// не косметика: сброс становится обменником, а прокачка бесплатной песочницей.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const reset = require('../hero-reset');
const { heroLevelUpCost, skillUpgradeCost } = require('../economy');
const { heroLevelUpWood } = require('../hero-progression');
const { upgradeCostFor, defaultStatLevels } = require('../hero-stats');

const hero = (over = {}) => ({
  uid: 'h1', rarity: 'mythic', stars: 3, level: 1, skills: [], statLevels: {}, ...over,
});

describe('чистый герой', () => {
  it('свежий герой считается чистым', () => {
    assert.equal(reset.isUntouched(hero()), true);
    assert.equal(reset.isUntouched(hero({ statLevels: defaultStatLevels() })), true);
  });

  it('любое вложение снимает чистоту', () => {
    assert.equal(reset.isUntouched(hero({ level: 2 })), false);
    assert.equal(reset.isUntouched(hero({ skills: [{ slot: 1, level: 1 }] })), false);
    assert.equal(reset.isUntouched(hero({ statLevels: { attack: 2 } })), false);
    assert.equal(reset.isUntouched(hero({ expertise: { str: 1 } })), false);
    assert.equal(reset.isUntouched(null), false);
  });

  it('навык нулевого уровня — это не прокачка', () => {
    // Слоты навыков есть у всех героев с рождения; чистоту снимает уровень.
    assert.equal(reset.isUntouched(hero({ skills: [{ slot: 1, level: 0 }] })), true);
  });
});

describe('возврат за уровни', () => {
  it('75% от суммы ВСЕХ переходов, а не от цены последнего', () => {
    const h = hero({ level: 5 });
    let spent = 0;
    for (let l = 1; l < 5; l += 1) spent += heroLevelUpCost(l);
    assert.equal(reset.levelRefund(h).gold, Math.floor(spent * 0.75));
  });

  it('дерево возвращается тоже — уровни стоят и его', () => {
    const h = hero({ level: 5 });
    let wood = 0;
    for (let l = 1; l < 5; l += 1) wood += heroLevelUpWood(heroLevelUpCost(l));
    assert.equal(reset.levelRefund(h).wood, Math.floor(wood * 0.75));
  });

  it('за первый уровень не возвращается ничего', () => {
    assert.equal(reset.levelRefund(hero({ level: 1 })).gold, 0);
    assert.equal(reset.levelRefund(hero({ level: 1 })).wood, 0);
  });

  it('сброс обнуляет уровень и отдаёт ровно посчитанное', () => {
    const h = hero({ level: 5 });
    const expected = reset.levelRefund(h);
    assert.deepEqual(reset.resetLevel(h), expected);
    assert.equal(h.level, 1);
    assert.equal(reset.levelRefund(h).gold, 0, 'второй сброс не платит');
  });
});

describe('возврат за навыки', () => {
  it('только алмазы — золотого пути у навыков нет', () => {
    // Владелец: «навыки качаются только за алмазы». Вернуть золотом значило бы
    // сделать из сброса обменник золота на премиум-валюту.
    const r = reset.skillsRefund(hero({ skills: [{ slot: 1, level: 3 }] }));
    assert.deepEqual(Object.keys(r), ['crystals']);
    assert.ok(r.crystals > 0);
  });

  it('считает по всем слотам и всем уровням', () => {
    const h = hero({ skills: [{ slot: 1, level: 2 }, { slot: 2, level: 3 }] });
    let spent = 0;
    for (const lvl of [2, 3]) {
      for (let l = 0; l < lvl; l += 1) spent += skillUpgradeCost(l, 'crystals');
    }
    assert.equal(reset.skillsRefund(h).crystals, Math.floor(spent * 0.75));
  });

  it('сброс обнуляет уровни навыков, слоты остаются', () => {
    const h = hero({ skills: [{ slot: 1, name: 'Удар', level: 4 }] });
    reset.resetSkills(h);
    assert.equal(h.skills.length, 1);
    assert.equal(h.skills[0].level, 0);
    assert.equal(h.skills[0].name, 'Удар', 'сам навык не теряется');
  });
});

describe('возврат за улучшения характеристик', () => {
  it('считает по таблице улучшений', () => {
    const base = defaultStatLevels();
    const h = hero({ statLevels: { ...base, attack: base.attack + 3 } });
    let spent = 0;
    for (let l = base.attack; l < base.attack + 3; l += 1) {
      spent += upgradeCostFor('attack', l)?.crystals || 0;
    }
    assert.equal(reset.statLevelsRefund(h).crystals, Math.floor(spent * 0.75));
  });

  it('сброс возвращает базовые уровни', () => {
    const h = hero({ statLevels: { attack: 9, health: 4 } });
    reset.resetStatLevels(h);
    assert.deepEqual(h.statLevels, defaultStatLevels());
  });

  it('легаси-экспертиза обнуляется вместе с улучшениями', () => {
    // Иначе mergeHeroExpertise при следующем чтении профиля вернёт те же
    // уровни обратно: алмазы отданы, прокачка осталась.
    const h = hero({ expertise: { str: 8, agi: 2 } });
    reset.resetStatLevels(h);
    assert.deepEqual(h.expertise, { str: 0, agi: 0 });
    assert.equal(reset.isUntouched(h), true);
  });
});

describe('скидки: возвращаем уплаченное, а не прейскурант', () => {
  // Уровни дешевеют от исследования «обучение», навыки — от лаборатории
  // (потолок 25%). Считать возврат по базовой цене — значит при максимальной
  // скидке отдавать обратно всё уплаченное: прокачка стала бы каруселью.
  const withLab = (level) => ({ buildings: { laboratoriya: { level } } });

  it('лаборатория уменьшает возврат за навыки', () => {
    const h = hero({ skills: [{ slot: 1, level: 5 }] });
    const plain = reset.skillsRefund(h).crystals;
    const discounted = reset.skillsRefund(h, withLab(12)).crystals;
    assert.ok(discounted < plain, `${discounted} < ${plain}`);
  });

  it('возврат никогда не превышает уплаченного', () => {
    // Главное свойство. Проверяем на всей сетке уровней лаборатории.
    const h = hero({ skills: [{ slot: 1, level: 6 }] });
    for (const lab of [1, 5, 10, 15, 20, 30]) {
      const user = withLab(lab);
      const { crystals: back } = reset.skillsRefund(h, user);
      // Сколько игрок отдал бы по тем же ценам, что берёт /api/hero/skill/upgrade.
      const { buildingDiscount } = require('../building-bonuses');
      const off = 1 - buildingDiscount(lab);
      let paid = 0;
      for (let l = 0; l < 6; l += 1) paid += Math.round(skillUpgradeCost(l, 'crystals') * off);
      assert.ok(back <= paid, `лаба ${lab}: вернули ${back}, платили ${paid}`);
      assert.ok(back >= Math.floor(paid * 0.74), `лаба ${lab}: возврат не должен схлопываться`);
    }
  });

  it('профиль без построек не роняет расчёт', () => {
    assert.ok(reset.skillsRefund(hero({ skills: [{ slot: 1, level: 2 }] }), {}).crystals > 0);
    assert.ok(reset.levelRefund(hero({ level: 3 }), null).gold > 0);
  });
});

describe('ставка возврата', () => {
  it('четверть остаётся плата за передумал', () => {
    assert.equal(reset.REFUND_RATE, 0.75);
  });

  it('остаток округляется ВНИЗ — в пользу игры, не игрока', () => {
    // На тысячах сбросов округление вверх утекало бы деньгами из ниоткуда.
    const h = hero({ level: 2 });
    const cost = heroLevelUpCost(1);
    assert.equal(reset.levelRefund(h).gold, Math.floor(cost * 0.75));
    assert.ok(reset.levelRefund(h).gold <= cost * 0.75);
  });

  it('сводка показывает всё до нажатия', () => {
    // Игрок должен видеть цену решения заранее, а не после отката.
    const h = hero({ level: 5, skills: [{ slot: 1, level: 2 }], statLevels: { attack: 4 } });
    const s = reset.resetSummary(h);
    assert.equal(s.refundRate, 0.75);
    assert.equal(s.untouched, false);
    assert.equal(s.level.current, 5);
    assert.equal(s.skills.total, 2);
    assert.ok(s.level.refund.gold > 0);
    assert.ok(s.skills.refund.crystals > 0);
    assert.ok(s.statLevels.refund.crystals > 0);
  });

  it('сводка чистого героя обещает ноль', () => {
    const s = reset.resetSummary(hero());
    assert.equal(s.untouched, true);
    assert.equal(s.level.refund.gold, 0);
    assert.equal(s.skills.refund.crystals, 0);
    assert.equal(s.statLevels.refund.crystals, 0);
  });
});
