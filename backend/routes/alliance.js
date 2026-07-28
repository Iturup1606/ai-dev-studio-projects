/**
 * Alliance API routes — extends guild system.
 */
const { hashBattleLog } = require('../battle-log');
const { capRewardCrystals } = require('../economy-limits');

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
    withIdempotentResult,
    respondPersistError,
    findUser,
    BUILDINGS,
    TECH_TREE,
  } = deps;

  const alliance = require('../alliance');
  const { SHIELD_SHAPES, EMBLEM_SYMBOLS, EMBLEM_COLORS } = require('../alliance-config');
  // Берём функции напрямую из подмодулей: корневой anti-cheat/index.js
  // экспортирует только registerAntiCheat/adminAuth, а bound-объект `ac`
  // существует лишь в server.js — через него этот роут падал с TypeError.
  const { assertNotClaimed, recordClaim } = require('../anti-cheat/idempotency');
  const { applyResourceChange } = require('../anti-cheat/resource-ledger');

  // Дневной лимит рейдов войны на игрока — без него слава фармилась без потолка.
  const WAR_RAID_DAILY_MAX = 10;

  function guildOf(user) {
    if (!user?.guildId || !guilds[user.guildId]) return null;
    return alliance.ensureAllianceGuild(guilds[user.guildId]);
  }

  // Суммарная мощь всех членов альянса — для формулы HP замка.
  function allianceTotalPower(allianceId) {
    const g = guilds[allianceId];
    if (!g) return 0;
    return (g.members || []).reduce((s, mid) => s + (users[mid] ? heroPower(users[mid]) : 0), 0);
  }

  // ── Glory & donate ──
  app.post('/api/alliance/donate-glory', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body?.userId, req.securityContext?.requestId, async (user, markResult) => {
        const { userId, amount } = req.body;
        const guild = guildOf(user);
        if (!user) return { status: 404, body: { error: 'not found' } };
        if (!guild) return { status: 400, body: { error: 'not in alliance' } };
        // CAS-retry: blob уже получил славу — повторяем только user-side
        // (иначе conflict-retry давал двойной XP альянса).
        const requestId = req.securityContext?.requestId;
        const sharedApplied = Boolean(alliance.readGuildProcessed(guild, requestId));
        const result = alliance.donateGlory(user, guild, amount, { sharedApplied });
        if (!result.ok) return { status: 400, body: { error: result.error } };
        alliance.markGuildProcessed(guild, requestId);
        const response = { status: 200, body: { ...result, alliance: alliance.publicAlliance(guild, users, heroPower, { guilds, forUserId: userId }), user: publicState(user) } };
        markResult(response);
        await saveDataToDisk();
        return response;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  app.post('/api/alliance/treasury/donate', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body?.userId, req.securityContext?.requestId, async (user, markResult) => {
        const { userId, gold, wood, stone, iron } = req.body;
        const guild = guildOf(user);
        if (!user || !guild) return { status: 400, body: { error: 'not in alliance' } };
        // CAS-retry: казна уже пополнена первой попыткой — списываем с
        // перечитанного профиля ровно те же суммы, казну не трогаем.
        const requestId = req.securityContext?.requestId;
        const prev = alliance.readGuildProcessed(guild, requestId);
        const applied = alliance.donateTreasury(user, guild, { gold, wood, stone, iron }, prev ? { applied: prev.donated || {} } : {});
        alliance.markGuildProcessed(guild, requestId, { donated: applied });
        const response = { status: 200, body: { treasury: guild.treasury, alliance: alliance.publicAlliance(guild, users, heroPower, { guilds, forUserId: userId }), user: publicState(user) } };
        markResult(response);
        await saveDataToDisk();
        return response;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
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
    // 1.6.0: апгрейд тратит не только золото — казна принимает 4 ресурса.
    const RES_LABELS = { gold: 'золота', wood: 'дерева', stone: 'камня', iron: 'железа' };
    for (const key of ['gold', 'wood', 'stone', 'iron']) {
      if (!cost[key]) continue;
      if ((guild.treasury?.[key] || 0) < cost[key]) {
        return res.status(400).json({ error: `Недостаточно ${RES_LABELS[key]} в казне`, missingResource: key });
      }
    }
    guild.gloryXp -= cost.glory;
    for (const key of ['gold', 'wood', 'stone', 'iron']) {
      if (cost[key]) guild.treasury[key] -= cost[key];
    }
    guild.buildings[buildingId] = cur + 1;
    saveDataToDisk();
    res.json({ alliance: alliance.publicAlliance(guild, users, heroPower, { guilds, forUserId: userId }) });
  });

  app.post('/api/alliance/tech/upgrade', async (req, res) => {
    try {
      // withConflictRetry-обёртка: tech мутирует общий guild blob, при CAS-retry
      // без маркера слава списывалась бы с blob дважды (как donate/war).
      const { status, body } = await withIdempotentResult(req.body?.userId, req.securityContext?.requestId, async (user, markResult) => {
        const { userId, techId } = req.body;
        const guild = guildOf(user);
        if (!user || !guild) return { status: 400, body: { error: 'not in alliance' } };
        if (!alliance.canManageAlliance(guild, userId)) return { status: 403, body: { error: 'Недостаточно прав' } };
        const tech = TECH_TREE.find((t) => t.id === techId);
        if (!tech) return { status: 400, body: { error: 'unknown tech' } };
        const academy = guild.buildings?.academy || 1;
        if (academy < tech.requiresAcademy) return { status: 400, body: { error: 'Нужна более высокая Академия' } };
        // CAS-retry: списание славы и уровень tech уже применены первой
        // попыткой — проверки max level/славы и мутацию пропускаем, иначе
        // retry спотыкался бы о собственный результат первой попытки.
        const requestId = req.securityContext?.requestId;
        if (!alliance.readGuildProcessed(guild, requestId)) {
          const cur = guild.tech[techId] || 0;
          if (cur >= tech.maxLevel) return { status: 400, body: { error: 'max level' } };
          const cost = alliance.techUpgradeCost(techId, cur + 1);
          if ((guild.gloryXp || 0) < cost) return { status: 400, body: { error: 'Недостаточно славы альянса' } };
          // 1.6.0: тех тратит и ресурсы казны (resCost в TECH_TREE).
          const resCost = alliance.techResourceCost ? alliance.techResourceCost(techId, cur + 1) : {};
          for (const [key, amount] of Object.entries(resCost)) {
            if ((guild.treasury?.[key] || 0) < amount) {
              return { status: 400, body: { error: 'Недостаточно ресурсов в казне', missingResource: key } };
            }
          }
          guild.gloryXp -= cost;
          for (const [key, amount] of Object.entries(resCost)) {
            guild.treasury[key] -= amount;
          }
          guild.tech[techId] = cur + 1;
          alliance.markGuildProcessed(guild, requestId);
        }
        const response = { status: 200, body: { alliance: alliance.publicAlliance(guild, users, heroPower, { guilds, forUserId: userId }) } };
        markResult(response);
        await saveDataToDisk();
        return response;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  // ── Settings & roles ──
  app.post('/api/alliance/settings', (req, res) => {
    const { userId, joinMode, minLordLevel, tag, emblem, language } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    if (!alliance.isMagister(guild, userId)) return res.status(403).json({ error: 'Только Магистр' });
    if (joinMode) {
      // Whitelist: всё, что не 'application', раньше молча работало как open.
      if (!Object.values(alliance.JOIN_MODES).includes(joinMode)) {
        return res.status(400).json({ error: 'unknown join mode' });
      }
      guild.joinMode = joinMode;
    }
    if (minLordLevel != null) guild.minLordLevel = Math.max(1, Math.min(50, Math.floor(minLordLevel)));
    if (language != null) {
      // Язык альянса — только из локалей игры (frontend/src/i18n: en/ru/zh).
      if (!alliance.GUILD_LANGUAGES.includes(language)) {
        return res.status(400).json({ error: 'unknown language' });
      }
      guild.language = language;
    }
    if (tag) {
      const t = alliance.validateTag(tag);
      if (!t) return res.status(400).json({ error: 'Тег 2-4 символа A-Z' });
      const taken = Object.values(guilds).some((g) => g.id !== guild.id && g.tag === t);
      if (taken) return res.status(400).json({ error: 'Тег занят' });
      guild.tag = t;
    }
    if (emblem) {
      // Фильтр по допустимым значениям конфига — в emblem попадал любой мусор.
      const next = { ...guild.emblem };
      if (SHIELD_SHAPES.includes(emblem.shield)) next.shield = emblem.shield;
      if (EMBLEM_SYMBOLS.includes(emblem.symbol)) next.symbol = emblem.symbol;
      if (EMBLEM_COLORS.includes(emblem.color)) next.color = emblem.color;
      guild.emblem = next;
    }
    saveDataToDisk();
    res.json({ alliance: alliance.publicAlliance(guild, users, heroPower, { guilds, forUserId: userId }) });
  });

  app.post('/api/alliance/role/set', (req, res) => {
    const { userId, targetUserId, role } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    if (!alliance.isMagister(guild, userId)) return res.status(403).json({ error: 'Только Магистр' });
    if (!guild.members.includes(targetUserId)) return res.status(400).json({ error: 'Не в альянсе' });
    if (targetUserId === guild.ownerId) return res.status(400).json({ error: 'Нельзя сменить роль Магистра' });
    // Только известные роли; Магистр определяется владением, не этим роутом.
    const allowedRoles = Object.values(alliance.ALLIANCE_ROLES).filter((r) => r !== alliance.ALLIANCE_ROLES.MAGISTER);
    if (!allowedRoles.includes(role)) return res.status(400).json({ error: 'unknown role' });
    if (role === alliance.ALLIANCE_ROLES.OFFICER && alliance.officerCount(guild) >= alliance.MAX_OFFICERS) {
      return res.status(400).json({ error: 'Лимит офицеров' });
    }
    guild.memberRoles[targetUserId] = role;
    saveDataToDisk();
    res.json({ alliance: alliance.publicAlliance(guild, users, heroPower, { guilds, forUserId: userId }) });
  });

  app.post('/api/alliance/application/resolve', async (req, res) => {
    try {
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
        // 1.6.0: tombstone — исключённого не принимаем обратно заявкой.
        if (guild.kicked?.[applicantId]) return res.status(403).json({ error: 'Игрок исключён из этого альянса', code: 'GUILD_KICKED' });
        if (guild.members.length >= alliance.maxMembersForAlliance(guild)) return res.status(400).json({ error: 'Альянс полон' });
        guild.members.push(applicantId);
        applicant.guildId = guild.id;
        guild.memberRoles[applicantId] = alliance.ALLIANCE_ROLES.RECRUIT;
        guild.memberStats[applicantId] = { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() };
      }
      // 1.6.0: accept мутирует ДВА профиля (офицер + заявитель) — сохраняем оба
      // с await, иначе guildId заявителя терялся после cold start.
      await saveDataToDisk(userId, ...(accept ? [applicantId] : []));
      res.json({ alliance: alliance.publicAlliance(guild, users, heroPower, { guilds, forUserId: userId }) });
    } catch (e) {
      respondPersistError(res, e);
    }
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
    res.json({ ...result, user: publicState(user), alliance: alliance.publicAlliance(guild, users, heroPower, { guilds, forUserId: userId }) });
  });

  app.post('/api/alliance/chest/claim', (req, res) => {
    const { userId, chestId } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    if (!chestId) return res.status(400).json({ error: 'chestId required' });

    const claimId = `alliance_chest_${guild.id}_${chestId}`;
    const dup = assertNotClaimed(user, 'alliance_chest', claimId);
    if (!dup.ok) return res.status(409).json(dup);

    const result = alliance.claimAllianceChest(user, guild, chestId);
    if (!result.ok) return res.status(400).json({ error: result.error });

    const requestId = req.securityContext?.requestId;
    const rewards = result.rewards || {};
    // Наградные алмазы — через единый дневной кап 200 (как прочие награды),
    // иначе гильд-сундуки обходили лимит экономики.
    rewards.crystals = capRewardCrystals(user, rewards.crystals || 0);
    applyResourceChange(user, {
      gold: rewards.gold || 0,
      wood: rewards.wood || 0,
      stone: rewards.stone || 0,
      iron: rewards.iron || 0,
      crystals: rewards.crystals,
      summonCards: rewards.summonCards || 0,
      heroDust: rewards.heroDust || 0,
    }, {
      actionType: 'alliance_chest_claim',
      requestId,
      meta: { claimId, chestId, guildId: guild.id },
    });
    recordClaim(user, 'alliance_chest', claimId, { requestId, chestId, guildId: guild.id });

    saveDataToDisk();
    res.json({ rewards, user: publicState(user), alliance: alliance.publicAlliance(guild, users, heroPower, { guilds, forUserId: userId }) });
  });

  // ── Звёзды активности: клейм недельного сундука (1.6.0) ──
  // Магистр клеймит сундук для ВСЕХ членов (падает в общие сундуки альянса),
  // один раз за неделю. Идемпотентно: флаг chestClaimedWeek в blob + маркер
  // processedRequests для CAS-retry.
  app.post('/api/alliance/activity/claim', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body?.userId, req.securityContext?.requestId, async (user, markResult) => {
        const guild = guildOf(user);
        if (!user || !guild) return { status: 400, body: { error: 'not in alliance' } };
        const requestId = req.securityContext?.requestId;
        const sharedApplied = Boolean(alliance.readGuildProcessed(guild, requestId));
        const result = alliance.claimActivityChest(guild, user.id, { sharedApplied });
        if (!result.ok) {
          const errStatus = result.code === 'ACTIVITY_NOT_MAGISTER' ? 403 : 400;
          return { status: errStatus, body: { error: result.error, code: result.code } };
        }
        alliance.markGuildProcessed(guild, requestId);
        const response = {
          status: 200,
          body: { ...result, alliance: alliance.publicAlliance(guild, users, heroPower, { guilds, forUserId: user.id }) },
        };
        markResult(response);
        await saveDataToDisk();
        return response;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  // ── Forts ──
  app.get('/api/alliance/forts/:userId', (req, res) => {
    const user = users[req.params.userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    res.json({ forts: alliance.publicFortMap(user.guildId, user.id), serverNow: Date.now() });
  });

  // Тело атаки вынесено в op для replay-обёртки (отступы тела сохранены).
  // Defender здесь только ЧИТАЕТСЯ (команда гарнизона) — мутируются атакующий
  // и guild blob (форт), оба покрывает saveDataToDisk() ниже. При CAS-конфликте
  // persistMiddleware ответит честным 503, профиль перечитывается свежим.
  async function fortAttackOp(req, user, markResult) {
    const { userId, fortId } = req.body;
    const guild = guildOf(user);
    if (!user || !guild) return { status: 400, body: { error: 'not in alliance' } };

    const teamCheck = requireServerBattleTeam(user);
    if (!teamCheck.ok) return { status: teamCheck.status, body: { error: teamCheck.error } };

    const built = buildPlayerBattleTeam(user, { isPvp: false });
    if (!built.ok) return { status: built.status || 400, body: { error: built.error } };

    const requestId = req.securityContext?.requestId;
    const start = alliance.startFortAttack(guild, fortId, userId, Date.now(), requestId);
    if (!start.ok) return { status: 400, body: { error: start.error, retryAt: start.retryAt } };

    let garrison = null;
    let defenderName = 'NPC-гарнизон';
    // 1.6.0: защитник мог не попасть в память этого инстанса (serverless) —
    // грузим из KV, иначе живой игрок подменялся слабым NPC-гарнизоном.
    const defender = start.defenderUserId
      ? (users[start.defenderUserId] || (findUser ? await findUser(start.defenderUserId) : null))
      : null;
    if (defender) {
      users[start.defenderUserId] = defender;
      const defenderBuilt = buildPlayerBattleTeam(defender, { isPvp: true });
      if (defenderBuilt.ok && defenderBuilt.team.length) {
        garrison = defenderBuilt.team;
        defenderName = defender.firstName || 'Защитник альянса';
      }
    }
    if (!garrison) {
      const npcSets = {
        frost_spire: [
          ['Ледяной волк', 'shadow_wolf', 'assassin'], ['Страж панциря', 'bone_scorpion', 'tank'], ['Тварь метели', 'void_jelly', 'mage'],
        ],
        ash_bastion: [
          ['Демон разлома', 'infernal_rift_demon', 'mage'], ['Кровавый зверь', 'blood_beast', 'tank'], ['Пепельная пасть', 'cavern_maw', 'assassin'],
        ],
        violet_pagoda: [
          ['Сумрачный волк', 'shadow_wolf', 'assassin'], ['Лиловый паук', 'bloodwing_spider', 'mage'], ['Страж рощи', 'mire_hydra', 'tank'],
        ],
        harbor_citadel: [
          ['Приливный панцирник', 'bone_scorpion', 'tank'], ['Медуза глубин', 'void_jelly', 'mage'], ['Гидра гавани', 'mire_hydra', 'assassin'],
        ],
        blood_crossroads: [
          ['Зверь тракта', 'blood_beast', 'tank'], ['Костяной дозорный', 'bone_scorpion', 'assassin'], ['Чёрный гончий', 'shadow_wolf', 'assassin'],
        ],
        crimson_throne: [
          ['Архидемон Трона', 'infernal_rift_demon', 'mage'], ['Багровый колосс', 'blood_beast', 'tank'], ['Око Бездны', 'void_jelly', 'mage'],
        ],
      };
      const totalNpcHp = start.fort.tier === 'citadel' ? 27000 : (start.fort.tier === 'fortified' ? 19500 : 13500);
      const unitHp = Math.round(totalNpcHp / 3);
      const npcLevel = start.fort.tier === 'citadel' ? 30 : (start.fort.tier === 'fortified' ? 24 : 20);
      garrison = (npcSets[start.fort.id] || npcSets.blood_crossroads).map(([name, monsterId, role], index) => ({
        name,
        monsterId,
        templateId: monsterId,
        maxHp: Math.round(unitHp * (role === 'tank' ? 1.18 : 0.91)),
        hp: Math.round(unitHp * (role === 'tank' ? 1.18 : 0.91)),
        stats: {
          str: 27 + npcLevel + (role === 'assassin' ? 8 : 0),
          int: 20 + npcLevel + (role === 'mage' ? 10 : 0),
          sta: 30 + npcLevel + (role === 'tank' ? 12 : 0),
          agi: 18 + index * 3,
          acc: 22 + npcLevel,
        },
        role,
        level: npcLevel,
        skills: [
          { slot: 1, name: role === 'mage' ? 'Проклятие стены' : 'Удар стражи', icon: role === 'mage' ? '🔮' : '⚔️', unlockLevel: 1, damagePct: 110 + index * 5, healPct: 0, cooldown: 2, level: 5 },
          { slot: 2, name: 'Ярость гарнизона', icon: '🔥', unlockLevel: 1, damagePct: 135, healPct: 0, cooldown: 3, level: 4 },
        ],
      }));
    }

    const result = simulateBattle(built.team, garrison, null, {
      // requestId в seed: conflict-retry воспроизводит тот же бой,
      // shared-часть (попытка/урон форта) повторно не применяется.
      seed: `fort_${fortId}_${userId}_${requestId || Date.now()}`,
    });
    const successful = result.winner === 'A';
    // Урон по гарнизону — по стороне боя (B), а не по совпадению имён:
    // имя героя игрока могло совпасть с именем NPC-защитника.
    const dmg = result.log
      .filter((e) => e.targetSide === 'B')
      .reduce((s, e) => s + Math.max(0, e.damage), 0);

    applyBattleDmg(user, built.heroUids, 0.4, { won: successful });
    if (successful) alliance.awardAllianceGlory(user, 'boss_hit', guilds, guild.id, { sharedApplied: Boolean(start.replayed) });

    const cap = Math.round(start.fort.garrisonMaxHp * start.fort.damageCapPct);
    const siegeDamage = successful ? Math.max(Math.round(cap * 0.55), dmg) : 0;
    const fortResult = alliance.applyFortDamage(fortId, guild.id, userId, siegeDamage, {
      successful,
      defenderUserId: start.defenderUserId,
      allianceTotalPower,
      requestId,
    });

    const response = {
      status: 200,
      body: {
        won: successful,
        result,
        battleMeta: {
          mode: 'siege',
          fortId: start.fort.id,
          fortName: start.fort.name,
          territory: start.fort.territory,
          backgroundTheme: start.fort.battleTheme || 'siege-crossroads',
          enemies: garrison.map((fighter) => ({
            name: fighter.name,
            monsterId: fighter.monsterId,
            templateId: fighter.templateId,
            role: fighter.role,
            level: fighter.level,
          })),
        },
        damage: fortResult.damage || 0,
        damageCap: fortResult.damageCap || cap,
        defenderName,
        defenderKo: fortResult.defenderKo || false,
        defenseBonusPct: fortResult.defenseBonusPct || 0,
        attemptsLeft: start.attemptsLeft,
        attemptsRegenAt: start.attemptsRegenAt,
        captured: fortResult.captured,
        winnerAllianceId: fortResult.winnerAllianceId,
        hpLeft: fortResult.hpLeft,
        forts: alliance.publicFortMap(guild.id, userId),
        alliance: alliance.publicAlliance(guild, users, heroPower, { guilds, forUserId: userId }),
        user: publicState(user),
      },
    };
    markResult(response);
    await saveDataToDisk();
    return response;
  }

  app.post('/api/alliance/forts/attack', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(
        req.body?.userId,
        req.securityContext?.requestId,
        (user, markResult) => fortAttackOp(req, user, markResult),
      );
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  app.post('/api/alliance/forts/defense', (req, res) => {
    const { userId, fortId, defenderUserIds } = req.body;
    const user = users[userId];
    const guild = guildOf(user);
    if (!user || !guild) return res.status(400).json({ error: 'not in alliance' });
    if (!alliance.canManageAlliance(guild, userId)) return res.status(403).json({ error: 'Только офицеры и Магистр' });
    const entries = (defenderUserIds || []).map((id) => ({ userId: id, power: users[id] ? heroPower(users[id]) : 0 }));
    const result = alliance.setFortDefense(guild, fortId, entries);
    if (!result.ok) return res.status(400).json({ error: result.error });
    saveDataToDisk();
    res.json({ forts: alliance.publicFortMap(guild.id, userId), alliance: alliance.publicAlliance(guild, users, heroPower, { guilds, forUserId: userId }) });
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
    res.json({ war: result.war, alliance: alliance.publicAlliance(guild, users, heroPower, { guilds, forUserId: userId }) });
  });

  // Тело рейда вынесено в op для replay-обёртки (отступы тела сохранены).
  // Мутируются war-очки обоих guild blob (сохраняются вместе с guildsRef) и
  // профиль атакующего. Дубль requestId возвращает replay-кэш, а CAS-retry
  // (кэш теряется вместе с протухшим профилем) пропускает shared-часть по
  // маркеру guild.processedRequests — двойных очков войны нет.
  // Цель (target) только ЧИТАЕТСЯ (команда защитника), её профиль не мутируется.
  async function warRaidOp(req, user, markResult) {
    const { userId, targetUserId } = req.body;
    const requestId = req.securityContext?.requestId;
    const guild = guildOf(user);
    const target = users[targetUserId];
    if (!user || !guild) return { status: 400, body: { error: 'not in alliance' } };
    if (!guild.activeWar) return { status: 400, body: { error: 'Нет активной войны' } };
    if (!target?.guildId) return { status: 400, body: { error: 'Цель не в альянсе' } };
    const enemyGuild = guilds[target.guildId];
    const war = guild.activeWar;
    // Война кончилась — рейды закрыты: очки addWarPoints уже не писал, а слава
    // за бой продолжала начисляться бесплатно и без потолка.
    if (Date.now() > war.endsAt) {
      return { status: 400, body: { error: 'Война завершена', code: 'WAR_ENDED' } };
    }
    // Per-user дневной лимит рейдов (счётчик по дню в профиле) — потолок фарма славы.
    const today = new Date().toISOString().slice(0, 10);
    if (!user.warRaidStats || user.warRaidStats.dailyDate !== today) {
      user.warRaidStats = { dailyDate: today, count: 0 };
    }
    if (user.warRaidStats.count >= WAR_RAID_DAILY_MAX) {
      return { status: 429, body: { error: 'Дневной лимит рейдов исчерпан', code: 'WAR_RAID_DAILY_LIMIT' } };
    }
    const isEnemy = war.attackerId === guild.id
      ? target.guildId === war.defenderId
      : target.guildId === war.attackerId;
    if (!isEnemy) return { status: 400, body: { error: 'Цель не из вражеского альянса' } };

    const teamCheck = requireServerBattleTeam(user);
    if (!teamCheck.ok) return { status: teamCheck.status, body: { error: teamCheck.error } };
    const built = buildPlayerBattleTeam(user, { isPvp: true });
    if (!built.ok) return { status: 400, body: { error: built.error } };

    const defBuilt = buildPlayerBattleTeam(target, { isPvp: true });
    const defenders = defBuilt.ok ? defBuilt.team : [];
    // Seed + хэш лога: рейд воспроизводим и проверяем, как ranked PvP
    // (раньше бой был недетерминированным — нельзя ни повторить, ни аудировать).
    const result = simulateBattle(built.team, defenders, null, {
      // requestId в seed: conflict-retry воспроизводит тот же бой.
      seed: `raid_${war.id || 'war'}_${userId}_${targetUserId}_${requestId || Date.now()}`,
    });
    const won = result.winner === 'A';
    const battleLogHash = hashBattleLog(result);
    // 1.6.0: тех war_horn (warPointsPct) реально усиливает очки войны —
    // раньше эффект начислялся в techBonuses, но нигде не применялся.
    const warPointsPct = alliance.allianceTechBonuses(guild).warPointsPct || 0;
    const points = Math.round((won ? 25 + Math.floor(result.powerA / 5000) : 5) * (1 + warPointsPct / 100));
    // War-очки обоих blob — shared-мутация: при CAS-retry профиль
    // перечитывается свежим, а blob остаётся мутированным (двойные очки).
    // Применяем один раз на requestId.
    const sharedApplied = Boolean(alliance.readGuildProcessed(guild, requestId));
    if (!sharedApplied) {
      alliance.addWarPoints(war, guild.id, points);
      if (enemyGuild?.activeWar) alliance.addWarPoints(enemyGuild.activeWar, target.guildId, won ? 0 : 3);
      alliance.markGuildProcessed(guild, requestId);
    }
    alliance.awardAllianceGlory(user, won ? 'pvp_win' : 'pve_win', guilds, guild.id, { sharedApplied });
    applyBattleDmg(user, built.heroUids, 0.5, { won });
    user.warRaidStats.count += 1;

    const response = {
      status: 200,
      body: {
        won,
        warPoints: points,
        war: guild.activeWar,
        result: { winner: result.winner, powerA: result.powerA, powerB: result.powerB },
        battleLogHash,
        user: publicState(user),
        alliance: alliance.publicAlliance(guild, users, heroPower, { guilds, forUserId: userId }),
      },
    };
    markResult(response);
    await saveDataToDisk();
    return response;
  }

  app.post('/api/alliance/war/raid', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(
        req.body?.userId,
        req.securityContext?.requestId,
        (user, markResult) => warRaidOp(req, user, markResult),
      );
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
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
