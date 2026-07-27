const { ECON_SCALE } = require('./economy');
const { parseBoundedInt } = require('./validation');
const { cleanChatText } = require('./social');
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
  FORT_SHIELD_MS,
  THRONE_CAPITALS_REQUIRED,
  SIEGE_ATTEMPTS_MAX,
  SIEGE_ATTEMPT_REGEN_MS,
  DEFENDER_KO_MS,
  CASTLE_HP_PER_POWER,
  DEFENDER_HP_PER_POWER,
  DEFENDER_HP_FLOOR,
  DEFENSE_BONUS_PER_DEFENDER,
  DEFENSE_BONUS_CAP,
  MAX_CASTLES_PER_ALLIANCE,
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

function createFortState(template, previous = null) {
  const sameFort = previous?.id === template.id;
  const maxHp = sameFort ? Math.max(template.baseHp, previous.garrisonMaxHp || template.baseHp) : template.baseHp;
  return {
    ...template,
    ownerAllianceId: sameFort ? (previous.ownerAllianceId || null) : null,
    rosterMaxHp: sameFort ? (previous.rosterMaxHp || null) : null,
    garrisonHp: sameFort ? Math.min(maxHp, Math.max(0, previous.garrisonHp ?? maxHp)) : maxHp,
    garrisonMaxHp: maxHp,
    shieldEndsAt: sameFort ? (previous.shieldEndsAt || null) : null,
    siegeStartedAt: sameFort ? (previous.siegeStartedAt || null) : null,
    assaultCount: sameFort ? (previous.assaultCount || 0) : 0,
    contributions: sameFort ? (previous.contributions || {}) : {},
    lastSuccessfulAllianceId: sameFort ? (previous.lastSuccessfulAllianceId || null) : null,
    lastCapture: sameFort ? (previous.lastCapture || null) : null,
    defense: sameFort && Array.isArray(previous.defense) ? previous.defense : [],
    // Siege v2: пул попыток осады по игрокам { [userId]: { count, regenAt } }
    attackerAttempts: sameFort ? (previous.attackerAttempts || {}) : {},
    // Идемпотентность CAS-retry по requestId (см. startFortAttack/applyFortDamage)
    processedSiege: sameFort ? (previous.processedSiege || {}) : {},
    processedDamage: sameFort ? (previous.processedDamage || {}) : {},
  };
}

// HP замка = базаТира + Σ(мощь членов владельца) × K. Нейтральный — база тира.
function fortMaxHpFromPower(baseHp, ownerTotalPower = 0) {
  return Math.round(baseHp + Math.max(0, ownerTotalPower) * CASTLE_HP_PER_POWER);
}

// Персональный HP защитника — чтобы не снять с одного боя.
function defenderMaxHpFromPower(power = 0) {
  return Math.max(DEFENDER_HP_FLOOR, Math.round(power * DEFENDER_HP_PER_POWER));
}

// Пул попыток осады: восполнение +1 каждые SIEGE_ATTEMPT_REGEN_MS до максимума.
function siegeAttemptsFor(fort, userId, now = Date.now()) {
  const rec = fort.attackerAttempts?.[userId];
  if (!rec) return { remaining: SIEGE_ATTEMPTS_MAX, nextAt: null };
  let count = rec.count ?? SIEGE_ATTEMPTS_MAX;
  let regenAt = rec.regenAt || now;
  while (count < SIEGE_ATTEMPTS_MAX && now >= regenAt) {
    count += 1;
    regenAt += SIEGE_ATTEMPT_REGEN_MS;
  }
  count = Math.min(SIEGE_ATTEMPTS_MAX, count);
  const nextAt = count < SIEGE_ATTEMPTS_MAX ? regenAt : null;
  return { remaining: count, nextAt };
}

// Списать одну попытку осады. Возвращает { ok, remaining, nextAt }.
function spendSiegeAttempt(fort, userId, now = Date.now()) {
  if (!fort.attackerAttempts) fort.attackerAttempts = {};
  const { remaining, nextAt } = siegeAttemptsFor(fort, userId, now);
  if (remaining <= 0) return { ok: false, nextAt };
  const newCount = remaining - 1;
  // Полный пул → запускаем таймер от now; иначе продолжаем текущий отсчёт.
  const regenAt = nextAt || (now + SIEGE_ATTEMPT_REGEN_MS);
  fort.attackerAttempts[userId] = { count: newCount, regenAt };
  return { ok: true, remaining: newCount, nextAt: regenAt };
}

