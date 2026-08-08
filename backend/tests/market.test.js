// Рынок игроков — правила (1.9.84, постановка владельца).
//
// Пороги задал владелец: замок 10, экипировка только легендарная, 500K за
// выставление и 10% с продажи, торговое место 1M золота на 7 дней.
//
// Герои (1.9.87): только легендарные и мифические, легендарные от ДВУХ звёзд,
// мифические от одной, и обязательно без прокачки. Разные пороги по звёздам —
// защита от мультов: легендарки падают в шесть раз чаще мификов, и ферма на
// новорегах шла бы именно ими.
//
// Тесты держат ДОГОВОРЁННОСТЬ и границы, а не мою реализацию: числа вынесены в
// константы модуля, и проверяется поведение на краях.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
// Правила проверяем при ВКЛЮЧЁННОЙ торговле: закрытие до 1 сезона — отдельное
// условие, оно проверяется в market-closed.test.js.
process.env.MARKET_TRADING_ENABLED = '1';
const m = require('../market');
const reset = require('../hero-reset');

const user = (castleLevel, extra = {}) => ({ id: 'u1', castleLevel, ...extra });
// Чистый герой — базовое состояние: только такого пускают на рынок.
const hero = (rarity, stars, over = {}) => ({
  rarity, stars, level: 1, skills: [], expertise: {}, statLevels: {}, ...over,
});

describe('доступ к торговле', () => {
  it('до 10 уровня замка рынок закрыт', () => {
    for (const lvl of [1, 5, 9]) {
      const r = m.canUseMarket(user(lvl));
      assert.equal(r.ok, false, `замок ${lvl}`);
      assert.equal(r.code, 'MARKET_CASTLE_TOO_LOW');
    }
  });

  it('с 10 уровня открыт', () => {
    assert.equal(m.canUseMarket(user(10)).ok, true);
    assert.equal(m.canUseMarket(user(25)).ok, true);
  });

  it('профиль без уровня замка считается первым, а не падает', () => {
    assert.equal(m.canUseMarket({}).ok, false);
    assert.equal(m.canUseMarket(null).ok, false);
  });
});

describe('что можно выставить: герои', () => {
  it('мифик с одной звезды, легендарка с двух', () => {
    assert.equal(m.canSellHero(hero('mythic', 1)).ok, true);
    assert.equal(m.canSellHero(hero('legendary', 2)).ok, true);
    for (const stars of [2, 3, 5]) {
      assert.equal(m.canSellHero(hero('mythic', stars)).ok, true, `мифик ${stars}★`);
      assert.equal(m.canSellHero(hero('legendary', stars)).ok, true, `легендарка ${stars}★`);
    }
  });

  it('легендарка одной звезды НЕ продаётся, хотя мифик такой же — да', () => {
    // Ровно то, ради чего пороги разные. Одним числом это не выражается.
    const r = m.canSellHero(hero('legendary', 1));
    assert.equal(r.ok, false);
    assert.equal(r.code, 'MARKET_HERO_STARS');
    assert.equal(m.canSellHero(hero('mythic', 1)).ok, true);
  });

  it('без звёзд нельзя даже мифика', () => {
    const r = m.canSellHero(hero('mythic', 0));
    assert.equal(r.ok, false);
    assert.equal(r.code, 'MARKET_HERO_STARS');
  });

  it('порог по звёздам виден в конфиге по каждой редкости', () => {
    // Экран обязан объяснить оба числа заранее, а не отказом после нажатия.
    const c = m.publicMarketConfig({ castleLevel: 12 });
    assert.deepEqual(c.heroMinStarsByRarity, { legendary: 2, mythic: 1 });
    assert.equal(c.requiresUntouchedHero, true);
  });

  it('эпик и ниже не продаются ни на каких звёздах', () => {
    for (const rarity of ['epic', 'rare', 'common']) {
      const r = m.canSellHero(hero(rarity, 5));
      assert.equal(r.ok, false, rarity);
      assert.equal(r.code, 'MARKET_HERO_RARITY');
    }
  });

  it('редкость не зависит от регистра и мусора', () => {
    assert.equal(m.canSellHero(hero('Legendary', 2)).ok, true);
    assert.equal(m.canSellHero(hero(null, 1)).ok, false);
    assert.equal(m.canSellHero(null).ok, false);
  });
});

