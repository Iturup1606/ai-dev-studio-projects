// Обменник осколков (1.9.65).
//
// Валюта — «Осколок мирового босса», тот же материал, что событие уже выдаёт за
// пороги урона и за место в суточном рейтинге.
//
// Здесь закреплены два класса ошибок, каждый из которых ловился прогоном
// покупки ДО выкладки и каждый раз означал бы дыру в экономике:
//   1. списание, которое ничего не списывает (товар раздавался бесплатно);
//   2. выдача, которая ничего не выдаёт (игрок платил в пустоту).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const shop = require('../world-boss-shop');
const { addMaterial, getMaterialAmount } = require('../materials');
const { MILESTONES, RANK_REWARDS } = require('../world-boss');

const player = (shards = 0) => {
  const u = { resources: {}, materials: {} };
  if (shards) addMaterial(u, shop.CURRENCY_MATERIAL, shards);
  return u;
};
const shardsOf = (u) => getMaterialAmount(u, shop.CURRENCY_MATERIAL);

describe('обменник: деньги и товар', () => {
  it('покупка РЕАЛЬНО списывает осколки', () => {
    // Первая версия списывала отрицательным начислением, а addMaterial обрезает
    // count снизу нулём — осколки не уходили вовсе.
    const u = player(300);
    const r = shop.buyWorldBossLot(u, 'summon_card', 2);
    assert.equal(r.ok, true);
    assert.equal(r.spent, shop.LOT_BY_ID.summon_card.cost * 2);
    assert.equal(shardsOf(u), 300 - r.spent, 'осколки обязаны уйти со счёта');
    assert.equal(u.resources.summonCards, 2);
  });

  it('КАЖДЫЙ лот витрины действительно что-то выдаёт', () => {
    // Закалочные ядра продавались через kind:"material", а ветки для него в
    // выдаче не было: осколки списывались, ядер не появлялось.
    for (const lot of shop.LOTS) {
      const u = player(lot.cost);
      const r = shop.buyWorldBossLot(u, lot.id, 1);
      assert.equal(r.ok, true, `${lot.id}: покупка не прошла`);
      const gotResource = (u.resources[lot.key] || 0) > 0;
      const gotMaterials = Object.values(u.materials || {})
        .reduce((s, n) => s + n, 0) > 0;
      assert.ok(gotResource || gotMaterials, `${lot.id}: списали осколки и не выдали ничего`);
    }
  });

  it('без осколков не выдаётся ничего', () => {
    const u = player(0);
    const r = shop.buyWorldBossLot(u, 'crystals_big', 1);
    assert.equal(r.ok, false);
    assert.equal(r.error, 'NOT_ENOUGH_SHARDS');
    assert.equal(u.resources.crystals, undefined);
  });

  it('хватает на меньшее, чем просили — берём сколько можем', () => {
    const lot = shop.LOT_BY_ID.summon_card;
    const u = player(lot.cost * 2 + 5);
    const r = shop.buyWorldBossLot(u, 'summon_card', 5);
    assert.equal(r.count, 2);
    assert.equal(shardsOf(u), 5);
  });
});

describe('обменник: недельные лимиты', () => {
  it('лимит лота не даёт скупить всё за раз', () => {
    const u = player(100_000);
    const r = shop.buyWorldBossLot(u, 'summon_card', 99);
    assert.equal(r.count, shop.LOT_BY_ID.summon_card.limit);
    assert.equal(shop.buyWorldBossLot(u, 'summon_card', 1).error, 'LIMIT_REACHED');
  });

  it('новая неделя открывает витрину заново', () => {
    const u = player(100_000);
    const week1 = Date.UTC(2026, 7, 5);
    shop.buyWorldBossLot(u, 'crystals_big', 99, week1);
    assert.equal(shop.buyWorldBossLot(u, 'crystals_big', 1, week1).error, 'LIMIT_REACHED');
    assert.equal(shop.buyWorldBossLot(u, 'crystals_big', 1, Date.UTC(2026, 7, 12)).ok, true);
  });

  it('неделя начинается с понедельника по UTC', () => {
    const mon = shop.weekKey(Date.UTC(2026, 7, 3));
    assert.equal(shop.weekKey(Date.UTC(2026, 7, 9, 23, 59)), mon);
    assert.notEqual(shop.weekKey(Date.UTC(2026, 7, 10)), mon);
  });
});

describe('цены соотнесены с наградами самого события', () => {
  it('закалочные ядра — самый дорогой лот: их больше нигде не купить', () => {
    // gear-forging.js: ядро НЕ покупается за ресурсы, только дроп с боссов.
    // Если оно окажется дешевле призывов или алмазов — обменник потеряет смысл.
    const core = shop.LOT_BY_ID.temper_core;
    const perUnit = (id) => shop.LOT_BY_ID[id].cost / shop.LOT_BY_ID[id].amount;
    assert.ok(core.cost > perUnit('crystals_big') * 50,
      'ядро должно стоить заметно дороже алмазов за ту же цену');
    assert.ok(core.cost >= perUnit('summon_card'), 'ядро не дешевле карты призыва');
  });

  it('за неделю нельзя выкупить витрину даже с первого места', () => {
    const perDayShards = MILESTONES.reduce((s, m) => s + (m.shards || 0), 0);
    const bestRank = Math.max(...RANK_REWARDS.map((r) => r.shards || 0));
    const weeklyBest = (perDayShards + bestRank) * 7;
    const shelf = shop.LOTS.reduce((s, l) => s + l.cost * l.limit, 0);
    assert.ok(shelf > weeklyBest * 2,
      `витрина ${shelf}, а первое место набирает ${weeklyBest} — выбирать не приходится`);
  });

  it('слабейший участник за неделю может купить хоть что-то', () => {
    const worstRank = Math.min(...RANK_REWARDS.map((r) => r.shards || 0));
    const weeklyWorst = worstRank * 7;
    const cheapest = Math.min(...shop.LOTS.map((l) => l.cost));
    assert.ok(cheapest <= weeklyWorst,
      `дешевле всего ${cheapest}, а слабый набирает ${weeklyWorst} за неделю`);
  });
});
