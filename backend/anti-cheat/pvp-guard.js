/**
 * PvP anti-farm: opponent cooldown, daily battle cap, match logging.
 */

const {
  ensureSecurityProfile,
  bumpDailyCounter,
  getDailyCounter,
  appendPvpLog,
} = require('./security-profile');
const { recordClaim, assertNotClaimed } = require('./idempotency');

const MAX_PVP_PER_DAY = 80;
const MAX_SAME_OPPONENT_PER_DAY = 5;
const PVP_ENERGY_COST = 1;

function countPvpVsOpponentToday(user, opponentId) {
  if (!opponentId) return 0;
  const s = ensureSecurityProfile(user);
  const dayKey = new Date().toISOString().slice(0, 10);
  return s.pvpLog.filter(
    (e) => e.opponentId === opponentId && e.dayKey === dayKey,
  ).length;
}

function canStartPvp(user, opponentId) {
  if (getDailyCounter(user, 'pvpBattles') >= MAX_PVP_PER_DAY) {
    return { ok: false, error: 'Дневной лимит PvP-боёв исчерпан', code: 'PVP_DAILY_LIMIT' };
  }
  if (opponentId && countPvpVsOpponentToday(user, opponentId) >= MAX_SAME_OPPONENT_PER_DAY) {
    return { ok: false, error: 'Слишком много боёв с этим соперником сегодня', code: 'PVP_OPPONENT_FARM' };
  }
  return { ok: true };
}

function recordPvpBattle(user, data) {
  const dayKey = new Date().toISOString().slice(0, 10);
  bumpDailyCounter(user, 'pvpBattles');
  const battleId = data.battleId || `pvp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const dup = assertNotClaimed(user, 'pvp_battle', battleId);
  if (!dup.ok) return { ok: false, error: dup.error, code: dup.code };

  recordClaim(user, 'pvp_battle', battleId, { requestId: data.requestId });

  appendPvpLog(user, {
    battleId,
    opponentId: data.opponentId,
    opponentName: data.opponentName,
    won: data.won,
    reward: data.reward,
    dayKey,
    requestId: data.requestId,
  });

  return { ok: true, battleId };
}

module.exports = {
  MAX_PVP_PER_DAY,
  MAX_SAME_OPPONENT_PER_DAY,
  PVP_ENERGY_COST,
  canStartPvp,
  recordPvpBattle,
  countPvpVsOpponentToday,
};
