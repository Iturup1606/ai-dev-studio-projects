/**
 * История боёв арены: у каждого игрока свой журнал — «кого атаковал» и «кто
 * атаковал меня». Хранится на пользователе в user.pvpLog (последние MAX записей).
 *
 * Запись: { ts, dir, name, won, ratingDelta, myTeam[], foeTeam[], myPower, foePower }
 *   dir='attack'  — я напал на name; won — победил ли я.
 *   dir='defense' — name напал на меня; won — отбился ли я (won = защитник победил).
 *   myTeam/foeTeam — составы СВОЕЙ и ЧУЖОЙ стороны глазами владельца журнала.
 *
 * Составы добавлены в 2.0.2: раньше запись знала только имя соперника и исход,
 * и экран истории мог показать лишь строку «победил X». Кем именно бой выигран
 * и чем отвечал соперник — восстановить было неоткуда, а это первое, ради чего
 * в историю и заходят.
 *
 * Хранится СНИМОК на момент боя: звёзды и сила героев потом меняются, а отчёт
 * должен остаться отчётом о том бое, а не о нынешнем составе.
 */

const MAX_PVP_LOG = 30;
/** Сколько героев кладём в снимок стороны — столько же, сколько влезает в бой. */
const TEAM_SNAPSHOT_SLOTS = 3;
const { displayLordName } = require('./lord-name');

/**
 * Снимок команды для журнала: только то, что рисует карточка отчёта.
 * Полный юнит с логом боя тащить нельзя — тридцать записей на игрока раздули бы
 * профиль в разы.
 */
function teamSnapshot(team) {
  if (!Array.isArray(team)) return [];
  return team.slice(0, TEAM_SNAPSHOT_SLOTS).map((h) => ({
    name: h.name || '',
    nameKey: h.nameKey || null,
    templateId: h.templateId || null,
    monsterId: h.monsterId || null,
    rarity: h.rarity || null,
    stars: Number(h.stars) || 0,
    level: Number(h.level) || 0,
    power: Math.round(Number(h.power) || 0),
  }));
}

/** Суммарная сила стороны — крупное число под составом в карточке отчёта. */
function teamPower(team) {
  if (!Array.isArray(team)) return 0;
  return team.reduce((sum, h) => sum + (Math.round(Number(h.power) || 0)), 0);
}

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
  const attackerTeam = teamSnapshot(opts.attackerTeam);
  const defenderTeam = teamSnapshot(opts.defenderTeam);
  const attackerPower = teamPower(opts.attackerTeam);
  const defenderPower = teamPower(opts.defenderTeam);

  pushPvpLog(attacker, {
    ts,
    dir: 'attack',
    name: defenderName,
    won: attackerWon,
    ratingDelta: Number(opts.attackerRatingDelta) || 0,
    // «Мой» и «чужой» — с точки зрения владельца журнала, поэтому у защитника
    // стороны меняются местами (ниже). Иначе экран показал бы чужой отряд как свой.
    myTeam: attackerTeam,
    foeTeam: defenderTeam,
    myPower: attackerPower,
    foePower: defenderPower,
  });
  if (defender) {
    pushPvpLog(defender, {
      ts,
      dir: 'defense',
      name: displayLordName(attacker),
      won: !attackerWon, // защитник победил, если атакующий проиграл
      ratingDelta: Number(opts.defenderRatingDelta) || 0,
      myTeam: defenderTeam,
      foeTeam: attackerTeam,
      myPower: defenderPower,
      foePower: attackerPower,
    });
  }
}

function publicPvpLog(user) {
  return Array.isArray(user?.pvpLog) ? user.pvpLog.slice(0, MAX_PVP_LOG) : [];
}

/**
 * Серия побед подряд — сколько последних боёв арены выиграны без перерыва.
 *
 * Считается по журналу, а не отдельным счётчиком на пользователе: журнал уже
 * хранит исход каждого боя, а лишнее поле пришлось бы синхронизировать с ним
 * руками — и оно бы разъехалось на первой же ветке, где бой пишется в обход.
 *
 * Удачная оборона в серию входит: для игрока это такая же победа на арене.
 * Журнал обрезан до MAX_PVP_LOG, поэтому серия длиннее него не покажется —
 * для экрана итога боя этого с запасом.
 */
function pvpWinStreak(user) {
  const log = Array.isArray(user?.pvpLog) ? user.pvpLog : [];
  let streak = 0;
  for (const entry of log) {
    if (!entry?.won) break;
    streak += 1;
  }
  return streak;
}

module.exports = { MAX_PVP_LOG, TEAM_SNAPSHOT_SLOTS, pushPvpLog, recordPvpAttack, publicPvpLog, teamSnapshot, teamPower, pvpWinStreak };
