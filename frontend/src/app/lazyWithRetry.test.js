import { describe, it, expect, vi, beforeEach } from 'vitest';
import { lazyTab } from './lazyWithRetry';

/**
 * Жалоба: Alliance на телефоне показывает «Раздел временно недоступен», на
 * десктопе работает, в коде вкладки 15 версий правок не было. Причина — старый
 * чанк в кэше PWA после деплоя: вкладки лениво грузятся по имени с хэшем, а
 * autoUpdate+skipWaiting отдаёт управление новому service worker, пока страница
 * ещё живёт на старом коде.
 *
 * Здесь закреплено поведение обёртки: сетевой сбой лечится повтором, устаревший
 * чанк — ОДНОЙ перезагрузкой, а зацикливаться нельзя.
 */
const CHUNK_ERR = () => new Error('Failed to fetch dynamically imported module: /assets/AllianceTab-abc.js');

// React.lazy разворачивает промис только при рендере, поэтому дёргаем фабрику
// напрямую — она и есть предмет проверки.
const factoryOf = (component) => component._payload._result || component._payload;

beforeEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('ленивая вкладка переживает деплой', () => {
  it('обычная загрузка проходит без повторов', async () => {
    const load = vi.fn().mockResolvedValue({ default: () => null });
    const comp = lazyTab(load, 'AllianceTab');
    await factoryOf(comp)();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('разовый сбой чанка лечится повтором, без перезагрузки', async () => {
    const load = vi.fn()
      .mockRejectedValueOnce(CHUNK_ERR())
      .mockResolvedValueOnce({ default: () => null });
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ reload });

    const comp = lazyTab(load, 'AllianceTab');
    await factoryOf(comp)();
    expect(load).toHaveBeenCalledTimes(2);
    expect(reload).not.toHaveBeenCalled();
  });

  it('устаревший чанк: две неудачи → одна перезагрузка', async () => {
    const load = vi.fn().mockRejectedValue(CHUNK_ERR());
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ reload });

    const comp = lazyTab(load, 'AllianceTab');
    const pending = factoryOf(comp)();
    // Промис намеренно висит — страница перезагружается, экран ошибки не нужен.
    await Promise.race([pending, new Promise((r) => setTimeout(r, 50))]);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('aob_chunk_reload_AllianceTab')).toBe('1');
  });

  it('после перезагрузки не зацикливается — ошибка отдаётся честно', async () => {
    sessionStorage.setItem('aob_chunk_reload_AllianceTab', '1');
    const load = vi.fn().mockRejectedValue(CHUNK_ERR());
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ reload });

    const comp = lazyTab(load, 'AllianceTab');
    await expect(factoryOf(comp)()).rejects.toThrow(/dynamically imported/);
    expect(reload).not.toHaveBeenCalled();
  });

  it('успешная загрузка снимает метку — следующий сбой получит свою перезагрузку', async () => {
    sessionStorage.setItem('aob_chunk_reload_AllianceTab', '1');
    const load = vi.fn().mockResolvedValue({ default: () => null });
    const comp = lazyTab(load, 'AllianceTab');
    await factoryOf(comp)();
    expect(sessionStorage.getItem('aob_chunk_reload_AllianceTab')).toBeNull();
  });

  it('ошибка НЕ про чанк пробрасывается сразу, без повтора и перезагрузки', async () => {
    const load = vi.fn().mockRejectedValue(new TypeError('x is not a function'));
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ reload });

    const comp = lazyTab(load, 'AllianceTab');
    await expect(factoryOf(comp)()).rejects.toThrow(/not a function/);
    expect(load).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
  });

  // Прод-инцидент (offer/Season Pass): client-error лог — "Cannot read
  // properties of undefined (reading 'default')". Причина НЕ в данных оффера:
  // это тот же класс бага, что и в остальных тестах этого файла (битый чанк
  // после деплоя), но в варианте, который старая обёртка не ловила — import()
  // не РЕДЖЕКТИТСЯ (тогда сработал бы retry выше), а РЕЗОЛВИТСЯ пустым
  // значением (некоторые WebView/service-worker кейсы отдают такой "успех"
  // вместо честной сетевой ошибки). React.lazy падает уже на рендере, читая
  // .default у undefined, — мимо try/catch этой обёртки и мимо
  // chunkReload.js (там ловятся только реджекты/событие ошибки скрипта).
  it('модуль резолвится БЕЗ default (не реджект!) лечится повтором как обрыв чанка', async () => {
    const load = vi.fn()
      .mockResolvedValueOnce(undefined) // «успешный» import(), но без default — баг offer-вкладки
      .mockResolvedValueOnce({ default: () => null });
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ reload });

    const comp = lazyTab(load, 'LimitedOfferTab');
    const mod = await factoryOf(comp)();
    expect(load).toHaveBeenCalledTimes(2);
    expect(mod?.default).toBeTypeOf('function');
    expect(reload).not.toHaveBeenCalled();
  });

  it('модуль всегда резолвится без default → две неудачи → одна перезагрузка', async () => {
    const load = vi.fn().mockResolvedValue(undefined);
    const reload = vi.fn();
    vi.spyOn(window, 'location', 'get').mockReturnValue({ reload });

    const comp = lazyTab(load, 'LimitedOfferTab');
    const pending = factoryOf(comp)();
    await Promise.race([pending, new Promise((r) => setTimeout(r, 50))]);
    expect(load).toHaveBeenCalledTimes(2);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem('aob_chunk_reload_LimitedOfferTab')).toBe('1');
  });
});
