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

/**
 * Некоторые окружения (старый WebView внутри Telegram, service-worker,
 * подменивший ответ на закэшированный/пустой) не РЕДЖЕКТЯТ import() ни одним
 * из сообщений выше — динамический импорт тихо РЕЗОЛВИТСЯ пустым значением
 * вместо честной сетевой ошибки. Тогда try/catch ниже ничего не ловит: этот
 * же класс бага (битый чанк после деплоя) проявляется как «Cannot read
 * properties of undefined (reading 'default')» — её бросает уже сам
 * React.lazy на рендере (читает .default у результата), СНАРУЖИ этого
 * catch, и ни ретрай здесь, ни chunkReload.js (тот ловит только реджекты и
 * событие ошибки скрипта) не срабатывают. Проверяем форму модуля сами и
 * синтезируем ошибку с текстом, который узнаёт isChunkLoadError — дальше это
 * тот же самый, уже проверенный путь восстановления (повтор → одна
 * перезагрузка).
 */
function assertValidModule(mod) {
  if (!mod?.default) {
    throw new Error('Failed to fetch dynamically imported module: resolved without a usable export');
  }
  return mod;
}

export function lazyTab(load, name = 'tab') {
  return lazy(async () => {
    const flagKey = `${RELOAD_FLAG_PREFIX}${name}`;
    try {
      const mod = assertValidModule(await load());
      // Загрузилось — снимаем метку, иначе следующий настоящий сбой не получит
      // своей единственной перезагрузки.
      try { sessionStorage.removeItem(flagKey); } catch { /* приватный режим */ }
      return mod;
    } catch (err) {
      if (!isChunkLoadError(err)) throw err;
      try {
        const mod = assertValidModule(await load());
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
