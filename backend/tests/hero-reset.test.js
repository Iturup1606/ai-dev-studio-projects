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

describe('возврат от ФАКТИЧЕСКИ уплаченного (skillCrystalsSpent)', () => {
  // Роут прокачки копит реально списанные алмазы на герое. Возврат по ТЕКУЩЕЙ
  // скидке лаборатории искажал цену в обе стороны: после сезонного ролловера
  // (лаба = 1 ур.) сброс возвращал ~100% уплаченного со скидкой — карусель.
  const withLab = (level) => ({ buildings: { laboratoriya: { level } } });

  it('ролловер снёс лабораторию — возврат всё равно 75% от уплаченного', () => {
    // Прокачал навык 0→5 со скидкой 25% (лаба 20): уплачено X = Σcost×0.75.
    const { buildingDiscount } = require('../building-bonuses');
    const off = 1 - buildingDiscount(20);
    let spent = 0;
    for (let l = 0; l < 5; l += 1) spent += Math.round(skillUpgradeCost(l, 'crystals') * off);
    const h = hero({ skills: [{ slot: 1, level: 5 }], skillCrystalsSpent: spent });

    const refund = reset.skillsRefund(h, withLab(1)).crystals; // лаба снесена ролловером
    assert.equal(refund, Math.floor(spent * 0.75), 'ровно 75% от фактически уплаченного');
    // Старая формула (по ТЕКУЩЕЙ скидке 0%) вернула бы заметно больше — карусель.
    let fullPrice = 0;
    for (let l = 0; l < 5; l += 1) fullPrice += skillUpgradeCost(l, 'crystals');
    assert.ok(refund < Math.floor(fullPrice * 0.75), 'бесплатного сброса больше нет');
  });

  it('resetSkills обнуляет счётчик уплаченного — карусель закрыта', () => {
    // Значение записи берём реальным (полная цена трёх уровней): числа ниже
    // минимально возможной цены этих уровней подхватывает пол возврата.
    let spent = 0;
    for (let l = 0; l < 3; l += 1) spent += skillUpgradeCost(l, 'crystals');
    const h = hero({ skills: [{ slot: 1, level: 3 }], skillCrystalsSpent: spent });
    const refund = reset.resetSkills(h);
    assert.equal(refund.crystals, Math.floor(spent * 0.75));
    assert.equal(h.skillCrystalsSpent, 0, 'счётчик обнулён');
    assert.equal(reset.resetSkills(h).crystals, 0, 'повторный сброс того же героя не платит второй раз');
  });

  it('герой без поля (прокачан до учёта) — прежняя формула-фолбэк', () => {
    const legacy = hero({ skills: [{ slot: 1, level: 4 }] });
    assert.ok(reset.skillsRefund(legacy).crystals > Math.floor(100 * 0.75),
      'без поля считаем по ценам таблицы, как раньше');
  });

  it('обрывочная запись об оплате не режет возврат ниже пола', () => {
    // Жалоба владельца: «сброс обещает 75%, а отдаёт втрое меньше». Счётчик
    // уплаченного покрывает не все уровни — он появился позже прокачки и не
    // переезжает при слиянии дубликатов (уровни там берутся максимумом по
    // слоту). Пол — цена этих уровней с САМОЙ большой скидкой лаборатории:
    // дешевле их не купил бы никто.
    const { BUILDING_MAX_DISCOUNT } = require('../building-bonuses');
    const skills = [{ slot: 1, level: 4 }];
    const torn = hero({ skills, skillCrystalsSpent: 100 });
    let full = 0;
    for (let l = 0; l < 4; l += 1) full += Math.round(skillUpgradeCost(l, 'crystals') * (1 - BUILDING_MAX_DISCOUNT));
    assert.equal(reset.skillsRefund(torn).crystals, Math.floor(full * 0.75), 'возврат считается от пола, а не от обрывка');

    // Запись ВЫШЕ пола по-прежнему главнее: платил без скидки — вернём от
    // уплаченного, а не от минимальной цены.
    let honest = 0;
    for (let l = 0; l < 4; l += 1) honest += skillUpgradeCost(l, 'crystals');
    const paidFull = hero({ skills, skillCrystalsSpent: honest });
    assert.equal(reset.skillsRefund(paidFull).crystals, Math.floor(honest * 0.75));
  });
});
