import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';

/**
 * Stars-оплата: окно ожидания вебхука (6 попыток reconcile с нарастающей
 * паузой) должно прерываться сразу при успехе, отменяться при размонтировании
 * компонента и — если окно истекло — предлагать ручную кнопку recheck вместо
 * тупикового текста ошибки.
 *
 * Стабильность (бывший флак в CI):
 * — fake timers включены в beforeEach ДО render, поэтому маунт-эффекты
 *   (self-heal reconcile, 60-сек интервал курса SOL) живут на фейковых
 *   таймерах, а не на реальных;
 * — baseline снимается только после того, как маунт-reconcile гарантированно
 *   отработал (ожидание reconcileCallCount() === 1), а не по предположению
 *   о порядке эффектов;
 * — мок reconcile переключается контекстным флагом (оплачено/нет), а не
 *   номером вызова — переупорядочивание вызовов больше не ломает ожидания.
 */
const api = vi.fn();
vi.mock('../utils/api', async () => {
  const actual = await vi.importActual('../utils/api');
  return { ...actual, api: (...args) => api(...args) };
});
vi.mock('../hooks/useMainnetWallet', () => ({
  useMainnetWallet: () => ({
    connected: false, walletAddress: null, providerId: null,
    shorten: (a) => a, handleConnect: vi.fn(), refreshConnected: vi.fn(),
    getActivePublicKey: () => null, accountChanged: false,
  }),
}));
vi.mock('../utils/walletFunds', async () => {
  const actual = await vi.importActual('../utils/walletFunds');
  return { ...actual, fetchWalletFunds: vi.fn().mockResolvedValue({ ok: false, reason: 'no_wallet' }) };
});

const openStarsInvoiceMock = vi.fn();
vi.mock('../platform', () => ({
  isTG: () => true,
  openStarsInvoice: (...args) => openStarsInvoiceMock(...args),
}));

import RealShopPanel from './RealShopPanel';
import { I18nProvider } from '../i18n';

const STARS_CATALOG = {
  catalogVersion: 1,
  products: [
    {
      productId: 'diamonds_100', name: '130 Алмазов', category: 'diamonds',
      paymentType: 'crypto', finalPriceUsd: 1.3, priceUsd: 1.3, starsPrice: 100,
      reward: { crystals: 130 },
    },
  ],
};

const DELAYS = [2000, 3000, 5000, 8000, 12000, 20000];
const reconcileCallCount = () => api.mock.calls.filter((c) => c[0] === '/api/real-shop/reconcile').length;
const advance = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));

// Все моки резолвятся сразу, поэтому состояние гоняется микротасками, а не
// реальным временем: 25 хопов перекрывает любую глубину await-цепочек.
const flush = async () => {
  await act(async () => {
    for (let i = 0; i < 25; i += 1) await Promise.resolve();
  });
};

// Маунт self-heal дёргает reconcile ровно один раз (см. RealShopPanel).
// Ждём именно его — и только потом разрешаем снимать baseline.
const waitMountReconcile = async () => {
  for (let i = 0; i < 10 && reconcileCallCount() < 1; i += 1) await flush();
  expect(reconcileCallCount()).toBe(1, 'маунт self-heal reconcile не отработал');
};

function Wrapped({ onUserUpdate = () => {} }) {
  return (
    <I18nProvider initialLocale="ru">
      <RealShopPanel userId="u1" onUserUpdate={onUserUpdate} lordLevel={5} />
    </I18nProvider>
  );
}

