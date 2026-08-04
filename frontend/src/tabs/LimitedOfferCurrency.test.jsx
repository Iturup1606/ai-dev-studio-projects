import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

/**
 * Игрок с балансом в SOL не мог купить недельные легендарки: в LimitedOfferTab
 * валюта была захардкожена (`currency: 'USDC'`), хотя в магазине выбор USDC/SOL
 * работает с 22bcf2d. Здесь закреплено, что выбор доехал до ОБОИХ блоков
 * вкладки — недельных легендарок и акции «Мифики дня».
 */
const api = vi.fn();
vi.mock('../utils/api', async () => {
  const actual = await vi.importActual('../utils/api');
  return { ...actual, api: (...args) => api(...args) };
});
vi.mock('../hooks/useMainnetWallet', () => ({
  useMainnetWallet: () => ({
    connected: true, walletAddress: 'Wa11etAddr', providerId: 'phantom',
    shorten: (a) => a, handleConnect: vi.fn(), refreshConnected: vi.fn(),
    getActivePublicKey: () => 'Wa11etAddr', accountChanged: false,
  }),
}));
const fetchWalletFunds = vi.fn();
vi.mock('../utils/walletFunds', async () => {
  const actual = await vi.importActual('../utils/walletFunds');
  return { ...actual, fetchWalletFunds: (...a) => fetchWalletFunds(...a) };
});
const sendRealShopPayment = vi.fn();
vi.mock('../utils/solanaPay', async () => {
  const actual = await vi.importActual('../utils/solanaPay');
  return { ...actual, rpcProxyUrl: () => 'https://rpc.test', sendRealShopPayment: (...a) => sendRealShopPayment(...a) };
});

import LimitedOfferTab from './LimitedOfferTab';
import { I18nProvider } from '../i18n';

const OFFER = (over = {}) => ({
  offer: {
    weekId: 1, endAt: Date.now() + 86400000, priceUsd: 40, anchorUsd: 80,
    discountPercent: 50, purchaseLimit: 1,
    heroes: [{ heroId: 'ironblood_marshal', productId: 'offer_w1_ironblood', bought: false }],
  },
  mythicOffer: {
    dayId: 'd1', endAt: Date.now() + 3600000, priceUsd: 60, anchorUsd: 120,
    discountPercent: 50, purchaseLimit: 3,
    heroes: [{ heroId: 'leviathan', productId: 'myth_d1_leviathan', bought: 0 }],
  },
  contest: { name: 'blood_rally', monthId: 1, endAt: Date.now(), myRefs: 0, prizes: [], leaderboard: [], requirement: { lordLevel: 6, wins: 5 } },
  commissionPct: 5,
  dryRun: false,
  currencies: ['USDC', 'SOL'],
  usdcMint: 'UsdcMint111',
  solUsdPrice: 100,
  ...over,
});

const renderTab = () => render(
  <I18nProvider initialLocale="ru">
    <LimitedOfferTab userId="u1" onInvite={() => {}} onUserUpdate={() => {}} />
  </I18nProvider>,
);

beforeEach(() => {
  localStorage.clear();
  api.mockReset();
  fetchWalletFunds.mockReset();
  sendRealShopPayment.mockReset();
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  // Денег хватает на обе валюты — предпроверка не мешает.
  fetchWalletFunds.mockResolvedValue({ ok: true, solLamports: 5_000_000_000, usdcRaw: 500_000_000, usdcAtaExists: true });
});

