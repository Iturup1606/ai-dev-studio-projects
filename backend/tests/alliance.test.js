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

describe('уровень альянса двигают вклады, а не отдельная валюта (1.9.32)', () => {
  it('вклад ресурсов в казну даёт опыт альянса', () => {
    const user = mockUser();
    const guild = alliance.ensureAllianceGuild(mockGuild());
    user.resources = { gold: 100000, wood: 0, stone: 0, iron: 0, crystals: 0 };
    const donated = alliance.donateTreasury(user, guild, { gold: 100000 });
    assert.equal(donated.gold, 100000);
    assert.equal(guild.gloryXp, alliance.allianceXpForContribution({ gold: 100000 }));
    assert.ok(guild.gloryXp > 0, 'иначе уровень альянса некому двигать');
  });

  it('алмазы в казне ценятся дороже мягких ресурсов', () => {
    const perCrystal = alliance.allianceXpForContribution({ crystals: 1 });
    const perThousandGold = alliance.allianceXpForContribution({ gold: 1000 });
    assert.ok(perCrystal > perThousandGold, 'премиум-вклад должен отличаться от мешка дерева');
  });

  it('старой «славы прокачки» больше нет ни как валюты, ни как механики', () => {
    // Владелец убрал её: улучшения оплачиваются казной. Проверяем, что API
    // действительно исчез, а не остался «на всякий случай».
    assert.equal(typeof alliance.donateGlory, 'undefined');
    assert.equal(typeof alliance.awardAllianceGlory, 'undefined');
  });

  it('бой по-прежнему отмечает недельную активность', () => {
    const user = mockUser();
    const guild = alliance.ensureAllianceGuild(mockGuild());
    user.guildId = 'g1';
    alliance.awardAllianceActivity(user, 'pve_win', { g1: guild }, 'g1');
    assert.ok((user.allianceActivity?.weekStars || 0) > 0, 'звезда активности должна начисляться');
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

function resetOpenFort(overrides = {}) {
  alliance.loadAllianceWorld(null);
  const fort = alliance.getAllianceWorld().forts.find((f) => !f.throne && !f.capital) || alliance.getAllianceWorld().forts.find((f) => !f.throne);
  Object.assign(fort, {
    ownerAllianceId: null,
    shieldEndsAt: null,
    assaultCount: 0,
    contributions: {},
    lastSuccessfulAllianceId: null,
    defense: [],
    processedSiege: {},
    processedDamage: {},
    baseHp: 1000,
    garrisonHp: 1000,
    garrisonMaxHp: 1000,
    damageCapPct: 1,
    ...overrides,
  });
  return fort;
}

describe('alliance forts', () => {
  it('ships exactly 6 dominion forts with 4 capitals and 1 throne', () => {
    alliance.loadAllianceWorld(null);
    const world = alliance.getAllianceWorld();
    assert.equal(world.forts.length, 6);
    assert.equal(world.forts.filter((f) => f.capital).length, 4);
    assert.equal(world.forts.filter((f) => f.throne).length, 1);
    assert.ok(world.forts.some((f) => f.tier === 'outpost'));
    assert.ok(world.forts.some((f) => f.tier === 'citadel'));
  });

  it('captures fort, restores HP and starts a 12h shield', () => {
    const fort = resetOpenFort();
    const guild = alliance.ensureAllianceGuild(mockGuild());
    const start = alliance.startFortAttack(guild, fort.id, 'u1');
    assert.equal(start.ok, true, start.error || 'start failed');
    const result = alliance.applyFortDamage(fort.id, guild.id, 'u1', 2000);
    assert.equal(result.ok, true);
    assert.equal(result.captured, true);
    assert.equal(fort.ownerAllianceId, guild.id);
    assert.ok(fort.shieldEndsAt > Date.now());
    assert.equal(fort.garrisonHp, fort.baseHp);
  });

  it('blocks assaults while the post-capture shield is active', () => {
    const fort = resetOpenFort({
      ownerAllianceId: 'owner',
      shieldEndsAt: Date.now() + 60_000,
    });
    const guild = alliance.ensureAllianceGuild(mockGuild());
    const blocked = alliance.startFortAttack(guild, fort.id, 'u1');
    assert.equal(blocked.ok, false);
    assert.match(blocked.error, /щит/i);
  });

  it('limits each attacker to a pool of siege attempts that regenerate', () => {
    const fort = resetOpenFort();
    const guild = alliance.ensureAllianceGuild(mockGuild());
    const t0 = Date.now();
    // Пул из 5 попыток — подряд.
    for (let i = 0; i < 5; i += 1) {
      assert.equal(alliance.startFortAttack(guild, fort.id, 'u1', t0 + i).ok, true, `attempt ${i}`);
    }
    // 6-я — попытки кончились.
    const out = alliance.startFortAttack(guild, fort.id, 'u1', t0 + 6);
    assert.equal(out.ok, false);
    assert.match(out.error, /попыток/i);
    // Через окно восполнения (12 мин) снова доступна одна попытка.
    const ready = alliance.startFortAttack(guild, fort.id, 'u1', t0 + 12 * 60_000 + 1);
    assert.equal(ready.ok, true, ready.error);
  });

  it('caps assault damage so one hit cannot delete a fort', () => {
    const fort = resetOpenFort({
      baseHp: 100_000,
      garrisonHp: 100_000,
      garrisonMaxHp: 100_000,
      damageCapPct: 0.07,
    });
    const guild = alliance.ensureAllianceGuild(mockGuild());
    alliance.startFortAttack(guild, fort.id, 'u1', Date.now());
    const hit = alliance.applyFortDamage(fort.id, guild.id, 'u1', 999_999);
    assert.equal(hit.captured, false);
    assert.ok(hit.damage <= Math.round(fort.garrisonMaxHp * fort.damageCapPct));
    assert.ok(fort.garrisonHp > 0);
  });

  it('ignores failed assaults for fort HP and contribution', () => {
    const fort = resetOpenFort({ garrisonHp: 800 });
    const guild = alliance.ensureAllianceGuild(mockGuild());
    alliance.startFortAttack(guild, fort.id, 'u1');
    const hpAfterStart = fort.garrisonHp;
    const fail = alliance.applyFortDamage(fort.id, guild.id, 'u1', 500, { successful: false });
    assert.equal(fail.damage, 0);
    assert.equal(fort.garrisonHp, hpAfterStart);
    assert.deepEqual(fort.contributions, {});
  });

  it('allows a contested siege and awards the fort by contribution score', () => {
    const fort = resetOpenFort();
    const g1 = alliance.ensureAllianceGuild({ ...mockGuild('u1'), id: 'g1' });
    const g2 = alliance.ensureAllianceGuild({ ...mockGuild('u2'), id: 'g2', ownerId: 'u2', members: ['u2'] });
    assert.equal(alliance.startFortAttack(g1, fort.id, 'u1').ok, true);
    alliance.applyFortDamage(fort.id, g1.id, 'u1', 700);
    assert.equal(alliance.startFortAttack(g2, fort.id, 'u2').ok, true);
    const result = alliance.applyFortDamage(fort.id, g2.id, 'u2', 400);
    assert.equal(result.captured, true);
    assert.equal(result.winnerAllianceId, g1.id);
    assert.equal(fort.ownerAllianceId, g1.id);
  });

  it('breaks equal contribution ties with the last successful assault', () => {
    const fort = resetOpenFort({
      baseHp: 200,
      garrisonHp: 200,
      garrisonMaxHp: 200,
      damageCapPct: 1,
    });
    const g1 = alliance.ensureAllianceGuild({ ...mockGuild('u1'), id: 'g1' });
    const g2 = alliance.ensureAllianceGuild({ ...mockGuild('u2'), id: 'g2', ownerId: 'u2', members: ['u2'] });
    // Direct damage path — equal scores, last hit decides.
    alliance.applyFortDamage(fort.id, g1.id, 'u1', 100);
    const result = alliance.applyFortDamage(fort.id, g2.id, 'u2', 100);
    assert.equal(result.captured, true);
    assert.equal(result.winnerAllianceId, g2.id);
  });

  it('locks the Crimson Throne until two regional capitals are controlled', () => {
    alliance.loadAllianceWorld(null);
    const guild = alliance.ensureAllianceGuild(mockGuild());
    const world = alliance.getAllianceWorld();
    const throne = world.forts.find((f) => f.throne);
    const locked = alliance.startFortAttack(guild, throne.id, 'u1');
    assert.equal(locked.ok, false);
    world.forts.filter((f) => f.capital).slice(0, 2).forEach((fort) => { fort.ownerAllianceId = guild.id; });
    const unlocked = alliance.startFortAttack(guild, throne.id, 'u1');
    assert.equal(unlocked.ok, true, unlocked.error);
  });

  it('lets the owner change defense anytime, but not more than once per hour (1.8.0)', () => {
    alliance.loadAllianceWorld(null);
    const guild = alliance.ensureAllianceGuild({
      ...mockGuild('u1'),
      members: ['u1', 'u2', 'u3'],
    });
    const fort = alliance.getAllianceWorld().forts.find((f) => f.capital);
    fort.ownerAllianceId = guild.id;
    fort.shieldEndsAt = null;
    fort.defenseChangedAt = null;
    // Щит спал — гарнизон всё равно можно сменить (раньше было нельзя).
    const ok = alliance.setFortDefense(guild, fort.id, ['u1', 'u2', 'u3', 'outsider']);
    assert.equal(ok.ok, true, ok.error);
    assert.equal(fort.defense.length, 3);
    assert.ok(fort.defense.every((slot) => ['u1', 'u2', 'u3'].includes(slot.userId)));
    // Повторная смена раньше чем через час — отказ с retryAt.
    const denied = alliance.setFortDefense(guild, fort.id, ['u1']);
    assert.equal(denied.ok, false);
    assert.match(denied.error, /не чаще раза в час/i);
    assert.equal(denied.retryAt, fort.defenseChangedAt + 60 * 60 * 1000);
    assert.equal(fort.defense.length, 3, 'гарнизон не изменился');
    // Через час — снова можно.
    fort.defenseChangedAt = Date.now() - 60 * 60 * 1000 - 1;
    const again = alliance.setFortDefense(guild, fort.id, ['u2']);
    assert.equal(again.ok, true, again.error);
    assert.deepEqual(fort.defense.map((s) => s.userId), ['u2']);
  });

  it('resets the defense cooldown on capture so the new owner sets a garrison', () => {
    const fort = resetOpenFort({ baseHp: 1000, garrisonHp: 1000, garrisonMaxHp: 1000, damageCapPct: 1 });
    fort.defenseChangedAt = Date.now(); // КД прежнего владельца
    const guild = alliance.ensureAllianceGuild({ ...mockGuild('u1'), members: ['u1', 'u2'] });
    alliance.startFortAttack(guild, fort.id, 'u1');
    alliance.applyFortDamage(fort.id, guild.id, 'u1', 999_999, { allianceTotalPower: () => 0 });
    assert.equal(fort.ownerAllianceId, guild.id);
    assert.equal(fort.defenseChangedAt, null, 'КД сброшен при захвате');
    const ok = alliance.setFortDefense(guild, fort.id, ['u1']);
    assert.equal(ok.ok, true, ok.error);
  });

  it('sets castle HP from the owner roster power on capture', () => {
    const fort = resetOpenFort({ baseHp: 1000, garrisonHp: 1000, garrisonMaxHp: 1000, damageCapPct: 1 });
    const guild = alliance.ensureAllianceGuild(mockGuild());
    alliance.startFortAttack(guild, fort.id, 'u1');
    const res = alliance.applyFortDamage(fort.id, guild.id, 'u1', 999_999, { allianceTotalPower: () => 5000 });
    assert.equal(res.captured, true);
    assert.equal(fort.garrisonMaxHp, 1000 + 5000 * 8); // база + Σмощь × 8
    assert.equal(fort.rosterMaxHp, 41000);
  });

  it('keeps two castles and releases the oldest on the third capture (2 castles + throne cap, 1.8.0)', () => {
    alliance.loadAllianceWorld(null);
    const world = alliance.getAllianceWorld();
    const guild = alliance.ensureAllianceGuild(mockGuild());
    const capitals = world.forts.filter((f) => f.capital && !f.throne);
    const [a, b, c] = capitals;
    a.ownerAllianceId = guild.id;
    a.lastCapture = { at: Date.now() - 20_000 };
    b.ownerAllianceId = guild.id;
    b.lastCapture = { at: Date.now() - 10_000 };
    Object.assign(c, {
      ownerAllianceId: null, shieldEndsAt: null, baseHp: 100, garrisonHp: 100, garrisonMaxHp: 100,
      damageCapPct: 1, contributions: {}, defense: [], attackerAttempts: {},
    });
    alliance.startFortAttack(guild, c.id, 'u1');
    const res = alliance.applyFortDamage(c.id, guild.id, 'u1', 999_999, { allianceTotalPower: () => 0 });
    assert.equal(res.captured, true);
    assert.equal(c.ownerAllianceId, guild.id);
    assert.equal(a.ownerAllianceId, null, 'самый старый замок освобождён');
    assert.equal(b.ownerAllianceId, guild.id, 'второй замок остаётся — кап 2');
    // Две столицы под контролем — Трон разблокирован (раньше кап 1 делал это невозможным).
    assert.equal(alliance.controlledCapitalCount(guild.id), 2);
  });

  it('subtracts assault damage from the defender HP and knocks them out at zero', () => {
    const fort = resetOpenFort({
      baseHp: 100_000, garrisonHp: 100_000, garrisonMaxHp: 100_000, damageCapPct: 1,
      defense: [{ userId: 'd1', maxHp: 5000, hp: 5000, availableAt: 0 }],
    });
    const guild = alliance.ensureAllianceGuild(mockGuild());
    alliance.startFortAttack(guild, fort.id, 'u1');
    const hit1 = alliance.applyFortDamage(fort.id, guild.id, 'u1', 3000, { defenderUserId: 'd1' });
    assert.equal(fort.defense[0].hp, 5000 - hit1.damage);
    assert.equal(hit1.defenderKo, false);
    const hit2 = alliance.applyFortDamage(fort.id, guild.id, 'u1', 6000, { defenderUserId: 'd1' });
    assert.equal(fort.defense[0].hp, 0);
    assert.equal(hit2.defenderKo, true);
    assert.ok(fort.defense[0].availableAt > Date.now());
  });

  it('puts a beaten defender on a 5 minute recovery timer', () => {
    const fort = resetOpenFort({
      defense: [{ userId: 'def1', availableAt: 0 }],
      garrisonHp: 500,
    });
    const guild = alliance.ensureAllianceGuild(mockGuild());
    const start = alliance.startFortAttack(guild, fort.id, 'u1');
    assert.equal(start.defenderUserId, 'def1');
    alliance.applyFortDamage(fort.id, guild.id, 'u1', 100, { successful: true, defenderUserId: 'def1' });
    assert.ok(fort.defense[0].availableAt > Date.now());
    const next = alliance.startFortAttack(guild, fort.id, 'u2', Date.now());
    assert.equal(next.ok, true);
    assert.equal(next.defenderUserId, null);
    assert.equal(next.npc, true);
  });

  it('reopens the fort after the shield expires', () => {
    const fort = resetOpenFort({
      ownerAllianceId: 'old',
      shieldEndsAt: Date.now() - 1,
      assaultCount: 4,
      contributions: { g9: { hpDamage: 10, successfulAssaults: 1 } },
      garrisonHp: 10,
      garrisonMaxHp: 2000,
    });
    const guild = alliance.ensureAllianceGuild(mockGuild());
    const open = alliance.startFortAttack(guild, fort.id, 'u1');
    assert.equal(open.ok, true, open.error);
    assert.equal(fort.shieldEndsAt, null);
    assert.deepEqual(fort.contributions, {});
    // Shield wipe restores base HP, then this assault grows max HP again.
    assert.equal(fort.assaultCount, 1);
    assert.equal(fort.garrisonHp, fort.garrisonMaxHp);
    assert.ok(fort.garrisonMaxHp >= fort.baseHp);
  });

  it('ticks fort income into treasury', () => {
    alliance.loadAllianceWorld(null);
    const guild = alliance.ensureAllianceGuild(mockGuild());
    const world = alliance.getAllianceWorld();
    world.forts[0].ownerAllianceId = guild.id;
    world.forts[0].bonus = { gold: 120 };
    guild._fortIncomeLastTick = Date.now() - 2 * 3600 * 1000;
    alliance.tickFortIncome(guild);
    assert.ok(guild.treasury.gold >= 240);
  });

  // 1.8.2: кап tickFortIncome масштабирован ×ECON_SCALE (как donateTreasury 1.8.1) —
  // раньше min(65000, current+income) схлопывал казну выше 65 000.
  it('tick fort income не схлопывает казну выше немасштабированного капа', () => {
    alliance.loadAllianceWorld(null);
    const guild = alliance.ensureAllianceGuild(mockGuild());
    const world = alliance.getAllianceWorld();
    world.forts[0].ownerAllianceId = guild.id;
    world.forts[0].bonus = { gold: 120 };
    guild.treasury.gold = 200000; // выше старого капа 65 000, ниже масштабированного 650 000
    guild._fortIncomeLastTick = Date.now() - 2 * 3600 * 1000;
    alliance.tickFortIncome(guild);
    assert.equal(guild.treasury.gold, 200240, 'доход форта добавлен поверх 200 000, без схлопывания до 65 000');
  });
});

describe('alliance war', () => {
  // 1.8.0: войны v2 — полная спека в tests/alliance-war.test.js.
  // Здесь — совместимость делегации alliance.js → alliance-war.js.
  function warGuild(id, ownerId, treasuryGold = 10000) {
    return alliance.ensureAllianceGuild({
      ...mockGuild(ownerId),
      id,
      ownerId,
      members: [ownerId, `${ownerId}_b`, `${ownerId}_c`, `${ownerId}_d`, `${ownerId}_e`],
      treasury: { gold: treasuryGold, wood: 0, stone: 0, iron: 0 },
    });
  }

  it('declares war between guilds (казна списана, фаза preparing)', () => {
    const g1 = warGuild('g1', 'u1');
    const g2 = warGuild('g2', 'u2');
    const guilds = { g1, g2 };
    const result = alliance.declareWar(g1, 'g2', guilds);
    assert.equal(result.ok, true);
    assert.ok(g1.activeWar);
    assert.equal(g2.activeWar.id, g1.activeWar.id);
    assert.equal(g1.treasury.gold, 0, 'стоимость объявления списана');
  });

  it('rejects declaring war on an already warring target', () => {
    const g1 = warGuild('g1', 'u1');
    const g2 = warGuild('g2', 'u2');
    const g3 = warGuild('g3', 'u3');
    const guilds = { g1, g2, g3 };
    assert.equal(alliance.declareWar(g2, 'g3', guilds).ok, true);
    const result = alliance.declareWar(g1, 'g2', guilds);
    assert.equal(result.ok, false);
    assert.equal(result.error, 'Противник уже воюет');
    assert.equal(g1.activeWar, null, 'война не создана');
    assert.equal(g2.activeWar.attackerId, 'g2', 'прежняя война цели не перезаписана');
  });

  it('allows declaring war on a target whose war has expired', () => {
    const g1 = warGuild('g1', 'u1');
    const g2 = warGuild('g2', 'u2');
    g2.activeWar = { id: 'w_old', attackerId: 'g9', defenderId: 'g2', endsAt: Date.now() - 1000, points: {} };
    const result = alliance.declareWar(g1, 'g2', { g1, g2 });
    assert.equal(result.ok, true);
    assert.equal(g2.activeWar.attackerId, 'g1');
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

describe('alliance chest claim route — дневной кап алмазов', () => {
  const express = require('express');
  const { registerAllianceRoutes } = require('../routes/alliance');
  const { economyDayKey } = require('../economy-limits');

  it('алмазы гильд-сундука выдаются полностью — дневной кап их не режет', async () => {
    const user = mockUser('cap_u1');
    user.resources.crystals = 0;
    user.guildId = 'g1';
    // 1.9.44 (решение владельца): дневной потолок алмазов остался ТОЛЬКО на
    // арене. Даже с исчерпанным дневным счётчиком сундук альянса обязан выдать
    // всё — раньше игрок получал 1 алмаз вместо 5 и не понимал почему.
    user.econCrystalDay = { day: economyDayKey(), total: 499 };
    const guild = alliance.ensureAllianceGuild(mockGuild('cap_u1'));
    const chest = alliance.spawnAllianceChest(guild, 'test', { crystals: 5 });
    const users = { [user.id]: user };
    const guilds = { g1: guild };

    const app = express();
    app.use(express.json());
    registerAllianceRoutes(app, {
      users,
      guilds,
      heroPower: () => 0,
      publicState: (u) => ({ id: u.id, crystals: u.resources.crystals }),
      saveDataToDisk: () => {},
    });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    try {
      const base = `http://127.0.0.1:${server.address().port}`;
      const res = await fetch(`${base}/api/alliance/chest/claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: user.id, chestId: chest.id }),
      });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.rewards.crystals, 5, 'сундук выдаёт всё, кап его не трогает');
      assert.equal(user.resources.crystals, 5, 'начислено полностью');
    } finally {
      server.close();
    }
  });
});

// ── Релиз 1.4.9: правки аудита альянсов ──

describe('alliance role/set — whitelist ролей', () => {
  const express = require('express');
  const { registerAllianceRoutes } = require('../routes/alliance');

  async function makeRoleServer() {
    const owner = mockUser('owner');
    owner.guildId = 'g1';
    const member = mockUser('member');
    member.guildId = 'g1';
    const guild = alliance.ensureAllianceGuild({ ...mockGuild('owner'), members: ['owner', 'member'] });
    const app = express();
    app.use(express.json());
    registerAllianceRoutes(app, {
      users: { owner, member },
      guilds: { g1: guild },
      heroPower: () => 0,
      publicState: (u) => ({ id: u.id }),
      saveDataToDisk: () => {},
    });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    return { server, guild };
  }

  function postRole(port, body) {
    return fetch(`http://127.0.0.1:${port}/api/alliance/role/set`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  it('отклоняет мусорную роль и роль Магистра', async () => {
    const { server, guild } = await makeRoleServer();
    try {
      const port = server.address().port;
      const junk = await postRole(port, { userId: 'owner', targetUserId: 'member', role: 'superadmin' });
      assert.equal(junk.status, 400);
      const magister = await postRole(port, { userId: 'owner', targetUserId: 'member', role: 'magister' });
      assert.equal(magister.status, 400);
      assert.equal(guild.memberRoles.member, 'recruit', 'роль не изменилась');
    } finally {
      server.close();
    }
  });

  it('принимает валидную роль из whitelist', async () => {
    const { server, guild } = await makeRoleServer();
    try {
      const res = await postRole(server.address().port, { userId: 'owner', targetUserId: 'member', role: 'veteran' });
      assert.equal(res.status, 200);
      assert.equal(guild.memberRoles.member, 'veteran');
    } finally {
      server.close();
    }
  });
});

describe('alliance donate — идемпотентность shared-мутаций при CAS-retry', () => {
  const express = require('express');
  const { registerAllianceRoutes } = require('../routes/alliance');
  const { createConflictRetry } = require('../save-retry');
  const { createRequestReplay } = require('../request-replay');

  // saveDataToDisk падает STORAGE_CONFLICT на первом сохранении: withConflictRetry
  // перечитывает профиль (user-side мутации откатываются), а guild blob в памяти
  // уже мутирован. Без маркера processedRequests донат зачислялся в blob дважды.
  async function makeRetryServer(pristine, guild) {
    const users = { [pristine.id]: JSON.parse(JSON.stringify(pristine)) };
    let saves = 0;
    const storage = { async loadUser() { return JSON.parse(JSON.stringify(pristine)); } };
    const withConflictRetry = createConflictRetry({ users, storage, migratePlayerProfile: () => {} });
    const publicState = (u) => ({ id: u.id, resources: u.resources });
    const withIdempotentResult = createRequestReplay({ withConflictRetry, publicState });
    async function saveDataToDisk() {
      saves += 1;
      if (saves === 1) {
        const err = new Error('save conflict');
        err.code = 'STORAGE_CONFLICT';
        throw err;
      }
      return { ok: true };
    }
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.securityContext = { requestId: req.headers['x-request-id'] };
      next();
    });
    registerAllianceRoutes(app, {
      users,
      guilds: { g1: guild },
      heroPower: () => 0,
      publicState,
      saveDataToDisk,
      withIdempotentResult,
      respondPersistError: (res, e) => res.status(503).json({ error: String(e?.message || e) }),
    });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    return { server, users, saves: () => saves };
  }

  it('донат в казну при conflict-retry зачисляется один раз', async () => {
    const pristine = mockUser('retry_u1');
    pristine.guildId = 'g1';
    const guild = alliance.ensureAllianceGuild(mockGuild('retry_u1'));
    const { server, users, saves } = await makeRetryServer(pristine, guild);
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/alliance/treasury/donate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-request-id': 'req-donate-retry-1' },
        body: JSON.stringify({ userId: 'retry_u1', gold: 500 }),
      });
      assert.equal(res.status, 200);
      assert.equal(saves(), 2, 'первое сохранение упало, повтор прошёл');
      assert.equal(guild.treasury.gold, 500, 'казна пополнена один раз');
      assert.equal(users.retry_u1.resources.gold, 500, 'с перечитанного профиля списано один раз');
    } finally {
      server.close();
    }
  });

  it('вклад в казну при conflict-retry не даёт двойной XP альянса', async () => {
    // Опыт альянса теперь начисляется за вклад ресурсами (1.9.32), поэтому
    // защита от двойного начисления переехала сюда с доната славы.
    const pristine = mockUser('retry_u2');
    pristine.guildId = 'g1';
    const guild = alliance.ensureAllianceGuild(mockGuild('retry_u2'));
    const { server, users } = await makeRetryServer(pristine, guild);
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/api/alliance/treasury/donate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-request-id': 'req-glory-retry-1' },
        body: JSON.stringify({ userId: 'retry_u2', gold: 500 }),
      });
      assert.equal(res.status, 200);
      const expectedXp = alliance.allianceXpForContribution({ gold: 500 });
      assert.equal(guild.gloryXp, expectedXp, 'XP альянса начислен один раз');
      assert.equal(guild.treasury.gold, 500, 'казна пополнена один раз');
      assert.equal(users.retry_u2.resources.gold, 500, 'с перечитанного профиля списано один раз');
    } finally {
      server.close();
    }
  });
});

describe('guild kick', () => {
  const express = require('express');
  const { registerGuildRoutes } = require('../routes/guild');

  async function makeKickServer() {
    const owner = mockUser('owner');
    owner.guildId = 'g1';
    const member = mockUser('member');
    member.guildId = 'g1';
    const third = mockUser('third');
    third.guildId = 'g1';
    const guild = alliance.ensureAllianceGuild({ ...mockGuild('owner'), members: ['owner', 'member', 'third'] });
    const users = { owner, member, third };
    const app = express();
    app.use(express.json());
    registerGuildRoutes(app, {
      users,
      guilds: { g1: guild },
      heroPower: () => 0,
      publicState: (u) => ({ id: u.id }),
      saveDataToDisk: () => {},
    });
    const server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });
    return { server, users, guild };
  }

  function postKick(port, body) {
    return fetch(`http://127.0.0.1:${port}/api/guild/kick`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  it('рекрут не может кикать — 403', async () => {
    const { server } = await makeKickServer();
    try {
      const res = await postKick(server.address().port, { userId: 'member', targetUserId: 'third' });
      assert.equal(res.status, 403);
    } finally {
      server.close();
    }
  });

  it('владелец кикает участника — тот выходит из гильдии', async () => {
    const { server, users, guild } = await makeKickServer();
    try {
      const res = await postKick(server.address().port, { userId: 'owner', targetUserId: 'member' });
      assert.equal(res.status, 200);
      const body = await res.json();
      assert.equal(body.ok, true);
      assert.equal(users.member.guildId, null, 'цель вышла из гильдии');
      assert.ok(!guild.members.includes('member'), 'цель удалена из members');
      assert.equal(guild.memberRoles.member, undefined, 'роль цели удалена');
      assert.equal(guild.memberStats.member, undefined, 'статистика цели удалена');
      assert.ok(guild.members.includes('third'), 'остальные участники на месте');
    } finally {
      server.close();
    }
  });

  it('нельзя кикнуть себя и владельца — 400', async () => {
    const { server, guild } = await makeKickServer();
    try {
      const port = server.address().port;
      const self = await postKick(port, { userId: 'owner', targetUserId: 'owner' });
      assert.equal(self.status, 400);
      // Второй Магистр (не владелец) тоже не может кикнуть владельца.
      guild.memberRoles.member = 'magister';
      const kickOwner = await postKick(port, { userId: 'member', targetUserId: 'owner' });
      assert.equal(kickOwner.status, 400);
      assert.ok(guild.members.includes('owner'), 'владелец остался в гильдии');
    } finally {
      server.close();
    }
  });
});


// ── Релиз 1.5.2: правки аудита гильдий/альянсов ──
// war/raid-тесты удалены в 1.8.0: роут /api/alliance/war/raid заменён войной v2
// (WAR_ENDED и лимит боёв покрыты в tests/alliance-war.test.js).

describe('alliance settings — whitelist joinMode и фильтр emblem (1.5.2)', () => {
  const express = require('express');
  const { registerAllianceRoutes } = require('../routes/alliance');

  async function makeSettingsServer() {
    const owner = mockUser('owner');
    owner.guildId = 'g1';
    const guild = alliance.ensureAllianceGuild(mockGuild('owner'));
    const app = express();
    app.use(express.json());
    registerAllianceRoutes(app, {
      users: { owner },
      guilds: { g1: guild },
      heroPower: () => 0,
      publicState: (u) => ({ id: u.id }),
      saveDataToDisk: () => {},
    });
    const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    return { server, guild };
  }

  async function postSettings(server, body) {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/alliance/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId: 'owner', ...body }),
    });
    return { status: res.status, body: await res.json() };
  }

  it('неизвестный joinMode → 400, режим не меняется', async () => {
    const { server, guild } = await makeSettingsServer();
    try {
      const { status } = await postSettings(server, { joinMode: 'openpls' });
      assert.equal(status, 400);
      assert.equal(guild.joinMode, 'open', 'режим остался прежним');
    } finally {
      server.close();
    }
  });

  it('joinMode из whitelist применяется', async () => {
    const { server, guild } = await makeSettingsServer();
    try {
      const { status, body } = await postSettings(server, { joinMode: 'application' });
      assert.equal(status, 200);
      assert.equal(guild.joinMode, 'application');
      assert.equal(body.alliance.joinMode, 'application');
    } finally {
      server.close();
    }
  });

  it('emblem фильтруется по SHIELD_SHAPES/EMBLEM_SYMBOLS/EMBLEM_COLORS', async () => {
    const { server, guild } = await makeSettingsServer();
    try {
      const before = { ...guild.emblem };
      const { status } = await postSettings(server, { emblem: { shield: 'dragon', symbol: '💣', color: '#fff' } });
      assert.equal(status, 200);
      assert.deepEqual(guild.emblem, before, 'мусорные значения не применились');
      const ok = await postSettings(server, { emblem: { shield: 'round', symbol: '🐺', color: '#1a3a6b' } });
      assert.equal(ok.status, 200);
      assert.deepEqual(guild.emblem, { shield: 'round', symbol: '🐺', color: '#1a3a6b' }, 'валидные значения применились');
    } finally {
      server.close();
    }
  });
});