beforeEach(() => {
  localStorage.clear();
  api.mockReset();
  openStarsInvoiceMock.mockReset();
  // ДО render: маунт-эффекты (self-heal reconcile, интервал курса SOL) тоже
  // должны жить на фейковых таймерах, иначе они остаются реальными и стреляют
  // в непредсказуемые моменты теста.
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('RealShopPanel — окно ожидания вебхука Stars', () => {
  it('прерывает цикл reconcile сразу при первом успехе', async () => {
    openStarsInvoiceMock.mockResolvedValue('paid');
    // Контекстный флаг оплаты: reconcile отвечает успехом только после того,
    // как тест «получил вебхук» — независимо от порядкового номера вызова.
    let paid = false;
    const onUserUpdate = vi.fn();
    api.mockImplementation((path) => {
      if (path === '/api/real-shop/catalog/stars') return Promise.resolve(STARS_CATALOG);
      if (path === '/api/real-shop/orders/stars') return Promise.resolve({ ok: true, orderId: 'o1', invoiceLink: 'https://t.me/invoice/x' });
      if (path === '/api/real-shop/reconcile') {
        if (!paid) return Promise.resolve({ count: 0 });
        return Promise.resolve({ count: 1, user: { crystals: 230 }, notices: [] });
      }
      return Promise.resolve({ orders: [] });
    });

    const { container } = render(<Wrapped onUserUpdate={onUserUpdate} />);
    await flush();
    expect(screen.getByText('130 Алмазов')).toBeTruthy();
    await waitMountReconcile();
    const baseline = reconcileCallCount();

    fireEvent.click(container.querySelector('.shop-row__buy'));
    paid = true; // вебхук успел раньше первой попытки опроса
    await flush(); // orders/stars + openInvoice + запуск цикла опроса
    await advance(DELAYS[0]); // первая попытка после клика — успех
    await flush();
    expect(reconcileCallCount() - baseline).toBe(1);
    expect(onUserUpdate).toHaveBeenCalledWith({ crystals: 230 });

    // Остальные паузы не должны породить новых вызовов — цикл уже прерван.
    await advance(DELAYS.slice(1).reduce((a, b) => a + b, 0));
    await flush();
    expect(reconcileCallCount() - baseline).toBe(1);
  });

  it('отменяет цикл reconcile при размонтировании компонента', async () => {
    openStarsInvoiceMock.mockResolvedValue('paid');
    api.mockImplementation((path) => {
      if (path === '/api/real-shop/catalog/stars') return Promise.resolve(STARS_CATALOG);
      if (path === '/api/real-shop/orders/stars') return Promise.resolve({ ok: true, orderId: 'o1', invoiceLink: 'https://t.me/invoice/x' });
      if (path === '/api/real-shop/reconcile') return Promise.resolve({ count: 0 }); // никогда не «paid»
      return Promise.resolve({ orders: [] });
    });

    const { container, unmount } = render(<Wrapped />);
    await flush();
    await waitMountReconcile();
    const baseline = reconcileCallCount();

    fireEvent.click(container.querySelector('.shop-row__buy'));
    await flush();
    await advance(DELAYS[0]);
    await flush();
    expect(reconcileCallCount() - baseline).toBe(1);

    unmount();
    // Все оставшиеся паузы окна — цикл должен был остановиться на unmount,
    // никаких новых вызовов reconcile и никакого setState на размонтированном.
    await advance(DELAYS.slice(1).reduce((a, b) => a + b, 0));
    await flush();
    expect(reconcileCallCount() - baseline).toBe(1);
  });

  it('кнопка «Проверить ещё раз» появляется после истечения окна и вызывает reconcile', async () => {
    openStarsInvoiceMock.mockResolvedValue('paid');
    let succeedNow = false;
    const onUserUpdate = vi.fn();
    api.mockImplementation((path) => {
      if (path === '/api/real-shop/catalog/stars') return Promise.resolve(STARS_CATALOG);
      if (path === '/api/real-shop/orders/stars') return Promise.resolve({ ok: true, orderId: 'o1', invoiceLink: 'https://t.me/invoice/x' });
      if (path === '/api/real-shop/reconcile') {
        if (succeedNow) return Promise.resolve({ count: 1, user: { crystals: 999 }, notices: [] });
        return Promise.resolve({ count: 0 });
      }
      return Promise.resolve({ orders: [] });
    });

    const { container } = render(<Wrapped onUserUpdate={onUserUpdate} />);
    await flush();
    await waitMountReconcile();

    fireEvent.click(container.querySelector('.shop-row__buy'));
    await flush();
    for (const d of DELAYS) {
      // eslint-disable-next-line no-await-in-loop
      await advance(d);
    }
    await flush();

    const retryBtn = screen.getByRole('button', { name: 'Проверить ещё раз' });
    succeedNow = true;
    fireEvent.click(retryBtn);
    await flush();
    expect(onUserUpdate).toHaveBeenCalledWith({ crystals: 999 });
  });
});