describe('что можно выставить: экипировка', () => {
  it('только легендарная', () => {
    assert.equal(m.canSellEquipment({ rarity: 'legendary' }).ok, true);
    for (const rarity of ['mythic', 'epic', 'rare', 'common']) {
      const r = m.canSellEquipment({ rarity });
      assert.equal(r.ok, false, rarity);
      assert.equal(r.code, 'MARKET_ITEM_RARITY');
    }
  });

  it('мифической экипировки в игре нет — и продавать её нельзя', () => {
    // Отдельный тест: у героев мифик продаётся, у вещей нет. Легко перепутать.
    assert.equal(m.canSellHero(hero('mythic', 1)).ok, true);
    assert.equal(m.canSellEquipment({ rarity: 'mythic' }).ok, false);
  });
});

describe('на рынок только чистого героя', () => {
  // Иначе на витрину уходит чужая прокачка: покупатель платит за неё, продавец
  // возвращает 75% сбросом и продаёт того же героя ещё раз.
  const dirty = (over) => m.canSellHero(hero('mythic', 3, over));

  it('уровень выше первого закрывает продажу', () => {
    const r = dirty({ level: 40 });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'MARKET_HERO_UPGRADED');
  });

  it('прокачанный навык закрывает продажу', () => {
    assert.equal(dirty({ skills: [{ slot: 1, level: 1 }] }).code, 'MARKET_HERO_UPGRADED');
  });

  it('улучшение характеристик закрывает продажу', () => {
    assert.equal(dirty({ statLevels: { attack: 3 } }).code, 'MARKET_HERO_UPGRADED');
  });

  it('легаси-экспертиза тоже считается прокачкой', () => {
    // Старое поле вливается в statLevels при загрузке профиля: не проверить
    // его — значит пустить прокачанного героя мимо правила.
    assert.equal(dirty({ expertise: { str: 5 } }).code, 'MARKET_HERO_UPGRADED');
  });

  it('после сброса тот же герой продаётся', () => {
    const h = hero('mythic', 3, {
      level: 40, skills: [{ slot: 1, level: 4 }], statLevels: { attack: 3 }, expertise: { str: 5 },
    });
    assert.equal(m.canSellHero(h).ok, false);
    reset.resetLevel(h); reset.resetSkills(h); reset.resetStatLevels(h);
    assert.equal(m.canSellHero(h).ok, true, 'сброс снимает запрет');
  });
});

describe('комиссия и выплата', () => {
  it('с продажи удерживается 10%', () => {
    const p = m.payoutFor(100);
    assert.equal(p.commissionPct, 0.10);
    assert.equal(p.commission, 10);
    assert.equal(p.net, 90);
  });

  it('копейка остатка остаётся рынку, а не продавцу', () => {
    // Округление вверх у комиссии: иначе на тысяче мелких сделок утекает.
    const p = m.payoutFor(0.99);
    assert.ok(p.commission >= 0.099, `комиссия ${p.commission}`);
    assert.ok(p.net + p.commission <= 0.99 + 0.001, 'сумма не превышает цену');
  });

  it('мусорная цена не ломает расчёт', () => {
    for (const bad of [0, -50, null, 'дорого', undefined]) {
      const p = m.payoutFor(bad);
      assert.equal(p.gross, 0);
      assert.equal(p.net, 0);
    }
  });
});

