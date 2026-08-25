/**
 * Единый источник карты игроков для админки.
 *
 * Раньше каждый админ-роут делал `try { map = await storage.loadAllUsers() }
 * catch { map = null }` — БЕЗ лога. Когда loadAllUsers перестал влезать в лимит
 * Upstash (mget всех профилей > 10 МБ на ~117 игроках), админка молча
 * переключалась на in-memory карту serverless-инстанса и показывала «6 из 100+»,
 * а в логах не было ни строчки — симптом три дня выглядел отдельным баг-репортом.
 *
 * Теперь: деградация логируется тегом [admin][users-source-degraded], а ответы
 * несут признак неполноты, чтобы панель могла показать предупреждение вместо
 * тихо укороченного списка.
 */

/**
 * Списки и поиск (id, ник, почта, уровень, мощь, деньги) не нуждаются в полных
 * профилях: для них есть индекс карточек (~350 Б против ~85 КБ). Читаем его, а
 * при пустом/недоступном индексе честно падаем на полный снапшот профилей.
 * Отчёты, которым нужны purchaseHistory/buildings/supportTickets, вызывают
 * loadAdminUsers без projection и получают профили, как раньше.
 */
async function loadAdminCards(storage, users, tag = 'admin.cards') {
  const { loadPlayerCards } = require('./player-cards');
  const cards = await loadPlayerCards(storage);
  if (cards) {
    return {
      map: cards,
      source: 'cards',
      complete: true,
      indexed: Object.keys(cards).length,
      loaded: Object.keys(cards).length,
      failedChunks: 0,
      error: null,
    };
  }
  // Индекса ещё нет (первый деплой / очищен) — работаем по профилям.
  return loadAdminUsers(storage, users, tag);
}

/**
 * @returns {Promise<{ map: object, source: 'kv'|'memory'|'cards', complete: boolean,
 *   indexed: number|null, loaded: number, failedChunks: number|null, error: string|null }>}
 */
async function loadAdminUsers(storage, users, tag = 'admin', opts = {}) {
  const fallback = () => ({
    map: users || {},
    source: 'memory',
    complete: false,
    indexed: null,
    loaded: Object.keys(users || {}).length,
    failedChunks: null,
    error: null,
  });

  if (!storage || !storage.useKv || typeof storage.loadAllUsers !== 'function') {
    // Локальный режим: in-memory карта и есть полная база — это не деградация.
    const local = fallback();
    return { ...local, complete: true };
  }

  try {
    // fresh:true — мимо 25-секундного кэша. Массовым записям (вайп, бета)
    // нужен снимок с АКТУАЛЬНЫМИ `_storageVersion`, иначе CAS отклонит запись
    // у всех, кто сохранялся, пока кэш был жив.
    const map = await storage.loadAllUsers({ fresh: !!opts.fresh });
    if (!map) {
      const degraded = fallback();
      console.error('[admin][users-source-degraded]', JSON.stringify({
        tag, reason: 'empty_snapshot', fellBackTo: 'memory', loaded: degraded.loaded,
      }));
      return degraded;
    }
    const meta = typeof storage.getAllUsersMeta === 'function' ? storage.getAllUsersMeta() : null;
    const loaded = Object.keys(map).length;
    const complete = meta ? meta.complete !== false : true;
    if (!complete) {
      console.error('[admin][users-source-degraded]', JSON.stringify({
        tag, reason: 'partial_snapshot', indexed: meta?.indexed ?? null, loaded,
        failedChunks: meta?.failedChunks ?? null,
      }));
    }
    return {
      map,
      source: 'kv',
      complete,
      indexed: meta?.indexed ?? loaded,
      loaded,
      failedChunks: meta?.failedChunks ?? 0,
      error: null,
    };
  } catch (e) {
    const degraded = fallback();
    console.error('[admin][users-source-degraded]', JSON.stringify({
      tag, reason: 'load_failed', error: e?.message || String(e),
      fellBackTo: 'memory', loaded: degraded.loaded,
    }));
    return { ...degraded, error: e?.message || String(e) };
  }
}

/** Блок «полнота данных» для ответа админ-роута. */
function dataQuality(src) {
  return {
    source: src.source,
    complete: src.complete,
    incomplete: !src.complete,
    indexedPlayers: src.indexed,
    loadedPlayers: src.loaded,
    failedChunks: src.failedChunks,
    warning: src.complete
      ? null
      : 'Список неполный: снапшот игроков из KV не собрался целиком — данные ниже могут быть частичными.',
    error: src.error,
  };
}

module.exports = { loadAdminUsers, loadAdminCards, dataQuality };
