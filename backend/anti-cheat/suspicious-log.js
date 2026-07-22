/**
 * Global suspicious activity log for admin review.
 */

const MAX_EVENTS = 5000;

function ensureGameSecurity(gameSecurity) {
  if (!gameSecurity.suspiciousEvents) gameSecurity.suspiciousEvents = [];
  if (!gameSecurity.globalResourceLog) gameSecurity.globalResourceLog = [];
  return gameSecurity;
}

function logSuspiciousEvent(gameSecurity, event) {
  ensureGameSecurity(gameSecurity);
  const entry = {
    id: `sus_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    userId: event.userId || null,
    wallet: event.wallet || null,
    action: event.action || 'unknown',
    reason: event.reason || '',
    severity: event.severity || 'low',
    ip: event.ip || null,
    userAgent: event.userAgent || null,
    meta: event.meta || null,
    createdAt: Date.now(),
  };
  gameSecurity.suspiciousEvents.unshift(entry);
  if (gameSecurity.suspiciousEvents.length > MAX_EVENTS) {
    gameSecurity.suspiciousEvents.length = MAX_EVENTS;
  }
  return entry;
}

function logGlobalResource(gameSecurity, entry) {
  ensureGameSecurity(gameSecurity);
  gameSecurity.globalResourceLog.unshift(entry);
  if (gameSecurity.globalResourceLog.length > 10000) {
    gameSecurity.globalResourceLog.length = 10000;
  }
}

function extractRequestMeta(req) {
  return {
    ip: req.headers['x-forwarded-for']?.split(',')[0]?.trim()
      || req.headers['x-real-ip']
      || req.socket?.remoteAddress
      || null,
    userAgent: req.headers['user-agent'] || null,
  };
}

module.exports = {
  ensureGameSecurity,
  logSuspiciousEvent,
  logGlobalResource,
  extractRequestMeta,
  MAX_EVENTS,
};
