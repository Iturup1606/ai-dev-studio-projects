/**
 * Per-user security profile: soft locks, cooldowns, claim registry, battle/PvP sessions.
 */

const MAX_RESOURCE_LOG = 200;
const MAX_PVP_LOG = 100;
const MAX_BATTLE_LOG = 80;

function defaultSoftLocks() {
  return {
    rewards: false,
    pvp: false,
    tokenClaim: false,
    battles: false,
    wallet: false,
  };
}

function ensureSecurityProfile(user) {
  if (!user.security) {
    user.security = {
      softLocks: defaultSoftLocks(),
      suspicious: false,
      suspiciousScore: 0,
      walletBanned: false,
      claims: {},
      cooldowns: {},
      dailyCounters: {},
      dailyDayKey: null,
      pvpLog: [],
      battleLog: [],
      resourcesLog: [],
      battleSessions: {},
      pvpSessions: {},
      lastWalletChangeAt: null,
      walletChangeCount24h: 0,
      walletChangeWindowStart: null,
      progressSnapshot: null,
    };
  }
  const s = user.security;
  // One-time (v2): the old "big stash" heuristic false-flagged wealthy veterans
  // (e.g. dungeon floor 85+) and soft-locked their whole account. Clear that
  // auto-suspicion once. Admin bans (walletBanned) and explicit per-area softLocks
  // are preserved; real abuse is re-detected by the velocity limits.
  if (s.antiAbuseV !== 2) {
    if (!s.walletBanned) {
      s.suspicious = false;
      s.suspiciousScore = 0;
    }
    s.antiAbuseV = 2;
  }
  // Admin ban (feature 1.3.5): manual account block, permanent or timed
  // ("до выяснения обстоятельств"). Kept separate from the auto-suspicious
  // heuristic so it survives the v2 migration above.
  if (typeof s.adminBanned !== 'boolean') s.adminBanned = false;
  if (s.adminBanUntil === undefined) s.adminBanUntil = null; // null = permanent
  if (typeof s.adminBanReason !== 'string') s.adminBanReason = '';
  if (s.adminBanAt === undefined) s.adminBanAt = null;
  if (!s.softLocks) s.softLocks = defaultSoftLocks();
  if (!s.claims) s.claims = {};
  if (!s.cooldowns) s.cooldowns = {};
  if (!s.dailyCounters) s.dailyCounters = {};
  if (!s.pvpLog) s.pvpLog = [];
  if (!s.battleLog) s.battleLog = [];
  if (!s.resourcesLog) s.resourcesLog = [];
  if (!s.battleSessions) s.battleSessions = {};
  if (!s.pvpSessions) s.pvpSessions = {};
  return s;
}

function resetDailyCountersIfNeeded(user) {
  const s = ensureSecurityProfile(user);
  const dayKey = new Date().toISOString().slice(0, 10);
  if (s.dailyDayKey !== dayKey) {
    s.dailyDayKey = dayKey;
    s.dailyCounters = {};
    s.walletChangeCount24h = 0;
    s.walletChangeWindowStart = Date.now();
  }
}

function bumpDailyCounter(user, key, amount = 1) {
  resetDailyCountersIfNeeded(user);
  const s = ensureSecurityProfile(user);
  s.dailyCounters[key] = (s.dailyCounters[key] || 0) + amount;
  return s.dailyCounters[key];
}

function getDailyCounter(user, key) {
  resetDailyCountersIfNeeded(user);
  return ensureSecurityProfile(user).dailyCounters[key] || 0;
}

// Активен ли админский бан (перманентный или ещё не истёк по времени).
function adminBanActive(s, now = Date.now()) {
  if (!s || !s.adminBanned) return false;
  if (s.adminBanUntil && now >= s.adminBanUntil) return false; // срок вышел
  return true;
}

