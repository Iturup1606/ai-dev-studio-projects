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

module.exports = function createBridge(defaultPath) {
  return function vercelBridge(req, res) {
    req.url = normalizeRequestUrl(req, defaultPath);
    return app(req, res);
  };
};

module.exports.normalizeRequestUrl = normalizeRequestUrl;
