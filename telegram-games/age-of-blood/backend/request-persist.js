/**
 * Ожидание сохранения перед res.json + проброс STORAGE_CONFLICT клиенту.
 */
const { AsyncLocalStorage } = require('async_hooks');

const requestStore = new AsyncLocalStorage();

function persistMiddleware(req, res, next) {
  if (!req.path?.startsWith('/api/') && !req.url?.startsWith('/api/')) {
    return next();
  }

  req._saveQueue = [];
  requestStore.run({ req }, () => {
    const origJson = res.json.bind(res);
    res.json = function jsonWithPersist(body) {
      Promise.all(req._saveQueue)
        .then(() => origJson(body))
        .catch((e) => {
          if (e?.code === 'STORAGE_CONFLICT') {
            if (!res.headersSent) res.status(503);
            return origJson({
              error: 'Конфликт сохранения — повторите действие',
              code: 'STORAGE_CONFLICT',
            });
          }
          console.error('⚠️  Ошибка сохранения перед ответом:', e.message);
          if (!res.headersSent) res.status(503);
          return origJson({
            error: 'Не удалось сохранить прогресс — повторите действие',
            code: 'PERSISTENCE_FAILED',
          });
        });
    };
    next();
  });
}

function enqueueSave(promise) {
  const store = requestStore.getStore();
  if (store?.req?._saveQueue && promise) {
    store.req._saveQueue.push(promise);
  }
}

module.exports = { persistMiddleware, enqueueSave };
