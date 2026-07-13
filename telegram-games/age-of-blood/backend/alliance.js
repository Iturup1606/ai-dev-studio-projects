/**
 * Alliance system — extends legacy guild objects in-place.
 */
const {
  ALLIANCE_ROLES,
  ROLE_LABELS,
  CREATE_COST_CRYSTALS,
  CREATE_FREE_LORD_LEVEL,
  MAX_OFFICERS,
  VETERAN_DAYS,
  MAX_ALLIANCE_LEVEL,
  JOIN_MODES,
  BUILDINGS,
  TECH_TREE,
  FORTRESS_TEMPLATES,
  FORT_ATTACK_DURATION_MS,
  ALLIANCE_WAR_DURATION_MS,
  HELP_CLICK_SEC,
  HELP_DAILY_MAX,
  ALLIANCE_CHEST_TTL_MS,
  GLORY_SOURCES,
  allianceXpForLevel,
  maxMembersForAlliance,
  buildingUpgradeCost,
  techUpgradeCost,
} = require('./alliance-config');
const { currentGameSeason } = require('./game-season');

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function defaultBuildings() {
  return { council_hall: 1, barracks: 1, treasury: 1, academy: 1 };
}

function defaultEmblem(icon = '🛡️') {
  return { shield: 'kite', symbol: icon, color: '#8b1a1a' };
}

function initAllianceWorld() {
  return {
    seasonId: currentGameSeason().seasonId,
    forts: FORTRESS_TEMPLATES.map((f) => ({
      id: f.id,
      name: f.name,
      icon: f.icon,
      bonus: f.bonus,
      ownerAllianceId: null,
      garrisonHp: 50000,
      garrisonMaxHp: 50000,
      attack: null,
    })),
    updatedAt: Date.now(),
  };
}

let allianceWorld = initAllianceWorld();

function getAllianceWorld() {
  return allianceWorld;
}

function loadAllianceWorld(blob) {
  if (blob?.forts?.length) allianceWorld = blob;
  else allianceWorld = initAllianceWorld();
  ensureAllianceWorldSeason();
}

function exportAllianceWorld() {
  return allianceWorld;
}

function ensureUserAllianceFields(user) {
  if (user.allianceGlory == null) user.allianceGlory = 0;
  if (user.allianceGloryDonated == null) user.allianceGloryDonated = 0;
  if (!user.allianceHelpStats) user.allianceHelpStats = { dailyDate: '', clicks: 0 };
}

function ensureAllianceWorldSeason() {
  const seasonId = currentGameSeason().seasonId;
  if (allianceWorld.seasonId !== seasonId) allianceWorld = initAllianceWorld();
  return allianceWorld;
}

function resetAllianceProgress(guild, seasonId) {
  guild.level = 1;
  guild.gloryXp = 0;
  guild.buildings = defaultBuildings();
  guild.tech = {};
  guild.treasury = { gold: 0, wood: 0, stone: 0, iron: 0 };
  guild.helpRequests = [];
  guild.chests = [];
  guild.activeWar = null;
  guild.warHistory = [];
  guild.boss = { level: 1 };
  guild._fortIncomeLastTick = Date.now();
  for (const stats of Object.values(guild.memberStats || {})) {
    stats.gloryDonated = 0;
    stats.gloryEarned = 0;
  }
  guild.allianceSeasonId = seasonId;
}