// Число активных защитников (в строю, не выбитых) и бонус защиты.
function activeDefenderCount(fort, now = Date.now()) {
  return (fort.defense || []).filter((s) => s.userId && (s.availableAt || 0) <= now && (s.hp == null || s.hp > 0)).length;
}
function defenseBonusFor(fort, now = Date.now()) {
  return Math.min(DEFENSE_BONUS_CAP, activeDefenderCount(fort, now) * DEFENSE_BONUS_PER_DEFENDER);
}

function initAllianceWorld() {
  return {
    seasonId: currentGameSeason().seasonId,
    forts: FORTRESS_TEMPLATES.map((f) => createFortState(f)),
    updatedAt: Date.now(),
  };
}

let allianceWorld = initAllianceWorld();

function getAllianceWorld() {
  return allianceWorld;
}

function loadAllianceWorld(blob) {
  if (blob?.forts?.length) {
    allianceWorld = {
      ...blob,
      forts: FORTRESS_TEMPLATES.map((template) => createFortState(
        template,
        blob.forts.find((fort) => fort.id === template.id),
      )),
      updatedAt: Date.now(),
    };
  } else allianceWorld = initAllianceWorld();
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

// ── Идемпотентность shared-мутаций guild blob при CAS-retry ──
// withConflictRetry при STORAGE_CONFLICT перечитывает только профиль игрока:
// его мутации откатываются, а мутации общего guild blob (in-memory) — нет,
// и повтор op зачислял донат/war-очки/урон форта дважды. Помечаем общую
// часть операции requestId в самом blob (по образцу request-replay.js):
// при повторе op применяет только user-side мутации.
const GUILD_PROCESSED_TTL_MS = 24 * 60 * 60 * 1000;
const GUILD_PROCESSED_MAX = 200;

function pruneGuildProcessed(map, now = Date.now()) {
  if (!map || typeof map !== 'object') return;
  for (const [k, v] of Object.entries(map)) {
    if (!v || typeof v !== 'object' || !v.at || now - v.at > GUILD_PROCESSED_TTL_MS) delete map[k];
  }
  const keys = Object.keys(map);
  if (keys.length <= GUILD_PROCESSED_MAX) return;
  keys.sort((a, b) => (map[a].at || 0) - (map[b].at || 0));
  for (const k of keys.slice(0, keys.length - GUILD_PROCESSED_MAX)) delete map[k];
}

/** Запись об уже обработанном requestId или null. */
function readGuildProcessed(guild, requestId) {
  if (!guild || !requestId) return null;
  pruneGuildProcessed(guild.processedRequests);
  const rec = guild.processedRequests?.[requestId];
  return rec && typeof rec === 'object' ? rec : null;
}

/** Пометить requestId как применённый к blob (вызывать ДО saveDataToDisk). */
function markGuildProcessed(guild, requestId, data = {}) {
  if (!guild || !requestId) return;
  if (!guild.processedRequests || typeof guild.processedRequests !== 'object') guild.processedRequests = {};
  guild.processedRequests[requestId] = { at: Date.now(), ...data };
  pruneGuildProcessed(guild.processedRequests);
}

function awardAllianceGlory(user, source, guilds, userGuildId, { sharedApplied = false } = {}) {
  if (!user) return 0;
  ensureUserAllianceFields(user);
  const base = GLORY_SOURCES[source] || 0;
  if (!base) return 0;
  let amount = base;
  if (userGuildId && guilds?.[userGuildId]) {
    const g = ensureAllianceGuild(guilds[userGuildId]);
    const tech = allianceTechBonuses(g);
    amount = Math.round(amount * (1 + (tech.gloryGainPct || 0) / 100));
    if (!sharedApplied) {
      const stats = g.memberStats[user.id] || {};
      stats.gloryEarned = (stats.gloryEarned || 0) + amount;
      g.memberStats[user.id] = stats;
    }
  }
  user.allianceGlory = (user.allianceGlory || 0) + amount;
  return amount;
}

function donateGlory(user, guild, amount, { sharedApplied = false } = {}) {
  ensureUserAllianceFields(user);
  const n = parseBoundedInt(amount, { min: 1, max: 1e9 });
  if (n == null) return { ok: false, error: 'Некорректная сумма пожертвования' };
  const donate = Math.min(n, user.allianceGlory || 0);
  if (donate <= 0) return { ok: false, error: 'Недостаточно Очков Славы' };
  user.allianceGlory -= donate;
  user.allianceGloryDonated = (user.allianceGloryDonated || 0) + donate;
  // CAS-retry: слава уже зачислена в blob первой попыткой — повторяем
  // только списание с перечитанного профиля (иначе двойной XP альянса).
  if (sharedApplied) return { ok: true, donated: donate, leveled: false };
  const stats = guild.memberStats[user.id] || { joinedAt: Date.now() };
  stats.gloryDonated = (stats.gloryDonated || 0) + donate;
  guild.memberStats[user.id] = stats;
  const levelResult = addAllianceXp(guild, donate);
  return { ok: true, donated: donate, ...levelResult };
}

// applied (из маркера CAS-retry) — казна уже пополнена первой попыткой:
// списываем с игрока ровно те же суммы, в казну не добавляем.
// Возвращает фактически списанные суммы { [resource]: amount }.
function donateTreasury(user, guild, resources, { applied = null } = {}) {
  const cap = 50000 + (guild.buildings?.treasury || 1) * 15000;
  const donated = {};
  for (const [key, val] of Object.entries(resources || {})) {
    const n = Math.max(0, Math.floor(val));
    if (!n) continue;
    const have = user.resources?.[key] || 0;
    const put = applied
      ? Math.min(applied[key] || 0, have)
      : Math.min(n, have, Math.max(0, cap - (guild.treasury[key] || 0)));
    if (!put) continue;
    user.resources[key] = have - put;
    if (!applied) guild.treasury[key] = Math.min(cap, (guild.treasury[key] || 0) + put);
    donated[key] = put;
  }
  return donated;
}

function spawnAllianceChest(guild, reason, rewards) {
  const chest = {
    id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    reason,
    rewards: rewards || { gold: 500 * ECON_SCALE, wood: 200 * ECON_SCALE, stone: 200 * ECON_SCALE },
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
    // Санитизация как в world-chat (social.js): контрольные символы,
    // схлопывание пробелов, лимит длины и цензура.
    text: cleanChatText(text),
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

function refreshFortState(fort, now = Date.now()) {
  if (fort.shieldEndsAt && now >= fort.shieldEndsAt) {
    // Щит спал — замок снова осаждаем. HP берём из ростера владельца (или база тира).
    const maxHp = fort.rosterMaxHp || fort.baseHp;
    fort.shieldEndsAt = null;
    fort.garrisonMaxHp = maxHp;
    fort.garrisonHp = maxHp;
    fort.assaultCount = 0;
    fort.contributions = {};
    fort.lastSuccessfulAllianceId = null;
    fort.siegeStartedAt = null;
  }
  // Восстановление выбитых защитников: КД истёк → снова в строю с полным HP.
  for (const slot of fort.defense || []) {
    if (slot.availableAt && now >= slot.availableAt) {
      slot.availableAt = 0;
      if (slot.maxHp) slot.hp = slot.maxHp;
    }
  }
  return fort;
}

function controlledCapitalCount(allianceId) {
  if (!allianceId) return 0;
  return allianceWorld.forts.filter((f) => f.capital && f.ownerAllianceId === allianceId).length;
}

function startFortAttack(guild, fortId, userId, now = Date.now(), requestId = null) {
  const fort = allianceWorld.forts.find((f) => f.id === fortId);
  if (!fort) return { ok: false, error: 'Крепость не найдена' };
  // CAS-retry: попытка осады уже списана первой попыткой — возвращаем
  // сохранённый старт штурма без повторной мутации форта.
  if (requestId && fort.processedSiege?.[requestId]) {
    return { ok: true, fort, ...fort.processedSiege[requestId].start, replayed: true };
  }
  refreshFortState(fort, now);
  if (fort.ownerAllianceId === guild.id) return { ok: false, error: 'Крепость уже принадлежит вашему альянсу' };
  if (fort.shieldEndsAt) return { ok: false, error: 'Форт защищён щитом', retryAt: fort.shieldEndsAt };
  if (fort.throne && controlledCapitalCount(guild.id) < THRONE_CAPITALS_REQUIRED) {
    return { ok: false, error: `Для штурма Трона удерживайте ${THRONE_CAPITALS_REQUIRED} из 4 столиц` };
  }
  const spent = spendSiegeAttempt(fort, userId, now);
  if (!spent.ok) return { ok: false, error: 'Нет попыток осады — восполняются со временем', retryAt: spent.nextAt };

  fort.siegeStartedAt = fort.siegeStartedAt || now;
  fort.assaultCount = (fort.assaultCount || 0) + 1;

  // Живой защитник в строю (с HP), иначе NPC-гарнизон (первый захват — PvE).
  const defender = (fort.defense || []).find((slot) => slot.userId
    && (slot.availableAt || 0) <= now && (slot.hp == null || slot.hp > 0)) || null;
  const start = {
    defenderUserId: defender?.userId || null,
    npc: !defender,
    attemptsLeft: spent.remaining,
    attemptsRegenAt: spent.nextAt,
  };
  if (requestId) {
    if (!fort.processedSiege || typeof fort.processedSiege !== 'object') fort.processedSiege = {};
    fort.processedSiege[requestId] = { at: now, start };
    pruneGuildProcessed(fort.processedSiege, now);
  }
  return { ok: true, fort, ...start };
}

function contributionRows(fort) {
  return Object.entries(fort.contributions || {}).map(([allianceId, row]) => ({
    allianceId,
    hpDamage: Math.round(row.hpDamage || 0),
    successfulAssaults: row.successfulAssaults || 0,
    score: Math.round((row.hpDamage || 0) + (row.successfulAssaults || 0) * 100),
  })).sort((a, b) => b.score - a.score || (a.allianceId === fort.lastSuccessfulAllianceId ? -1 : 1));
}

// Освободить форт (снова нейтральный, база тира).
function releaseFort(fort) {
  fort.ownerAllianceId = null;
  fort.rosterMaxHp = null;
  fort.garrisonMaxHp = fort.baseHp;
  fort.garrisonHp = fort.baseHp;
  fort.shieldEndsAt = null;
  fort.siegeStartedAt = null;
  fort.assaultCount = 0;
  fort.contributions = {};
  fort.lastSuccessfulAllianceId = null;
  fort.defense = [];
  fort.attackerAttempts = {};
}

// Лимит владения: не больше MAX_CASTLES_PER_ALLIANCE обычных замков (+ трон отдельно).
// Освобождаем прежние замки, сохраняя только что захваченный keepFortId.
function enforceHoldingsCap(allianceId, keepFortId) {
  const others = allianceWorld.forts
    .filter((f) => f.ownerAllianceId === allianceId && !f.throne && f.id !== keepFortId)
    .sort((a, b) => (a.lastCapture?.at || 0) - (b.lastCapture?.at || 0));
  const keepOthers = Math.max(0, MAX_CASTLES_PER_ALLIANCE - 1);
  for (const f of others.slice(0, Math.max(0, others.length - keepOthers))) releaseFort(f);
}

function captureFortFor(fort, winnerAllianceId, ranking, powerLookup, now) {
  const ownerPower = typeof powerLookup === 'function' ? (powerLookup(winnerAllianceId) || 0) : 0;
  const maxHp = fortMaxHpFromPower(fort.baseHp, ownerPower);
  fort.ownerAllianceId = winnerAllianceId;
  fort.rosterMaxHp = maxHp;
  fort.lastCapture = { at: now, winnerAllianceId, ranking };
  fort.shieldEndsAt = now + FORT_SHIELD_MS;
  fort.garrisonMaxHp = maxHp;
  fort.garrisonHp = maxHp;
  fort.assaultCount = 0;
  fort.siegeStartedAt = null;
  fort.contributions = {};
  fort.lastSuccessfulAllianceId = null;
  fort.defense = [];
  fort.attackerAttempts = {};
  if (!fort.throne) enforceHoldingsCap(winnerAllianceId, fort.id);
}

function applyFortDamage(fortId, allianceId, userId, damage, options = {}) {
  const fort = allianceWorld.forts.find((f) => f.id === fortId);
  if (!fort) return { ok: false, error: 'Крепость не найдена' };
  // CAS-retry: урон этого requestId уже применён — возвращаем сохранённый
  // итог без повторной мутации форта (двойной урон/захват). Проверка до
  // refreshFortState/щита: после захвата форт уже под щитом и принадлежит
  // атакующему альянсу, но повтор op не должен падать с ошибкой.
  if (options.requestId && fort.processedDamage?.[options.requestId]) {
    return { ...fort.processedDamage[options.requestId].result, replayed: true };
  }
  const now = Date.now();
  refreshFortState(fort, now);
  if (fort.shieldEndsAt) return { ok: false, error: 'Форт уже под щитом' };

  const successful = options.successful !== false;
  if (!successful) return { ok: true, captured: false, damage: 0, hpLeft: fort.garrisonHp, defenderKo: false };

  // Бонус защиты снижает урон; затем кап за штурм.
  const bonus = defenseBonusFor(fort, now);
  const damageCap = Math.round(fort.garrisonMaxHp * fort.damageCapPct);
  const raw = Math.max(1, Math.round((Number(damage) || 0) * (1 - bonus)));
  const appliedDamage = Math.min(damageCap, raw);
  fort.garrisonHp = Math.max(0, fort.garrisonHp - appliedDamage);

  const row = fort.contributions[allianceId] || { hpDamage: 0, successfulAssaults: 0 };
  row.hpDamage += appliedDamage;
  row.successfulAssaults += 1;
  fort.contributions[allianceId] = row;
  fort.lastSuccessfulAllianceId = allianceId;

  // Урон по защитнику = урон по замку. HP защитника 0 → выбит на 5 мин.
  let defenderKo = false;
  if (options.defenderUserId) {
    const slot = (fort.defense || []).find((entry) => entry.userId === options.defenderUserId);
    if (slot) {
      if (slot.maxHp) {
        slot.hp = Math.max(0, (slot.hp ?? slot.maxHp) - appliedDamage);
        if (slot.hp <= 0) { slot.availableAt = now + DEFENDER_KO_MS; defenderKo = true; }
      } else {
        slot.availableAt = now + DEFENDER_KO_MS;
        defenderKo = true;
      }
    }
  }

  let captured = false;
  let winnerAllianceId = null;
  if (fort.garrisonHp <= 0) {
    const ranking = contributionRows(fort);
    winnerAllianceId = ranking[0]?.allianceId || allianceId;
    captureFortFor(fort, winnerAllianceId, ranking, options.allianceTotalPower, now);
    captured = true;
  }
  allianceWorld.updatedAt = now;
  const result = {
    ok: true, captured, winnerAllianceId,
    damage: appliedDamage, hpLeft: fort.garrisonHp, damageCap,
    defenderKo, defenseBonusPct: Math.round(bonus * 100),
  };
  if (options.requestId) {
    if (!fort.processedDamage || typeof fort.processedDamage !== 'object') fort.processedDamage = {};
    fort.processedDamage[options.requestId] = { at: now, result };
    pruneGuildProcessed(fort.processedDamage, now);
  }
  return result;
}

// entries: [{ userId, power }] — каждый защитник получает HP из своей мощи.
function setFortDefense(guild, fortId, entries) {
  const fort = allianceWorld.forts.find((f) => f.id === fortId);
  if (!fort) return { ok: false, error: 'Крепость не найдена' };
  refreshFortState(fort);
  if (fort.ownerAllianceId !== guild.id) return { ok: false, error: 'Форт не принадлежит вашему альянсу' };
  if (!fort.shieldEndsAt) return { ok: false, error: 'Менять защиту можно только под щитом (после захвата)' };
  const memberIds = new Set(guild.members || []);
  const prev = new Map((fort.defense || []).map((s) => [s.userId, s]));
  const seen = new Set();
  fort.defense = (entries || [])
    .map((e) => (typeof e === 'string' ? { userId: e, power: 0 } : e)) // совместимость: строковые id
    .filter((e) => e && memberIds.has(e.userId) && !seen.has(e.userId) && seen.add(e.userId))
    .slice(0, fort.defenseSlots)
    .map((e) => {
      const maxHp = defenderMaxHpFromPower(e.power || 0);
      const existing = prev.get(e.userId);
      return {
        userId: e.userId,
        maxHp,
        hp: existing ? Math.min(maxHp, existing.hp ?? maxHp) : maxHp,
        availableAt: existing?.availableAt || 0,
      };
    });
  allianceWorld.updatedAt = Date.now();
  return { ok: true, fort };
}

function declareWar(guild, targetGuildId, guilds) {
  const target = guilds[targetGuildId];
  if (!target) return { ok: false, error: 'Противник не найден' };
  if (target.id === guild.id) return { ok: false, error: 'Нельзя объявить войну себе' };
  if (guild.activeWar) return { ok: false, error: 'Уже идёт война' };
  // Цель уже воюет — нельзя перетянуть её во вторую войну (activeWar один).
  if (target.activeWar && Date.now() < target.activeWar.endsAt) {
    return { ok: false, error: 'Противник уже воюет' };
  }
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
      // hp клампится в [0, maxHp] — на случай уже испорченных данных прошлого бага
      // (hp раздувался выше maxHp из-за отрицательного урона от самолечения).
      hp: Math.max(0, Math.min(guild.boss.maxHp || 0, Math.round(guild.boss.hp || 0))),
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
      damageLog: Object.entries(guild.boss.damageLog || {}).map(([userId, damage]) => ({ userId, name: users[userId]?.firstName || 'Лорд', damage: Math.max(0, Number(damage) || 0) })).sort((a, b) => b.damage - a.damage).slice(0, 10),
    } : null,
    ownedForts: allianceWorld.forts.filter((f) => f.ownerAllianceId === guild.id).map((f) => f.id),
  };
}

function publicFortMap(forUserGuildId, userId = null) {
  return allianceWorld.forts.map((f) => {
    refreshFortState(f);
    const capitalCount = controlledCapitalCount(forUserGuildId);
    const state = f.shieldEndsAt ? 'shield' : (f.siegeStartedAt ? 'siege' : 'open');
    return {
      id: f.id,
      name: f.name,
      territory: f.territory,
      biome: f.biome,
      icon: f.icon,
      tier: f.tier,
      capital: Boolean(f.capital),
      throne: Boolean(f.throne),
      position: f.position,
      bonus: f.bonus,
      baseHp: f.baseHp,
      hp: Math.round(f.garrisonHp),
      maxHp: Math.round(f.garrisonMaxHp),
      damageCapPct: f.damageCapPct,
      defenseSlots: f.defenseSlots,
      defense: (f.defense || []).map((slot) => ({ ...slot })),
      ownerAllianceId: f.ownerAllianceId,
      isYours: f.ownerAllianceId === forUserGuildId,
      state,
      underAttack: state === 'siege',
      shieldEndsAt: f.shieldEndsAt || null,
      siegeStartedAt: f.siegeStartedAt || null,
      garrisonPct: f.garrisonMaxHp ? Math.round((f.garrisonHp / f.garrisonMaxHp) * 100) : 100,
      assaultCount: f.assaultCount || 0,
      hpGrowthPct: Math.max(0, Math.round((f.garrisonMaxHp / f.baseHp - 1) * 100)),
      contributions: contributionRows(f),
      lastCapture: f.lastCapture || null,
      defenseBonusPct: Math.round(defenseBonusFor(f) * 100),
      activeDefenders: activeDefenderCount(f),
      myAttempts: userId ? siegeAttemptsFor(f, userId) : { remaining: SIEGE_ATTEMPTS_MAX, nextAt: null },
      throneAccess: f.throne ? {
        controlledCapitals: capitalCount,
        requiredCapitals: THRONE_CAPITALS_REQUIRED,
        unlocked: capitalCount >= THRONE_CAPITALS_REQUIRED,
      } : null,
    };
  });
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
  readGuildProcessed,
  markGuildProcessed,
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
  setFortDefense,
  controlledCapitalCount,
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
