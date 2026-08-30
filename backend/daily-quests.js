/**
 * Ежедневные задания и награды за вход.
 */

// ECON_SCALE ×10 and an additional ×2 emphasis on active missions/login rewards.
const S = 20;

const DAILY_REWARDS = [
  { day: 1, gold: 100 * S, wood: 0, stone: 0, crystals: 0 },
  { day: 2, gold: 150 * S, wood: 100 * S, stone: 0, crystals: 0 },
  { day: 3, gold: 200 * S, wood: 0, stone: 100 * S, crystals: 1 },
  { day: 4, gold: 250 * S, wood: 150 * S, stone: 100 * S, crystals: 0 },
  { day: 5, gold: 300 * S, wood: 0, stone: 0, crystals: 2 },
  { day: 6, gold: 400 * S, wood: 200 * S, stone: 150 * S, crystals: 2 },
  // День 7 — вершина недели: к ресурсам добавлены две карты призыва (решение
  // владельца). Карты НЕ множатся на серию: множитель растёт до ×2, и на
  // длинной серии это превратилось бы в 4 карты за вход.
  { day: 7, gold: 600 * S, wood: 300 * S, stone: 250 * S, crystals: 6, summonCards: 2 },
];

const DAILY_QUEST_DEFS = [
  { id: 'battles3', icon: '⚔️', title: 'Проведи 3 боя', metric: 'battles', target: 3, reward: { gold: 800 * S, crystals: 10 } },
  { id: 'pveWin1', icon: '👹', title: 'Победи на этаже монстров', metric: 'pveWins', target: 1, reward: { crystals: 10, gold: 300 * S } },
  { id: 'summon1', icon: '✨', title: 'Призови героя на Алтаре', metric: 'summons', target: 1, reward: { gold: 500 * S, crystals: 8 } },
  { id: 'craft1', icon: '⚒️', title: 'Скрафтуй снаряжение', metric: 'crafts', target: 1, reward: { crystals: 7, gold: 350 * S } },
  { id: 'chest1', icon: '🎁', title: 'Открой сундук', metric: 'chestsOpened', target: 1, reward: { gold: 600 * S, crystals: 5 } },
  { id: 'collect1', icon: '⛏️', title: 'Собери ресурсы с шахты', metric: 'territoryCollects', target: 1, reward: { gold: 400 * S, wood: 300 * S } },
  { id: 'levelup2', icon: '📈', title: 'Прокачай героев 2 раза', metric: 'heroLevelUps', target: 2, reward: { gold: 500 * S, crystals: 10 } },
];

function ensureDailyQuests(user) {
  const today = new Date().toISOString().slice(0, 10);
  if (!user.dailyQuests || user.dailyQuests.date !== today) {
    user.dailyQuests = { date: today, progress: {}, claimed: [] };
  }
  // Запись того же дня могла повредиться в KV (обрыв записи, ручная правка):
  // без валидации dq.progress/dq.claimed любой questProgress/publicDailyQuests
  // падал TypeError'ом — в окне grant→save крафта это 500 ПОСЛЕ выдачи предмета
  // в память и ДО сохранения.
  if (!user.dailyQuests.progress || typeof user.dailyQuests.progress !== 'object') {
    user.dailyQuests.progress = {};
  }
  if (!Array.isArray(user.dailyQuests.claimed)) user.dailyQuests.claimed = [];
  return user.dailyQuests;
}

function questProgress(user, metric, amount = 1) {
  const dq = ensureDailyQuests(user);
  dq.progress[metric] = (dq.progress[metric] || 0) + amount;
  // 1.9.40: тот же бой двигает и недельную цель. Отдельных счётчиков не
  // заводим — они бы разошлись с дневными.
  try { require('./weekly-goals').weeklyProgress(user, metric, amount); } catch { /* необязательная система */ }
  // The returning-player chain listens to the same authoritative gameplay metrics.
  // Lazy require avoids coupling profile migration to this optional system.
  // Тоже необязательная система: её сбой не должен ронять основное действие
  // (крафт/бой) в окне между выдачей награды и сохранением.
  try { require('./returning-quests').returningQuestProgress(user, metric, amount); } catch { /* необязательная система */ }
}

function publicDailyQuests(user) {
  const dq = ensureDailyQuests(user);
  return DAILY_QUEST_DEFS.map((q) => {
    const progress = Math.min(dq.progress[q.metric] || 0, q.target);
    const claimed = dq.claimed.includes(q.id);
    return {
      id: q.id,
      metric: q.metric,
      icon: q.icon,
      title: q.title,
      // titleKey — ключ i18n (quests.<metric>, как рендерит EventsTab); title — русский фолбэк.
      titleKey: `quests.${q.metric}`,
      target: q.target,
      progress,
      claimed,
      claimable: progress >= q.target && !claimed,
      reward: q.reward,
    };
  });
}

module.exports = {
  DAILY_REWARDS,
  DAILY_QUEST_DEFS,
  ensureDailyQuests,
  questProgress,
  publicDailyQuests,
};
