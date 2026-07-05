/**
 * Server-authoritative battle sessions — preview creates, commit consumes.
 */

const crypto = require('crypto');
const { ensureSecurityProfile, pruneExpiredSessions } = require('./security-profile');

const SESSION_TTL_MS = 10 * 60 * 1000;

function makeBattleId() {
  return `btl_${crypto.randomBytes(10).toString('hex')}`;
}

function makePvpSessionId() {
  return `pvp_${crypto.randomBytes(10).toString('hex')}`;
}

function createPveBattleSession(user, ctx) {
  pruneExpiredSessions(user);
  const s = ensureSecurityProfile(user);
  const battleId = makeBattleId();
  const seed = crypto.randomBytes(8).toString('hex');
  const session = {
    battleId,
    seed,
    type: ctx.type || 'pve',
    floor: ctx.floor ?? null,
    worldIdx: ctx.worldIdx ?? null,
    stageIdx: ctx.stageIdx ?? null,
    waveNum: ctx.waveNum ?? null,
    isBoss: !!ctx.isBoss,
    difficulty: ctx.difficulty,
    createdAt: Date.now(),
    expiresAt: Date.now() + SESSION_TTL_MS,
    consumed: false,
  };
  s.battleSessions[battleId] = session;
  return session;
}

function getPveBattleSession(user, battleId) {
  pruneExpiredSessions(user);
  const s = ensureSecurityProfile(user);
  return s.battleSessions[battleId] || null;
}

function consumePveBattleSession(user, battleId) {
  const session = getPveBattleSession(user, battleId);
  if (!session) return { ok: false, error: 'Сессия боя не найдена или истекла — обновите превью', code: 'BATTLE_SESSION_INVALID' };
  if (session.consumed) return { ok: false, error: 'Этот бой уже завершён', code: 'BATTLE_ALREADY_PLAYED' };
  if (Date.now() > session.expiresAt) {
    delete ensureSecurityProfile(user).battleSessions[battleId];
    return { ok: false, error: 'Сессия боя истекла', code: 'BATTLE_SESSION_EXPIRED' };
  }
  session.consumed = true;
  session.consumedAt = Date.now();
  return { ok: true, session };
}

function createPvpSession(user, opponentPreview) {
  pruneExpiredSessions(user);
  const s = ensureSecurityProfile(user);
  const pvpSessionId = makePvpSessionId();
  const session = {
    pvpSessionId,
    opponentId: opponentPreview.opponentId || null,
    opponentName: opponentPreview.opponentName,
    opponentRating: opponentPreview.opponentRating ?? null,
    userRating: opponentPreview.userRating ?? null,
    power: opponentPreview.power,
    createdAt: Date.now(),
    expiresAt: Date.now() + SESSION_TTL_MS,
    consumed: false,
  };
  s.pvpSessions[pvpSessionId] = session;
  return session;
}

function consumePvpSession(user, pvpSessionId) {
  pruneExpiredSessions(user);
  const s = ensureSecurityProfile(user);
  const session = s.pvpSessions[pvpSessionId];
  if (!session) return { ok: false, error: 'PvP-сессия не найдена — обновите превью арены', code: 'PVP_SESSION_INVALID' };
  if (session.consumed) return { ok: false, error: 'Этот PvP-бой уже проведён', code: 'PVP_ALREADY_PLAYED' };
  if (Date.now() > session.expiresAt) {
    delete s.pvpSessions[pvpSessionId];
    return { ok: false, error: 'PvP-сессия истекла', code: 'PVP_SESSION_EXPIRED' };
  }
  session.consumed = true;
  session.consumedAt = Date.now();
  return { ok: true, session };
}

module.exports = {
  SESSION_TTL_MS,
  createPveBattleSession,
  getPveBattleSession,
  consumePveBattleSession,
  createPvpSession,
  consumePvpSession,
  makeBattleId,
  makePvpSessionId,
};
