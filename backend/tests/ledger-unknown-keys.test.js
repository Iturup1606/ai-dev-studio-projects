// Ресурсный леджер не глотает чужие ключи молча (2.0.21, находка аудита).
//
// Леджер начисляет только TRACKED_KEYS и пыль. Материалы живут в user.materials
// (addMaterial), рубины — своим счётчиком (addBloodRubies). Раньше ключ не из
// этого набора проходил через цикл БЕЗ СЛЕДА: ошибки нет, запись в журнале есть,
// у игрока пусто. Так пропадал «Багровый жребий» из крафта камней и рубины из
// письма при «Забрать всё» — оба бага нашлись по жалобам игроков, спустя недели.
//
// Теперь такой ключ громкий: в тестах и разработке роняет вызов сразу, на бою —
// пишет ошибку в лог и начисляет остальное (ронять живой сервер нельзя: игрок
// потеряет и то, что причиталось законно).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { applyResourceChange, TRACKED_KEYS } = require('../anti-cheat/resource-ledger');

const mkUser = () => ({ id: 'u1', resources: {}, materials: {}, heroDust: 0 });
const ctx = (extra = {}) => ({ actionType: 'test_grant', ...extra });

describe('леджер и чужие ключи', () => {
  it('материал в леджере — это ошибка, а не тихий пропуск', () => {
    const user = mkUser();
    assert.throws(
      () => applyResourceChange(user, { temper_core: 5 }, ctx()),
      /не умеет начислять/,
      'ключ материала обязан быть замечен',
    );
  });

  it('рубины в леджере — тоже ошибка: у них свой счётчик', () => {
    const user = mkUser();
    assert.throws(() => applyResourceChange(user, { bloodRubies: 10 }, ctx()), /не умеет начислять/);
  });

  it('в сообщении видно, что именно потерялось и где', () => {
    // Без ключа и места сообщение бесполезно: искать источник придётся вручную.
    const user = mkUser();
    try {
      applyResourceChange(user, { crimson_lot: 3 }, ctx({ actionType: 'craft_stone' }));
      assert.fail('ожидалась ошибка');
    } catch (error) {
      assert.match(error.message, /crimson_lot/);
      assert.match(error.message, /craft_stone/);
      assert.match(error.message, /addMaterial/, 'подсказка про правильный путь начисления');
    }
  });

  it('законные ключи по-прежнему начисляются', () => {
    const user = mkUser();
    applyResourceChange(user, { gold: 100, heroDust: 7 }, ctx());
    assert.equal(user.resources.gold, 100);
    assert.equal(user.heroDust, 7);
    for (const key of TRACKED_KEYS) {
      assert.doesNotThrow(() => applyResourceChange(mkUser(), { [key]: 1 }, ctx()), `${key} должен проходить`);
    }
  });

  it('logOnly — заявленное намерение: запись в журнал без начисления', () => {
    // Крафт камня кладёт его через addMaterial, а леджер зовёт только ради
    // журнала: анти-чит по нему видит источник предмета. Это законно, но должно
    // быть сказано явно — иначе неотличимо от потерянной выдачи.
    const user = mkUser();
    assert.doesNotThrow(() => applyResourceChange(user, { crimson_lot: 2 }, ctx({ logOnly: true })));
    assert.equal(user.materials.crimson_lot, undefined, 'logOnly не должен ничего начислять');
  });

  it('logOnly не начисляет и обычные ресурсы', () => {
    // Иначе флаг превратился бы в лазейку «пронести» валюту мимо проверок.
    const user = mkUser();
    applyResourceChange(user, { gold: 500 }, ctx({ logOnly: true }));
    assert.equal(user.resources.gold || 0, 0);
  });
});
