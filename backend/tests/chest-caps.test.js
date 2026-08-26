// 1.5.8/1.6.0: контракт наград сундуков.
//  - сундуки НЕ выпадают картами призыва (summonCards всегда 0);
//  - кап 15💎/сундук применяется ПОСЛЕ талант-скейлинга (в /api/chest/open),
//    иначе скейлинг выталкивал награду выше лимита;
//  - алмазы сундуков проходят единый дневной кап capRewardCrystals — раньше
//    сундуки его обходили;
//  - мёртвая applyChestRewards удалена (выдача идёт через ac.applyResourceChange).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const { capRewardCrystals, ECON_DAY_CRYSTAL_CAP_TOTAL } = require('../economy-limits');

const src = fs.readFileSync(require.resolve('../server.js'), 'utf8');

describe('контракт server.js: rollChestRewards', () => {
  const start = src.indexOf('function rollChestRewards');
  const end = src.indexOf("app.post('/api/chest/open'");
  const chunk = src.slice(start, end);

  it('функция найдена', () => {
    assert.ok(start >= 0, 'rollChestRewards не найден');
    assert.ok(end > start);
  });

  it('карты призыва не выпадают: нет случайных присваиваний summonCards', () => {
    assert.ok(!chunk.includes('rewards.summonCards = rand('), 'gold-сундук снова даёт карты');
    assert.ok(!chunk.includes('rewards.summonCards = 1'), 'iron-сундук снова даёт карты');
    // Начальный ноль сохранён — аккумулятор /api/chest/open суммирует по ключам.
    assert.ok(chunk.includes('summonCards: 0'), 'потерян начальный summonCards: 0 (аккумулятор даст NaN)');
  });

  it('кап 15💎 НЕ в rollChestRewards (перенесён после талант-скейлинга)', () => {
    assert.ok(!chunk.includes('Math.min(15'), 'кап 15 снова режется до скейлинга');
  });

  it('мёртвая applyChestRewards удалена', () => {
    assert.equal(src.includes('function applyChestRewards'), false, 'applyChestRewards осталась в server.js');
  });
});

describe('контракт server.js: /api/chest/open — капы после скейлинга', () => {
  const start = src.indexOf("app.post('/api/chest/open'");
  const chunk = src.slice(start, start + 6000);
  const scaleIdx = chunk.indexOf('scaleRewardsByAccountTalents({');
  // 1.8.1: кап стал настраиваемым из админки (economy.chestCrystalMax,
  // фолбэк 15). Проверяем ПОРЯДОК применения, а не литерал.
  const dayCapIdx = chunk.indexOf('capRewardCrystals(user, scaledTotal.crystals)');
  const grantIdx = chunk.indexOf("actionType: 'chest_open'");

  it('алмазы из сундука не проходят через таланты — они фиксированные', () => {
    // 2.0.28 (постановка владельца): «алмазы всегда одинаковые — обычный 5,
    // железный 10, золотой 30». Раньше они шли через таланты и резались капом
    // 15/сундук; с фиксированными числами это дало бы бессмыслицу — золотой
    // сундук отдавал бы половину обещанного. Слово «всегда» означает ровно
    // столько, сколько написано, поэтому алмазы обходят и таланты, и кап.
    assert.ok(scaleIdx >= 0, 'нет талант-скейлинга (мягкие ресурсы через него идут)');
    const scaleCall = chunk.slice(scaleIdx, chunk.indexOf('}, user.expertise)', scaleIdx));
    assert.ok(!/crystals:/.test(scaleCall), 'алмазы не должны попадать в талант-скейлинг');
    const plainIdx = chunk.indexOf('scaledTotal.crystals = total.crystals');
    assert.ok(plainIdx > scaleIdx, 'алмазы берутся из броска как есть');
    assert.ok(plainIdx < grantIdx, 'до applyResourceChange');
  });

  it('дневного капа алмазов в сундуках НЕТ — он остался только на арене', () => {
    // 1.9.44 (решение владельца): дневной потолок режет только награду за
    // победу на арене. Сундуки, задания, подземелье, башня, боссы и альянс
    // выдают алмазы полностью — раньше игрок открывал сундук и получал
    // меньше обещанного, а причину узнать было неоткуда.
    assert.equal(dayCapIdx, -1, 'capRewardCrystals вернулся в /api/chest/open');
  });
});

describe('дневной кап алмазов — поведение capRewardCrystals', () => {
  it('сундуки не обходят дневной кап: выдаётся только остаток дня', () => {
    const user = {};
    // День почти выбран: осталось 5 из ECON_DAY_CRYSTAL_CAP_TOTAL.
    capRewardCrystals(user, ECON_DAY_CRYSTAL_CAP_TOTAL - 5);
    // 10 золотых сундуков после скейлинга хотели бы 10×15=150💎.
    const wanted = Math.min(15 * 10, 150);
    const granted = capRewardCrystals(user, wanted);
    assert.equal(granted, 5, 'сверх дневного капа не выдаётся');
    // День исчерпан — следующие сундуки дают 0 алмазов.
    assert.equal(capRewardCrystals(user, 15), 0);
  });

  it('в пределах дня награда проходит целиком', () => {
    const user = {};
    assert.equal(capRewardCrystals(user, Math.min(15 * 2, 45)), 30);
  });
});

