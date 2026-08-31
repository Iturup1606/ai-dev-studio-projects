/**
 * Соперничество альянсов (1.9.40).
 *
 * ЗАЧЕМ. Альянс в игре сделан всерьёз — война, форты, босс, технологии, казна,
 * чат, помощь со стройкой. Но соревнование между альянсами рядовому игроку не
 * видно: чтобы узнать своё место, надо целенаправленно идти в рейтинг, а
 * узнав — не понять, сколько до следующей строчки. Социальные связи держат
 * дольше любых одиночных систем, и разрыв «до следующего места» — самый
 * дешёвый способ этот рычаг включить.
 *
 * ЧТО СЧИТАЕМ.
 *  • Место альянса и РАЗРЫВ до строчки выше — конкретное число, а не «вы 7-е».
 *  • Вклад участников за неделю — давление сверстников внутри альянса. Пока
 *    вклад не виден, тянут одни и те же люди, а остальные не знают, что
 *    отстают.
 *  • Общая цель недели: она превращает одиночную активность в командную.
 *
 * Неделя берётся из weekly-goals (понедельник UTC), чтобы личные цели и
 * альянсовые жили в одном ритме — иначе игрок не понимал бы, что когда
 * обнуляется.
 */

const { weekKey } = require('./weekly-goals');

/** Цель недели для альянса: суммарный вклад всех участников. */
const ALLIANCE_WEEKLY_GOAL = {
  metric: 'contribution',
  target: 5000,
  reward: { crystals: 80, gold: 200000 },
};

/** Гарантирует блок недельной статистики альянса и сбрасывает его в понедельник. */
function ensureAllianceWeek(guild, now = Date.now()) {
  if (!guild) return null;
  const wk = weekKey(now);
  if (!guild.weekStats || guild.weekStats.week !== wk) {
    guild.weekStats = { week: wk, byMember: {}, total: 0, goalClaimed: false };
  }
  if (!guild.weekStats.byMember || typeof guild.weekStats.byMember !== 'object') {
    guild.weekStats.byMember = {};
  }
  if (typeof guild.weekStats.total !== 'number') guild.weekStats.total = 0;
  return guild.weekStats;
}

/**
 * Записать вклад участника за неделю.
 * @param {number} points сколько засчитать (урон по боссу, донат, форт и т.п.)
 */
function addContribution(guild, userId, points, now = Date.now()) {
  if (!guild || !userId) return null;
  const pts = Math.max(0, Math.round(Number(points) || 0));
  if (!pts) return ensureAllianceWeek(guild, now);
  const ws = ensureAllianceWeek(guild, now);
  ws.byMember[userId] = (ws.byMember[userId] || 0) + pts;
  ws.total += pts;
  return ws;
}

/**
 * Место альянса и разрыв до следующего.
 *
 * @param {Array} leaderboard строки buildGuildLeaderboard (отсортированы)
 * @param {string} guildId
 */
function standingFor(leaderboard, guildId) {
  const rows = Array.isArray(leaderboard) ? leaderboard : [];
  const idx = rows.findIndex((r) => r.id === guildId);
  if (idx < 0) return { rank: null, glory: 0, ahead: null, behind: null };
  const me = rows[idx];
  const above = idx > 0 ? rows[idx - 1] : null;
  const below = idx + 1 < rows.length ? rows[idx + 1] : null;
  return {
    rank: me.rank ?? idx + 1,
    glory: me.glory || 0,
    // Ради чего всё и затевалось: конкретное «до следующего места N славы».
    ahead: above ? { name: above.name, rank: above.rank ?? idx, gap: Math.max(0, (above.glory || 0) - (me.glory || 0)) } : null,
    behind: below ? { name: below.name, rank: below.rank ?? idx + 2, gap: Math.max(0, (me.glory || 0) - (below.glory || 0)) } : null,
  };
}

/** Таблица вклада участников за неделю, свежие сверху. */
function weeklyContributions(guild, now = Date.now(), limit = 30) {
  const ws = ensureAllianceWeek(guild, now);
  return Object.entries(ws.byMember)
    .map(([userId, points]) => ({ userId, points }))
    .sort((a, b) => b.points - a.points)
    .slice(0, limit);
}

/** Состояние общей цели недели. */
function weeklyGoalState(guild, now = Date.now()) {
  const ws = ensureAllianceWeek(guild, now);
  return {
    metric: ALLIANCE_WEEKLY_GOAL.metric,
    target: ALLIANCE_WEEKLY_GOAL.target,
    progress: Math.min(ws.total, ALLIANCE_WEEKLY_GOAL.target),
    raw: ws.total,
    complete: ws.total >= ALLIANCE_WEEKLY_GOAL.target,
    claimed: !!ws.goalClaimed,
    reward: ALLIANCE_WEEKLY_GOAL.reward,
  };
}

/** Витрина соперничества целиком — то, что видит игрок. */
function publicRivalry(guild, leaderboard, now = Date.now(), users = null) {
  if (!guild) return null;
  return {
    week: ensureAllianceWeek(guild, now).week,
    standing: standingFor(leaderboard, guild.id),
    // Имя рядом с userId: голый guest-id в топе вкладчиков не читался
    // («1. 10000427 — 350» — непонятно, кто это и ты ли это сам).
    contributions: weeklyContributions(guild, now).map((c) => ({
      ...c,
      firstName: users?.[c.userId]?.firstName || null,
    })),
    goal: weeklyGoalState(guild, now),
  };
}

module.exports = {
  ALLIANCE_WEEKLY_GOAL,
  ensureAllianceWeek,
  addContribution,
  standingFor,
  weeklyContributions,
  weeklyGoalState,
  publicRivalry,
};
