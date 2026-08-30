/**
 * Heuristic anti-abuse checks — flags suspicious progress and reward spam.
 */

const {
  ensureSecurityProfile,
  markSuspicious,
  bumpDailyCounter,
  getDailyCounter,
} = require('./security-profile');
const { logSuspiciousEvent, extractRequestMeta } = require('./suspicious-log');

// NB: battles/rewards/levelUps counters reset once per calendar DAY (dailyCounters),
// so these are effectively DAILY caps — set to bot-level, not per-minute. The old
// values (25/40/60) were far below what an active veteran does in a day (e.g. a
// floor-85 grinder), which falsely soft-locked whole accounts.
//
// Почасовых лимитов на РАЗМЕР прироста (maxGoldPerHour/maxCrystalsPerHour) здесь
// намеренно НЕТ (аудит 3-5): они годами висели мёртвым конфигом — ни один вызов
// runAntiAbuseChecks не передаёт суммы ресурсов, а в точке, где суммы известны
// (resource-ledger.applyResourceChange), такой проверки нет. Реализация потребовала
// бы правок леджера и всех роутов-вызывающих, а ценность сомнительна: легальная
// экономика разрешает крупные разовые поступления (рейтинг мирового босса — до
// 2M золота разом, Real Shop, казна гильдии), так что порог флагал бы ветеранов,
// а не читеров — ровно то, от чего отказались в проверке запаса ниже.
const LIMITS = {
  battlesPerMinute: 300, // check trips at ×3 → ~900 battles/day
  rewardsPer10Min: 400,  // reward/chest opens per day
  levelUpsPerHour: 400,  // hero stat level-ups per day
  walletChangesPerDay: 5,
};

function checkProgressVelocity(user, action, meta = {}) {
  const flags = [];
  const s = ensureSecurityProfile(user);

  if (action === 'battle') {
    bumpDailyCounter(user, 'battlesRecent');
    const recent = getDailyCounter(user, 'battlesRecent');
    if (recent > LIMITS.battlesPerMinute * 3) {
      flags.push({ reason: 'Слишком частые бои', severity: 'medium' });
    }
  }

  if (action === 'reward' || action === 'resource_grant') {
    bumpDailyCounter(user, 'rewardsRecent');
    if (getDailyCounter(user, 'rewardsRecent') > LIMITS.rewardsPer10Min) {
      flags.push({ reason: 'Слишком много наград за короткое время', severity: 'high' });
    }
  }

  if (action === 'levelup') {
    bumpDailyCounter(user, 'levelUpsRecent');
    if (getDailyCounter(user, 'levelUpsRecent') > LIMITS.levelUpsPerHour) {
      flags.push({ reason: 'Подозрительно быстрый рост уровня героев', severity: 'high' });
    }
  }

  if (action === 'wallet_change') {
    const now = Date.now();
    if (!s.walletChangeWindowStart || now - s.walletChangeWindowStart > 24 * 60 * 60 * 1000) {
      s.walletChangeWindowStart = now;
      s.walletChangeCount24h = 0;
    }
    s.walletChangeCount24h += 1;
    s.lastWalletChangeAt = now;
    if (s.walletChangeCount24h > LIMITS.walletChangesPerDay) {
      flags.push({ reason: 'Слишком частая смена кошелька', severity: 'high' });
    }
  }

  // NB: не флагаем по РАЗМЕРУ запаса — богатый ветеран (напр. этаж 85+) это не чит,
  // а статическая проверка копила подозрительность каждым действием и мягко
  // блокировала весь аккаунт. По размеру ПРИРОСТА тоже не флагаем — см.
  // комментарий у LIMITS.

  const avgHeroLevel = user.heroes?.length
    ? user.heroes.reduce((sum, h) => sum + (h.level || 1), 0) / user.heroes.length
    : 1;
  const accountCreatedAt = user.createdAt || user.firstLoginAt || user.lastUpdate || Date.now();
  const accountAgeHours = (Date.now() - accountCreatedAt) / (3600 * 1000);
  if (avgHeroLevel > 40 && (user.pveTier || 0) < 15 && accountAgeHours < 2) {
    flags.push({ reason: 'Прогресс быстрее ожидаемого для нового аккаунта', severity: 'high' });
  }

  return flags;
}

function runAntiAbuseChecks(deps, user, action, req, meta = {}) {
  const { gameSecurity } = deps;
  const flags = checkProgressVelocity(user, action, meta);

  for (const flag of flags) {
    markSuspicious(user, flag.severity === 'high' ? 2 : 1);
    const reqMeta = req ? extractRequestMeta(req) : {};
    logSuspiciousEvent(gameSecurity, {
      userId: user.id,
      wallet: user.solana?.walletAddress || null,
      action,
      reason: flag.reason,
      severity: flag.severity,
      ip: reqMeta.ip,
      userAgent: reqMeta.userAgent,
      meta,
    });
  }

  return flags;
}

// 1.5.8: дневной ЖЁСТКИЙ потолок боёв (анти-бот). Все режимы уже гейтятся
// (данж/башня — по глубине, волны 1/день, карта 1/этап/день, PvP 10/день), поэтому
// живой игрок физически не делает столько; порог с большим запасом ловит только
// автоматизацию. В отличие от velocity-флага (только лог) — это реальный блок на день.
const DAILY_BATTLE_HARD_CAP = 1200;
function assertActionAllowed(user, area) {
  const { isSoftLocked } = require('./security-profile');
  if (isSoftLocked(user, area)) {
    return {
      ok: false,
      error: 'Действие временно ограничено — обратитесь в поддержку',
      code: 'SOFT_LOCKED',
      area,
    };
  }
  if (area === 'battles' || area === 'pvp') {
    if (getDailyCounter(user, 'battlesRecent') >= DAILY_BATTLE_HARD_CAP) {
      return {
        ok: false,
        error: 'Дневной лимит боёв достигнут — возвращайтесь завтра',
        code: 'DAILY_BATTLE_CAP',
        area,
      };
    }
  }
  return { ok: true };
}

module.exports = {
  LIMITS,
  checkProgressVelocity,
  runAntiAbuseChecks,
  assertActionAllowed,
};
