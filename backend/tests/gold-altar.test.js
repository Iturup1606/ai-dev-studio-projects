// Релиз 1.4.8: золотой алтарь — легенда 0.3%, пити-страховка 1/40 (гарант-эпик),
// карта призыва за золото 200k🪙 раз в 2 дня. Пити — отдельный счётчик
// (goldSummonPity), с кристаллным summonPity не смешивается; мификов нет.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {
  GOLD_SUMMON_COST,
  GOLD_SUMMON_RATES,
  GOLD_SUMMON_PITY_MAX,
  GOLD_CARD_COST,
  GOLD_CARD_COOLDOWN_MS,
  goldOddsDisplay,
  rollGoldHeroWithPity,
  goldCardStatus,
} = require('../gold-altar');
const { publicGoldSummonStatus } = require('../economy-limits');

// Харнесс-пулы: имитируют pickFromRarityPool/pickFromTierPool из server.js.
const TIER_RARITY = { 2: 'common', 3: 'uncommon', 4: 'rare' };
const pickers = {
  pickFromRarityPool: (rarity) => ({ id: `hero_${rarity}`, rarity }),
  pickFromTierPool: (tier) => ({ id: `hero_t${tier}`, rarity: TIER_RARITY[tier] }),
};
// rng → конкретная скобка: 0.001 — легенда, 0.01 — эпик, 0.5 — uncommon, 0.99 — common.
const rngTo = (v) => () => v;

test('шансы золотого алтаря суммируются ровно в 100%', () => {
  const total = GOLD_SUMMON_RATES.reduce((s, r) => s + r.chance, 0);
  assert.equal(Math.round(total * 1e6) / 1e6, 100, `сумма шансов ${total}, должна быть 100`);
});

test('цена золотого призыва 1.8.2: 200К🪙 за 1, 2М🪙 за ×10; пити 1/40 сохранено', () => {
  assert.equal(GOLD_SUMMON_COST.single, 200000, 'один призыв — 200К золота (вкладка за 50К убрана)');
  assert.equal(GOLD_SUMMON_COST.multi, 2000000, '×10 — 2М золота');
  assert.equal(GOLD_SUMMON_COST.multi, GOLD_SUMMON_COST.single * 10, '×10 — ровно десять одиночных');
  assert.equal(GOLD_SUMMON_PITY_MAX, 40, 'пити-страховка 1/40 не тронута сменой цены');
});

test('publicGoldSummonStatus отдаёт цену с сервера (клиент не зеркалит константу)', () => {
  const st = publicGoldSummonStatus({});
  assert.deepEqual(st.cost, { single: 200000, multi: 2000000 });
  assert.equal(st.pity, 0);
  assert.equal(st.pityMax, 40);
});

test('таблица шансов соответствует решению владельца (легенда 0.3%, без мифика и uncommon)', () => {
  const table = Object.fromEntries(goldOddsDisplay().map((o) => [o.rarity, o.chance]));
  // 2.0.26: uncommon убран (необычных героев нет; пустой tier-3 фолбэком уводил
  // в мификов). Его 27% добрали rare/common.
  assert.deepEqual(table, { legendary: 0.3, epic: 3, rare: 30, common: 66.7 });
  assert.equal(table.mythic, undefined, 'мифики через золото не выдаются');
  assert.equal(table.uncommon, undefined, 'uncommon убран из золотого алтаря');
});

test('пити: 39 неудачных призывов счётчик растёт, 40-й — гарант-эпик со сбросом', () => {
  const user = {};
  for (let i = 0; i < GOLD_SUMMON_PITY_MAX - 1; i += 1) {
    const t = rollGoldHeroWithPity(user, pickers, rngTo(0.99)); // common
    assert.equal(t.rarity, 'common');
    assert.equal(user.goldSummonPity, i + 1, `после призыва ${i + 1}`);
  }
  const guaranteed = rollGoldHeroWithPity(user, pickers, rngTo(0.99)); // rng игнорируется пити
  assert.equal(guaranteed.rarity, 'epic', '40-й призыв — гарантированный эпик');
  assert.equal(user.goldSummonPity, 0, 'счётчик сброшен гарантом');
});

