/**
 * Пулы попыток для боевых режимов: энергия копится со временем.
 *
 * У каждого режима свой запас и своё поле в user:
 *   PvP        — arenaEnergy    (макс 10)
 *   Подземелье — dungeonEnergy  (макс 12)
 *   Башня      — towerEnergy    (макс 12)
 * Реген общий: +1 каждые 5 минут = 12 в час.
 */

const REGEN_MS = 5 * 60 * 1000; // +1 попытка каждые 5 минут → 12/час

/**
 * Фабрика пула. field — поле счётчика в user, updatedField — метка времени.
 * max — потолок запаса.
 */
function makeEnergyPool({ field, updatedField, max, regenMs = REGEN_MS }) {
  function get(user) {
    if (user[field] === undefined) {
      user[field] = max;
      user[updatedField] = Date.now();
    }
    // Клампим вниз, если потолок урезали (старые сейвы могли хранить больше).
    if (user[field] >= max) {
      user[field] = max;
      return max;
    }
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

  // Списать одну попытку. Возвращает false, если пусто.
  function spend(user) {
    const cur = get(user);
    if (cur <= 0) return false;
    // Если запас был полон — запускаем таймер регена от момента траты.
    if (user[field] >= max) user[updatedField] = Date.now();
    user[field] = cur - 1;
    return true;
  }

  function refill(user) {
    user[field] = max;
    user[updatedField] = Date.now();
  }

  function publicState(user) {
    return { current: get(user), max, msUntilNext: msUntilNext(user) };
  }

  return { get, msUntilNext, spend, refill, publicState, max, field, updatedField };
}

const pvpEnergy = makeEnergyPool({ field: 'arenaEnergy', updatedField: 'arenaEnergyUpdatedAt', max: 10 });
const dungeonEnergy = makeEnergyPool({ field: 'dungeonEnergy', updatedField: 'dungeonEnergyUpdatedAt', max: 12 });
const towerEnergy = makeEnergyPool({ field: 'towerEnergy', updatedField: 'towerEnergyUpdatedAt', max: 12 });

module.exports = {
  REGEN_MS,
  makeEnergyPool,
  pvpEnergy,
  dungeonEnergy,
  towerEnergy,
};
