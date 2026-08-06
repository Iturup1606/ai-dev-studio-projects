const {
  WORLD_IDS, defaultMapProgress, isWorldUnlocked, isWorldClosed, MAP_WORLD_UNLOCK_HERO_LEVEL,
} = require('./token-events');

const MAP_STAGE_MIN = 0;
const MAP_STAGE_MAX = 9;

/**
 * Алмазы на карте (1.9.70, решение владельца): их даёт ТОЛЬКО босс мира —
 * десятый этап. Этапы 1–9 алмазов не приносят вовсе.
 *
 * Число живёт здесь, а не в карточке этапа на клиенте: до 1.9.71 экран рисовал
 * свою формулу («5 + мир×3 + этап×2», у босса 30) и после правки наград стал
 * обещать алмазы там, где их нет. Один источник — и врать больше нечем.
 */
const MAP_BOSS_CRYSTALS = 150;

function mapStageCrystals(stageIdx) {
  return Number(stageIdx) === MAP_STAGE_MAX ? MAP_BOSS_CRYSTALS : 0;
}

function mapAttemptDayKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

function ensureMapDailyAttempts(user, now = Date.now()) {
  const dayKey = mapAttemptDayKey(now);
  if (!user.mapDailyAttempts || user.mapDailyAttempts.dayKey !== dayKey) {
    user.mapDailyAttempts = { dayKey, completed: [] };
  }
  if (!Array.isArray(user.mapDailyAttempts.completed)) user.mapDailyAttempts.completed = [];
  return user.mapDailyAttempts;
}

function mapStageAttemptKey(worldIdx, stageIdx) {
  return `${worldIdx}:${stageIdx}`;
}

/**
 * Сколько раз за сутки можно пройти ОДИН этап карты (1.9.47).
 *
 * Обычно один. Владелец Elite-пропуска получает дополнительную попытку — и это
 * работает на всех трёх картах, потому что ограничение общее для любого этапа.
 *
 * Ленивый require по той же причине, что в battle-energy: pvp-season тянет
 * игровой сезон со своими зависимостями, и загружать его сверху — риск цикла.
 */
const MAP_ATTEMPTS_DEFAULT = 1;
const MAP_ATTEMPTS_ELITE = 2;

function mapStageAttemptsAllowed(user) {
  try {
    return require('./pvp-season').hasSeasonElite(user) ? MAP_ATTEMPTS_ELITE : MAP_ATTEMPTS_DEFAULT;
  } catch {
    return MAP_ATTEMPTS_DEFAULT;
  }
}

/** Сколько раз этап уже пройден сегодня. */
function mapStageAttemptsUsed(user, worldIdx, stageIdx, now = Date.now()) {
  const daily = ensureMapDailyAttempts(user, now);
  const key = mapStageAttemptKey(worldIdx, stageIdx);
  return daily.completed.filter((k) => k === key).length;
}

function markMapStageCompletedToday(user, worldIdx, stageIdx, now = Date.now()) {
  const daily = ensureMapDailyAttempts(user, now);
  const key = mapStageAttemptKey(worldIdx, stageIdx);
  // Пишем КАЖДОЕ прохождение, а не только первое: у Elite попыток две, и
  // отличить «прошёл один раз» от «исчерпал обе» можно лишь по количеству.
  // Старые профили с уникальными ключами читаются как одна попытка.
  if (mapStageAttemptsUsed(user, worldIdx, stageIdx, now) < mapStageAttemptsAllowed(user)) {
    daily.completed.push(key);
  }
  return daily;
}

function strictInteger(value) {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : null;
}