test('пити сбрасывается естественным эпиком', () => {
  const user = { goldSummonPity: 5 };
  const t = rollGoldHeroWithPity(user, pickers, rngTo(0.01)); // скобка эпика
  assert.equal(t.rarity, 'epic');
  assert.equal(user.goldSummonPity, 0);
});

test('пити сбрасывается естественной легендой (0.3%)', () => {
  const user = { goldSummonPity: 7 };
  const t = rollGoldHeroWithPity(user, pickers, rngTo(0.001)); // скобка легенды
  assert.equal(t.rarity, 'legendary');
  assert.equal(user.goldSummonPity, 0);
});

test('обычный дроп пити не сбрасывает', () => {
  const user = { goldSummonPity: 3 };
  const t = rollGoldHeroWithPity(user, pickers, rngTo(0.3)); // rare (скобка 3.3–33.3 после удаления uncommon)
  assert.equal(t.rarity, 'rare');
  assert.equal(user.goldSummonPity, 4);
});

test('золотое пити независимо от кристаллного summonPity', () => {
  const user = { summonPity: 12 };
  rollGoldHeroWithPity(user, pickers, rngTo(0.99));
  assert.equal(user.goldSummonPity, 1);
  assert.equal(user.summonPity, 12, 'кристаллный счётчик не тронут');
});

test('карта за золото: статус кулдауна 2 дня', () => {
  const now = Date.now();
  assert.equal(goldCardStatus({}, now).available, true, 'первая покупка доступна сразу');
  const bought = { goldCardLastAt: now };
  const gate = goldCardStatus(bought, now + 1000);
  assert.equal(gate.available, false);
  assert.equal(gate.nextAvailableAt, now + GOLD_CARD_COOLDOWN_MS);
  assert.equal(goldCardStatus(bought, now + GOLD_CARD_COOLDOWN_MS).available, true, 'через 2 дня снова доступна');
  assert.equal(GOLD_CARD_COST, 200000);
  assert.equal(GOLD_CARD_COOLDOWN_MS, 2 * 24 * 60 * 60 * 1000);
});

test('контракт server.js: покупка карты — трата с replay-защитой', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const routeStart = src.indexOf("app.post('/api/summon/buy-card-gold'");
  assert.ok(routeStart > 0, 'роут /api/summon/buy-card-gold существует');
  const route = src.slice(routeStart, routeStart + 3000);
  assert.match(route, /withIdempotentResult/, 'результат кэшируется по requestId — повтор без двойной выдачи');
  assert.match(route, /actionType: 'summon_buy_card_gold'/, 'списание через chargeResources с requestId-дедупом');
  assert.match(route, /GOLD_CARD_COOLDOWN/, 'кулдаун 2 дня отдаёт 429');
});

test('контракт server.js: золотой призыв идёт через rollGoldHeroWithPity', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const routeStart = src.indexOf("app.post('/api/summon/gold'");
  const route = src.slice(routeStart, routeStart + 3000);
  assert.match(route, /rollGoldHeroWithPity\(user, GOLD_ALTAR_PICKERS\)/, 'пити 1/40 применяется в роуте');
});

test('контракт server.js: списание — GOLD_SUMMON_COST.single/multi через chargeResources', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  const routeStart = src.indexOf("app.post('/api/summon/gold'");
  const route = src.slice(routeStart, routeStart + 3000);
  assert.match(route, /n === 10 \? GOLD_SUMMON_COST\.multi : GOLD_SUMMON_COST\.single/,
    'цена берётся из единого источника gold-altar.js, а не литералом');
  assert.match(route, /chargeResources\(user, \{ gold: cost \}/,
    'списание золота — через anti-cheat ledger с requestId-дедупом');
});

test('контракт server.js: publicState отдаёт клиенту goldSummonCost', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /goldSummonCost:\s*\{\s*single: GOLD_SUMMON_COST\.single, multi: GOLD_SUMMON_COST\.multi \}/,
    'фронт берёт цену призыва с сервера, ручное зеркало — только фолбэк');
});

test('контракт server.js: publicState отдаёт клиенту goldSummonPityMax', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /goldSummonPityMax:\s*GOLD_SUMMON_PITY_MAX/,
    'фронт берёт pityMax с сервера, ручное зеркало константы удалено');
});
