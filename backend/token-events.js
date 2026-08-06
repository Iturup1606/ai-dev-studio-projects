/**
 * SPL token rewards must be tied to verified server events.
 */
const { getRewardDef } = require('./token-economy');

const WORLD_IDS = ['forest', 'desert', 'winter'];

/**
 * 1.9.38 (решение владельца): три карты — ТРИ ОТДЕЛЬНЫХ маршрута по 10 этажей,
 * а не одна цепочка. Открываются УРОВНЕМ ГЕРОЯ, а не прохождением предыдущей:
 * игрок сам решает, куда идти, и не упирается в стену на десятом этаже леса.
 *
 * Уровни подобраны по сезонной кривой: лес доступен сразу, пустыня примерно к
 * концу первой недели активной игры, зима — к середине сезона.
 */
const MAP_WORLD_UNLOCK_HERO_LEVEL = { forest: 1, desert: 15, winter: 30 };

/**
 * 1.9.71 (решение владельца): третья карта закрыта до отдельного решения.
 * Причина — ей нечего давать: руны перековки закреплены за второй картой, а
 * содержимого сверх неё у зимы нет. Прогресс игроков не стирается, вход просто
 * не пускает; снять — убрать карту отсюда, ничего больше править не нужно.
 */
const MAP_WORLD_CLOSED = new Set(['winter']);

function isWorldClosed(worldIdx) {
  return MAP_WORLD_CLOSED.has(WORLD_IDS[worldIdx]);
}

/** Лучший уровень героя в отряде — по нему и открываются карты. */
function bestHeroLevel(user) {
  return (user?.heroes || []).reduce((max, h) => Math.max(max, Number(h?.level) || 1), 1);
}

/** Открыта ли карта по уровню героя (закрытая не открыта никогда). */
function isWorldUnlocked(user, worldIdx) {
  const worldId = WORLD_IDS[worldIdx];
  if (!worldId || MAP_WORLD_CLOSED.has(worldId)) return false;
  return bestHeroLevel(user) >= (MAP_WORLD_UNLOCK_HERO_LEVEL[worldId] || 1);
}

function defaultMapProgress() {
  // Все три карты начинаются с нулевого этажа: доступ решает уровень героя.
  return { forest: 0, desert: 0, winter: 0 };
}

/**
 * Прогресс карт с миграцией старых профилей (1.9.39).
 *
 * До 1.9.38 карты были цепочкой, и вторая с третьей лежали в снапшоте как -1
 * («мир ещё не открыт»). Карты стали независимыми и открываются уровнем героя,
 * но само значение -1 у существующих игроков осталось — а validateMapSelection
 * сравнивает stageIdx с ним, и даже первый этап оказывался заперт. Игрок видел
 * открытую карту и не мог зайти ни на один этап.
 *
 * Поэтому отрицательные значения приводим к 0: доступ решает isWorldUnlocked.
 */
/**
 * Одноразовый сброс прогресса второй и третьей карт (1.9.71).
 *
 * Жалоба владельца на аккаунт #10000172: игрок зашёл на «Пепелище», замков на
 * этапах не было, и он сразу дрался с десятым, минуя девять предыдущих.
 * Ворота целы — сервер пускает строго по mapProgress; значит, в профиле уже
 * стояло «карта пройдена».
 *
 * Откуда: до 1.9.38 карты были ОДНОЙ ЦЕПОЧКОЙ, а ключи mapProgress остались
 * прежними. Аккаунт, прошедший цепочку тогда, сегодня читается как «вторая
 * карта пройдена», хотя новых её этапов игрок не видел.
 *
 * Решение владельца — обнулить вторую и третью карты ВСЕМ и пройти маршруты
 * заново. Первая карта не трогается: её нумерация не менялась. Флаг ставится
 * один раз, повторные загрузки профиля прогресс уже не сбрасывают — иначе
 * игрок не смог бы продвинуться дальше первого этапа.
 */
const MAP_PROGRESS_RESET_FLAG = 'mapChainProgressResetV1';
const MAP_PROGRESS_RESET_WORLDS = ['desert', 'winter'];

