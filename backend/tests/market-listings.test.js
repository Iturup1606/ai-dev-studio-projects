// Рынок игроков — жизненный цикл лота (1.9.85).
//
// Правила «кому и что можно» проверяет market.test.js. Здесь — что происходит
// с лотом: выставление, отмена, истечение, продажа. Больше всего внимания
// уделено местам, где легко потерять деньги игрока или продать одно дважды.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
// Правила проверяем при ВКЛЮЧЁННОЙ торговле: закрытие до 1 сезона — отдельное
// условие, оно проверяется в market-closed.test.js.
process.env.MARKET_TRADING_ENABLED = '1';
const L = require('../market-listings');
const market = require('../market');

const seller = (over = {}) => ({ id: 'u1', firstName: 'Лорд', castleLevel: 12, ...over });
const legendaryHero = (over = {}) => ({
  // Герой чистый: с 1.9.87 продать можно только такого, а прокачка едет в
  // снимке только через ЗВЁЗДЫ и редкость.
  uid: 'h1',
  templateId: 't1',
  name: 'Хронарх',
  rarity: 'legendary',
  stars: 4,
  level: 1,
  skills: [],
  statLevels: {},
  ...over,
});
const legendaryItem = (over = {}) => ({
  id: 'crimson_blade', name: 'Клинок', rarity: 'legendary', slot: 'weapon', ...over,
});

const ok = () => ({ ok: true });
function put(state, user, over = {}) {
  return L.createListing(state, user, {
    category: 'heroes', itemId: 'h1', price: 18.5, subject: legendaryHero(), chargeGold: ok, ...over,
  });
}

