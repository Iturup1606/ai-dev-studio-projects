/**
 * Затухание наград за гринд PvE.
 *
 * У подземелья есть пул попыток (12, реген +1 каждые 10 минут), но докупка
 * за кристаллы позволяет уйти выше капа, а мягкие награды идут с множителем
 * ×30 (ECON_SCALE 10 × ACTIVE_REWARD_MULTIPLIER 3). Без ограничителя темп
 * прокачки упирался бы только в то, сколько человек готов кликать: 10 боёв
 * в день или 200 — разница в двадцать раз.
 *
 * Раньше это выравнивал вайп раз в 30 дней. Сезон теперь стирает только
 * здания и мягкие ресурсы (прогресс героев и коллекцию не трогает), поэтому
 * ограничитель нужен свой: первые бои дня дают полную награду, дальше
 * ресурсы затухают. Опыт, кристаллы, сундуки и пыль не трогаем — затухание
 * бьёт только по мягким ресурсам, которые и разгоняли прокачку.
 */

// Порог полной награды подобран по модели прогрессии: активный F2P делает
// ~10 боёв в день, платящий ~15 — они не должны заметить ограничение вовсе.
const FULL_REWARD_BATTLES = 20;
const REDUCED_REWARD_BATTLES = 40;
const REDUCED_FACTOR = 0.35;
const TAIL_FACTOR = 0.1;

const SOFT_KEYS = ['gold', 'wood', 'stone', 'iron'];

const { dayKey } = require('./utils/date-key');

function ensureFarmCounters(user, now = Date.now()) {
  const today = dayKey(now);
  if (!user.farmCounters || user.farmCounters.day !== today) {
    user.farmCounters = { day: today, pve: 0 };
  }
  if (!Number.isFinite(user.farmCounters.pve)) user.farmCounters.pve = 0;
  return user.farmCounters;
}

/** Коэффициент награды за следующий бой — не увеличивает счётчик. */
function farmFactor(user, now = Date.now()) {
  const counters = ensureFarmCounters(user, now);
  if (counters.pve < FULL_REWARD_BATTLES) return 1;
  if (counters.pve < REDUCED_REWARD_BATTLES) return REDUCED_FACTOR;
  return TAIL_FACTOR;
}

/** Зафиксировать бой и вернуть применённый коэффициент. */
function consumeFarmBattle(user, now = Date.now()) {
  const factor = farmFactor(user, now);
  const counters = ensureFarmCounters(user, now);
  counters.pve += 1;
  return factor;
}

/** Применить затухание к мягким ресурсам награды (кристаллы/пыль не трогаем). */
function applyFarmFactor(reward, factor) {
  if (!reward || factor >= 1) return reward;
  const out = { ...reward };
  for (const key of SOFT_KEYS) {
    if (out[key]) out[key] = Math.max(1, Math.floor(out[key] * factor));
  }
  return out;
}

/** Для клиента: сколько боёв дня с полной наградой осталось. */
function publicFarmState(user, now = Date.now()) {
  const counters = ensureFarmCounters(user, now);
  return {
    battlesToday: counters.pve,
    fullRewardLimit: FULL_REWARD_BATTLES,
    fullRewardLeft: Math.max(0, FULL_REWARD_BATTLES - counters.pve),
    reducedLimit: REDUCED_REWARD_BATTLES,
    currentFactor: farmFactor(user, now),
  };
}

module.exports = {
  FULL_REWARD_BATTLES,
  REDUCED_REWARD_BATTLES,
  REDUCED_FACTOR,
  TAIL_FACTOR,
  ensureFarmCounters,
  farmFactor,
  consumeFarmBattle,
  applyFarmFactor,
  publicFarmState,
};
