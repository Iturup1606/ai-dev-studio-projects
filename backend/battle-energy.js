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
 *
 * ELITE-ПРОПУСК (1.9.47, решение владельца):
 *   подземелье и башня — восстановление на 50% быстрее;
 *   арена — 15 боёв в день вместо 10.
 * Поэтому регенерация и кап зависят от ИГРОКА, а не заданы константой:
 * владелец пропуска и обычный игрок получают разные числа, и публичное
 * состояние обязано показывать каждому его собственный кап — иначе на экране
 * будет «12/12» у того, у кого на самом деле 15.
 */

const REGEN_MS = 5 * 60 * 1000; // +1 попытка каждые 5 минут → 12/час (башня)
const DUNGEON_REGEN_MS = 10 * 60 * 1000; // подземелье: +1 каждые 10 минут → 12 боёв за 2 часа

const BUY_BATTLES_COUNT = 10;
const BUY_BATTLES_COST = 200; // кристаллы

/** Elite ускоряет восстановление вдвое и поднимает дневной кап арены. */
const ELITE_REGEN_MULT = 0.5;   // 50% быстрее
const PVP_FREE_MAX = 10;        // бесплатных боёв арены в сутки
const ELITE_PVP_MAX = 15;       // вместо 10, у владельцев Elite-пропуска

function isElite(user) {
  if (!user) return false;
  // Ленивый require: pvp-season тянет игровой сезон, а тот — свои модули.
  // Загружать его на верхнем уровне значит рискнуть циклом импортов.
  try {
    return require('./pvp-season').hasSeasonElite(user);
  } catch {
    return false;
  }
}

/** Пул с регеном по времени (подземелье, башня). */
function makeEnergyPool({ field, updatedField, max, regenMs = REGEN_MS }) {
  /** Сколько миллисекунд на +1 попытку ИМЕННО У ЭТОГО игрока. */
  function regenFor(user) {
    return isElite(user) ? Math.round(regenMs * ELITE_REGEN_MULT) : regenMs;
  }

  function get(user) {
    if (user[field] === undefined) {
      user[field] = max;
      user[updatedField] = Date.now();
    }
    // Запас может быть ВЫШЕ капа (докуплен) — не срезаем, реген просто стоит.
    if (user[field] >= max) return user[field];
    const step = regenFor(user);
    const elapsed = Date.now() - (user[updatedField] || Date.now());
    const regen = Math.floor(elapsed / step);
    if (regen > 0) {
      user[field] = Math.min(max, user[field] + regen);
      user[updatedField] += regen * step;
    }
    return user[field];
  }

  function msUntilNext(user) {
    if (get(user) >= max) return 0;
    return regenFor(user) - (Date.now() - user[updatedField]);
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

  return { get, msUntilNext, spend, grant, refill, publicState, max, field, updatedField, regenFor };
}

/** Дневной пул (PvP): max бесплатных в сутки, сброс в полночь UTC. */
function makeDailyPool({ field, dayField, max, eliteMax = null }) {
  const dayKey = (now = Date.now()) => Math.floor(now / 86400000);

  /** Дневной кап ИМЕННО ЭТОГО игрока: у Elite он выше. */
  function maxFor(user) {
    return eliteMax && isElite(user) ? eliteMax : max;
  }

  function get(user) {
    const today = dayKey();
    if (user[dayField] !== today) {
      // Новый день: бесплатный запас восстановлен, купленный остаток сгорает.
      user[field] = maxFor(user);
      user[dayField] = today;
    }
    if (typeof user[field] !== 'number') user[field] = maxFor(user);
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
    user[field] = maxFor(user);
    user[dayField] = dayKey();
  }

  function publicState(user) {
    // Кап отдаём ПЕРСОНАЛЬНЫЙ: иначе владелец Elite видел бы «10/10» при
    // фактических 15, и лишние бои выглядели бы как ошибка.
    return { current: get(user), max: maxFor(user), msUntilNext: msUntilNext(user), daily: true };
  }

  return { get, msUntilNext, spend, grant, refill, publicState, max, maxFor, field, dayField };
}

const pvpEnergy = makeDailyPool({ field: 'arenaEnergy', dayField: 'arenaEnergyDay', max: PVP_FREE_MAX, eliteMax: ELITE_PVP_MAX });
const dungeonEnergy = makeEnergyPool({ field: 'dungeonEnergy', updatedField: 'dungeonEnergyUpdatedAt', max: 12, regenMs: DUNGEON_REGEN_MS });
const towerEnergy = makeEnergyPool({ field: 'towerEnergy', updatedField: 'towerEnergyUpdatedAt', max: 12 });

const ENERGY_POOLS = { pvp: pvpEnergy, dungeon: dungeonEnergy, tower: towerEnergy };

module.exports = {
  ELITE_REGEN_MULT,
  ELITE_PVP_MAX,
  PVP_FREE_MAX,
  REGEN_MS,
  DUNGEON_REGEN_MS,
  BUY_BATTLES_COUNT,
  BUY_BATTLES_COST,
  makeEnergyPool,
  makeDailyPool,
  pvpEnergy,
  dungeonEnergy,
  towerEnergy,
  ENERGY_POOLS,
};
