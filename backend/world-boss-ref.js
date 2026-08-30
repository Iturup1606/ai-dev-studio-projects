/**
 * Живая ссылка на состояние мирового босса (1.9.18).
 *
 * Состояние события общее для всех игроков и лежит в KV, но обработчики
 * работают с копией в памяти инстанса. Отсюда два требования, которые и держит
 * этот модуль:
 *
 *  1. ЧТЕНИЕ СКВОЗНОЕ. Инстансов на serverless одновременно с десяток, blob
 *     грузится один раз при холодном старте — без перечитывания игрок видел
 *     разный общий урон и разный рейтинг с телефона и с ПК.
 *
 *  2. ССЫЛКИ НЕ ПОДМЕНЯЮТСЯ. Обработчик атаки берёт state = ref.current, потом
 *     считает бой (это await'ы), и только затем пишет урон. Если за это время
 *     подставить НОВЫЙ объект состояния, урон уедет в осиротевшую копию и
 *     пропадёт — ровно это и наблюдалось на проде: две одновременные атаки, а в
 *     KV доехала только одна. Поэтому свежие данные вливаются В СУЩЕСТВУЮЩИЕ
 *     объекты (identity сохраняется), а не заменяют их.
 *
 * Троттлинг: экран события опрашивается часто, лишний GET блоба на каждый
 * запрос стоил бы KV-лимита. Разъезд инстансов измерялся минутами, так что
 * трёх секунд свежести более чем достаточно (поднято с 500 мс — экран живёт
 * дольше трёх секунд, а чтений KV стало в шесть раз меньше).
 */

/** Влить содержимое `src` в `dst`, сохранив ссылку на `dst`. */
function assignInPlace(dst, src) {
  for (const k of Object.keys(dst)) {
    if (!Object.prototype.hasOwnProperty.call(src, k)) delete dst[k];
  }
  Object.assign(dst, src);
  return dst;
}

function createWorldBossRef({ refreshState, throttleMs = 3000, now = () => Date.now() } = {}) {
  let ref = {};
  let refreshedAt = 0;
  let inFlight = null;

  /**
   * Принять свежее состояние, сохранив identity живых объектов: сам ref и
   * ref.current — их держат запросы в полёте.
   */
  function adopt(fresh) {
    if (!fresh || typeof fresh !== 'object') return ref;
    if (fresh === ref) return ref;
    const liveDay = ref.current;
    if (liveDay && fresh.current && typeof fresh.current === 'object' && liveDay !== fresh.current) {
      fresh.current = assignInPlace(liveDay, fresh.current);
    }
    return assignInPlace(ref, fresh);
  }

  async function refresh({ force = false } = {}) {
    if (typeof refreshState !== 'function') return ref;
    const t = now();
    if (!force && t - refreshedAt < throttleMs) return ref;
    // Один общий запрос в полёте: параллельные обработчики не должны
    // устраивать веер одинаковых чтений KV.
    if (inFlight) return inFlight;
    inFlight = Promise.resolve()
      .then(() => refreshState(ref))
      .then((fresh) => {
        adopt(fresh);
        refreshedAt = now();
        return ref;
      })
      .catch((e) => {
        // Событие важнее свежести: отвечаем по локальной копии, она отстанет
        // максимум на один цикл.
        console.warn('⚠️  worldBossRef.refresh:', e.message);
        return ref;
      })
      .finally(() => { inFlight = null; });
    return inFlight;
  }

  return {
    get: () => ref,
    /** Начальная загрузка блоба (applyPersistedState). */
    set: (value) => { if (value && typeof value === 'object') { assignInPlace(ref, value); } return ref; },
    refresh,
  };
}

module.exports = { createWorldBossRef, assignInPlace };
