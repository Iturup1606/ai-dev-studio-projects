// «Апгрейд» в рюкзаке (1.9.80): кому предмет улучшит слот и что можно продать.
//
// Смысл механики в том, что подсказка НЕ повторяет «дороже = лучше»: бонус
// снаряжения считается от статов носителя, поэтому один меч по-разному сядет
// на разных героев. Тесты держат именно это, а не арифметику вычитания.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { backpackUpgrades, wearerOfItem } = require('../backpack-upgrades');

const SLOTS = { sword_a: 'weapon', sword_b: 'weapon', helm_a: 'head', ring_a: 'ring' };
const slotOf = (uid) => SLOTS[uid] || null;

/** Мощь предмета = базовая ценность × множитель носителя. */
const POWER = { sword_a: 100, sword_b: 160, helm_a: 40, ring_a: 30 };
const mkPower = (heroMult = {}) => (uid, hero) => {
  if (POWER[uid] == null) return null;
  return POWER[uid] * (heroMult[hero.uid] ?? 1);
};

const hero = (uid, name, gear = {}) => ({ uid, name, gear });

describe('апгрейд в рюкзаке', () => {
  it('предмет уходит тому, кому даст больше всего мощи', () => {
    const heroes = [hero('h1', 'Аврок', { weapon: 'sword_a' }), hero('h2', 'Вдова')];
    // На h2 тот же меч сидит вдвое лучше — подсказка обязана указать на него,
    // хотя у h1 «прирост» тоже положительный.
    const r = backpackUpgrades({
      heroes, items: ['sword_b'], slotOf, itemPowerFor: mkPower({ h2: 2 }),
    });
    assert.equal(r.upgrades.sword_b.heroUid, 'h2');
    assert.equal(r.upgrades.sword_b.delta, 320, 'у h2 слот пуст: весь вклад предмета');
  });

  it('сравнивается только со своим слотом, а не с лучшим предметом вообще', () => {
    const heroes = [hero('h1', 'Аврок', { weapon: 'sword_b', head: null })];
    const r = backpackUpgrades({ heroes, items: ['helm_a'], slotOf, itemPowerFor: mkPower() });
    assert.ok(r.upgrades.helm_a, 'шлем слабее меча, но слот у него свой и он пуст');
    assert.equal(r.upgrades.helm_a.slot, 'head');
    assert.equal(r.upgrades.helm_a.replaces, null);
  });

  it('слабее надетого — не апгрейд, а хлам', () => {
    const heroes = [hero('h1', 'Аврок', { weapon: 'sword_b' })];
    const r = backpackUpgrades({ heroes, items: ['sword_a'], slotOf, itemPowerFor: mkPower() });
    assert.equal(r.upgrades.sword_a, undefined);
    assert.deepEqual(r.junk, ['sword_a']);
  });

  it('замена показывает, что именно вытеснит', () => {
    const heroes = [hero('h1', 'Аврок', { weapon: 'sword_a' })];
    const r = backpackUpgrades({ heroes, items: ['sword_b'], slotOf, itemPowerFor: mkPower() });
    assert.equal(r.upgrades.sword_b.replaces, 'sword_a');
    assert.equal(r.upgrades.sword_b.delta, 60);
  });

  it('надетый предмет не предлагается как улучшение самого себя', () => {
    const heroes = [hero('h1', 'Аврок', { weapon: 'sword_b' })];
    const r = backpackUpgrades({ heroes, items: ['sword_b'], slotOf, itemPowerFor: mkPower() });
    assert.equal(r.upgrades.sword_b, undefined);
    assert.deepEqual(r.junk, [], 'надетое — не хлам, его нельзя продавать пачкой');
    assert.deepEqual(r.equipped.sword_b, { heroUid: 'h1', heroName: 'Аврок', slot: 'weapon' });
  });

  it('равная мощь апгрейдом не считается — иначе список никогда не пустеет', () => {
    const heroes = [hero('h1', 'Аврок', { weapon: 'sword_a' })];
    const r = backpackUpgrades({
      heroes, items: ['sword_b'], slotOf, itemPowerFor: () => 100,
    });
    assert.equal(r.upgrades.sword_b, undefined);
    assert.deepEqual(r.junk, ['sword_b']);
  });

  it('без героев всё в рюкзаке — хлам, и это не падение', () => {
    const r = backpackUpgrades({ heroes: [], items: ['sword_a'], slotOf, itemPowerFor: mkPower() });
    assert.deepEqual(r.junk, ['sword_a']);
  });

  it('неизвестный предмет пропускается, а не ломает расчёт', () => {
    const heroes = [hero('h1', 'Аврок')];
    const r = backpackUpgrades({
      heroes, items: ['ghost', 'sword_a'], slotOf, itemPowerFor: mkPower(),
    });
    assert.equal(r.upgrades.ghost, undefined);
    assert.ok(r.upgrades.sword_a, 'соседний предмет посчитан');
    assert.ok(!r.junk.includes('ghost'), 'неизвестное не предлагаем продавать');
  });

  it('без зависимостей возвращает пустой результат, а не бросает', () => {
    assert.deepEqual(backpackUpgrades(), { upgrades: {}, junk: [], equipped: {} });
    assert.deepEqual(backpackUpgrades({ items: ['x'] }), { upgrades: {}, junk: [], equipped: {} });
  });
});

// Продажа надетого раньше молча снимала вещь с героя: отряд слабел, а игрок
// узнавал об этом в бою. Теперь продажа обязана отказать.
describe('носитель предмета', () => {
  const user = {
    heroes: [
      { uid: 'h1', name: 'Аврок', gear: { weapon: 'sword_a', head: null } },
      { uid: 'h2', name: 'Вдова', gear: { ring: 'ring_a' } },
    ],
  };

  it('находит героя, на котором надет предмет', () => {
    assert.equal(wearerOfItem(user, 'sword_a').uid, 'h1');
    assert.equal(wearerOfItem(user, 'ring_a').uid, 'h2');
  });

  it('свободный предмет носителя не имеет', () => {
    assert.equal(wearerOfItem(user, 'sword_b'), null);
  });

  it('пустой слот не выдаёт себя за носителя', () => {
    assert.equal(wearerOfItem(user, null), null);
    assert.equal(wearerOfItem({ heroes: [{ uid: 'x', gear: { head: null } }] }, 'anything'), null);
  });

  it('битый профиль не роняет продажу', () => {
    assert.equal(wearerOfItem(null, 'sword_a'), null);
    assert.equal(wearerOfItem({}, 'sword_a'), null);
    assert.equal(wearerOfItem({ heroes: [null, undefined] }, 'sword_a'), null);
  });

  it('продажа в server.js действительно закрыта этой проверкой', () => {
    // Роут лежит в монолите и юнит-тестом не достаётся: держим статический
    // контракт, иначе проверку однажды снимут и никто не заметит.
    const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    const sell = src.slice(src.indexOf("app.post('/api/equipment/sell'"));
    const body = sell.slice(0, sell.indexOf('app.post(', 10));
    assert.match(body, /wearerOfItem\(user, itemId\)/, 'продажа проверяет носителя');
    assert.match(body, /EQUIP_SELL_WORN/, 'у отказа есть машиночитаемый код');
    assert.ok(
      body.indexOf('wearerOfItem') < body.indexOf('user.equipmentInventory.filter'),
      'проверка стоит ДО удаления предмета из инвентаря',
    );
  });
});
