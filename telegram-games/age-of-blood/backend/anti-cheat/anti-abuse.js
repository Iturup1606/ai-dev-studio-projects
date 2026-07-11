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
const { snapshotResources } = require('./resource-ledger');

const LIMITS = {
  battlesPerMinute: 25,
  rewardsPer10Min: 40,
  levelUpsPerHour: 60,
  walletChangesPerDay: 5,
  maxGoldPerHour: 500_000,
  maxCrystalsPerHour: 5_000,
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

  const snap = snapshotResources(user);
  if (snap.gold > 2_000_000) {
    flags.push({ reason: 'Аномально высокий запас золота', severity: 'medium' });
  }
  if (snap.crystals > 50_000) {
    flags.push({ reason: 'Аномально высокий запас кристаллов', severity: 'medium' });
  }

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
  return { ok: true };
}

module.exports = {
  LIMITS,
  checkProgressVelocity,
  runAntiAbuseChecks,
  assertActionAllowed,
};
