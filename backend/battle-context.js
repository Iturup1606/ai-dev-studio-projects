const { WORLD_IDS, defaultMapProgress, isWorldUnlocked, MAP_WORLD_UNLOCK_HERO_LEVEL } = require('./token-events');

const MAP_STAGE_MIN = 0;
const MAP_STAGE_MAX = 9;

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

function markMapStageCompletedToday(user, worldIdx, stageIdx, now = Date.now()) {
  const daily = ensureMapDailyAttempts(user, now);
  const key = mapStageAttemptKey(worldIdx, stageIdx);
  if (!daily.completed.includes(key)) daily.completed.push(key);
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
  const daily = ensureMapDailyAttempts(user);
  if (daily.completed.includes(mapStageAttemptKey(worldIdx, stageIdx))) {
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
  strictInteger,
  validateMapSelection,
  ensureMapDailyAttempts,
  markMapStageCompletedToday,
  resolveBattleContextFromSession,
};
