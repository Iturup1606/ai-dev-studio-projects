/**
 * Alliance system tests — run: node --test backend/tests/alliance.test.js
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const alliance = require('../alliance');

function mockUser(id = 'u1') {
  return {
    id,
    firstName: 'Test',
    allianceGlory: 500,
    allianceGloryDonated: 0,
    resources: { gold: 1000, wood: 500, stone: 500, iron: 100 },
  };
}

function mockGuild(ownerId = 'u1') {
  return {
    id: 'g1',
    name: 'Blood Legion',
    ownerId,
    members: [ownerId],
    level: 1,
    gloryXp: 0,
    buildings: { council_hall: 1, barracks: 2, treasury: 1, academy: 1 },
    tech: {},
    treasury: { gold: 0, wood: 0, stone: 0, iron: 0 },
    helpRequests: [],
    chat: [],
    boss: { level: 1, hp: 1000, maxHp: 1000, name: 'Boss', icon: '👹', damageLog: {} },
    createdAt: Date.now(),
  };
}

describe('alliance glory', () => {
  it('donates glory and levels alliance', () => {
    const user = mockUser();
    const guild = alliance.ensureAllianceGuild(mockGuild());
    const result = alliance.donateGlory(user, guild, 200);
    assert.equal(result.ok, true);
    assert.equal(result.donated, 200);
    assert.equal(user.allianceGlory, 300);
    assert.equal(guild.gloryXp, 200);
  });

  it('awards glory from sources', () => {
    const user = mockUser();
    const guild = alliance.ensureAllianceGuild(mockGuild());
    const guilds = { g1: guild };
    user.guildId = 'g1';
    const amount = alliance.awardAllianceGlory(user, 'pve_win', guilds, 'g1');
    assert.ok(amount >= 12);
    assert.ok(user.allianceGlory >= amount);
  });
});

describe('alliance combat bonus', () => {
  it('includes barracks and tech', () => {
    const guild = alliance.ensureAllianceGuild(mockGuild());
    guild.tech.war_drill = 2;
    const bonus = alliance.allianceCombatBonus(guild);
    assert.ok(bonus > 0);
  });
});

describe('alliance help', () => {
  it('reduces construction timer on help click', () => {
    const owner = mockUser('owner');
    const helper = mockUser('helper');
    const guild = alliance.ensureAllianceGuild(mockGuild('owner'));
    guild.members.push('helper');
    owner.constructionQueue = {
      type: 'building',
      key: 'kazarma',
      targetLevel: 2,
      finishAt: Date.now() + 3600 * 1000,
    };
    alliance.pushHelpRequest(owner, guild, 'building', 'constructionQueue');
    const before = owner.constructionQueue.finishAt;
    const users = { owner, helper };
    const result = alliance.clickHelp(helper, guild, users);
    assert.equal(result.ok, true);
    assert.equal(result.helped, 1);
    assert.ok(owner.constructionQueue.finishAt < before);
  });
});

describe('alliance forts', () => {
  it('captures fort when garrison hp reaches zero', () => {
    const guild = alliance.ensureAllianceGuild(mockGuild());
    const world = alliance.getAllianceWorld();
    const fort = world.forts.find((f) => !f.attack) || world.forts[0];
    fort.ownerAllianceId = null;
    fort.attack = null;
    fort.garrisonHp = 1000;
    fort.garrisonMaxHp = 1000;
    const start = alliance.startFortAttack(guild, fort.id, 'u1');
    assert.equal(start.ok, true, start.error || 'start failed');
    const result = alliance.applyFortDamage(fort.id, guild.id, 'u1', 2000);
    assert.equal(result.ok, true);
    assert.equal(result.captured, true);
    assert.equal(fort.ownerAllianceId, guild.id);
  });

  it('ticks fort income into treasury', () => {
    const guild = alliance.ensureAllianceGuild(mockGuild());
    const world = alliance.getAllianceWorld();
    world.forts[0].ownerAllianceId = guild.id;
    world.forts[0].bonus = { gold: 120 };
    guild._fortIncomeLastTick = Date.now() - 2 * 3600 * 1000;
    alliance.tickFortIncome(guild);
    assert.ok(guild.treasury.gold >= 240);
  });
});

describe('alliance war', () => {
  it('declares war between guilds', () => {
    const g1 = alliance.ensureAllianceGuild({ ...mockGuild(), id: 'g1' });
    const g2 = alliance.ensureAllianceGuild({ ...mockGuild('u2'), id: 'g2', ownerId: 'u2', members: ['u2'] });
    const guilds = { g1, g2 };
    const result = alliance.declareWar(g1, 'g2', guilds);
    assert.equal(result.ok, true);
    assert.ok(g1.activeWar);
    assert.equal(g2.activeWar.id, g1.activeWar.id);
  });
});

describe('alliance chat', () => {
  it('stores chat messages', () => {
    const guild = alliance.ensureAllianceGuild(mockGuild());
    const users = { u1: mockUser() };
    const r = alliance.addChatMessage(guild, 'u1', 'Hello alliance!', users);
    assert.equal(r.ok, true);
    assert.equal(guild.chat.length, 1);
    const pub = alliance.publicChat(guild, users);
    assert.equal(pub[0].text, 'Hello alliance!');
  });
});

describe('alliance chest claim', () => {
  it('marks claimedBy and returns rewards without mutating resources', () => {
    const user = mockUser();
    const guild = alliance.ensureAllianceGuild(mockGuild());
    const chest = alliance.spawnAllianceChest(guild, 'test', { gold: 100, wood: 50 });
    const beforeGold = user.resources.gold;
    const result = alliance.claimAllianceChest(user, guild, chest.id);
    assert.equal(result.ok, true);
    assert.equal(result.rewards.gold, 100);
    assert.equal(user.resources.gold, beforeGold);
    assert.ok(chest.claimedBy.includes(user.id));
    const again = alliance.claimAllianceChest(user, guild, chest.id);
    assert.equal(again.ok, false);
  });
});

describe('alliance tag', () => {
  it('validates tags', () => {
    assert.equal(alliance.validateTag('AB'), 'AB');
    assert.equal(alliance.validateTag('A'), null);
    assert.equal(alliance.validateTag('ABCD'), 'ABCD');
  });
});
