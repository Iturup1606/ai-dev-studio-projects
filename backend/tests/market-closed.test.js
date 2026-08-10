// Торговля закрыта до 1 сезона (решение владельца).
//
// Отдельный файл, потому что флаг читается при загрузке модуля: здесь он
// НЕ выставлен, то есть модуль грузится в боевом, закрытом состоянии.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

delete process.env.MARKET_TRADING_ENABLED;
const m = require('../market');

describe('рынок закрыт до 1 сезона', () => {
  it('по умолчанию торговля выключена', () => {
    assert.equal(m.TRADING_ENABLED, false);
    assert.equal(m.OPENS_IN_SEASON, 1);
  });

  it('доступа нет даже у игрока с подходящим замком', () => {
    // Флаг проверяется НА СЕРВЕРЕ, а не только в интерфейсе: иначе выставить
    // лот можно было бы прямым запросом мимо экрана.
    const r = m.canUseMarket({ castleLevel: 50 });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'MARKET_CLOSED_UNTIL_SEASON');
    assert.match(r.error, /1 сезоне/);
  });

  it('место тоже не купить — золото не спишется', () => {
    let charged = false;
    const r = m.buySlot({ castleLevel: 50 }, {
      chargeGold: () => { charged = true; return { ok: true }; },
    });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'MARKET_CLOSED_UNTIL_SEASON');
    assert.equal(charged, false);
  });

  it('но ПРАВИЛА игрок видит: что продаётся и почём', () => {
    // Смысл закрытия — не спрятать рынок, а не дать торговать раньше срока.
    // Игрок должен понимать, что копить и что беречь.
    const c = m.publicMarketConfig({ castleLevel: 12 });
    assert.equal(c.tradingEnabled, false);
    assert.equal(c.opensInSeason, 1);
    assert.deepEqual(c.heroRarities, ['legendary', 'mythic']);
    assert.equal(c.listingFeeGold, 500_000);
    assert.equal(c.saleCommissionPct, 0.10);
    assert.equal(c.slot.priceGold, 1_000_000);
  });

  it('порог по замку виден ОТДЕЛЬНО от закрытия сезона', () => {
    // Иначе игрок снимет одно условие и только тогда узнает про второе.
    assert.equal(m.publicMarketConfig({ castleLevel: 12 }).castleReady, true);
    assert.equal(m.publicMarketConfig({ castleLevel: 4 }).castleReady, false);
  });

  it('что можно выставить — правила работают и при закрытой торговле', () => {
    assert.equal(m.canSellHero({
      rarity: 'legendary', stars: 2, level: 1, skills: [], statLevels: {},
    }).ok, true);
    assert.equal(m.canSellEquipment({ rarity: 'legendary' }).ok, true);
  });
});
