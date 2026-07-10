/**
 * SPL token rewards must be tied to verified server events.
 */
const { getRewardDef } = require('./token-economy');

const WORLD_IDS = ['forest', 'desert', 'winter'];

function defaultMapProgress() {
  return { forest: 0, desert: -1, winter: -1 };
}

function ensureMapProgress(user) {
  if (!user.mapProgress) user.mapProgress = defaultMapProgress();
  return user.mapProgress;
}

function updateMapProgressOnWin(user, worldIdx, stageIdx) {
  const mp = ensureMapProgress(user);
  const worldId = WORLD_IDS[worldIdx];
  if (!worldId) return mp;

  const cur = mp[worldId] ?? (worldIdx === 0 ? 0 : -1);
  if (cur < 0 && worldIdx > 0) return mp; // world locked

  mp[worldId] = Math.max(cur, stageIdx + 1);

  if (stageIdx === 9 && worldIdx < WORLD_IDS.length - 1) {
    const nextWorld = WORLD_IDS[worldIdx + 1];
    if ((mp[nextWorld] ?? -1) < 0) mp[nextWorld] = 0;
  }

  return mp;
}

function recordTokenEvent(user, eventType, eventId, meta = {}) {
  const sol = user.solana || (user.solana = {});
  if (!sol.tokenEvents) sol.tokenEvents = {};
  const key = `${eventType}:${eventId}`;
  sol.tokenEvents[key] = { eventType, eventId, at: Date.now(), ...meta };
  if (Object.keys(sol.tokenEvents).length > 200) {
    const sorted = Object.entries(sol.tokenEvents).sort((a, b) => b[1].at - a[1].at);
    sol.tokenEvents = Object.fromEntries(sorted.slice(0, 150));
  }
}

function findUnusedTokenEvent(user, eventType, eventId = null, predicate = null) {
  const events = user.solana?.tokenEvents || {};
  return Object.entries(events)
    .filter(([key, event]) => (
      key.startsWith(`${eventType}:`)
      && !event.used
      && (!eventId || event.eventId === eventId)
      && (!predicate || predicate(event))
    ))
    .sort((a, b) => (b[1].at || 0) - (a[1].at || 0))
    .map(([eventKey, event]) => ({ eventKey, event }))
    [0] || null;
}

// Legacy immediate-consume flow used by non-BLOOD shard rewards.
function consumeTokenEvent(user, eventType, eventId) {
  const found = findUnusedTokenEvent(user, eventType, eventId);
  if (!found) return { ok: false, error: 'Событие не найдено или уже использовано' };
  found.event.used = true;
  found.event.usedAt = Date.now();
  return { ok: true, event: found.event };
}

function nextUtcDayAt() {
  const next = new Date();
  next.setUTCHours(24, 0, 0, 0);
  return next.getTime();
}

function commitRewardEvent(user, rewardId, verification, txSignature = null) {
  const sol = user.solana || (user.solana = {});
  if (verification?.eventKey) {
    const event = sol.tokenEvents?.[verification.eventKey];
    if (!event || event.used) {
      return { ok: false, error: 'Событие уже использовано или больше недоступно', code: 'REWARD_EVENT_USED' };
    }
    event.used = true;
    event.usedAt = Date.now();
    event.rewardId = rewardId;
    event.txSignature = txSignature;
  }

  if (rewardId === 'tower_floor_milestone' && verification?.floor) {
    if (!sol.claimedTowerMilestones) sol.claimedTowerMilestones = {};
    sol.claimedTowerMilestones[verification.floor] = Date.now();
  }

  if (rewardId === 'season_daily_login') {
    sol.dailyClaimAt = Date.now();
  }
  return { ok: true };
}

function buildClaimIdempotencyKey(rewardId, user, context = {}) {
  const def = getRewardDef(rewardId);
  const day = new Date().toISOString().slice(0, 10);

  if (def?.once) return `token_once_${rewardId}_${user.id}`;
  if (def?.perSeason) return `token_season_${rewardId}_${user.seasonId || 'none'}_${user.id}`;

  if (rewardId === 'pvp_win_bonus' && (context.battleId || context.eventId)) {
    return `token_pvp_${context.battleId || context.eventId}`;
  }
  if (rewardId === 'season_daily_login') {
    return `token_daily_login_${day}_${user.id}`;
  }
  if (rewardId === 'tower_floor_milestone' && context.floor != null) {
    return `token_tower_floor_${context.floor}_${user.id}`;
  }
  if (rewardId === 'guild_boss_contribution' && (context.bossAttackId || context.eventId)) {
    return `token_guild_boss_${context.bossAttackId || context.eventId}`;
  }
  if (rewardId === 'rare_achievement_first_boss' && (context.battleId || context.eventId)) {
    return `token_first_boss_${context.battleId || context.eventId}`;
  }

  return `token_${rewardId}_${day}_${user.id}_${context.eventId || 'generic'}`;
}