describe('alliance tech/upgrade — withConflictRetry обёртка (1.5.2)', () => {
  const express = require('express');
  const { registerAllianceRoutes } = require('../routes/alliance');
  const { createRequestReplay } = require('../request-replay');

  async function makeTechServer() {
    const owner = mockUser('owner');
    owner.guildId = 'g1';
    const guild = alliance.ensureAllianceGuild(mockGuild('owner'));
    guild.gloryXp = 10000;
    // 1.6.0: техи тратят и ресурсы казны (resCost) — фикстура пополняет казну.
    // 1.9.35: технологии стоят сотни тысяч — казна фикстуры подросла.
    guild.treasury = { gold: 9e8, wood: 9e8, stone: 9e8, iron: 9e8 };
    const users = { owner };
    const publicState = (u) => ({ id: u.id });
    const withConflictRetry = async (id, fn) => fn(users[id]);
    const withIdempotentResult = createRequestReplay({ withConflictRetry, publicState });
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.securityContext = { requestId: req.headers['x-request-id'] || null };
      next();
    });
    registerAllianceRoutes(app, {
      users,
      guilds: { g1: guild },
      heroPower: () => 0,
      publicState,
      saveDataToDisk: () => {},
      withIdempotentResult,
      respondPersistError: (res, e) => res.status(500).json({ error: String(e && e.message || e) }),
      BUILDINGS: alliance.BUILDINGS,
      TECH_TREE: alliance.TECH_TREE,
    });
    const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
    return { server, guild, owner };
  }

  async function postTech(server, requestId) {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/alliance/tech/upgrade`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(requestId ? { 'x-request-id': requestId } : {}) },
      body: JSON.stringify({ userId: 'owner', techId: 'war_drill' }),
    });
    return { status: res.status, body: await res.json() };
  }

  it('апгрейд применяется, повтор requestId — replay без двойного списания', async () => {
    const { server, guild, owner } = await makeTechServer();
    try {
      const first = await postTech(server, 'tech-1');
      assert.equal(first.status, 200);
      assert.equal(guild.tech.war_drill, 1);
      const gloryAfter = guild.gloryXp;
      assert.ok(gloryAfter < 10000, 'слава списана');
      assert.ok(alliance.readGuildProcessed(guild, 'tech-1'), 'маркер в blob');
      assert.ok(owner.processedRequests?.['tech-1'], 'ответ закэширован');
      const second = await postTech(server, 'tech-1');
      assert.equal(second.status, 200);
      assert.equal(guild.tech.war_drill, 1, 'уровень не вырос повторно');
      assert.equal(guild.gloryXp, gloryAfter, 'слава не списана дважды');
    } finally {
      server.close();
    }
  });

  it('новый requestId — следующий уровень tech', async () => {
    const { server, guild } = await makeTechServer();
    try {
      await postTech(server, 'tech-a');
      const second = await postTech(server, 'tech-b');
      assert.equal(second.status, 200);
      assert.equal(guild.tech.war_drill, 2);
    } finally {
      server.close();
    }
  });
});

describe('alliance chat — cleanChatText (1.5.2)', () => {
  it('санитизирует текст как world-chat', () => {
    const guild = alliance.ensureAllianceGuild(mockGuild());
    const users = { u1: mockUser() };
    const r = alliance.addChatMessage(guild, 'u1', '  привет\n\tмир  ', users);
    assert.equal(r.ok, true);
    assert.equal(r.message.text, 'привет мир', 'контрольные символы и пробелы схлопнуты');
    const dirty = alliance.addChatMessage(guild, 'u1', 'fuck this', users);
    assert.equal(dirty.message.text, '**** this', 'цензура применена');
    assert.equal(alliance.addChatMessage(guild, 'u1', '   ', users).ok, false, 'пустое после чистки — отклонено');
    assert.ok(alliance.addChatMessage(guild, 'u1', 'a'.repeat(500), users).message.text.length <= 280, 'лимит длины');
  });
});

describe('казна альянса — лимит вклада (1.8.1)', () => {
  it('лимит масштабирован экономикой: вклад в сотни тысяч проходит', () => {
    const user = mockUser();
    user.resources.gold = 500_000;
    const guild = alliance.ensureAllianceGuild(mockGuild());
    guild.treasury = { gold: 0, wood: 0, stone: 0, iron: 0 };

    const donated = alliance.donateTreasury(user, guild, { gold: 300_000 });
    assert.equal(donated.gold, 300_000, 'вклад не должен упираться в старый потолок 65k');
    assert.equal(guild.treasury.gold, 300_000);
    assert.equal(user.resources.gold, 200_000, 'ресурсы списаны ровно на зачисленное');
  });

  it('при полной казне ничего не списывается с игрока', () => {
    const user = mockUser();
    user.resources.gold = 100_000;
    const guild = alliance.ensureAllianceGuild(mockGuild());
    // Забиваем казну выше потолка — дальнейший вклад невозможен.
    guild.treasury = { gold: 99_999_999, wood: 0, stone: 0, iron: 0 };

    const donated = alliance.donateTreasury(user, guild, { gold: 50_000 });
    assert.deepEqual(donated, {}, 'зачислять нечего');
    assert.equal(user.resources.gold, 100_000, 'золото игрока не должно пропасть');
  });

  it('вклад ограничен тем, что реально есть у игрока', () => {
    const user = mockUser();
    user.resources.gold = 1_000;
    const guild = alliance.ensureAllianceGuild(mockGuild());
    guild.treasury = { gold: 0, wood: 0, stone: 0, iron: 0 };

    const donated = alliance.donateTreasury(user, guild, { gold: 999_999 });
    assert.equal(donated.gold, 1_000);
    assert.equal(user.resources.gold, 0);
  });
});
