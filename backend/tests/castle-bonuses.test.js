// Бонусы замка показываются по тем же формулам, по которым игра считает (1.9.43).
//
// Жалоба игрока со скриншотом: «Отображаются старые бонусы. На текущий момент
// вы изменили кузницу и шахты, цифры совершенно другие». Так и было: панель
// «Бонусы замка» держала СВОЮ копию формул, и копия отстала от баланса —
// добыча по постоянным +45% за уровень (рост стал затухающим в 1.9.38) и
// скидка кузницы по 4% за уровень (игра берёт buildingDiscount с 1.9.13).
//
// Тесты держат ровно это: значение из панели обязано совпадать с тем, что
// возвращает боевая функция, а не с числом, переписанным в другое место.
const { describe, it } = require('node:test');
const assert = require('node:assert');

const { publicCastleBonuses, buildingDiscount } = require('../building-bonuses');
const { resourceProductionPerHour } = require('../economy');

const userWith = (levels) => ({
  buildings: Object.fromEntries(Object.entries(levels).map(([k, v]) => [k, { level: v }])),
});

describe('бонусы замка совпадают с боевыми формулами', () => {
  it('добыча берётся из resourceProductionPerHour, а не из своей степени', () => {
    const u = userWith({ gold_mine: 10, sawmill: 13, quarry: 13, iron_mine: 12 });
    const b = publicCastleBonuses(u);
    assert.strictEqual(b.gold_mine.rate, Math.round(resourceProductionPerHour(u.buildings, 'gold')));
    assert.strictEqual(b.sawmill.rate, Math.round(resourceProductionPerHour(u.buildings, 'wood')));
    assert.strictEqual(b.quarry.rate, Math.round(resourceProductionPerHour(u.buildings, 'stone')));
    assert.strictEqual(b.iron_mine.rate, Math.round(resourceProductionPerHour(u.buildings, 'iron')));
  });

  it('старая формула добычи (постоянные +45%) больше не воспроизводится', () => {
    // Ровно числа со скриншота игрока: лесопилка 13 уровня обещала 259 142/час.
    const stale = Math.round(3000 * Math.pow(1.45, 13 - 1));
    const b = publicCastleBonuses(userWith({ sawmill: 13 }));
    assert.strictEqual(stale, 259142, 'контроль: это и было на экране у игрока');
    assert.notStrictEqual(b.sawmill.rate, stale);
    assert.ok(b.sawmill.rate < stale / 2, `панель завышала добычу более чем вдвое (было ${stale}, стало ${b.sawmill.rate})`);
  });

  it('скидка кузницы — buildingDiscount, а не 4% за уровень', () => {
    const b = publicCastleBonuses(userWith({ kuznitsa: 10 }));
    assert.strictEqual(b.kuznitsa.pct, Math.round(buildingDiscount(10) * 100));
    assert.strictEqual(b.kuznitsa.pct, 12, '10 уровень ≈ 11.8%, а не 36% как показывали');
  });

  it('цена навыка на экране героя считается той же скидкой, что списывают', () => {
    // До 1.9.43 hero-progression.js имел собственную формулу (4% за уровень,
    // потолок 60%), а списывал сервер по buildingDiscount (потолок 25%): экран
    // героя обещал прокачку навыка дешевле, чем брали на деле — на 10 уровне
    // лаборатории показывали −40% при настоящих −11.8%.
    const { heroProgressionCosts } = require('../hero-progression');
    const { skillUpgradeCostOptions } = require('../economy');
    const lab = 10;
    const user = userWith({ laboratoriya: lab });
    const hero = { level: 5, skills: [{ slot: 0, level: 1, unlockLevel: 1 }] };

    const shown = heroProgressionCosts(hero, user).skillCosts[0];
    const base = skillUpgradeCostOptions(1);
    const charged = Math.round(base.crystals * (1 - buildingDiscount(lab)));

    assert.strictEqual(shown.crystals, charged, 'показанная цена обязана совпасть со списываемой');
    const stale = Math.round(base.crystals * (1 - Math.min(0.6, lab * 0.04)));
    assert.notStrictEqual(shown.crystals, stale, 'старая формула лаборатории не должна вернуться');
  });

  it('бонусы, которые не менялись, остаются прежними', () => {
    // Со скриншота игрока: казарма 9 → +27% урона и +45% HP, академия 5 → +30%,
    // арена 5 → +20%, сокровищница 5 → +12%. Эти четыре были верны.
    const b = publicCastleBonuses(userWith({
      kazarma: 9, akademiya: 5, arena: 5, sokrovischnitsa: 5,
    }));
    assert.deepStrictEqual(b.kazarma, { level: 9, dmg: 27, hp: 45 });
    assert.strictEqual(b.akademiya.xp, 30);
    assert.strictEqual(b.arena.pct, 20);
    assert.strictEqual(b.sokrovischnitsa.pct, 12);
  });

  it('пустой профиль не роняет расчёт', () => {
    const b = publicCastleBonuses({});
    assert.strictEqual(b.kazarma.level, 1);
    assert.strictEqual(b.kuznitsa.pct, 0, 'на 1 уровне скидки нет');
    assert.ok(b.gold_mine.rate > 0);
  });
});
