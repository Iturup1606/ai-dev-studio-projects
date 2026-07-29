// Правка баланса без деплоя (1.8.1).
//
// Раньше любая настройка была константой: смена капа алмазов или сложности
// данжа = коммит + деплой. Здесь тонкий слой оверрайдов поверх тех же констант.
// Критично, чтобы слой был БЕЗОПАСНЫМ: нет оверрайда — берётся значение из кода;
// мусор и выходящие за границы величины отвергаются, а не применяются.
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const rc = require('../remote-config');

/** Мини-KV на объекте: get/set, как у Upstash. */
function fakeStorage() {
  const data = new Map();
  return {
    useKv: true,
    getRedis: () => ({
      async get(k) { return data.has(k) ? data.get(k) : null; },
      async set(k, v) { data.set(k, String(v)); return 'OK'; },
    }),
    _data: data,
  };
}

beforeEach(() => {
  rc.init(null);
  rc.invalidate();
});

describe('чтение значений', () => {
  it('без оверрайда возвращает значение из кода', () => {
    assert.equal(rc.cfg('economy.crystalDayCap', 500), 500);
    assert.equal(rc.cfg('events.active', false), false);
  });

  it('неизвестный ключ всегда отдаёт фолбэк', () => {
    assert.equal(rc.cfg('нет.такого.ключа', 42), 42);
  });

  it('после записи возвращает новое значение', async () => {
    rc.init(fakeStorage());
    await rc.writeAll({ 'economy.crystalDayCap': 800 });
    assert.equal(rc.cfg('economy.crystalDayCap', 500), 800);
  });

  it('сброс (null) возвращает значение из кода', async () => {
    rc.init(fakeStorage());
    await rc.writeAll({ 'economy.crystalDayCap': 800 });
    await rc.writeAll({ 'economy.crystalDayCap': null });
    assert.equal(rc.cfg('economy.crystalDayCap', 500), 500, 'оверрайд снят');
  });
});

describe('валидация — защита от опечатки в панели', () => {
  it('значение вне границ отвергается, старое сохраняется', async () => {
    rc.init(fakeStorage());
    await rc.writeAll({ 'economy.crystalDayCap': 400 });

    const res = await rc.writeAll({ 'economy.crystalDayCap': 999999 });
    assert.ok(res.rejected['economy.crystalDayCap'], 'запредельное значение отвергнуто');
    assert.equal(rc.cfg('economy.crystalDayCap', 500), 400, 'прежнее значение уцелело');
  });

  it('не-число отвергается', async () => {
    rc.init(fakeStorage());
    const res = await rc.writeAll({ 'dungeon.hardSlope': 'быстро' });
    assert.ok(res.rejected['dungeon.hardSlope']);
    assert.equal(rc.cfg('dungeon.hardSlope', 0.5), 0.5);
  });

  it('ключ вне белого списка не записывается', async () => {
    rc.init(fakeStorage());
    const res = await rc.writeAll({ 'admin.apiKey': 'украсть' });
    assert.equal(res.rejected['admin.apiKey'], 'неизвестный ключ');
    assert.equal(res.overrides['admin.apiKey'], undefined, 'произвольные поля в конфиг не попадают');
  });

  it('булево принимает и строковую форму из формы', () => {
    assert.equal(rc._coerce('events.active', 'true'), true);
    assert.equal(rc._coerce('events.active', '0'), false);
    assert.equal(rc._coerce('events.active', 'ага'), null, 'мусор отвергается');
  });

  it('часть патча может примениться, часть — нет', async () => {
    rc.init(fakeStorage());
    const res = await rc.writeAll({ 'pvp.dailyLimit': 20, 'summon.pityMax': 9999 });
    assert.equal(res.applied['pvp.dailyLimit'], 20);
    assert.ok(res.rejected['summon.pityMax'], 'запредельный pity отклонён');
  });
});

describe('устойчивость', () => {
  it('значение переживает перезапуск (лежит в KV)', async () => {
    const storage = fakeStorage();
    rc.init(storage);
    await rc.writeAll({ 'events.dropMultiplier': 2 });

    rc.invalidate();          // как будто инстанс поднялся заново
    const { overrides } = await rc.readAll();
    assert.equal(overrides['events.dropMultiplier'], 2);
  });

  it('схема отдаётся редактору вместе со значениями', async () => {
    rc.init(fakeStorage());
    const { schema } = await rc.readAll();
    assert.ok(schema['economy.crystalDayCap'].label, 'у настройки есть человеческое название');
    assert.equal(schema['economy.crystalDayCap'].type, 'number');
    assert.ok(schema['events.active'].group, 'настройки сгруппированы');
  });

  it('без KV работает на значениях из кода и не падает', () => {
    rc.init(null);
    assert.equal(rc.cfg('pvp.dailyLimit', 10), 10);
  });
});