describe('выставление лота', () => {
  it('создаёт активный лот со снимком товара и сроком', () => {
    const s = L.emptyMarket();
    const u = seller();
    const r = put(s, u);
    assert.equal(r.ok, true);
    assert.equal(r.lot.status, L.STATUS.ACTIVE);
    assert.equal(r.lot.price, 18.5);
    // Снимок нужен, чтобы витрина не лезла в профиль продавца, а после продажи
    // осталось свидетельство, что именно покупали.
    assert.equal(r.lot.snapshot.templateId, 't1');
    assert.equal(r.lot.snapshot.rarity, 'legendary');
    assert.equal(r.lot.snapshot.stars, 4);
    assert.equal(r.lot.snapshot.level, 1);
  });

  it('прокачанного героя не выставить — и золото за это не списывается', () => {
    // С 1.9.87 продаётся только чистый герой (market.canSellHero). Проверяем
    // здесь ещё раз, потому что важен ПОРЯДОК: отказ должен случиться до платы.
    const s = L.emptyMarket();
    let charged = false;
    const r = put(s, seller(), {
      subject: legendaryHero({ level: 45, skills: [{ slot: 1, level: 5 }] }),
      chargeGold: () => { charged = true; return { ok: true }; },
    });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'MARKET_HERO_UPGRADED');
    assert.equal(charged, false, '500K за отказ не берём');
    assert.equal(s.listings.length, 0);
  });

  it('снимок несёт БОЕВЫЕ характеристики — по ним покупатель и выбирает', () => {
    // Прокачки у героев на витрине нет по правилам, поэтому без цифр лот
    // выглядит как «мифик 5★» и не отличается от соседнего вдвое дешевле.
    // Считает их сервер (mapHeroForPublic) — здесь только перекладываем.
    const s = L.emptyMarket();
    const r = put(s, seller(), {
      subject: legendaryHero({
        combatProfile: { atk: 412.4, def: 168, hp: 9400, spd: 121, crit: 18, int: 96 },
      }),
    });
    assert.deepEqual(r.lot.snapshot.combat, {
      atk: 412, def: 168, hp: 9400, spd: 121, crit: 18, int: 96,
    });
  });

  it('в снимок едут ВСЕ навыки, а не только прокачанные', () => {
    // Набор умений — это и есть герой; у чистого героя все уровни нулевые,
    // и фильтр по level>0 оставил бы витрину пустой.
    const s = L.emptyMarket();
    const r = put(s, seller(), {
      subject: legendaryHero({
        skills: [
          { slot: 1, name: 'Hellsplitter', icon: '🪓', level: 0, unlockLevel: 1 },
          { slot: 2, name: 'Molten', icon: '🔥', level: 0, unlockLevel: 5 },
        ],
      }),
    });
    assert.equal(r.lot.snapshot.skills.length, 2);
    assert.deepEqual(r.lot.snapshot.skills[1], {
      slot: 2, name: 'Molten', icon: '🔥', level: 0, unlockLevel: 5,
    });
  });

  it('герой без боевого профиля не роняет выставление', () => {
    const s = L.emptyMarket();
    const r = put(s, seller(), { subject: legendaryHero({ combatProfile: undefined }) });
    assert.equal(r.ok, true);
    assert.deepEqual(r.lot.snapshot.combat, {});
  });

  it('снимок держит срок и звёзды — по ним и выбирают', () => {
    // Прокачки у героя на витрине теперь нет по правилам, поэтому отличают лоты
    // редкость и звёзды: снимок обязан нести их точно.
    const s = L.emptyMarket();
    const r = put(s, seller(), { subject: legendaryHero({ stars: 5 }) });
    assert.equal(r.lot.snapshot.stars, 5);
    assert.deepEqual(r.lot.snapshot.skills, []);
    const days = (r.lot.expiresAt - r.lot.createdAt) / 86_400_000;
    assert.equal(days, L.LISTING_DAYS);
  });

  it('выплата посчитана сразу и совпадает с правилами', () => {
    const s = L.emptyMarket();
    const r = put(s, seller(), { price: 100 });
    assert.deepEqual(r.lot.payout, market.payoutFor(100));
    assert.equal(r.lot.payout.net, 90);
  });

  it('предмет блокируется — второй раз не выставить', () => {
    const s = L.emptyMarket();
    const u = seller();
    put(s, u);
    assert.equal(market.isLockedByMarket(u, 'h1'), true);
    const again = put(s, u, { itemId: 'h1' });
    assert.equal(again.ok, false);
    assert.equal(again.code, 'MARKET_ALREADY_LISTED');
  });

  it('ЗОЛОТО НЕ СПИСЫВАЕТСЯ, если отказали по другой причине', () => {
    // Порядок проверок: сначала бесплатные, деньги последними. Иначе за отказ
    // по редкости у игрока уже улетели бы 500K.
    for (const [label, over] of [
      ['низкий замок', { }],
      ['эпик вместо легендарки', { subject: legendaryHero({ rarity: 'epic' }) }],
      ['герой без звёзд', { subject: legendaryHero({ stars: 0 }) }],
      ['цена ниже минимума', { price: 0.1 }],
      ['цена выше потолка', { price: 999_999 }],
      ['материалы', { category: 'materials' }],
    ]) {
      const s = L.emptyMarket();
      const u = label === 'низкий замок' ? seller({ castleLevel: 3 }) : seller();
      let charged = false;
      const r = put(s, u, { ...over, chargeGold: () => { charged = true; return { ok: true }; } });
      assert.equal(r.ok, false, label);
      assert.equal(charged, false, `${label}: золото не должно списываться`);
      assert.equal(s.listings.length, 0, `${label}: лот не создан`);
    }
  });

  it('не хватило золота — лота нет и замка нет', () => {
    const s = L.emptyMarket();
    const u = seller();
    const r = put(s, u, { chargeGold: () => ({ ok: false, error: 'мало' }) });
    assert.equal(r.ok, false);
    assert.equal(r.code, 'MARKET_NO_GOLD');
    assert.equal(s.listings.length, 0);
    assert.equal(market.isLockedByMarket(u, 'h1'), false, 'предмет не заблокирован');
  });

  it('мест больше нет — новый лот не создать', () => {
    const s = L.emptyMarket();
    const u = seller(); // одно бесплатное место
    assert.equal(put(s, u, { itemId: 'h1' }).ok, true);
    const second = put(s, u, { itemId: 'h2', subject: legendaryHero({ uid: 'h2' }) });
    assert.equal(second.ok, false);
    assert.equal(second.code, 'MARKET_NO_SLOTS');
  });

  it('купленное место даёт второй лот', () => {
    const s = L.emptyMarket();
    const u = seller();
    market.buySlot(u, { chargeGold: ok });
    assert.equal(put(s, u, { itemId: 'h1' }).ok, true);
    assert.equal(put(s, u, { itemId: 'h2', subject: legendaryHero({ uid: 'h2' }) }).ok, true);
  });

  it('экипировка выставляется со своими роллами и ковкой', () => {
    const s = L.emptyMarket();
    const r = L.createListing(s, seller(), {
      category: 'equipment',
      itemId: 'i1',
      price: 26,
      subject: legendaryItem({ bonus: { atk: 412 }, forgeLevel: 8 }),
      chargeGold: ok,
    });
    assert.equal(r.ok, true);
    assert.equal(r.lot.snapshot.forgeLevel, 8);
    assert.deepEqual(r.lot.snapshot.bonus, { atk: 412 });
  });
});

