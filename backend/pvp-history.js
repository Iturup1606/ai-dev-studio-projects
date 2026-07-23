/**
 * История боёв арены: у каждого игрока свой журнал — «кого атаковал» и «кто
 * атаковал меня». Хранится на пользователе в user.pvpLog (последние MAX записей).
 *
 * Запись: { ts, dir: 'attack' | 'defense', name, won, ratingDelta? }
 *   dir='attack'  — я напал на name; won — победил ли я.
 *   dir='defense' — name напал на меня; won — отбился ли я (won = защитник победил).
 */

const MAX_PVP_LOG = 30;
const { displayLordName } = require('./lord-name');

function pushPvpLog(user, entry) {
  if (!user) return;
  if (!Array.isArray(user.pvpLog)) user.pvpLog = [];
  user.pvpLog.unshift(entry);
  if (user.pvpLog.length > MAX_PVP_LOG) user.pvpLog.length = MAX_PVP_LOG;
}

/**
 * Пишет обе стороны одного боя арены.
 * @param attacker пользователь, начавший бой
 * @param defender пользователь-цель (может быть null — бот/манекен)
 * @param opts { attackerWon, opponentName, attackerRatingDelta, defenderRatingDelta }
 */
function recordPvpAttack(attacker, defender, opts = {}) {
  const ts = Date.now();
  const attackerWon = !!opts.attackerWon;
  const defenderName = opts.opponentName || (defender ? displayLordName(defender) : 'Соперник');
  pushPvpLog(attacker, {
    ts,
    dir: 'attack',
    name: defenderName,
    won: attackerWon,
    ratingDelta: Number(opts.attackerRatingDelta) || 0,
  });
  if (defender) {
    pushPvpLog(defender, {
      ts,
      dir: 'defense',
      name: displayLordName(attacker),
      won: !attackerWon, // защитник победил, если атакующий проиграл
      ratingDelta: Number(opts.defenderRatingDelta) || 0,
    });
  }
}

function publicPvpLog(user) {
  return Array.isArray(user?.pvpLog) ? user.pvpLog.slice(0, MAX_PVP_LOG) : [];
}

module.exports = { MAX_PVP_LOG, pushPvpLog, recordPvpAttack, publicPvpLog };
