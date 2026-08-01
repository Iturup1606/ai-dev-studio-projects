// Одноразовая авто-перезагрузка при сбое загрузки lazy-чанка.
//
// После редеплоя у вернувшегося игрока в кеше/индексе остаются старые хеши
// чанков. Их `import()` падает («Failed to fetch dynamically imported module» /
// ChunkLoadError), Suspense кидает, и TabErrorBoundary показывает «временный
// сбой». Здесь ловим такой сбой и один раз мягко перезагружаем страницу, чтобы
// подтянуть свежий index.html с актуальными чанками.
//
// Защита от цикла: не чаще одного релоуда в 10 секунд (sessionStorage-метка),
// иначе при действительно битом деплое можно уйти в бесконечную перезагрузку.

const RELOAD_TS_KEY = 'aob-chunk-reload-ts';
const RELOAD_MIN_INTERVAL_MS = 10_000;
let reloadingForChunk = false;

function looksLikeChunkError(message) {
  return /dynamically imported module|ChunkLoadError|Importing a module script failed|error loading dynamically imported module|Failed to fetch/i.test(
    String(message || ''),
  );
}

function reloadOnceForStaleChunk() {
  if (reloadingForChunk) return;
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(RELOAD_TS_KEY) || 0);
  } catch {
    /* приватный режим / нет доступа к storage — просто перезагрузимся */
  }
  if (Date.now() - last < RELOAD_MIN_INTERVAL_MS) return; // недавно уже релоудили → не зацикливаемся
  reloadingForChunk = true;
  try {
    sessionStorage.setItem(RELOAD_TS_KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
  window.location.reload();
}

/**
 * Смена service worker'а под уже открытой страницей (1.9.36).
 *
 * Сборка настроена на skipWaiting + clientsClaim: новый worker активируется
 * сразу и забирает управление у страницы, которая УЖЕ загрузила старый
 * index.html. Дальше он отдаёт ей свежий precache с другими именами чанков, а
 * старые уже вычищены cleanupOutdatedCaches — часть игроков после деплоя видела
 * чёрный экран, который лечился ручной перезагрузкой.
 *
 * Первый захват управления (первый визит, worker'а ещё не было) НЕ
 * перезагружаем — там ничего не сломано.
 */
export function installServiceWorkerReloadGuard() {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) return;
  let hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) {
      hadController = true;
      return;
    }
    reloadOnceForStaleChunk();
  });
}

export function installChunkReloadGuard() {
  if (typeof window === 'undefined') return;
  // Vite штатно эмитит это событие, когда падает preload динамического импорта.
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault?.(); // иначе Vite перевыбрасывает ошибку
    reloadOnceForStaleChunk();
  });
  // Промис-отказ от самого import() (не покрыт preloadError, напр. в проде).
  window.addEventListener('unhandledrejection', (event) => {
    if (looksLikeChunkError(event?.reason?.message || event?.reason)) {
      reloadOnceForStaleChunk();
    }
  });
  // Синхронная ошибка загрузки скрипта.
  window.addEventListener('error', (event) => {
    if (looksLikeChunkError(event?.message)) {
      reloadOnceForStaleChunk();
    }
  });
}
