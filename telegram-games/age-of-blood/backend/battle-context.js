const { WORLD_IDS, defaultMapProgress } = require('./token-events');

const MAP_STAGE_MIN = 0;
const MAP_STAGE_MAX = 9;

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
  const progress = user?.mapProgress || defaultMapProgress();
  const maxUnlockedStage = Number(progress[worldId] ?? (worldIdx === 0 ? 0 : -1));
  if (maxUnlockedStage < 0 || stageIdx > Math.min(MAP_STAGE_MAX, maxUnlockedStage)) {
    return { ok: false, error: 'map stage locked', code: 'MAP_STAGE_LOCKED' };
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
  resolveBattleContextFromSession,
};
