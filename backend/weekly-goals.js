/**
 * Недельные цели (1.9.40).
 *
 * ЧТО БЫЛО. Весь долгий горизонт игрока — семь дневных заданий вида «сделай X
 * один раз». Они закрываются за несколько минут, и дальше до завтра делать
 * нечего. Повода зайти в среду, если зашёл в понедельник, не было.
 *
 * ЧТО СТАЛО. Четыре крупные цели на неделю поверх тех же метрик, что уже
 * считает questProgress — новых счётчиков не заводим, иначе они разойдутся с
 * дневными. Цели заметно больше дневных: их нельзя закрыть за один заход, и
 * ради них игрок возвращается в середине недели.
 *
 * Неделя считается по ISO-понедельнику UTC: у всех игроков она начинается в
 * один момент, иначе соревноваться в альянсе невозможно.
 */

/** Ключ недели: понедельник этой недели в UTC, 'YYYY-MM-DD'. */
function weekKey(now = Date.now()) {
  const d = new Date(now);
  const day = d.getUTCDay(); // 0 — воскресенье
  const shift = day === 0 ? 6 : day - 1; // до понедельника
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - shift));
  return monday.toISOString().slice(0, 10);
}

/**
 * Цели недели. Метрики те же, что у дневных заданий (questProgress), — это
 * принципиально: один бой должен двигать и дневную, и недельную цель.
 * Награды ощутимые, но не ломающие: это недельный, а не сезонный горизонт.
 */
const WEEKLY_GOAL_DEFS = [
  { id: 'battles30', icon: '⚔️', metric: 'battles', target: 30, reward: { crystals: 60, gold: 40000 } },
  { id: 'pveWins15', icon: '👹', metric: 'pveWins', target: 15, reward: { crystals: 50, iron: 25000 } },
  { id: 'levelups10', icon: '📈', metric: 'heroLevelUps', target: 10, reward: { crystals: 45, gold: 60000 } },
  { id: 'collects10', icon: '⛏️', metric: 'territoryCollects', target: 10, reward: { crystals: 40, wood: 30000, stone: 30000 } },
];

/** Гарантирует блок недельных целей и сбрасывает его в начале новой недели. */
function ensureWeeklyGoals(user, now = Date.now()) {
  const wk = weekKey(now);
  if (!user.weeklyGoals || user.weeklyGoals.week !== wk) {
    user.weeklyGoals = { week: wk, progress: {}, claimed: [] };
  }
  if (!user.weeklyGoals.progress || typeof user.weeklyGoals.progress !== 'object') {
    user.weeklyGoals.progress = {};
  }
  if (!Array.isArray(user.weeklyGoals.claimed)) user.weeklyGoals.claimed = [];
  return user.weeklyGoals;
}

/** Двигает недельный прогресс той же метрикой, что и дневные задания. */
function weeklyProgress(user, metric, amount = 1, now = Date.now()) {
  if (!user || !metric) return null;
  const wg = ensureWeeklyGoals(user, now);
  wg.progress[metric] = (wg.progress[metric] || 0) + amount;
  return wg;
}

/** Можно ли забрать награду цели. */
function goalState(user, def, now = Date.now()) {
  const wg = ensureWeeklyGoals(user, now);
  const done = Number(wg.progress[def.metric]) || 0;
  return {
    id: def.id,
    icon: def.icon,
    metric: def.metric,
    target: def.target,
    progress: Math.min(done, def.target),
    reward: def.reward,
    complete: done >= def.target,
    claimed: wg.claimed.includes(def.id),
  };
}

/** Состояние всех недельных целей для интерфейса. */
function publicWeeklyGoals(user, now = Date.now()) {
  const wg = ensureWeeklyGoals(user, now);
  const goals = WEEKLY_GOAL_DEFS.map((d) => goalState(user, d, now));
  return {
    week: wg.week,
    // До сброса: следующий понедельник 00:00 UTC.
    resetsAt: Date.parse(`${weekKey(now + 7 * 86400000)}T00:00:00Z`),
    goals,
    readyCount: goals.filter((g) => g.complete && !g.claimed).length,
  };
}

/**
 * Забрать награду недельной цели.
 * @returns {{ok:true, reward:object}|{ok:false, error:string, code:string}}
 */
function claimWeeklyGoal(user, goalId, now = Date.now()) {
  if (!user) return { ok: false, error: 'not found', code: 'USER_NOT_FOUND' };
  const def = WEEKLY_GOAL_DEFS.find((d) => d.id === goalId);
  if (!def) return { ok: false, error: 'Неизвестная цель', code: 'WEEKLY_GOAL_UNKNOWN' };
  const wg = ensureWeeklyGoals(user, now);
  const st = goalState(user, def, now);
  if (!st.complete) return { ok: false, error: 'Цель ещё не выполнена', code: 'WEEKLY_GOAL_INCOMPLETE' };
  if (st.claimed) return { ok: false, error: 'Награда уже получена', code: 'WEEKLY_GOAL_CLAIMED' };
  wg.claimed.push(def.id);
  return { ok: true, reward: { ...def.reward }, goalId: def.id };
}

module.exports = {
  WEEKLY_GOAL_DEFS,
  weekKey,
  ensureWeeklyGoals,
  weeklyProgress,
  goalState,
  publicWeeklyGoals,
  claimWeeklyGoal,
};
