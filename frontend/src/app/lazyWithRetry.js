import { lazy } from 'react';

/**
 * Ленивая вкладка, переживающая деплой.
 *
 * Вкладки грузятся отдельными чанками с хэшем в имени. PWA настроен на
 * autoUpdate + skipWaiting: новый service worker забирает управление сразу, а
 * открытая страница продолжает работать на СТАРОМ коде и при переходе во
 * вкладку идёт за чанком со старым хэшем, которого в новой сборке уже нет. 404
 * → import падает → React.lazy бросает → TabErrorBoundary показывает «Раздел
 * временно недоступен». Ровно такой была жалоба на Alliance: на телефоне
 * (старый кэш) не работает, на десктопе (успел перезагрузиться) работает, а в
 * коде вкладки 15 версий ни одной правки.
 *
 * Лечение: одна повторная попытка (на случай обычного сетевого сбоя), затем
 * ОДНА перезагрузка страницы — она поднимает свежий index.html с актуальными
 * именами чанков. Флаг в sessionStorage не даёт зациклиться: если и после
 * перезагрузки не грузится, значит дело не в кэше, и ошибку надо показать
 * честно, а не крутить страницу бесконечно.
 */
const RELOAD_FLAG_PREFIX = 'aob_chunk_reload_';

function isChunkLoadError(err) {
  const msg = String(err?.message || err || '');
  return /Loading chunk|Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed/i.test(msg);
}

export function lazyTab(load, name = 'tab') {
  return lazy(async () => {
    const flagKey = `${RELOAD_FLAG_PREFIX}${name}`;
    try {
      const mod = await load();
      // Загрузилось — снимаем метку, иначе следующий настоящий сбой не получит
      // своей единственной перезагрузки.
      try { sessionStorage.removeItem(flagKey); } catch { /* приватный режим */ }
      return mod;
    } catch (err) {
      if (!isChunkLoadError(err)) throw err;
      try {
        const mod = await load();
        try { sessionStorage.removeItem(flagKey); } catch { /* noop */ }
        return mod;
      } catch (err2) {
        let alreadyReloaded = false;
        try { alreadyReloaded = !!sessionStorage.getItem(flagKey); } catch { alreadyReloaded = false; }
        if (!alreadyReloaded && typeof window !== 'undefined' && window.location?.reload) {
          try { sessionStorage.setItem(flagKey, '1'); } catch { /* noop */ }
          window.location.reload();
          // Промис намеренно не разрешаем: страница уже перезагружается, и
          // показывать экран ошибки на полсекунды незачем.
          return new Promise(() => {});
        }
        throw err2;
      }
    }
  });
}

export default lazyTab;
