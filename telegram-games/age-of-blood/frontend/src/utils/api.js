// ============================================================
//  Единый клиент API для Age of Blood
//  Production (Vercel): относительный /api на том же домене.
//  Локальная разработка: VITE_API_URL или http://localhost:3001.
//  Всегда ожидает JSON; при 404 показывает путь эндпоинта.
// ============================================================

export const API_URL = import.meta.env.PROD
  ? ''
  : (import.meta.env.VITE_API_URL || 'http://localhost:3001');

/**
 * @param {string} path — путь с префиксом /api/...
 * @param {object} [body] — если передан, отправляется POST с JSON-телом
 */
export async function api(path, body) {
  const endpoint = path.startsWith('/') ? path : `/${path}`;

  let res;
  try {
    res = await fetch(`${API_URL}${endpoint}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error(import.meta.env.PROD
      ? 'Нет соединения с сервером — проверьте интернет и попробуйте ещё раз'
      : 'Backend недоступен — запустите его: cd backend && node server.js');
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
    const msg =
      res.status === 404 && data?.error === 'API route not found'
        ? `API 404: ${data.path || endpoint}`
        : res.status === 404 && data?.error === 'not found'
        ? `Игрок не найден — обновите страницу (${endpoint})`
        : (data.error || `Ошибка запроса (${res.status}) — ${endpoint}`);
    const err = new Error(msg);
    err.meta = data;
    err.status = res.status;
    err.endpoint = endpoint;
    throw err;
  }

  return data;
}
