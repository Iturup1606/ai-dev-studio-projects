/**
 * Error monitoring hook — Sentry-compatible stub.
 * Set SENTRY_DSN to enable real reporting (optional @sentry/node install).
 */
const SENTRY_DSN = process.env.SENTRY_DSN || '';

let sentryReady = false;

function initMonitoring() {
  if (!SENTRY_DSN) return;
  try {
    // Optional: npm install @sentry/node when deploying
    const Sentry = require('@sentry/node');
    Sentry.init({ dsn: SENTRY_DSN, tracesSampleRate: 0.1 });
    sentryReady = true;
    console.log('📡 Sentry monitoring enabled');
  } catch {
    console.warn('⚠️  SENTRY_DSN set but @sentry/node not installed — skipping');
  }
}

function captureError(err, context = {}) {
  console.error('[monitor]', err?.message || err, context);
  if (!sentryReady) return;
  try {
    const Sentry = require('@sentry/node');
    Sentry.captureException(err, { extra: context });
  } catch { /* ignore */ }
}

function monitoringMiddleware() {
  return (err, req, res, next) => {
    if (err) {
      captureError(err, {
        path: req.path,
        userId: req.authenticatedUserId || req.body?.userId,
        method: req.method,
      });
    }
    next(err);
  };
}

module.exports = { initMonitoring, captureError, monitoringMiddleware };