describe('торговые места', () => {
  it('бесплатное место есть у всех', () => {
    assert.equal(m.totalSlots(user(10)), m.FREE_SLOTS);
  });

  it('покупка добавляет место на 7 дней и списывает золото', () => {
    const u = user(10);
    let charged = 0;
    const r = m.buySlot(u, { chargeGold: (n) => { charged = n; return { ok: true }; } });
    assert.equal(r.ok, true);
    assert.equal(charged, m.SLOT_PRICE_GOLD);
    assert.equal(m.totalSlots(u), m.FREE_SLOTS + 1);
    const days = (r.expiresAt - Date.now()) / 86_400_000;
    assert.ok(Math.abs(days - m.SLOT_DAYS) < 0.01, `срок ${days} дней`);
  });

  it('не хватило золота — места нет', () => {
    const u = user(10);
    const r = m.buySlot(u, { chargeGold: () => ({ ok: false, error: 'мало золота' }) });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'MARKET_NO_GOLD');
    assert.equal(m.totalSlots(u), m.FREE_SLOTS, 'место не выдано');
  });

  it('без доступа к рынку место не купить', () => {
    const u = user(9);
    let charged = false;
    const r = m.buySlot(u, { chargeGold: () => { charged = true; return { ok: true }; } });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'MARKET_CASTLE_TOO_LOW');
    assert.equal(charged, false, 'золото не списано при отказе');
  });

  it('просроченные места не считаются и вычищаются из профиля', () => {
    const now = Date.now();
    const u = user(10, {
      marketSlots: [{ expiresAt: now - 1000 }, { expiresAt: now + 86_400_000 }],
    });
    assert.equal(m.activeSlots(u, now), 1);
    assert.equal(u.marketSlots.length, 1, 'истёкшее удалено из профиля');
  });

  it('больше потолка мест не продаётся', () => {
    const now = Date.now();
    const u = user(10, {
      marketSlots: Array.from({ length: m.MAX_SLOTS - m.FREE_SLOTS }, () => ({ expiresAt: now + 1e9 })),
    });
    const r = m.buySlot(u, { now, chargeGold: () => ({ ok: true }) });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'MARKET_SLOTS_MAX');
  });
});

describe('конфиг для экрана', () => {
  it('экран получает правила и не считает их сам', () => {
    const c = m.publicMarketConfig(user(12));
    assert.equal(c.minCastleLevel, 10);
    assert.equal(c.listingFeeGold, 500_000);
    assert.equal(c.saleCommissionPct, 0.10);
    assert.deepEqual(c.slot, {
      priceGold: 1_000_000, days: 7, max: m.MAX_SLOTS, free: m.FREE_SLOTS,
    });
    assert.deepEqual(c.heroRarities, ['legendary', 'mythic']);
    assert.deepEqual(c.equipmentRarities, ['legendary']);
    assert.equal(c.access.allowed, true);
  });

  it('материалы пока выключены — ликвидности нет', () => {
    // На всей базе 31 единица материалов на 229 игроков: витрина была бы пустой.
    assert.equal(m.publicMarketConfig(user(12)).materialsEnabled, false);
  });

  it('запертому игроку конфиг объясняет причину', () => {
    const c = m.publicMarketConfig(user(4));
    assert.equal(c.access.allowed, false);
    assert.equal(c.access.code, 'MARKET_CASTLE_TOO_LOW');
    assert.match(c.access.error, /10/);
    assert.equal(c.castleLevel, 4);
  });
});

// Выставленное блокируется: иначе героя можно слить в звезду и продать
// покупателю то, чего уже нет.
describe('блокировка выставленного', () => {
  it('после выставления предмет заблокирован', () => {
    const u = user(10);
    assert.equal(m.isLockedByMarket(u, 'h1'), false);
    assert.equal(m.lockForListing(u, 'h1').ok, true);
    assert.equal(m.isLockedByMarket(u, 'h1'), true);
  });

  it('второй раз тот же предмет не выставить', () => {
    const u = user(10);
    m.lockForListing(u, 'h1');
    const r = m.lockForListing(u, 'h1');
    assert.equal(r.ok, false);
    assert.equal(r.code, 'MARKET_ALREADY_LISTED');
    assert.equal(u.marketLocked.length, 1, 'дубля в замке нет');
  });

  it('отмена лота снимает замок сразу', () => {
    const u = user(10);
    m.lockForListing(u, 'h1');
    assert.equal(m.unlockListing(u, 'h1').removed, true);
    assert.equal(m.isLockedByMarket(u, 'h1'), false);
  });

  it('замок точечный — соседние предметы свободны', () => {
    const u = user(10);
    m.lockForListing(u, 'h1');
    assert.equal(m.isLockedByMarket(u, 'h2'), false);
    m.unlockListing(u, 'h2');
    assert.equal(m.isLockedByMarket(u, 'h1'), true, 'чужая отмена чужой замок не трогает');
  });

  it('битый профиль не роняет проверку', () => {
    assert.equal(m.isLockedByMarket(null, 'h1'), false);
    assert.equal(m.isLockedByMarket({}, 'h1'), false);
    assert.equal(m.lockForListing(user(10), null).ok, false);
    assert.equal(m.unlockListing({}, 'h1').ok, true);
  });

  it('экран узнаёт о блокировке из конфига, а не из догадок', () => {
    assert.equal(m.publicMarketConfig(user(12)).lockWhileListed, true);
  });
});