function resetChainEraMapProgress(user) {
  if (!user || user[MAP_PROGRESS_RESET_FLAG]) return false;
  user[MAP_PROGRESS_RESET_FLAG] = true;
  let changed = false;
  for (const worldId of MAP_PROGRESS_RESET_WORLDS) {
    if (Number(user.mapProgress?.[worldId]) > 0) {
      user.mapProgress[worldId] = 0;
      changed = true;
    }
  }
  return changed;
}

function ensureMapProgress(user) {
  if (!user.mapProgress) {
    user.mapProgress = defaultMapProgress();
    user[MAP_PROGRESS_RESET_FLAG] = true; // новому профилю сбрасывать нечего
    return user.mapProgress;
  }
  for (const worldId of WORLD_IDS) {
    const cur = Number(user.mapProgress[worldId]);
    if (!Number.isFinite(cur) || cur < 0) user.mapProgress[worldId] = 0;
  }
  resetChainEraMapProgress(user);
  return user.mapProgress;
}

function updateMapProgressOnWin(user, worldIdx, stageIdx) {
  const mp = ensureMapProgress(user);
  const worldId = WORLD_IDS[worldIdx];
  if (!worldId) return mp;

  // Карты независимы: прогресс одной больше не открывает следующую — это
  // делает уровень героя (isWorldUnlocked).
  const cur = Math.max(0, mp[worldId] ?? 0);
  mp[worldId] = Math.max(cur, stageIdx + 1);
  return mp;
}

function recordTokenEvent(user, eventType, eventId, meta = {}) {
  const sol = user.solana || (user.solana = {});
  if (!sol.tokenEvents) sol.tokenEvents = {};
  const key = `${eventType}:${eventId}`;
  sol.tokenEvents[key] = { eventType, eventId, at: Date.now(), ...meta };
  if (Object.keys(sol.tokenEvents).length > 200) {
    // Прунинг: сначала выкидываем потреблённые (used) — непотреблённые
    // события это ещё не забранные награды, терять их нельзя.
    const entries = Object.entries(sol.tokenEvents);
    const unused = entries.filter(([, ev]) => !ev.used).sort((a, b) => b[1].at - a[1].at);
    const used = entries.filter(([, ev]) => ev.used).sort((a, b) => b[1].at - a[1].at);
    sol.tokenEvents = Object.fromEntries([...unused, ...used].slice(0, 150));
  }
}

function consumeTokenEvent(user, eventType, eventId) {
  const found = getTokenEvent(user, eventType, eventId);
  if (!found.ok) return found;
  found.event.used = true;
  found.event.usedAt = Date.now();
  return found;
}

function getTokenEvent(user, eventType, eventId) {
  const sol = user.solana;
  if (!sol?.tokenEvents) return { ok: false, error: 'Событие не найдено — выполните действие в игре' };
  const key = `${eventType}:${eventId}`;
  const ev = sol.tokenEvents[key];
  if (!ev) return { ok: false, error: 'Событие не найдено или уже использовано' };
  if (ev.used) return { ok: false, error: 'Награда за это событие уже получена' };
  return { ok: true, event: ev };
}

function buildClaimIdempotencyKey(rewardId, user, context = {}) {
  const def = getRewardDef(rewardId);
  const day = new Date().toISOString().slice(0, 10);

  if (def?.once) return `token_once_${rewardId}_${user.id}`;
  if (def?.perSeason) return `token_season_${rewardId}_${user.seasonId || 'none'}_${user.id}`;

  if (rewardId === 'pvp_win_bonus' && context.battleId) {
    return `token_pvp_${context.battleId}`;
  }
  if (rewardId === 'season_daily_login') {
    return `token_daily_login_${day}_${user.id}`;
  }
  if (rewardId === 'tower_floor_milestone' && context.floor != null) {
    return `token_tower_floor_${context.floor}_${user.id}`;
  }
  if (rewardId === 'guild_boss_contribution' && context.bossAttackId) {
    return `token_guild_boss_${context.bossAttackId}`;
  }
  if (rewardId === 'rare_achievement_first_boss' && context.battleId) {
    return `token_first_boss_${context.battleId}`;
  }

  return `token_${rewardId}_${day}_${user.id}_${context.eventId || 'generic'}`;
}

