/**
 * Auth middleware — Telegram initData on /api/init, session tokens elsewhere.
 */
const { validateTelegramInitData } = require('./telegram');
const { signSession, verifySession } = require('./session');

// Preview-окружение обслуживает два бота (боевой и dev): initData подписывается
// токеном того бота, через которого открыли WebApp. Пробуем оба, первым — боевой.
// На проде TELEGRAM_BOT_TOKEN_DEV не задан → список из одного токена, поведение прежнее.
const BOT_TOKENS = [process.env.TELEGRAM_BOT_TOKEN, process.env.TELEGRAM_BOT_TOKEN_DEV]
  .filter(Boolean);
const BOT_TOKEN = BOT_TOKENS[0] || '';
const IS_PROD = process.env.NODE_ENV === 'production';
/** In production guest login must be explicit (AUTH_ALLOW_GUEST=1). Locally allow guests without bot token. */
const ALLOW_GUEST = process.env.AUTH_ALLOW_GUEST === '1'
  || (!IS_PROD && !BOT_TOKEN);

const PUBLIC_API_PATHS = new Set([
  '/api/health',
  '/health',
  '/api/init',
  '/api/auth/register',
  '/api/auth/login',
  '/api/auth/verify',
  '/api/auth/resend-code',
  '/api/auth/request-reset',
  '/api/auth/reset-password',
  '/api/game-config',
  '/api/solana/config',
  '/api/solana/health',
  '/api/mainnet/readiness',
  '/api/equipment/catalog',
  '/api/real-shop/catalog',
  '/api/real-shop/rpc',
  '/api/limited-offer',
  '/api/leaderboard',
  '/api/leaderboard/floors',
  '/api/leaderboard/guilds',
  '/api/leaderboard/wins',
  '/api/leaderboard/aphrodites',
  '/api/pvp/leaderboard',
  '/api/rewards/beta',
  '/api/preregister',
  // Telegram Bot API webhook — no player session; verified by the
  // X-Telegram-Bot-Api-Secret-Token header instead (see telegram-webhook.js).
  '/api/telegram/webhook',
  // Смена суток мирового босса по расписанию (Vercel Cron). Игровой сессии у
  // планировщика нет и быть не может; вместо неё — секрет в заголовке
  // Authorization, и без переменной CRON_SECRET роут закрыт (см.
  // routes/world-boss.js).
  '/api/cron/world-boss-day',
]);

function isGuestUserId(userId) {
  return String(userId || '').startsWith('guest_');
}

/** guest_* из path — глобальный middleware выполняется до req.params. */
function extractGuestIdFromPath(path) {
  const m = String(path || '').match(/\/(guest_[^/?]+)/);
  return m ? m[1] : null;
}

function guestIdFromRequest(req) {
  if (!ALLOW_GUEST) return null;
  for (const c of [req.params?.userId, req.query?.userId]) {
    const id = String(c || '');
    if (isGuestUserId(id)) return id;
  }
  const path = req.path || req.url?.split('?')[0] || '';
  return extractGuestIdFromPath(path);
}

function resolveAuthUserId(req) {
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  // Токен принимаем только из заголовка Authorization или тела POST — НЕ из query-строки
  // (токены в URL утекают в логи доступа, Referer и историю браузера).
  const token = bearer || req.body?.sessionToken;

  if (token) {
    const res = verifySession(token);
    if (res) return { userId: res.userId, ver: res.ver, source: 'session' };
    // Токен передан, но невалиден / истёк — не доверяем userId из body
    return null;
  }

  // Без сессии доступ только к PUBLIC_API_PATHS (см. authMiddleware).
  // /api/init выдаёт sessionToken; подмена userId без токена запрещена.
  return null;
}

function createAuthFromInit(initData) {
  if (BOT_TOKENS.length === 0) {
    return { ok: false, error: 'TELEGRAM_BOT_TOKEN not configured' };
  }
  // Несовпадение подписи — пробуем следующий токен (другой бот). Остальные
  // ошибки от токена не зависят (нет hash/auth_date, initData expired) —
  // отдаём сразу, перебирать токены бессмысленно.
  let result = null;
  for (const token of BOT_TOKENS) {
    result = validateTelegramInitData(initData, token);
    if (result.ok || result.error !== 'invalid initData signature') break;
  }
  if (!result.ok) return result;
  if (!result.user?.id) return { ok: false, error: 'no telegram user in initData' };

  const userId = String(result.user.id);
  return {
    ok: true,
    userId,
    profile: {
      id: result.user.id,
      first_name: result.user.first_name,
      last_name: result.user.last_name,
      username: result.user.username,
      language_code: result.user.language_code,
      photo_url: result.user.photo_url,
    },
    startParam: result.startParam,
    sessionToken: signSession(userId),
  };
}

function bindAuthenticatedUserId(req, userId) {
  req.authenticatedUserId = userId;
  if (req.body && typeof req.body === 'object' && 'userId' in req.body) {
    req.body.userId = userId;
  }
  if (req.query && 'userId' in req.query) {
    req.query.userId = userId;
  }
  if (req.params && 'userId' in req.params) {
    req.params.userId = userId;
  }
}

function authMiddleware(req, res, next) {
  const path = req.path || req.url?.split('?')[0] || '';
  if (!path.startsWith('/api/')) return next();
  if (PUBLIC_API_PATHS.has(path)) return next();
  if (path.startsWith('/api/admin/')) return next();
  // Debug/dev faucets are gated by adminAuth (admin key), not a user session.
  if (path.startsWith('/api/debug/') || path.startsWith('/api/dev/')) return next();

  const auth = resolveAuthUserId(req);
  if (!auth) {
    return res.status(401).json({
      error: 'Требуется авторизация — обновите страницу',
      code: 'AUTH_REQUIRED',
    });
  }

  bindAuthenticatedUserId(req, auth.userId);
  req.authSource = auth.source;
  req.sessionVer = auth.ver; // for revocation check once the user is loaded
  return next();
}

module.exports = {
  authMiddleware,
  resolveAuthUserId,
  createAuthFromInit,
  bindAuthenticatedUserId,
  signSession,
  ALLOW_GUEST,
  BOT_TOKEN,
  BOT_TOKENS,
  PUBLIC_API_PATHS,
  isGuestUserId,
  extractGuestIdFromPath,
};