function ensureAllianceGuild(guild) {
  if (!guild) return guild;
  ensureAllianceWorldSeason();
  const seasonId = currentGameSeason().seasonId;
  if (guild._allianceV2) {
    if (guild.allianceSeasonId !== seasonId) resetAllianceProgress(guild, seasonId);
    return guild;
  }

  guild.tag = guild.tag || guild.name?.slice(0, 3).toUpperCase().replace(/[^A-ZА-Я0-9]/gi, 'X') || 'AOB';
  guild.emblem = guild.emblem || defaultEmblem(guild.icon);
  guild.joinMode = guild.joinMode || JOIN_MODES.OPEN;
  guild.minLordLevel = guild.minLordLevel ?? 1;
  guild.level = guild.level || 1;
  guild.gloryXp = guild.gloryXp || 0;
  guild.buildings = guild.buildings || defaultBuildings();
  guild.tech = guild.tech || {};
  guild.memberRoles = guild.memberRoles || {};
  guild.memberStats = guild.memberStats || {};
  guild.applications = guild.applications || [];
  guild.treasury = guild.treasury || { gold: 0, wood: 0, stone: 0, iron: 0 };
  guild.helpRequests = guild.helpRequests || [];
  guild.chests = guild.chests || [];
  guild.chat = guild.chat || [];
  guild.activeWar = guild.activeWar || null;
  guild.warHistory = guild.warHistory || [];

  guild.memberRoles[guild.ownerId] = ALLIANCE_ROLES.MAGISTER;
  for (const uid of guild.members || []) {
    guild.memberStats[uid] = guild.memberStats[uid] || {
      gloryDonated: 0,
      gloryEarned: 0,
      joinedAt: guild.createdAt || Date.now(),
    };
    if (!guild.memberRoles[uid]) {
      guild.memberRoles[uid] = ALLIANCE_ROLES.RECRUIT;
    }
  }

  guild._allianceV2 = true;
  guild.allianceSeasonId = guild.allianceSeasonId || seasonId;
  return guild;
}

function getMemberRole(guild, userId) {
  if (!guild) return null;
  if (guild.ownerId === userId) return ALLIANCE_ROLES.MAGISTER;
  return guild.memberRoles?.[userId] || ALLIANCE_ROLES.RECRUIT;
}

function canManageAlliance(guild, userId) {
  const r = getMemberRole(guild, userId);
  return r === ALLIANCE_ROLES.MAGISTER || r === ALLIANCE_ROLES.OFFICER;
}

function isMagister(guild, userId) {
  return getMemberRole(guild, userId) === ALLIANCE_ROLES.MAGISTER;
}

function officerCount(guild) {
  return Object.values(guild.memberRoles || {}).filter((r) => r === ALLIANCE_ROLES.OFFICER).length;
}

function refreshVeterans(guild) {
  const now = Date.now();
  for (const uid of guild.members || []) {
    if (getMemberRole(guild, uid) === ALLIANCE_ROLES.MAGISTER) continue;
    if (getMemberRole(guild, uid) === ALLIANCE_ROLES.OFFICER) continue;
    const stats = guild.memberStats?.[uid];
    const joinedAt = stats?.joinedAt || guild.createdAt || now;
    if (now - joinedAt >= VETERAN_DAYS * MS_PER_DAY) {
      guild.memberRoles[uid] = ALLIANCE_ROLES.VETERAN;
    }
  }
}

function allianceCombatBonus(guild) {
  const barracks = guild.buildings?.barracks || 1;
  const warTech = (guild.tech?.war_drill || 0) * 2;
  const fortBonus = countFortCombatBonus(guild.id);
  return (barracks - 1) * 1.5 + warTech + fortBonus;
}

function countFortCombatBonus(allianceId) {
  if (!allianceId) return 0;
  let bonus = 0;
  for (const f of allianceWorld.forts) {
    if (f.ownerAllianceId === allianceId && f.bonus?.combatPct) bonus += f.bonus.combatPct;
  }
  return bonus;
}

function allianceTechBonuses(guild) {
  const tech = guild.tech || {};
  const out = { combatPct: 0, incomePct: 0, buildDiscountPct: 0, gloryGainPct: 0, warPointsPct: 0 };
  for (const t of TECH_TREE) {
    const lvl = tech[t.id] || 0;
    if (!lvl) continue;
    out[t.effect] = (out[t.effect] || 0) + t.perLevel * lvl;
  }
  return out;
}

function addAllianceXp(guild, amount) {
  if (!amount || amount <= 0) return { leveled: false };
  guild.gloryXp = (guild.gloryXp || 0) + amount;
  let leveled = false;
  while (guild.level < MAX_ALLIANCE_LEVEL) {
    const need = allianceXpForLevel(guild.level + 1);
    if (guild.gloryXp < need) break;
    guild.gloryXp -= need;
    guild.level += 1;
    leveled = true;
  }
  return { leveled, level: guild.level };
}

