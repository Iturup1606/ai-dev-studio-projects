const LEGACY_SQUAD_KEY = 'eradon_squad';

export function squadStorageKey(userId) {
  return userId ? `aob_squad_${userId}` : LEGACY_SQUAD_KEY;
}

export function loadSquadFromStorage(userId) {
  try {
    const key = squadStorageKey(userId);
    let saved = localStorage.getItem(key);
    if (!saved && userId) {
      const legacy = localStorage.getItem(LEGACY_SQUAD_KEY);
      if (legacy) {
        localStorage.setItem(key, legacy);
        saved = legacy;
      }
    }
    const parsed = JSON.parse(saved);
    if (Array.isArray(parsed) && parsed.length === 3) return parsed;
  } catch { /* ignore */ }
  return [null, null, null];
}

export function saveSquadToStorage(userId, squad) {
  try {
    localStorage.setItem(squadStorageKey(userId), JSON.stringify(squad));
  } catch { /* ignore */ }
}
