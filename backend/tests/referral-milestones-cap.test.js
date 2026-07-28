// 1.4.9: реферальные milestone-алмазы (30/60/120💎) идут через
// capReferralCrystals — реферальный потолок 150💎/день плюс общий кап 200.
// Раньше основная награда за реферала капалась, а milestone начислялся
// напрямую referrer.resources.crystals += в обход обоих капов.
// 1.6.x: квалификация вынесена из server.js в referral-qualify.js — контракт
// привязан к новому модулю.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const { checkReferralMilestones, REFERRAL_MILESTONES } = require('../economy-features');
const { capReferralCrystals, REFERRAL_DAILY_CRYSTAL_CAP } = require('../economy-limits');

const src = fs.readFileSync(require.resolve('../referral-qualify.js'), 'utf8');

// Точная копия applyReward-колбэка из settleReferral (referral-qualify.js) —
// привязка к реальному коду контрактным тестом ниже.
function applyMilestoneRewards(referrer) {
  return checkReferralMilestones(referrer, (reward) => {
    if (reward.gold) referrer.resources.gold += reward.gold;
    if (reward.crystals) referrer.resources.crystals += capReferralCrystals(referrer, reward.crystals);
    if (reward.summonCards) referrer.resources.summonCards = (referrer.resources.summonCards || 0) + reward.summonCards;
  });
}

describe('контракт: milestone-алмазы капнуты в settleReferral', () => {
  it('referral-qualify.js начисляет milestone-кристаллы через capReferralCrystals', () => {
    const start = src.indexOf('checkReferralMilestones(referrer');
    assert.ok(start >= 0, 'колбэк checkReferralMilestones не найден');
    const chunk = src.slice(start, start + 800);
    assert.ok(
      chunk.includes('capReferralCrystals(referrer, reward.crystals)'),
      'milestone-кристаллы должны идти через capReferralCrystals',
    );
    assert.ok(
      !chunk.includes('referrer.resources.crystals += reward.crystals'),
      'прямое начисление в обход капа должно быть удалено',
    );
  });
});

describe('реферальные milestone — дневной потолок', () => {
  const crystalMilestone = REFERRAL_MILESTONES.find((m) => m.reward.crystals);

  function makeReferrer(alreadyToday) {
    const today = new Date().toISOString().slice(0, 10);
    return {
      id: 'u_referrer',
      resources: { gold: 0, crystals: 0, summonCards: 0 },
      referralCount: crystalMilestone.count,
      // Уже выданные milestone не пересекаются с crystalMilestone.count.
      referralMilestonesClaimed: REFERRAL_MILESTONES
        .filter((m) => m.count !== crystalMilestone.count)
        .map((m) => m.count),
      referralCrystalDay: { day: today, amount: alreadyToday },
      econCrystalDay: { day: today, total: alreadyToday },
    };
  }

  it('milestone обрезается реферальным потолком 150💎/день', () => {
    const referrer = makeReferrer(REFERRAL_DAILY_CRYSTAL_CAP - 10); // 140 выдано сегодня
    const unlocked = applyMilestoneRewards(referrer);

    assert.equal(unlocked.length, 1, 'разблокирован ровно один milestone');
    assert.equal(
      referrer.resources.crystals,
      10,
      `из ${crystalMilestone.reward.crystals}💎 milestone выдано только 10 — потолок ${REFERRAL_DAILY_CRYSTAL_CAP}/день`,
    );
    assert.equal(referrer.referralCrystalDay.amount, REFERRAL_DAILY_CRYSTAL_CAP);
  });

  it('при исчерпанном потолке milestone даёт 0💎 (золото и карты не затронуты)', () => {
    const referrer = makeReferrer(REFERRAL_DAILY_CRYSTAL_CAP);
    const unlocked = applyMilestoneRewards(referrer);

    assert.equal(unlocked.length, 1);
    assert.equal(referrer.resources.crystals, 0, 'кристаллы сверх потолка не выдаются');
    assert.ok(referrer.resources.gold > 0, 'золото milestone не капается');
  });

  it('без выдачи за сегодня milestone проходит целиком, но не выше потолка', () => {
    const referrer = makeReferrer(0);
    applyMilestoneRewards(referrer);

    const expected = Math.min(crystalMilestone.reward.crystals, REFERRAL_DAILY_CRYSTAL_CAP);
    assert.equal(referrer.resources.crystals, expected);
    assert.equal(referrer.referralCrystalDay.amount, expected);
  });
});