function awardAllianceGlory(user, source, guilds, userGuildId) {
  if (!user) return 0;
  ensureUserAllianceFields(user);
  const base = GLORY_SOURCES[source] || 0;
  if (!base) return 0;
  let amount = base;
  if (userGuildId && guilds?.[userGuildId]) {
    const g = ensureAllianceGuild(guilds[userGuildId]);
    const tech = allianceTechBonuses(g);
    amount = Math.round(amount * (1 + (tech.gloryGainPct || 0) / 100));
    const stats = g.memberStats[user.id] || {};
    stats.gloryEarned = (stats.gloryEarned || 0) + amount;
    g.memberStats[user.id] = stats;
  }
  user.allianceGlory = (user.allianceGlory || 0) + amount;
  return amount;
}

function donateGlory(user, guild, amount) {
  ensureUserAllianceFields(user);
  const donate = Math.min(Math.max(0, Math.floor(amount)), user.allianceGlory || 0);
  if (donate <= 0) return { ok: false, error: 'Недостаточно Очков Славы' };
  user.allianceGlory -= donate;
  user.allianceGloryDonated = (user.allianceGloryDonated || 0) + donate;
  const stats = guild.memberStats[user.id] || { joinedAt: Date.now() };
  stats.gloryDonated = (stats.gloryDonated || 0) + donate;
  guild.memberStats[user.id] = stats;
  const levelResult = addAllianceXp(guild, donate);
  return { ok: true, donated: donate, ...levelResult };
}

function donateTreasury(user, guild, resources) {
  const cap = 50000 + (guild.buildings?.treasury || 1) * 15000;
  for (const [key, val] of Object.entries(resources || {})) {
    const n = Math.max(0, Math.floor(val));
    if (!n) continue;
    const have = user.resources?.[key] || 0;
    const available = Math.max(0, cap - (guild.treasury[key] || 0));
    const put = Math.min(n, have, available);
    if (!put) continue;
    user.resources[key] = have - put;
    guild.treasury[key] = Math.min(cap, (guild.treasury[key] || 0) + put);
  }
  return guild.treasury;
}

function spawnAllianceChest(guild, reason, rewards) {
  const chest = {
    id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    reason,
    rewards: rewards || { gold: 500, wood: 200, stone: 200 },
    createdAt: Date.now(),
    expiresAt: Date.now() + ALLIANCE_CHEST_TTL_MS,
    claimedBy: [],
  };
  guild.chests = (guild.chests || []).filter((c) => c.expiresAt > Date.now()).slice(-20);
  guild.chests.push(chest);
  return chest;
}

function claimAllianceChest(user, guild, chestId) {
  const chest = (guild.chests || []).find((c) => c.id === chestId);
  if (!chest) return { ok: false, error: 'Сундук не найден' };
  if (chest.expiresAt < Date.now()) return { ok: false, error: 'Сундук истёк' };
  if (chest.claimedBy.includes(user.id)) return { ok: false, error: 'Уже получено' };
  chest.claimedBy.push(user.id);
  // Rewards are applied by the route via resource ledger (anti double-grant).
  return { ok: true, rewards: { ...(chest.rewards || {}) }, chestId: chest.id };
}

