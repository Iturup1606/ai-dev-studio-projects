/** Wait for persistence before res.json and always run request finalizers. */
const { AsyncLocalStorage } = require('async_hooks');

const requestStore = new AsyncLocalStorage();

function persistMiddleware(req, res, next) {
  if (!req.path?.startsWith('/api/') && !req.url?.startsWith('/api/')) return next();

  req._saveQueue = [];
  req._saveFinalizers = [];
  requestStore.run({ req, userId: null }, () => {
    const origJson = res.json.bind(res);
    res.json = function jsonWithPersist(body) {
      let responseBody = body;
      let responseStatus = null;

      Promise.all(req._saveQueue)
        .catch((error) => {
          responseStatus = 503;
          if (error?.code === 'STORAGE_CONFLICT') {
            responseBody = { error: 'Save conflict. Please retry the action.', code: 'STORAGE_CONFLICT' };
            return;
          }
          console.error('Save failed before response:', error.message);
          responseBody = { error: 'Progress could not be saved. Please retry the action.', code: 'PERSISTENCE_FAILED' };
        })
        .then(() => Promise.allSettled(req._saveFinalizers.map((finalize) => finalize())))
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

module.exports = { persistMiddleware, enqueueSave, enqueueSaveFinalizer, setRequestUserId, getRequestUserId };
