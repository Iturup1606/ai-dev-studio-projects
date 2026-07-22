/**
 * Deterministic hash of combat log — for audit / replay verification.
 */
const crypto = require('crypto');

function hashBattleLog(result) {
  if (!result?.log) return null;
  const payload = JSON.stringify({
    winner: result.winner,
    log: result.log,
    teamAResult: (result.teamAResult || []).map((h) => ({
      name: h.name,
      hpLeft: h.hpLeft,
      dead: h.dead,
    })),
    teamBResult: (result.teamBResult || []).map((h) => ({
      name: h.name,
      hpLeft: h.hpLeft,
      dead: h.dead,
    })),
  });
  return crypto.createHash('sha256').update(payload).digest('hex').slice(0, 16);
}

module.exports = { hashBattleLog };