function createHelpRequest(user, kind, targetId) {
  return {
    id: `h_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    userId: user.id,
    kind,
    targetId,
    clicks: 0,
    maxClicks: 10,
    secPerClick: HELP_CLICK_SEC,
    createdAt: Date.now(),
  };
}

function pushHelpRequest(user, guild, kind, targetId) {
  if (!user?.id || !guild) return null;
  ensureAllianceGuild(guild);
  guild.helpRequests = (guild.helpRequests || []).filter(
    (r) => !(r.userId === user.id && r.kind === kind),
  );
  const req = createHelpRequest(user, kind, targetId);
  guild.helpRequests.push(req);
  return req;
}

function applyHelpToOwner(owner, req) {
  if (!owner || !req) return false;
  const sec = (req.secPerClick || HELP_CLICK_SEC) * 1000;
  if (req.kind === 'building' && req.targetId && owner[req.targetId]?.finishAt) {
    owner[req.targetId].finishAt = Math.max(Date.now(), owner[req.targetId].finishAt - sec);
    return true;
  }
  if (req.kind === 'research' && owner.researchQueue?.finishAt) {
    owner.researchQueue.finishAt = Math.max(Date.now(), owner.researchQueue.finishAt - sec);
    return true;
  }
  return false;
}

function clickHelp(user, guild, users = {}) {
  ensureUserAllianceFields(user);
  const today = new Date().toISOString().slice(0, 10);
  if (user.allianceHelpStats.dailyDate !== today) {
    user.allianceHelpStats = { dailyDate: today, clicks: 0 };
  }
  if (user.allianceHelpStats.clicks >= HELP_DAILY_MAX) {
    return { ok: false, error: 'Дневной лимит помощи исчерпан' };
  }
  let helped = 0;
  for (const req of guild.helpRequests || []) {
    if (req.userId === user.id) continue;
    if (req.clicks >= req.maxClicks) continue;
    const owner = users[req.userId];
    if (applyHelpToOwner(owner, req)) {
      req.clicks += 1;
      helped += 1;
      user.allianceHelpStats.clicks += 1;
    }
    if (user.allianceHelpStats.clicks >= HELP_DAILY_MAX) break;
  }
  guild.helpRequests = (guild.helpRequests || []).filter((r) => r.clicks < r.maxClicks);
  return { ok: true, helped, secReduced: helped * HELP_CLICK_SEC };
}

function tickFortIncome(guild) {
  if (!guild?.id) return;
  ensureAllianceGuild(guild);
  const now = Date.now();
  const last = guild._fortIncomeLastTick || now;
  const msPerHour = 60 * 60 * 1000;
  const hours = Math.floor((now - last) / msPerHour);
  if (hours < 1) return;
  guild._fortIncomeLastTick = last + hours * msPerHour;
  const owned = allianceWorld.forts.filter((f) => f.ownerAllianceId === guild.id);
  const cap = 50000 + (guild.buildings?.treasury || 1) * 15000;
  for (const fort of owned) {
    for (const [key, val] of Object.entries(fort.bonus || {})) {
      if (key === 'combatPct' || key === 'incomePct') continue;
      if (guild.treasury[key] == null) guild.treasury[key] = 0;
      guild.treasury[key] = Math.min(cap, (guild.treasury[key] || 0) + Math.round(val * hours));
    }
  }
}

const MAX_CHAT_MESSAGES = 100;

function addChatMessage(guild, userId, text, users) {
  ensureAllianceGuild(guild);
  const msg = {
    id: `m_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
    userId,
    userName: users[userId]?.firstName || 'Лорд',
    text: String(text || '').trim().slice(0, 280),
    at: Date.now(),
  };
  if (!msg.text) return { ok: false, error: 'empty message' };
  guild.chat = [...(guild.chat || []), msg].slice(-MAX_CHAT_MESSAGES);
  return { ok: true, message: msg };
}

function publicChat(guild, users) {
  return (guild.chat || []).slice(-50).map((m) => ({
    ...m,
    userName: users[m.userId]?.firstName || m.userName || 'Лорд',
  }));
}

