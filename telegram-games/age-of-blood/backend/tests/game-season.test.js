const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  GAME_SEASON_EPOCH,
  GAME_SEASON_LENGTH_MS,
  currentGameSeason,
  buildSeasonResetPreview,
  resetUserForGameSeason,
  restoreSeasonArchive,
} = require('../game-season');
const { spendResource } = require('../resources');
const { recordEconomyDelta, publicEconomyTelemetry } = require('../economy-telemetry');
const { applyPvpSeasonOutcome } = require('../pvp-season');
const { SEASON_PASS_DAYS, CLAIM_ALL_COST } = require('../season-pass');
const { attackSeasonFinale, publicSeasonFinale } = require('../season-finale');
const { startReturningCampaign, returningQuestProgress, publicReturningCampaign, claimReturningQuest } = require('../returning-quests');
const { simulateFirstSession } = require('../first-session-simulator');

describe('unified 30-day game season', () => {
  it('uses exact contiguous 30-day windows', () => {
    const first = currentGameSeason(GAME_SEASON_EPOCH + 1);
    const second = currentGameSeason(GAME_SEASON_EPOCH + GAME_SEASON_LENGTH_MS + 1);
    assert.equal(first.totalDays, 30);
    assert.equal(second.seasonIndex, first.seasonIndex + 1);
    assert.equal(first.endAt, second.startAt);
  });

  it('preserves only hero identity and stars from hero progression', () => {
    const now = GAME_SEASON_EPOCH + GAME_SEASON_LENGTH_MS + 1000;
    const user = {
      gameSeasonId: 'gs0',
      purchasedCrystalsBalance: 125,
      resources: { gold: 999999, wood: 9, stone: 9, iron: 9, crystals: 300, summonCards: 4 },
      heroes: [{ uid: 'h1', templateId: 'knight', stars: 5, level: 42, hp: 12, expertise: { str: 9 }, statLevels: { attack: 8 }, skills: [{ slot: 1, level: 7 }] }],
      ownedCosmetics: ['arena_crown'],
      founderBadge: true,
      realShopPurchases: ['founder_pack'],
    };
    resetUserForGameSeason(user, now);
    assert.equal(user.heroes[0].uid, 'h1');
    assert.equal(user.heroes[0].templateId, 'knight');
    assert.equal(user.heroes[0].stars, 5);
    assert.equal(user.heroes[0].level, 1);
    assert.equal(user.heroes[0].skills[0].level, 0);
    assert.equal(user.resources.crystals, 125);
    assert.equal(user.resources.summonCards, 0);
    assert.deepEqual(user.ownedCosmetics, ['arena_crown']);
    assert.equal(user.founderBadge, true);
    assert.equal(user.seasonArchives.length, 1);
    assert.equal(user.seasonArchives[0].seasonId, 'gs0');
  });

  it('previews without mutation and can restore the automatic backup', () => {
    const now = GAME_SEASON_EPOCH + GAME_SEASON_LENGTH_MS + 1000;
    const user = {
      gameSeasonId: 'gs0',
      purchasedCrystalsBalance: 20,
      resources: { gold: 777, wood: 10, stone: 10, iron: 10, crystals: 70, summonCards: 2 },
      heroes: [{ uid: 'h1', templateId: 'knight', stars: 3, level: 14, skills: [] }],
      equipmentInventory: ['iron_sword'],
      materials: { iron_ore: 12 },
    };
    const preview = buildSeasonResetPreview(user, now);
    assert.equal(preview.removedSummary.earnedCrystals, 50);
    assert.equal(preview.preserved.heroes[0].stars, 3);
    assert.equal(user.resources.gold, 777);
    const result = resetUserForGameSeason(user, now);
    assert.equal(user.resources.gold, 12000);
    assert.equal(restoreSeasonArchive(user, result.archiveId), true);
    assert.equal(user.resources.gold, 777);
    assert.equal(user.heroes[0].level, 14);
  });

  it('spends earned crystals before purchased crystals', () => {
    const user = { resources: { crystals: 200 }, purchasedCrystalsBalance: 80 };
    assert.equal(spendResource(user, 'crystals', 130), true);
    assert.equal(user.resources.crystals, 70);
    assert.equal(user.purchasedCrystalsBalance, 70);
  });

  it('gives only symbolic season progress for a PvP loss', () => {
    const season = currentGameSeason();
    const user = { gameSeasonId: season.seasonId, seasonId: season.seasonId, seasonPoints: 0, arenaRating: 1000, battlePass: {} };
    const result = applyPvpSeasonOutcome(user, { won: false, opponentRating: 1000 });
    assert.equal(result.seasonPointsDelta, 2);
  });

  it('keeps Diamond Pass crystal refund below the 600 cap', () => {
    const total = SEASON_PASS_DAYS.reduce((sum, day) => sum + (day.diamond.crystals || 0), 0);
    assert.equal(total, 400);
    assert.ok(total <= 600);
  });

  it('makes bulk claiming free and keeps the final reward after reset', () => {
    assert.equal(CLAIM_ALL_COST, 0);
    const day30 = SEASON_PASS_DAYS.find((day) => day.day === 30);
    assert.deepEqual(day30.free, { hero: 'rare' });
    assert.deepEqual(day30.gold, { hero: 'epic' });
    assert.deepEqual(day30.diamond, { hero: 'legendary' });
  });

  it('introduces the first guaranteed legendary gear on day 14', () => {
    const before = SEASON_PASS_DAYS.slice(0, 13);
    assert.equal(before.some((day) => day.free.gear === 'legendary' || day.gold.gear === 'legendary' || day.diamond.gear === 'legendary'), false);
    assert.equal(SEASON_PASS_DAYS[13].diamond.gear, 'legendary');
  });

  it('aggregates seasonal resource sources and sinks', () => {
    const user = { gameSeasonId: 'gs9' };
    recordEconomyDelta(user, { gold: 1000, crystals: 20 }, 'quest');
    recordEconomyDelta(user, { gold: -400, crystals: -5 }, 'upgrade');
    const telemetry = publicEconomyTelemetry(user);
    assert.equal(telemetry.sources.gold, 1000);
    assert.equal(telemetry.sinks.gold, 400);
    assert.equal(telemetry.net.crystals, 15);
    assert.equal(telemetry.eventCount, 2);
  });

  it('opens the finale on day 28 and grants one persistent hero star', () => {
    const now = GAME_SEASON_EPOCH + 27 * 86400000 + 1000;
    const user = { id: 'finalist', heroes: [{ uid: 'h1', name: 'Iron Vanguard', stars: 2, maxStars: 7 }], battleTeam: ['h1'] };
    assert.equal(publicSeasonFinale(user, 10000, now).available, true);
    let result;
    for (let i = 0; i < 3; i += 1) result = attackSeasonFinale(user, 10000, now);
    assert.equal(result.defeated, true);
    assert.equal(user.heroes[0].stars, 3);
    assert.equal(result.starReward.heroName, 'Iron Vanguard');
  });

  it('starts a seven-day return chain after a 2–7 day break', () => {
    const now = Date.parse('2026-06-10T12:00:00Z');
    const user = { gameSeasonId: 'gs1' };
    startReturningCampaign(user, { now, awayMs: 3 * 86400000 });
    returningQuestProgress(user, 'battles', 3, now);
    const campaign = publicReturningCampaign(user, now);
    assert.equal(campaign.awayDays, 3);
    assert.equal(campaign.quests.find((q) => q.id === 'return_battles').claimable, true);
    assert.equal(claimReturningQuest(user, 'return_battles', now).ok, true);
  });

  it('passes the automated first-60-minute release gate', () => {
    const report = simulateFirstSession();
    assert.equal(report.passed, true, JSON.stringify(report.gates));
    assert.ok(report.summary.medianFirstBattleMinute <= 10);
  });
});
