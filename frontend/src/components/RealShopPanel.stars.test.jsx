import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

/**
 * isTG() ветвление в RealShopPanel: внутри Telegram витрина должна грузиться
 * с /catalog/stars и показывать цену в Stars (⭐), а не крипто-каталог.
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

const isTGMock = vi.fn(() => false);
vi.mock('../platform', () => ({
  isTG: () => isTGMock(),
  openStarsInvoice: vi.fn(),
}));

import RealShopPanel from './RealShopPanel';
import { I18nProvider } from '../i18n';

const CRYPTO_CATALOG = {
  enabled: true,
  paymentsReady: true,
  dryRun: false,
  minLordLevel: 3,
  currencies: ['USDC', 'SOL'],
  usdcMint: 'UsdcMint111',
  solUsdPrice: 100,
  products: [
    {
      productId: 'starter_pack', name: 'Стартовый набор', category: 'starter',
      paymentType: 'crypto', finalPriceUsd: 10, priceUsd: 10, reward: { crystals: 500 },
    },
  ],
};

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

beforeEach(() => {
  localStorage.clear();
  isTGMock.mockReset();
  api.mockReset();
});

describe('RealShopPanel — isTG() ветвление', () => {
  it('вне Telegram: грузит /api/real-shop/catalog, крипто-цена в $', async () => {
    isTGMock.mockReturnValue(false);
    api.mockImplementation((path) => {
      if (String(path) === '/api/real-shop/catalog') return Promise.resolve(CRYPTO_CATALOG);
      if (String(path) === '/api/real-shop/catalog/stars') return Promise.reject(new Error('must not be called'));
      return Promise.resolve({ orders: [] });
    });

    render(
      <I18nProvider initialLocale="ru">
        <RealShopPanel userId="u1" onUserUpdate={() => {}} lordLevel={5} />
      </I18nProvider>,
    );

    await waitFor(() => expect(screen.getByText('Стартовый набор')).toBeTruthy());
    expect(screen.queryByText('⭐')).toBeNull();
  });

  it('внутри Telegram: грузит /api/real-shop/catalog/stars, цена в Stars (⭐)', async () => {
    isTGMock.mockReturnValue(true);
    api.mockImplementation((path) => {
      if (String(path) === '/api/real-shop/catalog/stars') return Promise.resolve(STARS_CATALOG);
      if (String(path) === '/api/real-shop/catalog') return Promise.reject(new Error('must not be called'));
      return Promise.resolve({ orders: [] });
    });

    render(
      <I18nProvider initialLocale="ru">
        <RealShopPanel userId="u1" onUserUpdate={() => {}} lordLevel={5} />
      </I18nProvider>,
    );

    await waitFor(() => expect(screen.getByText('130 Алмазов')).toBeTruthy());
    expect(screen.getByText('⭐')).toBeTruthy();
    expect(screen.getByText('100')).toBeTruthy();
    // Крипто-специфичный UI (валюта/курс) не должен рендериться в TG-режиме.
    expect(screen.queryByRole('button', { name: /USDC/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /SOL/ })).toBeNull();
  });

  it('внутри Telegram: подзаголовок и лейбл секции алмазов — про Stars, без USDC/SOL', async () => {
    isTGMock.mockReturnValue(true);
    api.mockImplementation((path) => {
      if (String(path) === '/api/real-shop/catalog/stars') return Promise.resolve(STARS_CATALOG);
      if (String(path) === '/api/real-shop/catalog') return Promise.reject(new Error('must not be called'));
      return Promise.resolve({ orders: [] });
    });

    render(
      <I18nProvider initialLocale="ru">
        <RealShopPanel userId="u1" onUserUpdate={() => {}} lordLevel={5} />
      </I18nProvider>,
    );

    await waitFor(() => expect(screen.getByText('130 Алмазов')).toBeTruthy());
    expect(screen.getByText('Стартовые наборы и алмазы — Stars ⭐ · остальное — алмазы в игре')).toBeTruthy();
    expect(screen.getByText('Алмазы · за Stars ⭐')).toBeTruthy();
    expect(screen.queryByText(/USDC\/SOL/)).toBeNull();
  });

  it('вне Telegram: подзаголовок и лейбл секции алмазов — прежние, про USDC/SOL', async () => {
    isTGMock.mockReturnValue(false);
    api.mockImplementation((path) => {
      if (String(path) === '/api/real-shop/catalog') return Promise.resolve({
        ...CRYPTO_CATALOG,
        products: [
          ...CRYPTO_CATALOG.products,
          {
            productId: 'diamonds_100', name: '130 Алмазов', category: 'diamonds',
            paymentType: 'crypto', finalPriceUsd: 1.3, priceUsd: 1.3,
            reward: { crystals: 130 },
          },
        ],
      });
      if (String(path) === '/api/real-shop/catalog/stars') return Promise.reject(new Error('must not be called'));
      return Promise.resolve({ orders: [] });
    });

    render(
      <I18nProvider initialLocale="ru">
        <RealShopPanel userId="u1" onUserUpdate={() => {}} lordLevel={5} />
      </I18nProvider>,
    );

    await waitFor(() => expect(screen.getByText('Стартовый набор')).toBeTruthy());
    expect(screen.getByText('Стартовые наборы и алмазы — USDC/SOL · остальное — алмазы в игре')).toBeTruthy();
    expect(screen.getByText('Алмазы · за USDC/SOL')).toBeTruthy();
    expect(screen.queryByText(/Stars ⭐/)).toBeNull();
  });
});
