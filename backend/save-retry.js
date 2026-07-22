// ============================================================
//  Повтор операции при STORAGE_CONFLICT (optimistic concurrency).
//  Конфликт означает: наша запись в KV НЕ прошла (версия устарела),
//  поэтому безопасно перечитать игрока и повторить операцию заново —
//  двойного списания не будет, валидация выполнится на свежем состоянии.
// ============================================================

/**
 * @param {{ users: object, storage: object, migratePlayerProfile: Function }} deps
 * @returns {(userId: string, op: Function, opts?: { retries?: number }) => Promise<{status:number, body:object}>}
 *
 * op(user) — async-замыкание: валидация + мутация + await saveDataToDisk().
 * Возвращает { status, body } (валидационные ошибки — тоже через { status: 400, body }).
 */
function createConflictRetry({ users, storage, migratePlayerProfile }) {
  return async function withConflictRetry(userId, op, { retries = 2 } = {}) {
    let lastError = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await op(users[userId]);
      } catch (e) {
        if (e?.code !== 'STORAGE_CONFLICT') throw e;
        lastError = e;
        // Перечитываем свежее состояние из KV перед повтором.
        try {
          const fresh = await storage.loadUser(userId);
          if (fresh) {
            users[userId] = fresh;
            migratePlayerProfile(users[userId]);
          }
        } catch (loadErr) {
          console.error(`⚠️  withConflictRetry: reload ${userId}:`, loadErr.message);
        }
      }
    }
    throw lastError;
  };
}

module.exports = { createConflictRetry };
