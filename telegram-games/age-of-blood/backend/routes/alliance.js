/**
 * Alliance API routes — extends guild system.
 */
function registerAllianceRoutes(app, deps) {
  const {
    users,
    guilds,
    heroPower,
    publicState,
    saveDataToDisk,
    createGuildBase,
    newRaidBoss,
    requireServerBattleTeam,
    buildPlayerBattleTeam,
    simulateBattle,
    applyBattleDmg,
    BUILDINGS,
    TECH_TREE,
  } = deps;

  const alliance = require('../alliance');
  const ac = require('../anti-cheat');

  function guildOf(user) {
    if (!user?.guildId || !guilds[user.guildId]) return null;
    return alliance.ensureAllianceGuild(guilds[user.guildId]);
  }

  // ── Glory & donate ──
  app.post('/api/alliance/donate-glory', (req, res) => {
    const { userId, amount } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user) return res.status(404).json({ error: 'not found' });
    if (!guild) return res.status(400).json({ error: 'not in alliance' });
    const result = alliance.donateGlory(user, guild, amount);
    if (!result.ok) return res.status(400).json({ error: result.error });
    saveDataToDisk();
    res.json({ ...result, alliance: alliance.publicAlliance(guild, users, heroPower), user: publicState(user) });
  });

  app.post('/api/alliance/treasury/donate', (req, res) => {
    const { userId, gold, wood, stone, iron } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    alliance.donateTreasury(user, guild, { gold, wood, stone, iron });
    saveDataToDisk();
    res.json({ treasury: guild.treasury, alliance: alliance.publicAlliance(guild, users, heroPower), user: publicState(user) });
  });

  app.post('/api/alliance/building/upgrade', (req, res) => {
    const { userId, buildingId } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    if (!alliance.canManageAlliance(guild, userId)) return res.status(403).json({ error: 'Недостаточно прав' });
    const meta = BUILDINGS[buildingId];
    if (!meta) return res.status(400).json({ error: 'unknown building' });
    const cur = guild.buildings[buildingId] || 1;
    if (cur >= meta.maxLevel) return res.status(400).json({ error: 'max level' });
    const cost = alliance.buildingUpgradeCost(buildingId, cur + 1);
    if ((guild.gloryXp || 0) < cost.glory) return res.status(400).json({ error: 'Недостаточно славы альянса' });
    if ((guild.treasury?.gold || 0) < cost.gold) return res.status(400).json({ error: 'Недостаточно золота в казне' });
    guild.gloryXp -= cost.glory;
    guild.treasury.gold -= cost.gold;
    guild.buildings[buildingId] = cur + 1;
    saveDataToDisk();
    res.json({ alliance: alliance.publicAlliance(guild, users, heroPower) });
  });

  app.post('/api/alliance/tech/upgrade', (req, res) => {
    const { userId, techId } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    if (!alliance.canManageAlliance(guild, userId)) return res.status(403).json({ error: 'Недостаточно прав' });
    const tech = TECH_TREE.find((t) => t.id === techId);
    if (!tech) return res.status(400).json({ error: 'unknown tech' });
    const academy = guild.buildings?.academy || 1;
    if (academy < tech.requiresAcademy) return res.status(400).json({ error: 'Нужна более высокая Академия' });
    const cur = guild.tech[techId] || 0;
    if (cur >= tech.maxLevel) return res.status(400).json({ error: 'max level' });
    const cost = alliance.techUpgradeCost(techId, cur + 1);
    if ((guild.gloryXp || 0) < cost) return res.status(400).json({ error: 'Недостаточно славы альянса' });
    guild.gloryXp -= cost;
    guild.tech[techId] = cur + 1;
    saveDataToDisk();
    res.json({ alliance: alliance.publicAlliance(guild, users, heroPower) });
  });

  // ── Settings & roles ──
  app.post('/api/alliance/settings', (req, res) => {
    const { userId, joinMode, minLordLevel, tag, emblem } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    if (!alliance.isMagister(guild, userId)) return res.status(403).json({ error: 'Только Магистр' });
    if (joinMode) guild.joinMode = joinMode;
    if (minLordLevel != null) guild.minLordLevel = Math.max(1, Math.min(50, Math.floor(minLordLevel)));
    if (tag) {
      const t = alliance.validateTag(tag);
      if (!t) return res.status(400).json({ error: 'Тег 2-4 символа A-Z' });
      const taken = Object.values(guilds).some((g) => g.id !== guild.id && g.tag === t);
      if (taken) return res.status(400).json({ error: 'Тег занят' });
      guild.tag = t;
    }
    if (emblem) guild.emblem = { ...guild.emblem, ...emblem };
    saveDataToDisk();
    res.json({ alliance: alliance.publicAlliance(guild, users, heroPower) });
  });

  app.post('/api/alliance/role/set', (req, res) => {
    const { userId, targetUserId, role } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    if (!alliance.isMagister(guild, userId)) return res.status(403).json({ error: 'Только Магистр' });
    if (!guild.members.includes(targetUserId)) return res.status(400).json({ error: 'Не в альянсе' });
    if (targetUserId === guild.ownerId) return res.status(400).json({ error: 'Нельзя сменить роль Магистра' });
    if (role === alliance.ALLIANCE_ROLES.OFFICER && alliance.officerCount(guild) >= alliance.MAX_OFFICERS) {
      return res.status(400).json({ error: 'Лимит офицеров' });
    }
    guild.memberRoles[targetUserId] = role;
    saveDataToDisk();
    res.json({ alliance: alliance.publicAlliance(guild, users, heroPower) });
  });

  app.post('/api/alliance/application/resolve', (req, res) => {
    const { userId, applicantId, accept } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    if (!alliance.canManageAlliance(guild, userId)) return res.status(403).json({ error: 'Недостаточно прав' });
    const idx = (guild.applications || []).findIndex((a) => a.userId === applicantId);
    if (idx < 0) return res.status(404).json({ error: 'Заявка не найдена' });
    guild.applications.splice(idx, 1);
    if (accept) {
      const applicant = users[applicantId];
      if (!applicant) return res.status(404).json({ error: 'Игрок не найден' });
      if (applicant.guildId) return res.status(400).json({ error: 'Уже в альянсе' });
      if (guild.members.length >= alliance.maxMembersForAlliance(guild)) return res.status(400).json({ error: 'Альянс полон' });
      guild.members.push(applicantId);
      applicant.guildId = guild.id;
      guild.memberRoles[applicantId] = alliance.ALLIANCE_ROLES.RECRUIT;
      guild.memberStats[applicantId] = { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() };
    }
    saveDataToDisk();
    res.json({ alliance: alliance.publicAlliance(guild, users, heroPower) });
  });

  // ── Help & chests ──
  app.post('/api/alliance/help/click', (req, res) => {
    const { userId } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    const result = alliance.clickHelp(user, guild, users);
    if (!result.ok) return res.status(400).json({ error: result.error });
    saveDataToDisk();
    res.json({ ...result, user: publicState(user), alliance: alliance.publicAlliance(guild, users, heroPower) });
  });

  app.post('/api/alliance/chest/claim', (req, res) => {
    const { userId, chestId } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    if (!chestId) return res.status(400).json({ error: 'chestId required' });

    const claimId = `alliance_chest_${guild.id}_${chestId}`;
    const dup = ac.assertNotClaimed(user, 'alliance_chest', claimId);
    if (!dup.ok) return res.status(409).json(dup);

    const result = alliance.claimAllianceChest(user, guild, chestId);
    if (!result.ok) return res.status(400).json({ error: result.error });

    const requestId = req.securityContext?.requestId;
    const rewards = result.rewards || {};
    ac.applyResourceChange(user, {
      gold: rewards.gold || 0,
      wood: rewards.wood || 0,
      stone: rewards.stone || 0,
      iron: rewards.iron || 0,
      crystals: rewards.crystals || 0,
      summonCards: rewards.summonCards || 0,
      heroDust: rewards.heroDust || 0,
    }, {
      actionType: 'alliance_chest_claim',
      requestId,
      meta: { claimId, chestId, guildId: guild.id },
    });
    ac.recordClaim(user, 'alliance_chest', claimId, { requestId, chestId, guildId: guild.id });

    saveDataToDisk();
    res.json({ rewards, user: publicState(user), alliance: alliance.publicAlliance(guild, users, heroPower) });
  });

  // ── Forts ──
  app.get('/api/alliance/forts/:userId', (req, res) => {
    const user = users[req.params.userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    res.json({ forts: alliance.publicFortMap(user.guildId) });
  });

  app.post('/api/alliance/forts/attack', async (req, res) => {
    const { userId, fortId } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    if (!alliance.canManageAlliance(guild, userId)) return res.status(403).json({ error: 'Только офицеры и Магистр' });

    const start = alliance.startFortAttack(guild, fortId, userId);
    if (!start.ok) return res.status(400).json({ error: start.error });

    const teamCheck = requireServerBattleTeam(user);
    if (!teamCheck.ok) return res.status(teamCheck.status).json({ error: teamCheck.error });

    const built = buildPlayerBattleTeam(user, { isPvp: false });
    if (!built.ok) return res.status(built.status || 400).json({ error: built.error });

    const garrison = [{
      name: 'Гарнизон',
      maxHp: start.fort.garrisonHp,
      hp: start.fort.garrisonHp,
      stats: { str: 30, int: 20, sta: 40, agi: 15, acc: 15 },
      role: 'tank',
      level: 20,
      skills: [{ slot: 1, name: 'Удар', icon: '⚔️', unlockLevel: 1, damagePct: 120, healPct: 0, cooldown: 2, level: 5 }],
    }];

    const result = simulateBattle(built.team, garrison, null, {
      seed: `fort_${fortId}_${userId}_${Date.now()}`,
    });
    const dmg = result.log
      .filter((e) => e.target === 'Гарнизон')
      .reduce((s, e) => s + Math.max(0, e.damage), 0);

    applyBattleDmg(user, built.heroUids, 0.4, { won: true });
    alliance.awardAllianceGlory(user, 'boss_hit', guilds, guild.id);

    const fortResult = alliance.applyFortDamage(fortId, guild.id, userId, Math.max(500, dmg));
    saveDataToDisk();

    res.json({
      damage: Math.max(500, dmg),
      captured: fortResult.captured,
      hpLeft: fortResult.hpLeft,
      forts: alliance.publicFortMap(guild.id),
      alliance: alliance.publicAlliance(guild, users, heroPower),
      user: publicState(user),
    });
  });

  // ── Wars ──
  app.post('/api/alliance/war/declare', (req, res) => {
    const { userId, targetAllianceId } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    if (!alliance.canManageAlliance(guild, userId)) return res.status(403).json({ error: 'Только офицеры и Магистр' });
    const result = alliance.declareWar(guild, targetAllianceId, guilds);
    if (!result.ok) return res.status(400).json({ error: result.error });
    saveDataToDisk();
    res.json({ war: result.war, alliance: alliance.publicAlliance(guild, users, heroPower) });
  });

  app.post('/api/alliance/war/raid', (req, res) => {
    const { userId, targetUserId } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    const target = users[targetUserId];
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    if (!guild.activeWar) return res.status(400).json({ error: 'Нет активной войны' });
    if (!target?.guildId) return res.status(400).json({ error: 'Цель не в альянсе' });
    const enemyGuild = guilds[target.guildId];
    const war = guild.activeWar;
    const isEnemy = war.attackerId === guild.id
      ? target.guildId === war.defenderId
      : target.guildId === war.attackerId;
    if (!isEnemy) return res.status(400).json({ error: 'Цель не из вражеского альянса' });

    const teamCheck = requireServerBattleTeam(user);
    if (!teamCheck.ok) return res.status(teamCheck.status).json({ error: teamCheck.error });
    const built = buildPlayerBattleTeam(user, { isPvp: true });
    if (!built.ok) return res.status(400).json({ error: built.error });

    const defBuilt = buildPlayerBattleTeam(target, { isPvp: true });
    const defenders = defBuilt.ok ? defBuilt.team : [];
    const result = simulateBattle(built.team, defenders);
    const won = result.winner === 'A';
    const points = won ? 25 + Math.floor(result.powerA / 5000) : 5;
    alliance.addWarPoints(war, guild.id, points);
    if (enemyGuild?.activeWar) alliance.addWarPoints(enemyGuild.activeWar, target.guildId, won ? 0 : 3);
    alliance.awardAllianceGlory(user, won ? 'pvp_win' : 'pve_win', guilds, guild.id);
    applyBattleDmg(user, built.heroUids, 0.5, { won });
    saveDataToDisk();

    res.json({
      won,
      warPoints: points,
      war: guild.activeWar,
      result: { winner: result.winner, powerA: result.powerA, powerB: result.powerB },
      user: publicState(user),
      alliance: alliance.publicAlliance(guild, users, heroPower),
    });
  });

  app.get('/api/alliance/war/leaderboard', (_req, res) => {
    res.json({ wars: alliance.buildWarLeaderboard(guilds) });
  });

  app.get('/api/alliance/chat/:userId', (req, res) => {
    const user = users[req.params.userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    res.json({ messages: alliance.publicChat(guild, users) });
  });

  app.post('/api/alliance/chat/send', (req, res) => {
    const { userId, text } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    const result = alliance.addChatMessage(guild, userId, text, users);
    if (!result.ok) return res.status(400).json({ error: result.error });
    saveDataToDisk();
    res.json({ message: result.message, messages: alliance.publicChat(guild, users) });
  });

  app.get('/api/alliance/war/targets/:userId', (req, res) => {
    const user = users[req.params.userId];
    const guild = guildOf(user);
    if (!user || !guild?.activeWar) return res.json({ targets: [] });
    const war = guild.activeWar;
    const enemyGuildId = war.attackerId === guild.id ? war.defenderId : war.attackerId;
    const enemy = guilds[enemyGuildId];
    if (!enemy) return res.json({ targets: [] });
    const targets = (enemy.members || [])
      .map((uid) => users[uid])
      .filter(Boolean)
      .map((u) => {
        const { displayLordName } = require('../lord-name');
        return {
          id: u.id,
          firstName: displayLordName(u),
          lordLevel: u.lordLevel || 1,
          power: heroPower(u),
        };
      })
      .sort((a, b) => b.power - a.power);
    res.json({ targets, enemyGuildId, war });
  });

  app.get('/api/alliance/config', (_req, res) => {
    res.json({
      buildings: BUILDINGS,
      techTree: TECH_TREE,
      createCostCrystals: alliance.CREATE_COST_CRYSTALS,
      createFreeLordLevel: alliance.CREATE_FREE_LORD_LEVEL,
      roles: alliance.ALLIANCE_ROLES,
    });
  });
}

module.exports = { registerAllianceRoutes };
