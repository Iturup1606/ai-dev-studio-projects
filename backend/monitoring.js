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

const analyticsBuffer = [];
const ANALYTICS_MAX = 5000;

function recordGameEvent(userId, event, meta = {}) {
  analyticsBuffer.push({
    userId: userId || null,
    event: String(event || '').slice(0, 64),
    meta: meta && typeof meta === 'object' ? meta : {},
    at: Date.now(),
  });
  if (analyticsBuffer.length > ANALYTICS_MAX) analyticsBuffer.splice(0, analyticsBuffer.length - ANALYTICS_MAX);
}

function registerAnalyticsRoutes(app, deps = {}) {
  const { adminAuth } = deps;
  app.post('/api/analytics/event', (req, res) => {
    const { userId, event, meta } = req.body || {};
    if (!event) return res.status(400).json({ error: 'event required' });
    recordGameEvent(userId || req.authenticatedUserId, event, meta);
    res.json({ ok: true });
  });
  if (adminAuth) {
    app.get('/api/admin/analytics/recent', adminAuth, (req, res) => {
      const limit = Math.min(200, parseInt(req.query.limit || '50', 10));
      res.json({ events: analyticsBuffer.slice(-limit).reverse() });
    });
  }
}

module.exports = {
  initMonitoring,
  captureError,
  monitoringMiddleware,
  recordGameEvent,
  registerAnalyticsRoutes,
};
