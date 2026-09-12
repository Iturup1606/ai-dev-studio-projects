/** Wait for persistence before res.json and always run request finalizers. */
const { AsyncLocalStorage } = require('async_hooks');

const requestStore = new AsyncLocalStorage();

// Методы, для которых сохранение — побочный эффект, а не смысл запроса.
const READ_ONLY_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function persistMiddleware(req, res, next) {
  if (!req.path?.startsWith('/api/') && !req.url?.startsWith('/api/')) return next();

  req._saveQueue = [];
  req._saveFinalizers = [];
  req._saveFailureHandlers = [];
  requestStore.run({ req, userId: null }, () => {
    // Финализаторы (напр. снятие per-user блокировки) должны выполниться ровно
    // один раз — по пути res.json ИЛИ когда ответ завершился/оборвался, даже
    // если хендлер бросил исключение до res.json (иначе блокировка течёт до TTL).
    let finalizersRun = false;
    const runFinalizers = () => {
      if (finalizersRun) return Promise.resolve();
      finalizersRun = true;
      return Promise.allSettled(req._saveFinalizers.map((finalize) => finalize()));
    };
    if (typeof res.on === 'function') {
      res.on('finish', runFinalizers);
      res.on('close', runFinalizers);
    }

    const origJson = res.json.bind(res);
    res.json = function jsonWithPersist(body) {
      let responseBody = body;
      let responseStatus = null;

      Promise.all(req._saveQueue)
        .catch(async (error) => {
          // Откат побочных эффектов, которые живут ВНЕ сейва игрока (напр.
          // погашенная сессия боя в KV): сейв не лёг — пусть повтор запроса
          // сыграет то же самое. Выполняется до ответа и до снятия блокировки.
          if (!READ_ONLY_METHODS.has(req.method) && req._saveFailureHandlers.length) {
            await Promise.allSettled(req._saveFailureHandlers.map((fn) => fn(error)));
          }
          // GET/HEAD: игрок ничего не менял — он просто смотрит. Сохранение тут
          // побочное (ролловер сезона, кеш баланса, отметка «прочитано»), и его
          // конфликт CAS не повод выбрасывать уже посчитанные данные. Раньше
          // просмотр списка соперников на арене каждые 10–20 сек стабильно ловил
          // 503 «Не удалось сохранить прогресс» на чистом чтении.
          //
          // Прогресс при этом не теряется: ролловер сезона идемпотентен (гейт по
          // seasonId), применяется заново на следующем запросе и сохраняется на
          // ближайшей мутации; PvP-сессия превью живёт отдельным KV-ключом с TTL
          // и от профильного сейва не зависит.
          if (READ_ONLY_METHODS.has(req.method)) {
            const store = requestStore.getStore();
            console.warn('[persist][read-only-save-failed]', JSON.stringify({
              method: req.method,
              path: req.path || req.url || '',
              userId: store?.userId || null,
              code: error?.code || 'UNKNOWN',
              message: error?.message || String(error),
            }));
            return;
          }
          responseStatus = 503;
          if (error?.code === 'STORAGE_CONFLICT') {
            responseBody = { error: 'Save conflict. Please retry the action.', code: 'STORAGE_CONFLICT' };
            return;
          }
          console.error('Save failed before response:', error.message);
          responseBody = { error: 'Progress could not be saved. Please retry the action.', code: 'PERSISTENCE_FAILED' };
        })
        .then(() => runFinalizers())
        .then(() => {
          if (responseStatus && !res.headersSent) res.status(responseStatus);
          return origJson(responseBody);
        });
      return res;
    };
    next();
  });
}

function setRequestUserId(userId) {
  const store = requestStore.getStore();
  if (store) store.userId = userId ? String(userId) : null;
}

function getRequestUserId() {
  return requestStore.getStore()?.userId || null;
}

function enqueueSave(promise) {
  const store = requestStore.getStore();
  if (store?.req?._saveQueue && promise) store.req._saveQueue.push(promise);
}

function enqueueSaveFinalizer(finalize) {
  const store = requestStore.getStore();
  if (store?.req?._saveFinalizers && typeof finalize === 'function') store.req._saveFinalizers.push(finalize);
}

/**
 * Колбэк на случай, если сейв этого запроса не удался (вызывается с ошибкой
 * сейва до ответа). Для отката того, что уже записано мимо сейва игрока.
 */
function enqueueSaveFailureHandler(fn) {
  const store = requestStore.getStore();
  if (store?.req?._saveFailureHandlers && typeof fn === 'function') store.req._saveFailureHandlers.push(fn);
}

module.exports = { persistMiddleware, enqueueSave, enqueueSaveFinalizer, enqueueSaveFailureHandler, setRequestUserId, getRequestUserId };
