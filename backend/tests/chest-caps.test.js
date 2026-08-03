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
  const perChestIdx = chunk.indexOf('scaledTotal.crystals = Math.min(');
  const dayCapIdx = chunk.indexOf('capRewardCrystals(user, scaledTotal.crystals)');
  const grantIdx = chunk.indexOf("actionType: 'chest_open'");

  it('кап 💎/сундук применяется ПОСЛЕ scaleRewardsByAccountTalents, до выдачи', () => {
    assert.ok(scaleIdx >= 0, 'нет талант-скейлинга');
    assert.ok(perChestIdx > scaleIdx, 'кап 💎/сундук должен идти после скейлинга');
    assert.match(chunk.slice(perChestIdx - 160, perChestIdx), /chestCrystalMax/, 'кап берётся из настройки с фолбэком 15');
    assert.ok(perChestIdx < grantIdx, 'кап 15/сундук должен быть до applyResourceChange');
  });

  it('дневного капа алмазов в сундуках НЕТ — он остался только на арене', () => {
    // 1.9.44 (решение владельца): дневной потолок режет только награду за
    // победу на арене. Сундуки, задания, подземелье, башня, боссы и альянс
    // выдают алмазы полностью — раньше игрок открывал сундук и получал
    // меньше обещанного, а причину узнать было неоткуда.
    //
    // Кап 15💎 НА СУНДУК при этом остался: это ограничение самого сундука,
    // а не дня, и его проверяет тест выше.
    assert.equal(dayCapIdx, -1, 'capRewardCrystals вернулся в /api/chest/open');
    assert.ok(perChestIdx > 0 && perChestIdx < grantIdx, 'кап 15💎/сундук должен остаться');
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
