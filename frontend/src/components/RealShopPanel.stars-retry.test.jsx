import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';

/**
 * Stars-оплата: окно ожидания вебхука (6 попыток reconcile с нарастающей
 * паузой) должно прерываться сразу при успехе, отменяться при размонтировании
 * компонента и — если окно истекло — предлагать ручную кнопку recheck вместо
 * тупикового текста ошибки.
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
});

afterEach(() => {
  vi.useRealTimers();
});

describe('RealShopPanel — окно ожидания вебхука Stars', () => {
  it('прерывает цикл reconcile сразу при первом успехе', async () => {
    openStarsInvoiceMock.mockResolvedValue('paid');
    let reconcileIndex = 0;
    const onUserUpdate = vi.fn();
    api.mockImplementation((path) => {
      if (path === '/api/real-shop/catalog/stars') return Promise.resolve(STARS_CATALOG);
      if (path === '/api/real-shop/orders/stars') return Promise.resolve({ ok: true, orderId: 'o1', invoiceLink: 'https://t.me/invoice/x' });
      if (path === '/api/real-shop/reconcile') {
        reconcileIndex += 1;
        // Первый вызов — self-heal на маунте (ещё не оплачено). Успех — только
        // с первой попытки после клика «Купить».
        if (reconcileIndex === 1) return Promise.resolve({ count: 0 });
        return Promise.resolve({ count: 1, user: { crystals: 230 }, notices: [] });
      }
      return Promise.resolve({ orders: [] });
    });

    const { container } = render(<Wrapped onUserUpdate={onUserUpdate} />);
    await screen.findByText('130 Алмазов');
    const baseline = reconcileCallCount();

    vi.useFakeTimers();
    fireEvent.click(container.querySelector('.shop-row__buy'));
    await advance(0); // flush orders/stars + openInvoice микротасков
    await advance(DELAYS[0]); // первая попытка после клика — успех
    expect(reconcileCallCount() - baseline).toBe(1);
    expect(onUserUpdate).toHaveBeenCalledWith({ crystals: 230 });

    // Остальные паузы не должны породить новых вызовов — цикл уже прерван.
    await advance(DELAYS.slice(1).reduce((a, b) => a + b, 0));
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
    await screen.findByText('130 Алмазов');
    const baseline = reconcileCallCount();

    vi.useFakeTimers();
    fireEvent.click(container.querySelector('.shop-row__buy'));
    await advance(0);
    await advance(DELAYS[0]);
    expect(reconcileCallCount() - baseline).toBe(1);

    unmount();
    // Все оставшиеся паузы окна — цикл должен был остановиться на unmount,
    // никаких новых вызовов reconcile и никакого setState на размонтированном.
    await advance(DELAYS.slice(1).reduce((a, b) => a + b, 0));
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
    await screen.findByText('130 Алмазов');

    vi.useFakeTimers();
    fireEvent.click(container.querySelector('.shop-row__buy'));
    await advance(0);
    for (const d of DELAYS) {
      // eslint-disable-next-line no-await-in-loop
      await advance(d);
    }
    vi.useRealTimers();

    const retryBtn = await screen.findByRole('button', { name: 'Проверить ещё раз' });
    succeedNow = true;
    await act(async () => {
      fireEvent.click(retryBtn);
      await vi.waitFor(() => expect(onUserUpdate).toHaveBeenCalledWith({ crystals: 999 }));
    });
  });
});