function isSoftLocked(user, area) {
  const s = ensureSecurityProfile(user);
  // Полный админ-бан блокирует ВСЕ действия, включая кошелёк.
  if (adminBanActive(s)) return true;
  if (s.suspicious && area !== 'wallet') return true;
  if (s.walletBanned && (area === 'tokenClaim' || area === 'wallet')) return true;
  return !!s.softLocks[area];
}

// Установить/снять админ-бан. hours=null|0 → перманентный; hours>0 → временный.
function setAdminBan(user, { banned, hours = null, reason = '' } = {}) {
  const s = ensureSecurityProfile(user);
  if (banned) {
    s.adminBanned = true;
    s.adminBanUntil = hours && hours > 0 ? Date.now() + hours * 3600 * 1000 : null;
    s.adminBanReason = String(reason || '').slice(0, 300);
    s.adminBanAt = Date.now();
  } else {
    s.adminBanned = false;
    s.adminBanUntil = null;
    s.adminBanReason = '';
    s.adminBanAt = null;
  }
  return adminBanStatus(user);
}

function adminBanStatus(user) {
  const s = ensureSecurityProfile(user);
  const active = adminBanActive(s);
  return {
    banned: !!s.adminBanned,
    active,
    permanent: !!s.adminBanned && !s.adminBanUntil,
    until: s.adminBanUntil || null,
    reason: s.adminBanReason || '',
    since: s.adminBanAt || null,
  };
}

function setSoftLock(user, area, value) {
  ensureSecurityProfile(user).softLocks[area] = !!value;
}

function markSuspicious(user, score = 1) {
  const s = ensureSecurityProfile(user);
  s.suspiciousScore = (s.suspiciousScore || 0) + score;
  if (s.suspiciousScore >= 5) s.suspicious = true;
}

function appendBattleLog(user, entry) {
  const s = ensureSecurityProfile(user);
  s.battleLog.unshift({ ...entry, createdAt: Date.now() });
  if (s.battleLog.length > MAX_BATTLE_LOG) s.battleLog.length = MAX_BATTLE_LOG;
}

function appendPvpLog(user, entry) {
  const s = ensureSecurityProfile(user);
  s.pvpLog.unshift({ ...entry, createdAt: Date.now() });
  if (s.pvpLog.length > MAX_PVP_LOG) s.pvpLog.length = MAX_PVP_LOG;
}

function appendResourceLogEntry(user, entry) {
  const s = ensureSecurityProfile(user);
  s.resourcesLog.unshift(entry);
  if (s.resourcesLog.length > MAX_RESOURCE_LOG) s.resourcesLog.length = MAX_RESOURCE_LOG;
}

function pruneExpiredSessions(user, now = Date.now()) {
  const s = ensureSecurityProfile(user);
  for (const [id, sess] of Object.entries(s.battleSessions)) {
    if (sess.expiresAt < now) {
      delete s.battleSessions[id];
      continue;
    }
    // Не выкидываем "consumed" сразу — это помогает избежать ситуации,
    // когда второй быстрый запрос превращается в "invalid".
    if (sess.consumed) {
      const consumedAge = now - (sess.consumedAt || 0);
      if (!sess.consumedAt || consumedAge > 3 * 60 * 1000) delete s.battleSessions[id];
    }
  }
  for (const [id, sess] of Object.entries(s.pvpSessions)) {
    if (sess.expiresAt < now) {
      delete s.pvpSessions[id];
      continue;
    }
    if (sess.consumed) {
      const consumedAge = now - (sess.consumedAt || 0);
      if (!sess.consumedAt || consumedAge > 3 * 60 * 1000) delete s.pvpSessions[id];
    }
  }
}

module.exports = {
  ensureSecurityProfile,
  resetDailyCountersIfNeeded,
  bumpDailyCounter,
  getDailyCounter,
  isSoftLocked,
  setSoftLock,
  setAdminBan,
  adminBanStatus,
  markSuspicious,
  appendBattleLog,
  appendPvpLog,
  appendResourceLogEntry,
  pruneExpiredSessions,
  MAX_RESOURCE_LOG,
};
