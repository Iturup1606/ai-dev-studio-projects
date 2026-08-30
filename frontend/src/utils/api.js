// ============================================================
//  Единый клиент API для Age of Blood
// ============================================================

export const API_URL = import.meta.env.PROD
  ? ''
  : (import.meta.env.VITE_API_URL || '');

const SESSION_KEY = 'aob_session';

let initHandler = null;
let authFailHandler = null;
let maintenanceHandler = null;

/**
 * РЕЖИМ ПРОСМОТРА (админ смотрит чужой аккаунт).
 *
 * Снимок состояния приходит один раз с админского роута; игра рисует его как
 * обычный профиль. Любой мутирующий запрос отсюда обязан умереть НА КЛИЕНТЕ:
 * сессии игрока у админа нет, и запрос всё равно не прошёл бы — но упасть он
 * должен понятной надписью, а не «требуется авторизация». Полный вход в
 * аккаунт сознательно не делаем: там любое действие уходило бы в чужой профиль
 * и выглядело в аудите как действие самого игрока.
 */
let viewerSnapshot = null;
let viewerMail = null;

export function setViewerSnapshot(snapshot, mail = null) {
  viewerSnapshot = snapshot || null;
  viewerMail = snapshot ? (mail || null) : null;
}

export function isViewerMode() {
  return !!viewerSnapshot;
}

// Справочники без привязки к игроку — их можно читать и в режиме просмотра.
const VIEWER_SHARED_GETS = ['/api/game-config', '/api/config', '/api/catalog', '/api/craft-config'];

class ViewerModeError extends Error {
  constructor() {
    super('Режим просмотра: действия отключены');
    this.code = 'VIEW_ONLY';
  }
}

/** Регистрирует колбэк для повторной инициализации при USER_NOT_INITIALIZED. */
export function setApiInitHandler(fn) {
  initHandler = typeof fn === 'function' ? fn : null;
}

/** Called when the session is definitively invalid — the app must show the login gate. */
export function setApiAuthFailHandler(fn) {
  authFailHandler = typeof fn === 'function' ? fn : null;
}

/** Called when the server reports maintenance — the app must show the update screen. */
export function setApiMaintenanceHandler(fn) {
  maintenanceHandler = typeof fn === 'function' ? fn : null;
}

export function getSessionToken() {
  // "Remember me" off → token lives in sessionStorage (gone when the tab/app closes).
  try {
    return sessionStorage.getItem(SESSION_KEY) || localStorage.getItem(SESSION_KEY) || null;
  } catch { return null; }
}

/** @param {string|null} token @param {boolean} [remember=true] persist across restarts. */
export function setSessionToken(token, remember = true) {
  try {
    if (!token) {
      localStorage.removeItem(SESSION_KEY);
      sessionStorage.removeItem(SESSION_KEY);
      return;
    }
    if (remember) {
      localStorage.setItem(SESSION_KEY, token);
      sessionStorage.removeItem(SESSION_KEY);
    } else {
      sessionStorage.setItem(SESSION_KEY, token);
      localStorage.removeItem(SESSION_KEY);
    }
  } catch { /* ignore */ }
}

/**
 * @param {string} path — путь с префиксом /api/...
 * @param {object} [body] — если передан, отправляется POST с JSON-телом
 * @param {{ _initRetried?: boolean, _authRetried?: boolean, _storageRetried?: boolean }} [opts]
 */