/**
 * Кривая наград сундука (2.0.28, постановка владельца).
 *
 * «До 100 уровня награды поднимаются, потом каждые 100 уровней фиксированные и
 * увеличиваются, но не так сильно — чтобы один золотой ящик давал максимум
 * 500к одного ресурса. А алмазы всегда одинаковые: обычный 5, железный 10,
 * золотой 30.»
 *
 * Тест держит три обещания разом: форму кривой, потолок и постоянство алмазов.
 * Раньше выдачу нельзя было узнать иначе как симуляцией — в формуле стояли
 * четыре наложенных множителя; теперь число в таблице равно числу в игре, и
 * эти проверки читаются как спецификация.
 */
describe('сколько лежит в сундуке', () => {
  const path = require('node:path');
  const srcAll = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const grab = (name, end) => {
    const i2 = srcAll.indexOf(`function ${name}`);
    return srcAll.slice(i2, srcAll.indexOf(end, i2));
  };
  // eslint-disable-next-line no-eval
  const amountAt = eval(`(() => {
    const CHEST_RESOURCE_AT_100 = 200000;
    const CHEST_RESOURCE_STEP   = 60000;
    const CHEST_RESOURCE_CAP    = 500000;
    const CHEST_TIER_SHARE = { wood: 0.17, iron: 0.44, gold: 1 };
    ${grab('chestResourceAmount', '\nfunction rollChestRewards')}
    return chestResourceAmount;
  })()`);

  it('до сотого тира награда растёт', () => {
    let prev = 0;
    for (const t of [1, 10, 25, 50, 75, 99, 100]) {
      const v = amountAt('gold', t);
      assert.ok(v > prev, `тир ${t}: ${v} не больше предыдущего ${prev}`);
      prev = v;
    }
  });

  it('после сотого — ступени по сто тиров, внутри ступени одинаково', () => {
    for (const [a, b] of [[100, 199], [200, 299], [500, 599]]) {
      assert.equal(amountAt('gold', a), amountAt('gold', b), `тиры ${a} и ${b} внутри одной ступени`);
    }
    assert.ok(amountAt('gold', 200) > amountAt('gold', 100), 'следующая ступень выше');
    assert.ok(amountAt('gold', 300) > amountAt('gold', 200));
  });

  it('золотой сундук не даёт больше 500к одного ресурса — ни на каком тире', () => {
    // Потолок владельца. Считается по САМОЙ КРУПНОЙ строке — золоту в золотом
    // сундуке; остальные ресурсы идут долями и заведомо ниже.
    for (const t of [100, 600, 1000, 5000, 99999]) {
      assert.ok(amountAt('gold', t) <= 500000, `тир ${t}: ${amountAt('gold', t)} выше потолка`);
    }
    assert.equal(amountAt('gold', 600), 500000, 'потолок достигается на 600-м тире');
    assert.equal(amountAt('gold', 99999), 500000, 'и дальше не растёт');
  });

  it('иерархия сундуков сохраняется на всей кривой', () => {
    for (const t of [1, 50, 100, 300, 900]) {
      assert.ok(amountAt('wood', t) < amountAt('iron', t), `тир ${t}: деревянный не ниже железного`);
      assert.ok(amountAt('iron', t) < amountAt('gold', t), `тир ${t}: железный не ниже золотого`);
    }
  });

  it('золото гуще прочих ресурсов — дефицит не переписан', () => {
    // Уравнять четыре ресурса значило бы тихо сделать железа вчетверо больше,
    // чем задумано: золото кормит прокачку героев, железо только стройку.
    const share = srcAll.slice(srcAll.indexOf('const CHEST_RES_SHARE'), srcAll.indexOf('const CHEST_TIER_SHARE'));
    assert.match(share, /gold:\s*1\b/);
    for (const key of ['wood', 'stone', 'iron']) {
      const m = new RegExp(`${key}:\\s*0\\.\\d+`).exec(share);
      assert.ok(m, `${key} должен идти долей от золота`);
    }
  });

  it('алмазы фиксированы: 5 / 10 / 30 и не зависят от тира', () => {
    const want = { wood: 5, iron: 10, gold: 30 };
    const table = srcAll.slice(srcAll.indexOf('const CHEST_CRYSTALS'), srcAll.indexOf('const CHEST_DUST'));
    for (const [chest, n] of Object.entries(want)) {
      assert.match(table, new RegExp(`${chest}:\\s*${n}\\b`), `${chest} должен давать ${n} алмазов`);
    }
  });
});