function buildWarLeaderboard(guildsMap) {
  const entries = [];
  for (const g of Object.values(guildsMap || {})) {
    if (!g?.activeWar) continue;
    const war = g.activeWar;
    if (Date.now() > war.endsAt) continue;
    entries.push({
      warId: war.id,
      allianceId: g.id,
      tag: g.tag,
      name: g.name,
      points: war.points?.[g.id] || 0,
      opponentId: war.attackerId === g.id ? war.defenderId : war.attackerId,
      endsAt: war.endsAt,
    });
  }
  const seen = new Set();
  return entries.filter((e) => {
    const key = e.warId;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => b.points - a.points);
}

function startFortAttack(guild, fortId, userId) {
  const fort = allianceWorld.forts.find((f) => f.id === fortId);
  if (!fort) return { ok: false, error: 'Крепость не найдена' };
  if (fort.ownerAllianceId === guild.id) return { ok: false, error: 'Крепость уже ваша' };
  if (fort.attack && fort.attack.allianceId !== guild.id) {
    return { ok: false, error: 'Крепость уже атакуется другим альянсом' };
  }
  if (!fort.attack) {
    fort.attack = {
      allianceId: guild.id,
      startedAt: Date.now(),
      endsAt: Date.now() + FORT_ATTACK_DURATION_MS,
      damageLog: {},
    };
    fort.garrisonHp = fort.garrisonMaxHp;
  }
  return { ok: true, fort, attack: fort.attack };
}

function applyFortDamage(fortId, allianceId, userId, damage) {
  const fort = allianceWorld.forts.find((f) => f.id === fortId);
  if (!fort?.attack || fort.attack.allianceId !== allianceId) return { ok: false };
  fort.garrisonHp = Math.max(0, fort.garrisonHp - damage);
  fort.attack.damageLog[userId] = (fort.attack.damageLog[userId] || 0) + damage;
  let captured = false;
  if (fort.garrisonHp <= 0) {
    fort.ownerAllianceId = allianceId;
    fort.attack = null;
    fort.garrisonHp = fort.garrisonMaxHp;
    captured = true;
  }
  if (fort.attack && Date.now() > fort.attack.endsAt && fort.garrisonHp > 0) {
    fort.attack = null;
    fort.garrisonHp = fort.garrisonMaxHp;
  }
  return { ok: true, captured, hpLeft: fort.garrisonHp };
}

function declareWar(guild, targetGuildId, guilds) {
  const target = guilds[targetGuildId];
  if (!target) return { ok: false, error: 'Противник не найден' };
  if (target.id === guild.id) return { ok: false, error: 'Нельзя объявить войну себе' };
  if (guild.activeWar) return { ok: false, error: 'Уже идёт война' };
  const war = {
    id: `w_${Date.now()}`,
    attackerId: guild.id,
    defenderId: target.id,
    startedAt: Date.now(),
    endsAt: Date.now() + ALLIANCE_WAR_DURATION_MS,
    points: { [guild.id]: 0, [target.id]: 0 },
    battles: [],
  };
  guild.activeWar = war;
  target.activeWar = war;
  return { ok: true, war };
}

function addWarPoints(war, allianceId, points) {
  if (!war || Date.now() > war.endsAt) return;
  war.points[allianceId] = (war.points[allianceId] || 0) + points;
}

function resolveWarIfEnded(guild, guilds) {
  const war = guild.activeWar;
  if (!war || Date.now() < war.endsAt) return null;
  const attacker = guilds[war.attackerId];
  const defender = guilds[war.defenderId];
  const winnerId = (war.points[war.attackerId] || 0) >= (war.points[war.defenderId] || 0)
    ? war.attackerId
    : war.defenderId;
  const result = { ...war, winnerId, resolvedAt: Date.now() };
  if (attacker) {
    attacker.activeWar = null;
    attacker.warHistory = [...(attacker.warHistory || []), result].slice(-10);
  }
  if (defender) {
    defender.activeWar = null;
    defender.warHistory = [...(defender.warHistory || []), result].slice(-10);
  }
  return result;
}

function publicAllianceMember(u, guild, heroPowerFn) {
  const { displayLordName } = require('./lord-name');
  const role = getMemberRole(guild, u.id);
  const stats = guild.memberStats?.[u.id] || {};
  return {
    id: u.id,
    firstName: displayLordName(u),
    lordLevel: u.lordLevel || 1,
    power: heroPowerFn(u),
    role,
    roleLabel: ROLE_LABELS[role] || role,
    isOwner: u.id === guild.ownerId,
    gloryDonated: stats.gloryDonated || 0,
    gloryEarned: stats.gloryEarned || 0,
    damageDealt: guild.boss?.damageLog?.[u.id] || 0,
  };
}

function publicAlliance(guild, users, heroPowerFn) {
  ensureAllianceGuild(guild);
  refreshVeterans(guild);
  resolveWarIfEnded(guild, { [guild.id]: guild });

  const members = (guild.members || [])
    .map((uid) => users[uid])
    .filter(Boolean)
    .map((u) => publicAllianceMember(u, guild, heroPowerFn))
    .sort((a, b) => b.power - a.power);

  const techBonuses = allianceTechBonuses(guild);
  const xpNext = allianceXpForLevel(guild.level + 1);

  return {
    id: guild.id,
    name: guild.name,
    tag: guild.tag,
    icon: guild.emblem?.symbol || guild.icon,
    emblem: guild.emblem,
    ownerId: guild.ownerId,
    joinMode: guild.joinMode,
    minLordLevel: guild.minLordLevel,
    level: guild.level,
    gloryXp: guild.gloryXp,
    gloryXpNext: xpNext,
    memberCount: guild.members.length,
    maxMembers: maxMembersForAlliance(guild),
    totalPower: members.reduce((s, m) => s + m.power, 0),
    members,
    leaderboard: [...members].sort((a, b) => b.damageDealt - a.damageDealt),
    buildings: guild.buildings,
    tech: guild.tech,
    techBonuses,
    combatBonusPct: allianceCombatBonus(guild),
    treasury: guild.treasury,
    applications: (guild.applications || []).map((a) => ({
      ...a,
      userName: users[a.userId]?.firstName || 'Лорд',
      lordLevel: users[a.userId]?.lordLevel || 1,
    })),
    helpRequests: (guild.helpRequests || []).length,
    chests: (guild.chests || []).filter((c) => c.expiresAt > Date.now()),
    activeWar: guild.activeWar,
    boss: guild.boss ? {
      level: guild.boss.level,
      name: guild.boss.name,
      icon: guild.boss.icon,
      hp: Math.max(0, Math.round(guild.boss.hp)),
      maxHp: guild.boss.maxHp,
      defeatedCount: guild.boss.defeatedCount,
      active: Boolean(guild.boss.active),
      startsAt: guild.boss.startsAt || null,
      endsAt: guild.boss.endsAt || null,
      nextStartsAt: guild.boss.nextStartsAt || null,
      dailyLimit: 5,
      skills: [
        { id: 'cleave', name: 'Кровокованный раскол', icon: '/images/alliance/boss/skill-cleave.webp', desc: 'Мощный удар по переднему ряду.' },
        { id: 'chains', name: 'Цепи погибели', icon: '/images/alliance/boss/skill-chains.webp', desc: 'Поражает весь отряд и снижает скорость.' },
        { id: 'rage', name: 'Багровая ярость', icon: '/images/alliance/boss/skill-rage.webp', desc: 'На 50% здоровья усиливает урон.' },
        { id: 'heart', name: 'Сердце колосса', icon: '/images/alliance/boss/skill-heart.webp', desc: 'Каждый пятый ход получает щит.' },
      ],
      rewards: { gold: (500 + guild.boss.level * 150), crystals: 10 + guild.boss.level * 2, bloodRubies: 15 + guild.boss.level * 3, chest: 'Усиленный сундук босса' },
      damageLog: Object.entries(guild.boss.damageLog || {}).map(([userId, damage]) => ({ userId, name: users[userId]?.firstName || 'Лорд', damage })).sort((a, b) => b.damage - a.damage).slice(0, 10),
    } : null,
    ownedForts: allianceWorld.forts.filter((f) => f.ownerAllianceId === guild.id).map((f) => f.id),
  };
}

function publicFortMap(forUserGuildId) {
  return allianceWorld.forts.map((f) => ({
    id: f.id,
    name: f.name,
    icon: f.icon,
    bonus: f.bonus,
    ownerAllianceId: f.ownerAllianceId,
    isYours: f.ownerAllianceId === forUserGuildId,
    underAttack: !!f.attack,
    attackEndsAt: f.attack?.endsAt || null,
    garrisonPct: f.garrisonMaxHp ? Math.round((f.garrisonHp / f.garrisonMaxHp) * 100) : 100,
    attackerAllianceId: f.attack?.allianceId || null,
  }));
}

function validateTag(tag) {
  const t = String(tag || '').trim().toUpperCase().slice(0, 4);
  if (t.length < 2 || t.length > 4) return null;
  if (!/^[A-Z0-9А-ЯЁ]{2,4}$/.test(t)) return null;
  return t;
}

module.exports = {
  ensureUserAllianceFields,
  ensureAllianceGuild,
  getMemberRole,
  canManageAlliance,
  isMagister,
  officerCount,
  getAllianceWorld,
  loadAllianceWorld,
  exportAllianceWorld,
  initAllianceWorld,
  allianceCombatBonus,
  allianceTechBonuses,
  awardAllianceGlory,
  donateGlory,
  donateTreasury,
  spawnAllianceChest,
  claimAllianceChest,
  createHelpRequest,
  pushHelpRequest,
  clickHelp,
  tickFortIncome,
  addChatMessage,
  publicChat,
  buildWarLeaderboard,
  startFortAttack,
  applyFortDamage,
  declareWar,
  addWarPoints,
  resolveWarIfEnded,
  publicAlliance,
  publicFortMap,
  validateTag,
  defaultEmblem,
  maxMembersForAlliance,
  buildingUpgradeCost,
  techUpgradeCost,
  CREATE_COST_CRYSTALS,
  CREATE_FREE_LORD_LEVEL,
  ALLIANCE_ROLES,
  JOIN_MODES,
  BUILDINGS,
  TECH_TREE,
  MAX_OFFICERS,
};