function makeRequestId() {
  return `req_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export { makeRequestId };

export async function api(path, body, opts = {}) {
  const endpoint = path.startsWith('/') ? path : `/${path}`;
  if (viewerSnapshot) {
    /**
     * Загрузка игры начинается с POST /api/init — он «мутирующий» по форме, но
     * по смыслу это «дай мне профиль». Не подменив его снимком, просмотр падал
     * на «Не удалось подключиться к игровому серверу»: запрос обрывался, а
     * загрузчик читал это как обрыв связи.
     *
     * Сессию и гостевой секрет НЕ отдаём: админ смотрит чужой аккаунт, и
     * записать в localStorage чужие ключи — это уже вход под игроком.
     */
    // Форма ответа у двух ручек разная: /api/init отдаёт профиль в поле user,
    // /api/user/<id> — сам профиль. Путаница здесь = пустой экран загрузки.
    if (endpoint === '/api/init') return { user: viewerSnapshot };
    if (/^\/api\/user\//.test(endpoint)) return viewerSnapshot;
    // Почта приходит своей ручкой и лежит в снимке отдельным полем.
    if (/^\/api\/mail\//.test(endpoint) && viewerMail) return viewerMail;
    // Всё остальное с телом — действие. Никуда не уходит.
    if (body) throw new ViewerModeError();
    /**
     * Чтение тоже не пускаем в сеть, кроме общих справочников: игровой сессии у
     * админа нет, любой личный GET вернул бы 401 и выбросил его из просмотра
     * (а при включённом обслуживании — 503 и экран «идёт обновление»).
     * Вкладки, которым нужны свои данные, покажут пустоту — это честнее, чем
     * выкидывать из просмотра целиком.
     */
    if (!VIEWER_SHARED_GETS.some((p) => endpoint === p || endpoint.startsWith(`${p}/`))) {
      return {};
    }
  }
  const headers = { 'Content-Type': 'application/json' };
  const session = getSessionToken();
  if (session) headers.Authorization = `Bearer ${session}`;
  // Idempotency: mutating requests carry a request id so the backend can safely
  // dedupe retries / double clicks without charging the player twice. Keep the
  // same id across api()-level retries (storage conflict, cold-start re-init).
  if (body) {
    if (!opts.requestId) opts.requestId = makeRequestId();
    headers['x-request-id'] = opts.requestId;
  }

  let res;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), 15000) : null;
  try {
    res = await fetch(`${API_URL}${endpoint}`, {
      method: body ? 'POST' : 'GET',
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller?.signal,
    });
  } catch (e) {
    if (e?.name === 'AbortError') {
      throw new Error('Сервер слишком долго отвечает. Попробуйте ещё раз.');
    }
    throw new Error(import.meta.env.PROD
      ? 'Нет соединения с сервером — проверьте интернет и попробуйте ещё раз'
      : 'Backend недоступен — запустите его: cd backend && node server.js');
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  const raw = await res.text();
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    if (res.status === 404) {
      throw new Error(`API 404: ${endpoint} — маршрут не найден (ответ не JSON)`);
    }
    throw new Error(import.meta.env.PROD
      ? `Сервер временно недоступен (${res.status}) — ${endpoint}`
      : `Сервер не отвечает JSON — перезапусти backend (${endpoint})`);
  }

  if (!res.ok) {
    // Идёт обновление игры — показываем экран ожидания вместо ошибки запроса.
    if (data?.code === 'MAINTENANCE') {
      if (maintenanceHandler) maintenanceHandler(data.maintenance || { active: true, message: data.error });
      const err = new Error(data?.error || 'Идёт обновление игры');
      err.code = 'MAINTENANCE'; err.status = res.status; err.endpoint = endpoint;
      throw err;
    }

    const needsInit =
      data?.code === 'USER_NOT_INITIALIZED' &&
      initHandler &&
      !opts._initRetried &&
      endpoint !== '/api/init';

    if (needsInit) {
      await initHandler();
      return api(path, body, { ...opts, _initRetried: true });
    }

    // A definitively invalid session — deleted account or a revoked/expired token,
    // or /api/init itself refusing to authenticate. NEVER silently fall back to a
    // guest: clear the token and send the player to the login screen.
    const authFatal =
      data?.code === 'SESSION_REVOKED' ||
      data?.code === 'ACCOUNT_NOT_FOUND' ||
      ((data?.code === 'AUTH_REQUIRED' || res.status === 401) && endpoint === '/api/init');

    if (authFatal) {
      setSessionToken(null);
      if (authFailHandler) authFailHandler(data?.code || 'AUTH_REQUIRED');
      const err = new Error(data?.error || 'Сессия истекла. Войдите снова.');
      err.meta = data; err.status = res.status; err.code = data?.code; err.endpoint = endpoint;
      throw err;
    }

    // Non-init 401 / AUTH_REQUIRED: could be a cold-start race — re-init ONCE. If the
    // re-init's /api/init also fails to authenticate, the branch above handles it.
    const needsAuth =
      (res.status === 401 || data?.code === 'AUTH_REQUIRED') &&
      initHandler &&
      !opts._authRetried &&
      endpoint !== '/api/init';

    if (needsAuth) {
      await initHandler();
      return api(path, body, { ...opts, _authRetried: true });
    }

    const needsGuestSecret =
      (data?.code === 'GUEST_SECRET_REQUIRED' || data?.code === 'GUEST_DEVICE_REQUIRED') &&
      initHandler &&
      !opts._guestRetried &&
      endpoint !== '/api/init';

    if (needsGuestSecret) {
      await initHandler();
      return api(path, body, { ...opts, _guestRetried: true });
    }

    // noStorageRetry: для НЕидемпотентных боёв (PvP consume сессии). Автоповтор
    // после того, как сессия уже поглощена на сервере, давал «этот бой уже
    // завершён». Такие вызовы не ретраим — игрок просто жмёт «атаковать» заново.
    const needsStorageRetry =
      ((res.status === 503 && data?.code === 'STORAGE_CONFLICT') ||
       (res.status === 503 && data?.code === 'PERSISTENCE_FAILED') ||
       (res.status === 409 && data?.code === 'USER_BUSY')) &&
      !opts._storageRetried && !opts.noStorageRetry;

    if (needsStorageRetry) {
      await new Promise((r) => setTimeout(r, 350));
      return api(path, body, { ...opts, _storageRetried: true });
    }

    const msg =
      res.status === 404 && data?.error === 'API route not found'
        ? `API 404: ${data.path || endpoint}`
        : res.status === 404 && data?.code === 'USER_NOT_INITIALIZED'
        ? `Профиль не загружен — подождите инициализацию (${endpoint})`
        : res.status === 404 && data?.error === 'not found'
        ? `Игрок не найден — обновите страницу (${endpoint})`
        : (data.error || `Ошибка запроса (${res.status}) — ${endpoint}`);
    const err = new Error(msg);
    err.meta = data;
    err.status = res.status;
    err.endpoint = endpoint;
    err.code = data?.code;
    throw err;
  }

  return data;
}
