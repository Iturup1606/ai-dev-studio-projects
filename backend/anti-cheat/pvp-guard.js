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
// Одного и того же соперника можно атаковать не чаще раза в минуту (анти-спам).
// Заменяет прежний дневной лимит «5 боёв на цель» — по запросу: атаковать можно
// любого (в т.ч. с равным рейтингом), но не чаще 1 раза в минуту на одну цель.
const PVP_SAME_OPPONENT_COOLDOWN_MS = 60 * 1000;
const PVP_ENERGY_COST = 1;

// Сколько мс осталось до следующей возможной атаки на этого же соперника (0 — можно).
function sameOpponentCooldownLeft(user, opponentId, now = Date.now()) {
  if (!opponentId) return 0;
  const s = ensureSecurityProfile(user);
  let lastTs = 0;
  for (const e of s.pvpLog || []) {
    if (e.opponentId === opponentId && (e.ts || 0) > lastTs) lastTs = e.ts || 0;
  }
  if (!lastTs) return 0;
  return Math.max(0, PVP_SAME_OPPONENT_COOLDOWN_MS - (now - lastTs));
}

function canStartPvp(user, opponentId) {
  if (getDailyCounter(user, 'pvpBattles') >= MAX_PVP_PER_DAY) {
    return { ok: false, error: 'Дневной лимит PvP-боёв исчерпан', code: 'PVP_DAILY_LIMIT' };
  }
  const cdLeft = sameOpponentCooldownLeft(user, opponentId);
  if (cdLeft > 0) {
    const sec = Math.ceil(cdLeft / 1000);
    return { ok: false, error: `Этого соперника можно атаковать снова через ${sec} сек`, code: 'PVP_OPPONENT_COOLDOWN', waitSec: sec };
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
    ts: Date.now(), // для кулдауна «1 мин на одну цель» (sameOpponentCooldownLeft)
    requestId: data.requestId,
  });

  return { ok: true, battleId };
}

module.exports = {
  MAX_PVP_PER_DAY,
  PVP_SAME_OPPONENT_COOLDOWN_MS,
  PVP_ENERGY_COST,
  canStartPvp,
  recordPvpBattle,
  sameOpponentCooldownLeft,
};