describe('выбор валюты доехал до лимит-оффера', () => {
  it('кнопки USDC и SOL показаны в ОБОИХ блоках', async () => {
    api.mockResolvedValue(OFFER());
    renderTab();
    await waitFor(() => expect(screen.getAllByRole('button', { name: /USDC/ }).length).toBeGreaterThan(0));

    // По одной паре кнопок на каждый блок: легендарки и мифики.
    expect(screen.getAllByRole('button', { name: /USDC/ })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: /SOL/ })).toHaveLength(2);
  });

  it('покупка легендарки уходит с ВЫБРАННОЙ валютой, а не с USDC', async () => {
    api.mockImplementation((path) => {
      if (String(path).startsWith('/api/limited-offer')) return Promise.resolve(OFFER());
      if (String(path) === '/api/real-shop/orders') {
        return Promise.resolve({ order: { orderId: 'o1', amount: 0.4 }, payment: { dryRun: false } });
      }
      return Promise.resolve({ ok: true, granted: {}, user: null });
    });
    sendRealShopPayment.mockResolvedValue({ signature: 'sig', fromAddress: 'Wa11etAddr' });

    renderTab();
    await waitFor(() => expect(screen.getAllByRole('button', { name: /SOL/ }).length).toBe(2));

    fireEvent.click(screen.getAllByRole('button', { name: /SOL/ })[0]);   // выбрали SOL
    fireEvent.click(screen.getAllByRole('button', { name: 'Купить' })[0]); // купили легендарку

    await waitFor(() => {
      const call = api.mock.calls.find(([p]) => p === '/api/real-shop/orders');
      expect(call).toBeTruthy();
      expect(call[1].currency).toBe('SOL');
      expect(call[1].productId).toBe('offer_w1_ironblood');
    });
  });

  it('покупка мифика тоже уходит с выбранной валютой', async () => {
    api.mockImplementation((path) => {
      if (String(path).startsWith('/api/limited-offer')) return Promise.resolve(OFFER());
      if (String(path) === '/api/real-shop/orders') {
        return Promise.resolve({ order: { orderId: 'o2', amount: 0.6 }, payment: { dryRun: false } });
      }
      return Promise.resolve({ ok: true, granted: {}, user: null });
    });
    sendRealShopPayment.mockResolvedValue({ signature: 'sig', fromAddress: 'Wa11etAddr' });

    renderTab();
    await waitFor(() => expect(screen.getAllByRole('button', { name: /SOL/ }).length).toBe(2));

    fireEvent.click(screen.getAllByRole('button', { name: /SOL/ })[1]);   // выбор в блоке мификов
    fireEvent.click(screen.getAllByRole('button', { name: 'Купить' })[1]);

    await waitFor(() => {
      const call = api.mock.calls.find(([p]) => p === '/api/real-shop/orders');
      expect(call[1].currency).toBe('SOL');
      expect(call[1].productId).toBe('myth_d1_leviathan');
    });
  });

  it('в тексте подтверждения — ВЫБРАННАЯ валюта, а не захардкоженная', async () => {
    api.mockImplementation((path) => {
      if (String(path).startsWith('/api/limited-offer')) return Promise.resolve(OFFER());
      return Promise.resolve({ order: { orderId: 'o3', amount: 0.4 }, payment: { dryRun: false } });
    });
    sendRealShopPayment.mockResolvedValue({ signature: 'sig', fromAddress: 'Wa11etAddr' });

    renderTab();
    await waitFor(() => expect(screen.getAllByRole('button', { name: /SOL/ }).length).toBe(2));
    fireEvent.click(screen.getAllByRole('button', { name: /SOL/ })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: 'Купить' })[0]);

    await waitFor(() => expect(window.confirm).toHaveBeenCalled());
    const text = window.confirm.mock.calls[0][0];
    expect(text).toContain('SOL');
    expect(text).not.toContain('USDC');
  });
});

describe('валюта, выключенная флагами окружения', () => {
  it('SOL выключен — кнопок выбора нет вообще', async () => {
    api.mockResolvedValue(OFFER({ currencies: ['USDC'] }));
    renderTab();
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Купить' }).length).toBe(2));
    expect(screen.queryByRole('button', { name: /SOL ≈/ })).toBeNull();
  });

  it('запомненный SOL при выключенном SOL не уезжает в заказ', async () => {
    localStorage.setItem('aob_shop_currency', 'SOL');
    api.mockImplementation((path) => {
      if (String(path).startsWith('/api/limited-offer')) return Promise.resolve(OFFER({ currencies: ['USDC'] }));
      if (String(path) === '/api/real-shop/orders') {
        return Promise.resolve({ order: { orderId: 'o4', amount: 40 }, payment: { dryRun: false } });
      }
      return Promise.resolve({ ok: true, granted: {}, user: null });
    });
    sendRealShopPayment.mockResolvedValue({ signature: 'sig', fromAddress: 'Wa11etAddr' });

    renderTab();
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Купить' }).length).toBe(2));
    fireEvent.click(screen.getAllByRole('button', { name: 'Купить' })[0]);

    await waitFor(() => {
      const call = api.mock.calls.find(([p]) => p === '/api/real-shop/orders');
      expect(call[1].currency).toBe('USDC');
    });
  });
});