function validateMapSelection(user, worldIdxValue, stageIdxValue) {
  const worldIdx = strictInteger(worldIdxValue);
  const stageIdx = strictInteger(stageIdxValue);
  if (worldIdx == null || worldIdx < 0 || worldIdx >= WORLD_IDS.length) {
    return { ok: false, error: 'invalid worldIdx', code: 'MAP_WORLD_INVALID' };
  }
  if (stageIdx == null || stageIdx < MAP_STAGE_MIN || stageIdx > MAP_STAGE_MAX) {
    return { ok: false, error: 'invalid stageIdx', code: 'MAP_STAGE_INVALID' };
  }

  const worldId = WORLD_IDS[worldIdx];
  // 1.9.71: закрытая карта отвечает своей причиной — иначе игрок 30 уровня
  // видел бы «откроется с героем 30 уровня» и считал это багом.
  if (isWorldClosed(worldIdx)) {
    return { ok: false, error: 'Эта карта пока закрыта', code: 'MAP_WORLD_CLOSED' };
  }
  // 1.9.38: карта открывается УРОВНЕМ ГЕРОЯ, а не прохождением предыдущей.
  if (!isWorldUnlocked(user, worldIdx)) {
    const need = MAP_WORLD_UNLOCK_HERO_LEVEL[worldId] || 1;
    return { ok: false, error: `Карта откроется с героем ${need} уровня`, code: 'MAP_WORLD_LOCKED' };
  }
  const progress = user?.mapProgress || defaultMapProgress();
  // Отрицательный прогресс — наследие цепочки карт до 1.9.38 (вторая и третья
  // лежали как -1). Тогда даже первый этап открытого мира сравнивался с -1 и
  // запирался. Профили мигрирует ensureMapProgress, но проверка входа не должна
  // зависеть от того, успела ли миграция пройти по этому конкретному игроку.
  const maxUnlockedStage = Math.max(0, Number(progress[worldId] ?? 0) || 0);
  if (stageIdx > Math.min(MAP_STAGE_MAX, maxUnlockedStage)) {
    return { ok: false, error: 'map stage locked', code: 'MAP_STAGE_LOCKED' };
  }
  const allowed = mapStageAttemptsAllowed(user);
  if (mapStageAttemptsUsed(user, worldIdx, stageIdx) >= allowed) {
    return { ok: false, error: 'Этот этап карты уже пройден сегодня', code: 'MAP_STAGE_DAILY_COMPLETED' };
  }

  return {
    ok: true,
    value: {
      type: 'map',
      worldIdx,
      stageIdx,
      isBoss: stageIdx === MAP_STAGE_MAX,
      difficulty: worldIdx * 10 + stageIdx + 1,
    },
  };
}

function resolveBattleContextFromSession(session, request = {}) {
  if (!session) return { ok: false, error: 'battle session missing', code: 'BATTLE_SESSION_INVALID' };

  if (session.type === 'map') {
    const worldIdx = strictInteger(session.worldIdx);
    const stageIdx = strictInteger(session.stageIdx);
    if (worldIdx == null || stageIdx == null) {
      return { ok: false, error: 'invalid map battle session', code: 'BATTLE_SESSION_CONTEXT_INVALID' };
    }
    if ((request.worldIdx != null && request.worldIdx !== worldIdx)
      || (request.stageIdx != null && request.stageIdx !== stageIdx)) {
      return { ok: false, error: 'Карта не совпадает с сессией боя', code: 'BATTLE_MAP_MISMATCH' };
    }
    return {
      ok: true,
      value: {
        type: 'map',
        worldIdx,
        stageIdx,
        isBoss: stageIdx === MAP_STAGE_MAX,
        difficulty: session.difficulty ?? (worldIdx * 10 + stageIdx + 1),
      },
    };
  }

  if (session.type === 'tower') {
    const floor = strictInteger(session.floor);
    if (floor == null || floor < 1) {
      return { ok: false, error: 'invalid tower battle session', code: 'BATTLE_SESSION_CONTEXT_INVALID' };
    }
    if (request.floor != null && request.floor !== floor) {
      return { ok: false, error: 'Этаж не совпадает с сессией боя', code: 'BATTLE_FLOOR_MISMATCH' };
    }
    return {
      ok: true,
      value: {
        type: 'tower',
        floor,
        isBoss: !!session.isBoss,
        difficulty: session.difficulty ?? floor,
      },
    };
  }

  const floor = strictInteger(session.floor);
  if (floor == null || floor < 1) {
    return { ok: false, error: 'invalid floor battle session', code: 'BATTLE_SESSION_CONTEXT_INVALID' };
  }
  if (request.floor != null && request.floor !== floor) {
    return { ok: false, error: 'Этаж не совпадает с сессией боя', code: 'BATTLE_FLOOR_MISMATCH' };
  }
  return {
    ok: true,
    value: {
      type: session.type || 'pve',
      floor,
      isBoss: !!session.isBoss,
      difficulty: session.difficulty ?? floor,
    },
  };
}

module.exports = {
  MAP_STAGE_MIN,
  MAP_STAGE_MAX,
  MAP_BOSS_CRYSTALS,
  mapStageCrystals,
  strictInteger,
  validateMapSelection,
  ensureMapDailyAttempts,
  markMapStageCompletedToday,
  mapStageAttemptsAllowed,
  mapStageAttemptsUsed,
  MAP_ATTEMPTS_DEFAULT,
  MAP_ATTEMPTS_ELITE,
  resolveBattleContextFromSession,
};
