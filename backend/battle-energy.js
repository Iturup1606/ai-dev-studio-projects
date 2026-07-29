/**
 * Пулы попыток для боевых режимов.
 *
 *   PvP        — arenaEnergy:   10 БЕСПЛАТНЫХ боёв В ДЕНЬ (сброс в полночь UTC),
 *                дальше — только покупка. Купленные бои сгорают в полночь.
 *   Подземелье — dungeonEnergy: 12, реген +1 каждые 10 минут (6/час) —
 *                полные 12 боёв восстанавливаются за 2 часа (решение владельца).
 *   Башня      — towerEnergy:   12, реген +1 каждые 5 минут (12/час).
 *
 * Покупка (все режимы): +10 боёв за 200 кристаллов, допускается запас
 * СВЕРХ капа — реген при этом стоит, пока запас не опустится ниже max.
 */

const REGEN_MS = 5 * 60 * 1000; // +1 попытка каждые 5 минут → 12/час (башня)
const DUNGEON_REGEN_MS = 10 * 60 * 1000; // подземелье: +1 каждые 10 минут → 12 боёв за 2 часа

const BUY_BATTLES_COUNT = 10;
const BUY_BATTLES_COST = 200; // кристаллы

/** Пул с регеном по времени (подземелье, башня). */
function makeEnergyPool({ field, updatedField, max, regenMs = REGEN_MS }) {
  function get(user) {
    if (user[field] === undefined) {
      user[field] = max;
      user[updatedField] = Date.now();
    }
    // Запас может быть ВЫШЕ капа (докуплен) — не срезаем, реген просто стоит.
    if (user[field] >= max) return user[field];
    const elapsed = Date.now() - (user[updatedField] || Date.now());
    const regen = Math.floor(elapsed / regenMs);
    if (regen > 0) {
      user[field] = Math.min(max, user[field] + regen);
      user[updatedField] += regen * regenMs;
    }
    return user[field];
  }

  function msUntilNext(user) {
    if (get(user) >= max) return 0;
    return regenMs - (Date.now() - user[updatedField]);
  }

  function spend(user) {
    const cur = get(user);
    if (cur <= 0) return false;
    if (user[field] >= max) user[updatedField] = Date.now();
    user[field] = cur - 1;
    return true;
  }

  function grant(user, amount) {
    get(user);
    user[field] += amount;
    return user[field];
  }

  function refill(user) {
    user[field] = max;
    user[updatedField] = Date.now();
  }

  function publicState(user) {
    return { current: get(user), max, msUntilNext: msUntilNext(user) };
  }

  return { get, msUntilNext, spend, grant, refill, publicState, max, field, updatedField };
}

/** Дневной пул (PvP): max бесплатных в сутки, сброс в полночь UTC. */
function makeDailyPool({ field, dayField, max }) {
  const dayKey = (now = Date.now()) => Math.floor(now / 86400000);

  function get(user) {
    const today = dayKey();
    if (user[dayField] !== today) {
      // Новый день: бесплатный запас восстановлен, купленный остаток сгорает.
      user[field] = max;
      user[dayField] = today;
    }
    if (typeof user[field] !== 'number') user[field] = max;
    return user[field];
  }

  function msUntilNext(user) {
    if (get(user) > 0) return 0;
    const now = Date.now();
    return (dayKey(now) + 1) * 86400000 - now;
  }

  function spend(user) {
    const cur = get(user);
    if (cur <= 0) return false;
    user[field] = cur - 1;
    return true;
  }

  function grant(user, amount) {
    get(user);
    user[field] += amount;
    return user[field];
  }

  function refill(user) {
    user[field] = max;
    user[dayField] = dayKey();
  }

  function publicState(user) {
    return { current: get(user), max, msUntilNext: msUntilNext(user), daily: true };
  }

  return { get, msUntilNext, spend, grant, refill, publicState, max, field, dayField };
}

const pvpEnergy = makeDailyPool({ field: 'arenaEnergy', dayField: 'arenaEnergyDay', max: 10 });
const dungeonEnergy = makeEnergyPool({ field: 'dungeonEnergy', updatedField: 'dungeonEnergyUpdatedAt', max: 12, regenMs: DUNGEON_REGEN_MS });
const towerEnergy = makeEnergyPool({ field: 'towerEnergy', updatedField: 'towerEnergyUpdatedAt', max: 12 });
// Волны (1.5.8): 1 попытка в сутки — раньше режим был безлимитным и позволял
// накручивать победы (см. аудит). Сброс в полночь UTC.
const wavesEnergy = makeDailyPool({ field: 'wavesAttempts', dayField: 'wavesAttemptsDay', max: 1 });

const ENERGY_POOLS = { pvp: pvpEnergy, dungeon: dungeonEnergy, tower: towerEnergy, waves: wavesEnergy };

module.exports = {
  REGEN_MS,
  DUNGEON_REGEN_MS,
  BUY_BATTLES_COUNT,
  BUY_BATTLES_COST,
  makeEnergyPool,
  makeDailyPool,
  pvpEnergy,
  dungeonEnergy,
  towerEnergy,
  wavesEnergy,
  ENERGY_POOLS,
};
