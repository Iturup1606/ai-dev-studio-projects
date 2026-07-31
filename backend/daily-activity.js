/**
 * Шкала дневной активности (1.9.16) — вкладка «События», раздел «Ежедневные».
 *
 * Это НАДБАВКА к семи ежедневным заданиям, а не замена: за каждое забранное
 * задание игрок получает очки, а на порогах 20/40/60/80/100 открываются три
 * сундука шкалы (бронза → серебро → золото).
 *
 * СХЕМА (живёт внутри user.dailyQuests, который и так сбрасывается по дате —
 * отдельного суточного ключа заводить не нужно):
 *   dailyQuests.activity        — число очков за сегодня
 *   dailyQuests.activityClaimed — массив уже забранных порогов [20, 40, …]
 *
 * Выдача идемпотентна ЖУРНАЛОМ: порог помечается в activityClaimed ДО начисления,
 * поэтому двойной клик или повтор запроса не выдают награду второй раз (та же
 * схема, что у порогов мирового босса).
 *
 * Числа наград взяты из пакета events-ui-pack-v1 и приведены к масштабу нашей
 * экономики (×ECON_SCALE): «5 000 золота» пакета в игре, где одно задание даёт
 * 16 000, читалось бы как насмешка.
 */

const { ECON_SCALE } = require('./economy');

const S = ECON_SCALE;

/** Очков за одно забранное ежедневное задание (7 заданий × 15 = 105 ≥ 100). */
const POINTS_PER_QUEST = 15;
const MAX_ACTIVITY_POINTS = 100;

const ACTIVITY_MILESTONES = [
  { points: 20, chest: 'bronze', reward: { gold: 5000 * S } },
  { points: 40, chest: 'bronze', reward: { wood: 4000 * S, stone: 3000 * S } },
  { points: 60, chest: 'silver', reward: { iron: 2000 * S, heroDust: 10 } },
  { points: 80, chest: 'silver', reward: { crystals: 5 }, materials: { rare: 2 } },
  { points: 100, chest: 'gold', reward: { crystals: 10, summonCards: 1 } },
];

function ensureActivity(dailyQuests) {
  const dq = dailyQuests || {};
  if (typeof dq.activity !== 'number' || !Number.isFinite(dq.activity)) dq.activity = 0;
  if (!Array.isArray(dq.activityClaimed)) dq.activityClaimed = [];
  return dq;
}

/** Начислить очки активности (вызывается при получении награды за задание). */
function addActivityPoints(dailyQuests, points = POINTS_PER_QUEST) {
  const dq = ensureActivity(dailyQuests);
  dq.activity = Math.min(MAX_ACTIVITY_POINTS, dq.activity + Math.max(0, points));
  return dq.activity;
}

function milestoneFor(points) {
  return ACTIVITY_MILESTONES.find((m) => m.points === Number(points)) || null;
}

/**
 * Пометить порог забранным. ЖУРНАЛ: возвращает false, если порог уже забран или
 * ещё не открыт — вызывающий код обязан проверять результат ДО выдачи награды.
 */
function markActivityClaimed(dailyQuests, points) {
  const dq = ensureActivity(dailyQuests);
  const milestone = milestoneFor(points);
  if (!milestone) return false;
  if (dq.activity < milestone.points) return false;
  if (dq.activityClaimed.includes(milestone.points)) return false;
  dq.activityClaimed.push(milestone.points);
  return true;
}

/** Публичное состояние шкалы для клиента. */
function publicActivity(dailyQuests) {
  const dq = ensureActivity(dailyQuests);
  return {
    points: dq.activity,
    max: MAX_ACTIVITY_POINTS,
    pointsPerQuest: POINTS_PER_QUEST,
    milestones: ACTIVITY_MILESTONES.map((m) => ({
      points: m.points,
      chest: m.chest,
      reward: { ...m.reward },
      materials: m.materials ? { ...m.materials } : null,
      reached: dq.activity >= m.points,
      claimed: dq.activityClaimed.includes(m.points),
    })),
  };
}

module.exports = {
  POINTS_PER_QUEST,
  MAX_ACTIVITY_POINTS,
  ACTIVITY_MILESTONES,
  ensureActivity,
  addActivityPoints,
  milestoneFor,
  markActivityClaimed,
  publicActivity,
};
