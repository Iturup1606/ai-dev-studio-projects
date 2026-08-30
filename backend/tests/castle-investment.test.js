// 2.0.21 (аудит): castleInvestment был мёртвой фичей. Цена инвестиции
// считалась от СУТОЧНОЙ (24ч) добычи золота, а оффлайн-начисление пассивки
// капается PASSIVE_OFFLINE_CAP_HOURS (12ч) — бонус физически не успевал
// отбить цену, инвестиция не окупалась никогда. Теперь цена считается от
// того же капнутого интервала (12ч), что и остальная пассивка.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {
  castleInvestmentCost,
  castleInvestmentBonus,
  startCastleInvestment,
  CASTLE_INVEST_GOLD,
} = require('../economy-features');
const { resourceProductionIncome, ECON_SCALE } = require('../economy');
const { PASSIVE_OFFLINE_CAP_SECONDS } = require('../economy-limits');

// Множитель пассивного дохода живёт в server.js (BUILDING_INCOME_MULT) и не
// экспортируется — достаём из исходника, чтобы тест не разошёлся с игрой.
const serverSrc = fs.readFileSync(require.resolve('../server.js'), 'utf8');
const BUILDING_INCOME_MULT = Number(serverSrc.match(/BUILDING_INCOME_MULT = ([\d.]+)/)?.[1]);
assert.ok(BUILDING_INCOME_MULT > 0, 'BUILDING_INCOME_MULT не найден в server.js');

function makeUser(goldMineLevel, gold = 0) {
  return {
    id: 'invest-user',
    buildings: { gold_mine: { level: goldMineLevel } },
    resources: { gold, wood: 0, stone: 0, iron: 0, crystals: 0, summonCards: 0 },
  };
}

describe('castleInvestmentCost — цена от капнутого интервала (12ч)', () => {
  it('цена совпадает с 8% добычи золота за PASSIVE_OFFLINE_CAP_SECONDS', () => {
    const user = makeUser(3);
    const perSec = resourceProductionIncome(user.buildings).gold;
    const expected = Math.max(
      CASTLE_INVEST_GOLD,
      Math.min(40000 * ECON_SCALE, Math.round((perSec * PASSIVE_OFFLINE_CAP_SECONDS * 0.08) / 100) * 100),
    );
    assert.equal(castleInvestmentCost(user), expected);
  });

  it('цена ниже прежней (от суток): инвестиция перестала быть заведомо убыточной', () => {
    const user = makeUser(3);
    const perSec = resourceProductionIncome(user.buildings).gold;
    const oldBasis = Math.max(
      CASTLE_INVEST_GOLD,
      Math.min(40000 * ECON_SCALE, Math.round((perSec * 86400 * 0.08) / 100) * 100),
    );
    assert.ok(
      castleInvestmentCost(user) < oldBasis,
      `цена от 12ч (${castleInvestmentCost(user)}) должна быть ниже цены от 24ч (${oldBasis})`,
    );
  });

  it('бонус отбивает цену за время действия инвестиции (24ч) при elapsed ≤ 12ч', () => {
    const user = makeUser(3);
    const perSec = resourceProductionIncome(user.buildings).gold;
    const cost = castleInvestmentCost(user);
    const bonus = 0.10; // CASTLE_INVEST_INCOME_BONUS — проверяется поведенческим тестом ниже
    // Доход капается 12ч за сессию, но инвестиция живёт 24ч: два капнутых
    // интервала (утро/вечер) дают полные сутки бонусной добычи.
    const cappedSessionGold = perSec * bonus * BUILDING_INCOME_MULT * PASSIVE_OFFLINE_CAP_SECONDS;
    assert.ok(cappedSessionGold > 0, 'бонусная добыча за капнутый интервал должна быть > 0');
    const fullDurationGold = cappedSessionGold * (24 / (PASSIVE_OFFLINE_CAP_SECONDS / 3600));
    assert.ok(
      fullDurationGold > cost,
      `бонус за 24ч (${Math.round(fullDurationGold)}) должен отбивать цену (${cost})`,
    );
  });
});

describe('castleInvestment — начисление бонуса', () => {
  it('после invest бонус активен и платит, после activeUntil — ноль', () => {
    const user = makeUser(3, 100000 * ECON_SCALE);
    const started = startCastleInvestment(user);
    assert.equal(started.ok, true);
    assert.ok(castleInvestmentBonus(user) > 0, 'бонус должен начисляться, пока инвестиция активна');
    assert.equal(castleInvestmentBonus(user), 0.10);

    user.castleInvestment.activeUntil = Date.now() - 1;
    assert.equal(castleInvestmentBonus(user), 0, 'после истечения бонус не платит');
  });

  it('при нехватке золота инвестиция не стартует и золото не тронуто', () => {
    const user = makeUser(3, 100);
    const started = startCastleInvestment(user);
    assert.equal(started.ok, false);
    assert.equal(user.resources.gold, 100);
    assert.ok(!user.castleInvestment, 'инвестиция не создана');
  });
});
