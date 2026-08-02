/**
 * Серия входов (1.9.40).
 *
 * ЧТО БЫЛО. `user.loginStreak = (user.loginStreak % 7) + 1` — счётчик ходил по
 * кругу 1…7 вечно. На восьмой день игрок получал ровно то же, что на первый, и
 * длинная серия не значила НИЧЕГО. Самый дешёвый удерживающий инструмент,
 * который существует, был выключен.
 *
 * ЧТО СТАЛО. `loginStreak` — настоящее число подряд идущих дней, без сброса на
 * седьмом. Таблица наград по-прежнему семидневная (день считается как
 * `((streak - 1) % 7) + 1`), но сверху ложатся две вещи:
 *
 *  • МНОЖИТЕЛЬ за длину серии — чем дольше игрок не пропускает, тем больше
 *    даёт тот же день недели. Растёт медленно и упирается в потолок: серия
 *    должна быть приятной, а не превращаться в главный источник ресурсов.
 *  • ВЕХИ на 14, 30, 60 и 100 днях — разовые награды за настоящую верность.
 *
 * Почему потолок обязателен: без него на 300-й день дневной вход давал бы
 * больше, чем весь остальной день игры, и экономика поехала бы.
 */

/** Прибавка к награде за каждый день серии сверх первой недели. */
const STREAK_BONUS_PER_DAY = 0.04;
/** Потолок множителя: ×2 к базовой награде дня (достигается примерно к 32 дню). */
const STREAK_MULT_CAP = 2;
/** С какого дня начинает капать бонус — первая неделя идёт по базовой таблице. */
const STREAK_BONUS_FROM = 7;

/**
 * Вехи серии. Разовые: выдаются в тот день, когда серия достигла числа.
 * Проверяются по `user.streakMilestones`, чтобы повторный вход не выдал снова.
 */
const STREAK_MILESTONES = [
  { day: 14, crystals: 50, summonCards: 1 },
  { day: 30, crystals: 150, summonCards: 3 },
  { day: 60, crystals: 300, summonCards: 5 },
  { day: 100, crystals: 500, summonCards: 10 },
];

/** Множитель награды за длину серии, 1…STREAK_MULT_CAP. */
function streakMultiplier(streak) {
  const days = Math.max(1, Math.floor(Number(streak) || 1));
  if (days <= STREAK_BONUS_FROM) return 1;
  const mult = 1 + (days - STREAK_BONUS_FROM) * STREAK_BONUS_PER_DAY;
  return Math.min(STREAK_MULT_CAP, Math.round(mult * 1000) / 1000);
}

/** День недели в семидневной таблице наград (1…7) для серии любой длины. */
function cycleDay(streak) {
  const days = Math.max(1, Math.floor(Number(streak) || 1));
  return ((days - 1) % 7) + 1;
}

/**
 * Веха, достигнутая ИМЕННО этой серией и ещё не выданная.
 * @returns {object|null}
 */
function pendingMilestone(user) {
  const streak = Math.max(0, Math.floor(Number(user?.loginStreak) || 0));
  const done = Array.isArray(user?.streakMilestones) ? user.streakMilestones : [];
  return STREAK_MILESTONES.find((m) => streak >= m.day && !done.includes(m.day)) || null;
}

/** Пометить веху выданной. */
function markMilestone(user, day) {
  if (!user) return;
  if (!Array.isArray(user.streakMilestones)) user.streakMilestones = [];
  if (!user.streakMilestones.includes(day)) user.streakMilestones.push(day);
}

/**
 * Обновить серию на новый день.
 * @param {string} today   'YYYY-MM-DD'
 * @param {string} yesterday 'YYYY-MM-DD'
 * @returns {{ changed: boolean, streak: number, broken: boolean }}
 */
function touchStreak(user, today, yesterday) {
  if (!user) return { changed: false, streak: 0, broken: false };
  if (user.lastLoginDay === today) {
    return { changed: false, streak: user.loginStreak || 0, broken: false };
  }
  const continued = user.lastLoginDay === yesterday;
  // 1.9.40: БЕЗ `% 7`. Раньше серия ходила по кругу и восьмой день был первым.
  user.loginStreak = continued ? (Number(user.loginStreak) || 0) + 1 : 1;
  if (!continued) {
    // Серия оборвалась — вехи можно заработать заново.
    user.streakMilestones = [];
  }
  user.lastLoginDay = today;
  user.dailyClaimedToday = false;
  if ((user.loginStreakBest || 0) < user.loginStreak) user.loginStreakBest = user.loginStreak;
  return { changed: true, streak: user.loginStreak, broken: !continued };
}

/** Состояние серии для интерфейса. */
function publicStreak(user) {
  const streak = Math.max(0, Math.floor(Number(user?.loginStreak) || 0));
  const next = STREAK_MILESTONES.find((m) => m.day > streak) || null;
  return {
    streak,
    best: Math.max(streak, Math.floor(Number(user?.loginStreakBest) || 0)),
    cycleDay: cycleDay(streak || 1),
    multiplier: streakMultiplier(streak || 1),
    multiplierCap: STREAK_MULT_CAP,
    nextMilestone: next ? { day: next.day, daysLeft: next.day - streak } : null,
    milestones: STREAK_MILESTONES.map((m) => ({
      ...m,
      reached: streak >= m.day,
      claimed: (user?.streakMilestones || []).includes(m.day),
    })),
  };
}

module.exports = {
  STREAK_BONUS_PER_DAY,
  STREAK_MULT_CAP,
  STREAK_BONUS_FROM,
  STREAK_MILESTONES,
  streakMultiplier,
  cycleDay,
  pendingMilestone,
  markMilestone,
  touchStreak,
  publicStreak,
};