describe('отмена лота', () => {
  it('снимает лот и разблокирует предмет, но плату не возвращает', () => {
    const s = L.emptyMarket();
    const u = seller();
    const { lot } = put(s, u);
    const r = L.cancelListing(s, u, lot.id);
    assert.equal(r.ok, true);
    assert.equal(r.feeRefunded, false, 'плата за выставление невозвратная');
    assert.equal(s.listings[0].status, L.STATUS.CANCELLED);
    assert.equal(market.isLockedByMarket(u, 'h1'), false, 'предмет свободен сразу');
  });

  it('чужой лот снять нельзя', () => {
    const s = L.emptyMarket();
    const { lot } = put(s, seller());
    const r = L.cancelListing(s, seller({ id: 'u2' }), lot.id);
    assert.equal(r.ok, false);
    assert.equal(r.code, 'MARKET_NOT_OWNER');
    assert.equal(s.listings[0].status, L.STATUS.ACTIVE);
  });

  it('закрытый лот второй раз не снять', () => {
    const s = L.emptyMarket();
    const u = seller();
    const { lot } = put(s, u);
    L.cancelListing(s, u, lot.id);
    assert.equal(L.cancelListing(s, u, lot.id).code, 'MARKET_LOT_CLOSED');
  });
});

describe('истечение срока', () => {
  it('через неделю лот истекает и уходит с витрины', () => {
    const s = L.emptyMarket();
    const u = seller();
    const { lot } = put(s, u);
    const later = lot.expiresAt + 1;
    const expired = L.expireListings(s, later);
    assert.equal(expired.length, 1);
    assert.equal(s.listings[0].status, L.STATUS.EXPIRED);
    assert.equal(L.browse(s).length, 0);
  });

  it('до срока лот жив', () => {
    const s = L.emptyMarket();
    const { lot } = put(s, seller());
    assert.equal(L.expireListings(s, lot.expiresAt - 1).length, 0);
    assert.equal(L.browse(s).length, 1);
  });

  it('замок при истечении снимает вызывающий — профиля здесь нет', () => {
    // Модуль возвращает список истёкших; снять замок он не может, потому что
    // профиль продавца сюда не приходит. Контракт зафиксирован тестом.
    const s = L.emptyMarket();
    const u = seller();
    const { lot } = put(s, u);
    const expired = L.expireListings(s, lot.expiresAt + 1);
    assert.equal(market.isLockedByMarket(u, 'h1'), true, 'сам модуль замок не трогает');
    expired.forEach((l) => market.unlockListing(u, l.itemId));
    assert.equal(market.isLockedByMarket(u, 'h1'), false);
  });
});

