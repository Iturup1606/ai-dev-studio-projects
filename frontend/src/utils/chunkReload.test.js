import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Жалоба владельца: «в подземелье или башне чёрный экран у некоторых игроков».
 *
 * Сборка настроена на skipWaiting + clientsClaim, поэтому новый service worker
 * забирает управление у уже открытой страницы. Та остаётся со старым
 * index.html, а свежий precache отдаёт чанки под другими именами — экран
 * чернеет до ручной перезагрузки. Здесь держим сам механизм: перезагружаем
 * страницу при СМЕНЕ управляющего worker'а, но не при первом захвате.
 */

function fakeServiceWorker(hasController) {
  const listeners = {};
  return {
    controller: hasController ? {} : null,
    addEventListener: (type, fn) => { (listeners[type] = listeners[type] || []).push(fn); },
    fire: (type) => (listeners[type] || []).forEach((fn) => fn()),
  };
}

/** Модуль держит защёлку «уже перезагружаемся» — берём его заново на каждый тест. */
async function loadGuard() {
  vi.resetModules();
  return (await import('./chunkReload')).installServiceWorkerReloadGuard;
}

function setup({ hasController }) {
  const sw = fakeServiceWorker(hasController);
  const reload = vi.fn();
  vi.stubGlobal('navigator', { serviceWorker: sw });
  vi.stubGlobal('window', { location: { reload } });
  vi.stubGlobal('sessionStorage', {
    _v: {},
    getItem(k) { return this._v[k] ?? null; },
    setItem(k, v) { this._v[k] = String(v); },
  });
  return { sw, reload };
}

describe('перезагрузка при смене service worker', () => {
  beforeEach(() => { vi.unstubAllGlobals(); });

  it('worker сменился под открытой страницей — перезагружаем', async () => {
    const { sw, reload } = setup({ hasController: true });
    (await loadGuard())();
    sw.fire('controllerchange');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('первый захват управления (первый визит) страницу не трогает', async () => {
    const { sw, reload } = setup({ hasController: false });
    (await loadGuard())();
    sw.fire('controllerchange');
    expect(reload).not.toHaveBeenCalled();
  });

  it('повторные события не уводят в цикл перезагрузок', async () => {
    const { sw, reload } = setup({ hasController: true });
    (await loadGuard())();
    sw.fire('controllerchange');
    sw.fire('controllerchange');
    sw.fire('controllerchange');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('без service worker ничего не делаем', async () => {
    const reload = vi.fn();
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('window', { location: { reload } });
    const guard = await loadGuard();
    expect(() => guard()).not.toThrow();
    expect(reload).not.toHaveBeenCalled();
  });
});