/**
 * Verify reward claim has valid server-side proof.
 * @param {object} context — { battleId, floor, bossAttackId, dailyLogin }
 */
function verifyRewardEvent(user, rewardId, context = {}) {
  const def = getRewardDef(rewardId);
  if (!def) return { ok: false, error: 'Неизвестная награда', code: 'UNKNOWN_REWARD' };

  switch (rewardId) {
    case 'season_daily_login': {
      const today = new Date().toISOString().slice(0, 10);
      if (user.lastLoginDay !== today) {
        return { ok: false, error: 'Сначала зайдите в игру сегодня', code: 'DAILY_LOGIN_REQUIRED' };
      }
      return { ok: true, eventId: today, nextClaimAt: nextUtcDayAt() };
    }

    case 'pvp_win_bonus': {
      const { battleId } = context;
      const found = findUnusedTokenEvent(user, 'pvp_win', battleId || null);
      if (!found) {
        return { ok: false, error: 'Сначала одержите новую победу в PvP', code: 'PVP_WIN_REQUIRED' };
      }
      return { ok: true, eventId: found.event.eventId, eventKey: found.eventKey };
    }

    case 'tower_floor_milestone': {
      const milestones = user.solana?.claimedTowerMilestones || {};
      const requestedFloor = Number(context.floor) || null;
      const predicate = (event) => event.floor >= 10 && event.floor % 10 === 0 && !milestones[event.floor];
      const found = requestedFloor
        ? findUnusedTokenEvent(user, 'tower_milestone', `tower_${requestedFloor}`, predicate)
        : Object.entries(user.solana?.tokenEvents || {})
          .filter(([key, event]) => key.startsWith('tower_milestone:') && !event.used && predicate(event))
          .sort((a, b) => (b[1].floor || 0) - (a[1].floor || 0))
          .map(([eventKey, event]) => ({ eventKey, event }))[0] || null;
      if (found) {
        return {
          ok: true,
          eventId: found.event.eventId,
          eventKey: found.eventKey,
          floor: found.event.floor,
        };
      }

      const maxFloor = requestedFloor || Math.floor((user.towerFloor || 0) / 10) * 10;
      for (let floor = maxFloor; floor >= 10; floor -= 10) {
        if (!milestones[floor]) return { ok: true, eventId: `tower_${floor}`, floor };
      }
      return { ok: false, error: 'Пройдите новый 10-й этаж башни', code: 'TOWER_MILESTONE_REQUIRED' };
    }

    case 'guild_boss_contribution': {
      const { bossAttackId } = context;
      const found = findUnusedTokenEvent(user, 'guild_boss', bossAttackId || null);
      if (!found) {
        return { ok: false, error: 'Сначала нанесите урон боссу гильдии', code: 'GUILD_BOSS_ATTACK_REQUIRED' };
      }
      return { ok: true, eventId: found.event.eventId, eventKey: found.eventKey };
    }

    case 'rare_achievement_first_boss': {
      const { battleId } = context;
      const found = findUnusedTokenEvent(
        user,
        'pve_boss_win',
        battleId || null,
        (event) => (event.floor || 0) >= 10,
      );
      if (!found) {
        return { ok: false, error: 'Сначала победите босса 10-го этажа', code: 'FIRST_BOSS_WIN_REQUIRED' };
      }
      return { ok: true, eventId: found.event.eventId, eventKey: found.eventKey };
    }

    default:
      if (def.manualReview) {
        return { ok: false, error: 'Эта награда выдаётся вручную администрацией сезона', code: 'MANUAL_REVIEW' };
      }
      return { ok: true, eventId: null };
  }
}

module.exports = {
  defaultMapProgress,
  ensureMapProgress,
  updateMapProgressOnWin,
  recordTokenEvent,
  findUnusedTokenEvent,
  consumeTokenEvent,
  commitRewardEvent,
  buildClaimIdempotencyKey,
  verifyRewardEvent,
  WORLD_IDS,
};
