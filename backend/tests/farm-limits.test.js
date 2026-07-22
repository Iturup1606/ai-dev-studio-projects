const test = require('node:test');
const assert = require('node:assert/strict');
const {
  FULL_REWARD_BATTLES, REDUCED_REWARD_BATTLES, REDUCED_FACTOR, TAIL_FACTOR,
  consumeFarmBattle, applyFarmFactor, publicFarmState,
} = require('../farm-limits');

test('первые бои дня дают полную награду', () => {
  const user = {};
  for (let i = 0; i < FULL_REWARD_BATTLES; i += 1) {
    assert.equal(consumeFarmBattle(user), 1, `бой ${i + 1}`);
  }
});

test('после лимита награда урезается, затем падает в хвост', () => {
  const user = {};
  for (let i = 0; i < FULL_REWARD_BATTLES; i += 1) consumeFarmBattle(user);
  assert.equal(consumeFarmBattle(user), REDUCED_FACTOR);
  while (user.farmCounters.pve < REDUCED_REWARD_BATTLES) consumeFarmBattle(user);
  assert.equal(consumeFarmBattle(user), TAIL_FACTOR);
});

test('затухание бьёт только по мягким ресурсам', () => {
  const reward = { gold: 10000, wood: 2000, stone: 1000, iron: 500, crystals: 15, heroDust: 2 };
  const out = applyFarmFactor(reward, 0.35);
  assert.equal(out.gold, 3500);
  assert.equal(out.wood, 700);
  assert.equal(out.iron, 175);
  assert.equal(out.crystals, 15, 'кристаллы не режем');
  assert.equal(out.heroDust, 2, 'пыль не режем');
});

test('коэффициент 1 не меняет награду', () => {
  const reward = { gold: 100, crystals: 5 };
  assert.deepEqual(applyFarmFactor(reward, 1), reward);
});

test('счётчик сбрасывается на новый день', () => {
  const user = {};
  const yesterday = Date.now() - 26 * 3600 * 1000;
  for (let i = 0; i < 30; i += 1) consumeFarmBattle(user, yesterday);
  assert.equal(publicFarmState(user, Date.now()).fullRewardLeft, FULL_REWARD_BATTLES);
  assert.equal(consumeFarmBattle(user, Date.now()), 1);
});
