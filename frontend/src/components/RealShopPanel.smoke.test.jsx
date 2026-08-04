import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

/**
 * Денежный экран не имел НИ ОДНОГО теста, который бы его отрисовал: вынос
 * общего кода в CurrencyChoice/payProblemText снёс заодно константы
 * SECTION_ORDER и SECTION_BANNER, весь сьют остался зелёным, а магазин падал в
 * error boundary («Раздел временно недоступен») — это увидел только живой
 * прогон в браузере.
 *
 * Смысл теста: панель обязана отрисоваться целиком — секции, строка товара,
 * выбор валюты — на минимальном каталоге.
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

import RealShopPanel from './RealShopPanel';
import { I18nProvider } from '../i18n';

const CATALOG = {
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
    {
      productId: 'diamonds_small', name: 'Горсть кристаллов', category: 'diamonds',
      paymentType: 'crypto', finalPriceUsd: 5, priceUsd: 5, reward: { crystals: 200 },
    },
  ],
};

beforeEach(() => {
  localStorage.clear();
  api.mockReset();
  api.mockImplementation((path) => {
    if (String(path) === '/api/real-shop/catalog') return Promise.resolve(CATALOG);
    return Promise.resolve({ orders: [] });
  });
});

describe('RealShopPanel — панель вообще рисуется', () => {
  it('секции, товары и выбор валюты на месте (без падения в error boundary)', async () => {
    render(
      <I18nProvider initialLocale="ru">
        <RealShopPanel userId="u1" onUserUpdate={() => {}} lordLevel={5} />
      </I18nProvider>,
    );

    await waitFor(() => expect(screen.getByText('Стартовый набор')).toBeTruthy());
    expect(screen.getByText('Горсть кристаллов')).toBeTruthy();
    // Оба товара крипто-платные → у каждого пара кнопок валюты.
    expect(screen.getAllByRole('button', { name: /USDC/ }).length).toBe(2);
    expect(screen.getAllByRole('button', { name: /SOL/ }).length).toBe(2);
  });
});