describe('продажа', () => {
  it('закрывает лот и отдаёт выплату за вычетом комиссии', () => {
    const s = L.emptyMarket();
    const { lot } = put(s, seller(), { price: 100 });
    const r = L.settleSale(s, lot.id, { buyerId: 'u9' });
    assert.equal(r.ok, true);
    assert.equal(r.payout.net, 90);
    assert.equal(r.payout.commission, 10);
    assert.equal(s.listings[0].status, L.STATUS.SOLD);
    assert.equal(s.listings[0].buyerId, 'u9');
  });

  it('повторный расчёт НЕ платит дважды', () => {
    // Ретраи платёжного провайдера — норма, идемпотентность обязательна.
    const s = L.emptyMarket();
    const { lot } = put(s, seller(), { price: 100 });
    const first = L.settleSale(s, lot.id, { buyerId: 'u9' });
    const second = L.settleSale(s, lot.id, { buyerId: 'u9' });
    assert.equal(first.alreadySettled, false);
    assert.equal(second.alreadySettled, true);
    assert.deepEqual(second.payout, first.payout);
    assert.equal(s.listings.filter((l) => l.status === L.STATUS.SOLD).length, 1);
  });

  it('отменённый лот продать нельзя', () => {
    const s = L.emptyMarket();
    const u = seller();
    const { lot } = put(s, u);
    L.cancelListing(s, u, lot.id);
    assert.equal(L.settleSale(s, lot.id, {}).code, 'MARKET_LOT_CLOSED');
  });
});

describe('витрина и уборка', () => {
  it('показываются только активные, свежие сверху', () => {
    const s = L.emptyMarket();
    const u = seller();
    market.buySlot(u, { chargeGold: ok });
    const a = put(s, u, { itemId: 'h1', now: 1000 });
    const b = put(s, u, { itemId: 'h2', subject: legendaryHero({ uid: 'h2' }), now: 2000 });
    L.cancelListing(s, u, a.lot.id);
    const shown = L.browse(s);
    assert.equal(shown.length, 1);
    assert.equal(shown[0].id, b.lot.id);
  });

  it('фильтр по категории', () => {
    const s = L.emptyMarket();
    const u = seller();
    market.buySlot(u, { chargeGold: ok });
    put(s, u, { itemId: 'h1' });
    L.createListing(s, u, {
      category: 'equipment', itemId: 'i1', price: 26, subject: legendaryItem(), chargeGold: ok,
    });
    assert.equal(L.browse(s, { category: 'heroes' }).length, 1);
    assert.equal(L.browse(s, { category: 'equipment' }).length, 1);
  });

  it('свои лоты видны вместе с закрытыми', () => {
    const s = L.emptyMarket();
    const u = seller();
    const { lot } = put(s, u);
    L.cancelListing(s, u, lot.id);
    assert.equal(L.myListings(s, 'u1').length, 1);
    assert.equal(L.myListings(s, 'u2').length, 0);
  });

  it('старые закрытые лоты вычищаются, активные остаются', () => {
    // Блоб читается целиком на каждом заходе на витрину — расти вечно он не может.
    const now = Date.now();
    const s = L.emptyMarket();
    const u = seller();
    market.buySlot(u, { chargeGold: ok });
    const a = put(s, u, { itemId: 'h1' });
    put(s, u, { itemId: 'h2', subject: legendaryHero({ uid: 'h2' }) });
    L.cancelListing(s, u, a.lot.id, now - 30 * 86_400_000);
    const removed = L.pruneClosed(s, { keepDays: 14, now });
    assert.equal(removed, 1);
    assert.equal(s.listings.length, 1);
    assert.equal(s.listings[0].status, L.STATUS.ACTIVE);
  });

  it('битое состояние не роняет витрину', () => {
    assert.deepEqual(L.browse(null), []);
    assert.deepEqual(L.browse({ listings: 'мусор' }), []);
    assert.equal(L.expireListings(undefined).length, 0);
  });
});
