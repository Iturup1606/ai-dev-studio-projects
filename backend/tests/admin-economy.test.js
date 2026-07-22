const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { buildEconomyAdminReport, runSeasonResetDrill } = require('../admin-economy');
const { currentGameSeason } = require('../game-season');

function fixtureUser(id, overrides = {}) {
  const season = currentGameSeason();
  return {
    id,
    gameSeasonId: season.seasonId,
    seasonId: season.seasonId,
    resources: { gold: 100000, wood: 50000, stone: 40000, iron: 20000, crystals: 120, summonCards: 3 },
    purchasedCrystalsBalance: 20,
    heroes: [{ uid: `${id}_h1`, templateId: 'iron_vanguard', stars: 4, level: 19, skills: [{ slot: 1, level: 3 }] }],
    materials: { iron_ore: 30, wood_mat: 20 },
    equipmentInventory: ['iron_sword'],
    equipmentRolls: {},
    backpackItems: { 'equip:iron_sword': 1 },
    ownedCosmetics: ['arena_crown'],
    founderBadge: true,
    lifetimeCrystalsPurchased: 500,
    guildId: 'g_test',
    seasonPoints: 800,
    heroDust: 40,
    economyTelemetry: {
      seasonId: season.seasonId,
      eventCount: 2,
      sources: { gold: 2000, crystals: 20 },
      sinks: { gold: 500, crystals: 5 },
    },
    ...overrides,
  };
}

describe('admin economy report', () => {
  it('aggregates balances, telemetry and PvP tiers', () => {
    const users = { a: fixtureUser('a'), b: fixtureUser('b', { seasonPoints: 2600 }) };
    const report = buildEconomyAdminReport(users);
    assert.equal(report.players, 2);
    assert.equal(report.economy.balances.gold, 200000);
    assert.equal(report.economy.sources.gold, 4000);
    assert.equal(report.progression.pvpTiers.gold, 1);
    assert.equal(report.progression.pvpTiers.legend, 1);
    assert.equal(report.syntheticGate.passed, true);
  });

  it('runs a copy-only reset and restore without mutating live users', () => {
    const users = { a: fixtureUser('a'), b: fixtureUser('b') };
    const before = JSON.stringify(users);
    const result = runSeasonResetDrill(users, { sampleSize: 2 });
    assert.equal(result.mode, 'copy-only');
    assert.equal(result.liveDataMutated, false);
    assert.equal(result.tested, 2);
    assert.equal(result.passed, true, JSON.stringify(result.failures));
    assert.equal(JSON.stringify(users), before);
  });

  it('caps a drill sample at 50 profiles', () => {
    const users = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`u${i}`, fixtureUser(`u${i}`)]));
    const result = runSeasonResetDrill(users, { sampleSize: 999 });
    assert.equal(result.requested, 50);
    assert.equal(result.tested, 50);
  });

  it('reports tutorial, first-battle and D1/D3/D7 retention', () => {
    const now = Date.parse('2026-06-10T12:00:00Z');
    const createdAt = Date.parse('2026-06-01T10:00:00Z');
    const users = {
      a: fixtureUser('a', { createdAt, tutorialCompletedAt: createdAt + 1000, wins: 1, activityDays: ['2026-06-01', '2026-06-02', '2026-06-04', '2026-06-08'] }),
      b: fixtureUser('b', { createdAt, wins: 0, losses: 0, activityDays: ['2026-06-01'] }),
    };
    const report = buildEconomyAdminReport(users, now);
    assert.equal(report.retention.funnel.tutorialCompleted, 1);
    assert.equal(report.retention.funnel.firstBattle, 1);
    assert.equal(report.retention.retention.d1.pct, 50);
    assert.equal(report.retention.retention.d3.pct, 50);
    assert.equal(report.retention.retention.d7.pct, 50);
  });
});
