/**
 * МАССОВЫЙ сброс профилей с повтором при конфликте версий (2.0.24).
 *
 * Почему не «сбросить всех в памяти и один раз сохранить», как было раньше:
 * запись профиля идёт CAS-ом по `_storageVersion` из снимка (storage.saveUserCas).
 * Игрок, сохранившийся между снимком и записью, получает несовпадение версии,
 * его запись отклоняется — и он остаётся НЕ сброшенным. Хуже того, пачка шла
 * через Promise.all внутри saveGameData: первый же конфликт ронял всю операцию,
 * а те, кого не успело задеть, молча оставались прежними.
 *
 * Владелец, который жмёт вайп из своей же игровой сессии, попадал в это всегда:
 * его профиль — самый свежий в базе, конфликт гарантирован. Отсюда и жалоба
 * «нажал сбросить сезон — опять не сбрасываются».
 *
 * Теперь каждый профиль пишется отдельно, и на конфликт мы перечитываем его
 * ИЗ KV (там честная версия) и накладываем сброс заново. Это безопасно именно
 * для сброса: он не «изменяет на дельту», а приводит профиль к фиксированному
 * состоянию — повтор поверх свежих данных даёт тот же результат.
 *
 * Ошибки не глотаем: кто не поддался — возвращаем списком, чтобы админка
 * показала честное «сброшено N, не удалось M», а не бодрое «ok».
 */
const { loadAdminUsers } = require('./admin-users-source');

const MASS_RESET_ATTEMPTS = 4;

async function massResetProfiles(storage, users, applyReset, tag) {
  // fresh:true — снимок мимо кэша: устаревшие `_storageVersion` и есть причина
  // конфликтов, повторять их на каждой попытке бессмысленно.
  const src = await loadAdminUsers(storage, users, tag, { fresh: true });
  const all = Object.values(src.map || {}).filter((u) => u && u.id);
  const now = Date.now();
  const done = [];
  const failed = [];

  for (const snapshot of all) {
    const id = snapshot.id;
    let candidate = snapshot;
    let saved = false;

    for (let attempt = 1; attempt <= MASS_RESET_ATTEMPTS && !saved; attempt += 1) {
      users[id] = candidate;
      try {
        applyReset(users[id], now);
      } catch (e) {
        failed.push({ id, reason: `reset: ${e?.message || e}` });
        break; // битый профиль повтором не починишь
      }

      // Локальный режим (без KV) — saveUser не пишет; сохранит общий
      // saveDataToDisk у вызывающего.
      if (!storage?.useKv || typeof storage.saveUser !== 'function') { saved = true; break; }

      try {
        await storage.saveUser(id, users[id]);
        saved = true;
      } catch (e) {
        const conflict = e?.name === 'StorageConflictError' || e?.code === 'STORAGE_CONFLICT';
        if (!conflict || attempt === MASS_RESET_ATTEMPTS) {
          failed.push({ id, reason: `${conflict ? 'conflict' : 'save'}: ${e?.message || e}` });
          break;
        }
        // Перечитываем свежий профиль (loadUser берёт актуальную версию из
        // своего ключа) и накладываем сброс заново.
        try {
          const fresh = await storage.loadUser(id);
          if (!fresh) { failed.push({ id, reason: 'исчез из хранилища' }); break; }
          candidate = fresh;
        } catch (e2) {
          failed.push({ id, reason: `reload: ${e2?.message || e2}` });
          break;
        }
      }
    }

    if (saved) done.push(id);
  }

  // Снимок в кэше устарел в ту же секунду — иначе следующая админская выборка
  // покажет досбросовые профили и собьёт с толку.
  try { storage.invalidateAllUsersCache?.(); } catch { /* не критично */ }

  return { done, failed, snapshotComplete: src.complete !== false, loaded: all.length };
}

module.exports = { massResetProfiles, MASS_RESET_ATTEMPTS };
