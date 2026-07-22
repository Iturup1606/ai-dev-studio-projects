// ============================================================
//  Vercel → Express bridge (общий для api/*.js)
//  Нормализует req.url и прокидывает запрос в backend/server.js.
// ============================================================
process.env.VERCEL = process.env.VERCEL || '1';

const app = require('../backend/server.js');

/**
 * Vercel serverless передаёт req.url по-разному:
 * - rewrite /api/(.*) → /api/[...path] сохраняет полный путь /api/foo/bar;
 * - dedicated api/health.js / api/init.js иногда дают url «/» или «/health»;
 * - catch-all без rewrite — только один сегмент (/api/foo), вложенные пути 404.
 *
 * @param {string} [defaultPath] — для явных файлов (health.js, init.js)
 */
function normalizeRequestUrl(req, defaultPath) {
  let url = req.url || '/';
  const q = url.indexOf('?');
  const pathPart = q >= 0 ? url.slice(0, q) : url;
  const queryPart = q >= 0 ? url.slice(q) : '';

  if (pathPart.startsWith('/api/') || pathPart === '/api' || pathPart === '/health') {
    return url;
  }

  if (pathPart === '/' || pathPart === '') {
    const original =
      req.headers['x-vercel-original-path'] ||
      req.headers['x-invoke-path'] ||
      req.headers['x-forwarded-uri'];
    if (original) {
      const base = original.startsWith('/') ? original : `/${original}`;
      return base + queryPart;
    }
    if (defaultPath) {
      return defaultPath + queryPart;
    }
  }

  if (!pathPart.startsWith('/api')) {
    return `/api${pathPart.startsWith('/') ? pathPart : `/${pathPart}`}${queryPart}`;
  }

  return url;
}

/**
 * Pre-parse the query string with the WHATWG URL API and attach it as a plain
 * own property BEFORE Express runs. Express's built-in `query` middleware reads
 * `req.query`, and the Vercel serverless runtime defines `req.query` as a lazy
 * getter that internally calls the deprecated `url.parse()` (DEP0169). Setting a
 * real own value here means Express never triggers that getter — no deprecation
 * warning, identical behaviour for our handlers (they read `req.query.*`).
 */
function attachWhatwgQuery(req) {
  try {
    const url = req.url || '/';
    const qIdx = url.indexOf('?');
    const search = qIdx >= 0 ? url.slice(qIdx + 1) : '';
    const query = Object.create(null);
    for (const [k, v] of new URLSearchParams(search)) {
      if (query[k] === undefined) query[k] = v;
    }
    Object.defineProperty(req, 'query', {
      value: query,
      writable: true,
      enumerable: true,
      configurable: true,
    });
  } catch {
    /* leave req.query to Express if anything goes wrong */
  }
}

module.exports = function createBridge(defaultPath) {
  return function vercelBridge(req, res) {
    req.url = normalizeRequestUrl(req, defaultPath);
    attachWhatwgQuery(req);
    return app(req, res);
  };
};

module.exports.attachWhatwgQuery = attachWhatwgQuery;

module.exports.normalizeRequestUrl = normalizeRequestUrl;