/**
 * Verify reward claim has valid server-side proof.
 * @param {object} context — { battleId, floor, bossAttackId, dailyLogin }
 */
function verifyRewardEvent(user, rewardId, context = {}) {
  const def = getRewardDef(rewardId);
  if (!def) return { ok: false, error: 'Unknown reward' };

  switch (rewardId) {
    case 'season_daily_login': {
      const today = new Date().toISOString().slice(0, 10);
      if (user.lastLoginDay !== today) {
        return { ok: false, error: 'Сначала зайдите в игру сегодня' };
      }
      return { ok: true, eventId: today };
    }

    case 'pvp_win_bonus': {
      const { battleId } = context;
      if (!battleId) return { ok: false, error: 'Укажите battleId победного PvP-боя' };
      const found = getTokenEvent(user, 'pvp_win', battleId);
      if (!found.ok) return found;
      return { ok: true, eventId: battleId };
    }

    case 'tower_floor_milestone': {
      const floor = context.floor ?? user.towerFloor;
      if (!floor || floor < 10 || floor % 10 !== 0) {
        return { ok: false, error: 'Нет подходящего этажа башни для награды' };
      }
      // Клиентский floor из body не может превышать реально пройденный этаж —
      // иначе клейм наград за непройденные этажи.
      if (floor > (user.towerFloor || 0)) {
        return { ok: false, error: 'Этот этаж башни ещё не пройден' };
      }
      const milestones = user.solana?.claimedTowerMilestones || {};
      if (milestones[floor]) return { ok: false, error: `Награда за этаж ${floor} уже получена` };
      return { ok: true, eventId: String(floor), floor };
    }

    case 'guild_boss_contribution': {
      const { bossAttackId } = context;
      if (!bossAttackId) return { ok: false, error: 'Нет ID атаки на босса' };
      const found = getTokenEvent(user, 'guild_boss', bossAttackId);
      if (!found.ok) return found;
      return { ok: true, eventId: bossAttackId };
    }

    case 'rare_achievement_first_boss': {
      const { battleId } = context;
      if (!battleId) return { ok: false, error: 'Укажите battleId победы над боссом' };
      const found = getTokenEvent(user, 'pve_boss_win', battleId);
      if (!found.ok) return found;
      return { ok: true, eventId: battleId };
    }

    default:
      if (def.manualReview) {
        return { ok: false, error: 'Эта награда выдаётся вручную администрацией сезона' };
      }
      return { ok: true, eventId: null };
  }
}

function commitRewardEvent(user, rewardId, context = {}) {
  if (rewardId === 'pvp_win_bonus') return consumeTokenEvent(user, 'pvp_win', context.battleId);
  if (rewardId === 'guild_boss_contribution') return consumeTokenEvent(user, 'guild_boss', context.bossAttackId);
  if (rewardId === 'rare_achievement_first_boss') return consumeTokenEvent(user, 'pve_boss_win', context.battleId);
  if (rewardId === 'tower_floor_milestone') {
    const floor = context.floor ?? user.towerFloor;
    if (!user.solana) user.solana = {};
    if (!user.solana.claimedTowerMilestones) user.solana.claimedTowerMilestones = {};
    user.solana.claimedTowerMilestones[floor] = Date.now();
  }
  return { ok: true };
}

module.exports = {
  MAP_WORLD_UNLOCK_HERO_LEVEL,
  MAP_WORLD_CLOSED,
  isWorldClosed,
  bestHeroLevel,
  isWorldUnlocked,
  defaultMapProgress,
  ensureMapProgress,
  resetChainEraMapProgress,
  MAP_PROGRESS_RESET_FLAG,
  updateMapProgressOnWin,
  recordTokenEvent,
  consumeTokenEvent,
  getTokenEvent,
  buildClaimIdempotencyKey,
  verifyRewardEvent,
  commitRewardEvent,
  WORLD_IDS,
};
