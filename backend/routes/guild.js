// Гильдии + подземелье (совместный рейд-босс) — роуты вынесены из server.js.
// Расширенная альянс-система (/api/alliance/*) живёт в routes/alliance.js.
const crypto = require('crypto');
const alliance = require('../alliance');
const { ECON_SCALE } = require('../economy');
const { capRewardCrystals } = require('../economy-limits');
const { addBloodRubies } = require('../account-talents');
const { ensureUserMaterials } = require('../materials');
const { recordTokenEvent } = require('../token-events');
const { ensureSquads } = require('../starter-heroes');
const { requireSquadNotMining } = require('../territory-squads');

const GUILD_MAX_MEMBERS = 20;
const GUILD_EMBLEMS = ['🛡️','⚔️','🐉','🦅','🔥','⚡','💀','👑','🌙','🗡️'];

const RAID_BOSS_CYCLE_MS = 7 * 24 * 60 * 60 * 1000;
const RAID_BOSS_ACTIVE_MS = 4 * 24 * 60 * 60 * 1000;
// Текущий первый рейд открыт сразу; далее Вархан возвращается раз в неделю.
const RAID_BOSS_EPOCH = Date.UTC(2026, 6, 12);

const GUILD_BOSS_COOLDOWN_MS = 60 * 1000;
const GUILD_BOSS_DAILY_MAX = 5;
// Один удар не может снять больше этой доли от maxHp босса — иначе сильный
// игрок заканчивал рейд первой же атакой и «попытки» фактически исчезали.
const GUILD_BOSS_MAX_DMG_PCT = 0.2;
// Боевая стойка для BattleScene; boss.icon остаётся для карточки/панели альянса.
const BOSS_BATTLE_IMAGE = '/images/alliance/boss/varkhan-battle-stance.webp';

function newRaidBoss(level) {
  const maxHp = Math.round(80000 * Math.pow(1.35, level - 1));
  const cycle = Math.max(0, Math.floor((Date.now() - RAID_BOSS_EPOCH) / RAID_BOSS_CYCLE_MS));
  const startsAt = RAID_BOSS_EPOCH + cycle * RAID_BOSS_CYCLE_MS;
  return {
    level,
    name: 'Вархан, Кровавый Колосс',
    icon: '/images/alliance/boss/varkhan-battle.webp',
    battleImage: BOSS_BATTLE_IMAGE,
    cycle,
    startsAt,
    endsAt: startsAt + RAID_BOSS_ACTIVE_MS,
    maxHp,
    hp: maxHp,
    damageLog: {},   // userId -> total damage dealt this cycle
    defeatedCount: 0,
  };
}

function refreshRaidBoss(guild, now = Date.now()) {
  const cycle = Math.max(0, Math.floor((now - RAID_BOSS_EPOCH) / RAID_BOSS_CYCLE_MS));
  if (!guild.boss || guild.boss.cycle !== cycle) guild.boss = newRaidBoss(Math.max(1, guild.boss?.level || 1));
  guild.boss.active = now >= guild.boss.startsAt && now < guild.boss.endsAt && guild.boss.hp > 0;
  guild.boss.nextStartsAt = guild.boss.startsAt + RAID_BOSS_CYCLE_MS;
  return guild.boss;
}

// Остаток дневных попыток игрока — чтобы фронт после перезагрузки показывал
// реальный баланс, а не «5/5» до первого клика.
function bossAttemptsRemaining(user, now = Date.now()) {
  const stats = user?.guildBossStats;
  if (!stats) return GUILD_BOSS_DAILY_MAX;
  const today = new Date(now).toISOString().slice(0, 10);
  const used = stats.dailyDate === today ? (stats.dailyCount || 0) : 0;
  return Math.max(0, GUILD_BOSS_DAILY_MAX - used);
}