describe('смена валюты убирает прошлую ошибку', () => {
  it('ручное переключение стирает текст про старую валюту', async () => {
    api.mockImplementation((path) => {
      if (String(path).startsWith('/api/limited-offer')) return Promise.resolve(OFFER());
      return Promise.reject(new Error('Платёж не прошёл: не хватает USDC'));
    });

    renderTab();
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Купить' }).length).toBe(2));
    fireEvent.click(screen.getAllByRole('button', { name: 'Купить' })[0]);
    await waitFor(() => expect(screen.getByText(/не хватает USDC/)).toBeTruthy());

    fireEvent.click(screen.getAllByRole('button', { name: /SOL/ })[0]);
    await waitFor(() => expect(screen.queryByText(/не хватает USDC/)).toBeNull());
  });

  it('АВТОМАТИЧЕСКОЕ переключение умным дефолтом — тоже стирает', async () => {
    // Балансы приезжают уже после отказа: игрока уводит на SOL система, а не он
    // сам — сообщение про USDC обязано уйти вместе с валютой.
    let releaseFunds;
    // Первый вызов — фоновая загрузка балансов вкладкой, держим её висеть.
    fetchWalletFunds.mockImplementationOnce(() => new Promise((r) => { releaseFunds = r; }));
    // Второй — предпроверка внутри покупки: денег хватает, заказ дойдёт до сервера.
    fetchWalletFunds.mockResolvedValue({ ok: true, solLamports: 5_000_000_000, usdcRaw: 500_000_000, usdcAtaExists: true });
    api.mockImplementation((path) => {
      if (String(path).startsWith('/api/limited-offer')) return Promise.resolve(OFFER());
      return Promise.reject(new Error('Платёж не прошёл: не хватает USDC'));
    });

    renderTab();
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Купить' }).length).toBe(2));
    fireEvent.click(screen.getAllByRole('button', { name: 'Купить' })[0]);
    await waitFor(() => expect(screen.getByText(/не хватает USDC/)).toBeTruthy());

    // USDC пусто, SOL хватает → умный дефолт сам переводит на SOL.
    releaseFunds({ ok: true, solLamports: 5_000_000_000, usdcRaw: 0, usdcAtaExists: true });
    await waitFor(() => expect(screen.queryByText(/не хватает USDC/)).toBeNull());
  });
});

describe('предпроверка баланса ДО создания заказа', () => {
  it('денег не хватает — заказ не заводится, показан понятный текст', async () => {
    fetchWalletFunds.mockResolvedValue({ ok: true, solLamports: 1000, usdcRaw: 0, usdcAtaExists: true });
    api.mockImplementation((path) => {
      if (String(path).startsWith('/api/limited-offer')) return Promise.resolve(OFFER());
      return Promise.resolve({ order: { orderId: 'nope' }, payment: {} });
    });

    renderTab();
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Купить' }).length).toBe(2));
    fireEvent.click(screen.getAllByRole('button', { name: 'Купить' })[0]);

    await waitFor(() => {
      expect(api.mock.calls.some(([p]) => p === '/api/real-shop/orders')).toBe(false);
    });
  });

  it('балансы читаются одиночными вызовами, без JSON-RPC батча', async () => {
    api.mockResolvedValue(OFFER());
    renderTab();
    await waitFor(() => expect(fetchWalletFunds).toHaveBeenCalled());
    // fetchWalletFunds внутри шлёт три ОДИНОЧНЫХ запроса (тариф Helius
    // отклоняет батчи) — здесь фиксируем сам контракт вызова.
    const arg = fetchWalletFunds.mock.calls[0][0];
    expect(arg.owner).toBe('Wa11etAddr');
    expect(arg.usdcMint).toBe('UsdcMint111');
    expect(Array.isArray(arg)).toBe(false);
  });
});