function registerGuildRoutes(app, deps) {
  const {
    users,
    guilds,
    ac,
    heroPower,
    publicState,
    saveDataToDisk,
    respondPersistError,
    withConflictRetry,
    applyPassiveIncome,
    requireServerBattleTeam,
    buildPlayerBattleTeam,
    simulateBattle,
    applyBattleDmg,
    grantBossChestDrop,
  } = deps;

  function createGuild(name, icon, ownerId, opts = {}) {
    const id = 'g_' + Math.random().toString(36).slice(2, 9);
    const emblem = opts.emblem || alliance.defaultEmblem(icon);
    guilds[id] = {
      id,
      name: (name || 'Безымянный Альянс').slice(0, 24),
      icon: emblem.symbol || icon || GUILD_EMBLEMS[0],
      tag: alliance.validateTag(opts.tag) || alliance.validateTag(name) || 'AOB',
      emblem,
      joinMode: opts.joinMode || alliance.JOIN_MODES.OPEN,
      minLordLevel: opts.minLordLevel ?? 1,
      ownerId,
      members: [ownerId],
      createdAt: Date.now(),
      level: 1,
      gloryXp: 0,
      buildings: { council_hall: 1, barracks: 1, treasury: 1, academy: 1 },
      tech: {},
      memberRoles: { [ownerId]: alliance.ALLIANCE_ROLES.MAGISTER },
      memberStats: { [ownerId]: { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() } },
      applications: [],
      treasury: { gold: 0, wood: 0, stone: 0, iron: 0 },
      helpRequests: [],
      chests: [],
      activeWar: null,
      warHistory: [],
      boss: newRaidBoss(1),
      _allianceV2: true,
    };
    return guilds[id];
  }

  function publicGuild(guild) {
    refreshRaidBoss(guild);
    return alliance.publicAlliance(alliance.ensureAllianceGuild(guild), users, heroPower);
  }

  // Список гильдий для просмотра/вступления
  app.get('/api/guild/list', (req, res) => {
    const list = Object.values(guilds)
      .filter((g) => g.id)
      .map((g) => {
        const ag = alliance.ensureAllianceGuild(g);
        return {
          id: g.id,
          name: g.name,
          tag: ag.tag,
          icon: ag.emblem?.symbol || g.icon,
          emblem: ag.emblem,
          memberCount: g.members.length,
          maxMembers: alliance.maxMembersForAlliance(ag),
          bossLevel: g.boss.level,
          level: ag.level,
          joinMode: ag.joinMode,
          minLordLevel: ag.minLordLevel,
        };
      })
      .sort((a, b) => b.memberCount - a.memberCount);
    res.json({ guilds: list });
  });

  // Инфо о своей гильдии
  app.get('/api/guild/mine/:userId', (req, res) => {
    const user = users[req.params.userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    if (!user.guildId || !guilds[user.guildId]) return res.json({ guild: null });
    const guild = publicGuild(guilds[user.guildId]);
    if (guild.boss) guild.boss.attacksRemaining = bossAttemptsRemaining(user);
    res.json({ guild });
  });

  // Создать альянс
  app.post('/api/guild/create', async (req, res) => {
    try {
      const { status, body } = await withConflictRetry(req.body.userId, async (user) => {
        const { name, icon, tag, emblem, joinMode } = req.body;
        if (!user) return { status: 404, body: { error: 'not found' } };
        // Только реально существующая гильдия блокирует создание. «Висячий» guildId
        // (гильдия пропала из хранилища — напр. после clobber blob'а на serverless)
        // самоисцеляем: чистим ссылку, чтобы игрок не застревал между «создай заново»
        // (mine/guildOf видят null) и «already in guild» (старый guard видел truthy).
        if (user.guildId && guilds[user.guildId]) return { status: 400, body: { error: 'already in guild' } };
        if (user.guildId && !guilds[user.guildId]) user.guildId = null;
        if (!name || !name.trim()) return { status: 400, body: { error: 'name required' } };

        alliance.ensureUserAllianceFields(user);
        const lordLevel = user.lordLevel || 1;
        const freeCreate = lordLevel >= alliance.CREATE_FREE_LORD_LEVEL;
        if (!freeCreate) {
          const charge = ac.chargeResources(user, { crystals: alliance.CREATE_COST_CRYSTALS }, {
            actionType: 'guild_create',
            requestId: req.securityContext?.requestId,
          });
          if (!charge.ok) {
            return {
              status: 400,
              body: {
                error: `Нужно ${alliance.CREATE_COST_CRYSTALS}💎 или уровень Лорда ${alliance.CREATE_FREE_LORD_LEVEL}+`,
                code: 'ALLIANCE_CREATE_COST',
              },
            };
          }
        }

        const guild = createGuild(name.trim(), icon, user.id, { tag, emblem, joinMode });
        user.guildId = guild.id;
        await saveDataToDisk(user.id);
        return { status: 200, body: { guild: publicGuild(guild), user: publicState(user) } };
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  // Вступить в альянс
  app.post('/api/guild/join', (req, res) => {
    const { userId, guildId } = req.body;
    const user = users[userId];
    const guild = guilds[guildId];
    if (!user) return res.status(404).json({ error: 'user not found' });
    if (!guild) return res.status(404).json({ error: 'guild not found' });
    if (user.guildId) return res.status(400).json({ error: 'already in guild' });

    const ag = alliance.ensureAllianceGuild(guild);
    if ((user.lordLevel || 1) < (ag.minLordLevel || 1)) {
      return res.status(400).json({ error: `Минимальный уровень Лорда: ${ag.minLordLevel}` });
    }
    if (guild.members.length >= alliance.maxMembersForAlliance(ag)) {
      return res.status(400).json({ error: 'guild full' });
    }

    if (ag.joinMode === alliance.JOIN_MODES.APPLICATION) {
      if ((ag.applications || []).some((a) => a.userId === userId)) {
        return res.status(400).json({ error: 'Заявка уже отправлена' });
      }
      ag.applications.push({ userId, at: Date.now() });
      saveDataToDisk();
      return res.json({ pending: true, message: 'Заявка отправлена' });
    }

    guild.members.push(userId);
    user.guildId = guild.id;
    ag.memberRoles[userId] = alliance.ALLIANCE_ROLES.RECRUIT;
    ag.memberStats[userId] = { gloryDonated: 0, gloryEarned: 0, joinedAt: Date.now() };
    saveDataToDisk();
    res.json({ guild: publicGuild(guild) });
  });

  // Покинуть гильдию
  app.post('/api/guild/leave', (req, res) => {
    const { userId } = req.body;
    const user = users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    const guild = guilds[user.guildId];
    if (!guild) return res.status(400).json({ error: 'not in a guild' });

    guild.members = guild.members.filter(id => id !== userId);
    user.guildId = null;

    // передаём владение следующему участнику, если владелец ушёл
    if (guild.ownerId === userId && guild.members.length > 0) {
      guild.ownerId = guild.members[0];
    }
    // если гильдия опустела — удаляем
    if (guild.members.length === 0) {
      delete guilds[guild.id];
    }

    saveDataToDisk();
    res.json({ ok: true });
  });

  // Атаковать гильд-босса подземелья
  app.post('/api/guild/boss/attack', (req, res) => {
    const { userId } = req.body;
    const user = req.gameUser || users[userId];
    if (!user) return res.status(404).json({ error: 'not found' });
    const guild = guilds[user.guildId];
    if (!guild) return res.status(400).json({ error: 'not in a guild' });

    // Выбор отряда: 0 — боевой (user.battleTeam), 1–2 — отряды со вкладки «Герои».
    const rawSquad = req.body.squadIndex;
    const squadIndex = rawSquad === undefined || rawSquad === null ? 0 : Number(rawSquad);
    if (!Number.isInteger(squadIndex) || squadIndex < 0 || squadIndex > 2) {
      return res.status(400).json({ error: 'Некорректный номер отряда', code: 'SQUAD_INDEX_INVALID' });
    }

    let squadUids;
    if (squadIndex === 0) {
      const teamCheck = requireServerBattleTeam(user);
      if (!teamCheck.ok) return res.status(teamCheck.status).json({ error: teamCheck.error, code: teamCheck.code });
      squadUids = teamCheck.heroUids;
    } else {
      const mining = requireSquadNotMining(user, squadIndex);
      if (!mining.ok) return res.status(400).json({ error: mining.error, code: mining.code });
      squadUids = ensureSquads(user)[squadIndex] || [];
      if (!squadUids.length) {
        return res.status(400).json({ error: `Отряд ${squadIndex + 1} пуст — собери его во вкладке «Герои»`, code: 'SQUAD_EMPTY' });
      }
    }

    const now = Date.now();
    const boss = refreshRaidBoss(guild, now);
    if (!boss.active) {
      return res.status(409).json({ error: boss.hp <= 0 ? 'Босс уже повержен. Новый рейд начнётся позже' : 'Рейдовый босс сейчас отсутствует', code: 'GUILD_BOSS_INACTIVE' });
    }
    user.guildBossStats = user.guildBossStats || { lastAt: 0, dailyCount: 0, dailyDate: '' };
    const today = new Date().toISOString().slice(0, 10);
    if (user.guildBossStats.dailyDate !== today) {
      user.guildBossStats.dailyCount = 0;
      user.guildBossStats.dailyDate = today;
    }
    if (user.guildBossStats.dailyCount >= GUILD_BOSS_DAILY_MAX) {
      return res.status(429).json({ error: 'Дневной лимит ударов по боссу исчерпан', code: 'GUILD_BOSS_DAILY_LIMIT' });
    }
    if (now - (user.guildBossStats.lastAt || 0) < GUILD_BOSS_COOLDOWN_MS) {
      const waitSec = Math.ceil((GUILD_BOSS_COOLDOWN_MS - (now - user.guildBossStats.lastAt)) / 1000);
      return res.status(429).json({ error: `Подождите ${waitSec} сек перед следующим ударом`, code: 'GUILD_BOSS_COOLDOWN' });
    }

    applyPassiveIncome(user);

    const built = buildPlayerBattleTeam(user, { isPvp: false, heroUids: squadUids });
    if (!built.ok) return res.status(built.status || 400).json({ error: built.error, code: built.code });
    const { team: buffedTeamSyn, heroUids } = built;

    const bossTeam = [{
      name: boss.name,
      image: boss.battleImage || BOSS_BATTLE_IMAGE, // боевая стойка; протекает в teamBResult через serializeSide → спрайт босса в BattleScene
      isBoss: true,
      stats: { str: 40 + boss.level * 22, int: 20 + boss.level * 14, sta: 60 + boss.level * 30, agi: 15 + boss.level * 8, acc: 15 + boss.level * 8 },
      maxHp: boss.hp, // текущее HP босса — общий пул на всю гильдию
      role: 'boss',
      level: 99,
      // 4 скила — синхронно с теми, что показывает publicAlliance (alliance.js boss.skills)
      skills: [
        { slot: 1, id: 'cleave', name: 'Кровокованный раскол', icon: '/images/alliance/boss/skill-cleave.webp', unlockLevel: 1, damagePct: 175, healPct: 0, cooldown: 2, level: Math.min(20, boss.level) },
        { slot: 2, id: 'chains', name: 'Цепи погибели', icon: '/images/alliance/boss/skill-chains.webp', unlockLevel: 1, damagePct: 120, healPct: 0, cooldown: 3, level: Math.min(20, boss.level) },
        { slot: 3, id: 'rage', name: 'Багровая ярость', icon: '/images/alliance/boss/skill-rage.webp', unlockLevel: 1, damagePct: 150, healPct: 0, cooldown: 4, level: Math.min(20, boss.level) },
        { slot: 4, id: 'heart', name: 'Сердце колосса', icon: '/images/alliance/boss/skill-heart.webp', unlockLevel: 1, damagePct: 0, healPct: 12, cooldown: 5, level: Math.min(20, boss.level) },
      ],
    }];

    const result = simulateBattle(buffedTeamSyn, bossTeam, null, {
      seed: crypto.randomBytes(8).toString('hex'),
    });
    applyBattleDmg(user, heroUids, 0.7, { won: true });

    // Считаем реальный урон, нанесённый боссу в этом бою (по логу — все удары от игрока по цели-боссу)
    const dmgDealt = result.log
      .filter(e => e.target === boss.name)
      .reduce((s, e) => s + e.damage, 0);

    // Кап на один удар — без него сильный отряд убивал босса 1 уровня первой
    // атакой (80k HP), рейд закрывался и «5 попыток» превращались в одну.
    const cappedDmg = Math.min(dmgDealt, Math.ceil(boss.maxHp * GUILD_BOSS_MAX_DMG_PCT));
    const actualDmg = Math.min(cappedDmg, boss.hp);
    boss.hp = Math.max(0, boss.hp - actualDmg);
    boss.damageLog[userId] = (boss.damageLog[userId] || 0) + actualDmg;

    let defeated = false;
    let rewardAll = null;
    let bossChestDrop = null;

    if (boss.hp <= 0) {
      defeated = true;
      boss.defeatedCount += 1;
      rewardAll = { gold: (500 + boss.level * 150) * ECON_SCALE, crystals: 10 + boss.level * 2, bloodRubies: 15 + boss.level * 3 };
      Object.keys(boss.damageLog).forEach(uid => {
        const m = users[uid];
        if (!m) return;
        m.resources.gold     += rewardAll.gold;
        m.resources.crystals += capRewardCrystals(m, rewardAll.crystals);
        addBloodRubies(m, rewardAll.bloodRubies, 'guild_boss_kill');
      });
      ensureUserMaterials(user);
      bossChestDrop = grantBossChestDrop(user, 'enhanced');
      boss.active = false;
    }

    const reward = { gold: Math.round(actualDmg / 8) * ECON_SCALE, crystals: capRewardCrystals(user, Math.round(actualDmg / 300)) };
    user.resources.gold     += reward.gold;
    user.resources.crystals += reward.crystals;

    const bossAttackId = `guild_boss_${userId}_${now}`;
    user.guildBossStats.lastAt = now;
    user.guildBossStats.dailyCount += 1;
    alliance.awardAllianceGlory(user, 'boss_hit', guilds, guild.id);
    recordTokenEvent(user, 'guild_boss', bossAttackId, { damage: actualDmg });
    ac.runAntiAbuseChecks(user, 'battle', req, { route: 'guild_boss', damage: actualDmg, defeated });
    // Сохраняем не только атакующего, но и всех из damageLog — при убийстве
    // босса им уже начислены rewardAll, а босс в guild blob умирает персистентно.
    // При CAS-конфликте чужого профиля persistMiddleware ответит честным 503
    // (без молчаливого «успеха»), конфликтный профиль перечитывается свежим.
    saveDataToDisk(userId, ...Object.keys(boss.damageLog));

    res.json({
      result,
      battleMeta: {
        mode: 'guild_boss',
        backgroundTheme: 'siege-throne',
        enemies: [{ name: boss.name, image: boss.battleImage || BOSS_BATTLE_IMAGE, icon: boss.icon, isBoss: true, level: 99 }],
      },
      reward,
      damageDealt: actualDmg,
      bossAttackId,
      defeated,
      rewardAll,
      bossChestDrop,
      attacksRemaining: Math.max(0, GUILD_BOSS_DAILY_MAX - user.guildBossStats.dailyCount),
      guild: (() => { const g = publicGuild(guild); if (g.boss) g.boss.attacksRemaining = bossAttemptsRemaining(user); return g; })(),
      user: publicState(user),
    });
  });
}

module.exports = { registerGuildRoutes };
