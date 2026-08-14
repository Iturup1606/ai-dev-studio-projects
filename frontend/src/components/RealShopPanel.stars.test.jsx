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

// feat/tg-stars-full-catalog: starsPrice расширен на весь каталог (17
// товаров, 7 небазовых категорий) — sectionLabel() должен брать <id>Tg-лейбл
// для каждой из них, а не только для diamonds.
const FULL_STARS_CATALOG = {
  catalogVersion: 1,
  products: [
    {
      productId: 'starter_epic_bundle', name: 'Эпический старт', category: 'starter',
      paymentType: 'crypto', finalPriceUsd: 12, priceUsd: 12, starsPrice: 900,
      reward: { epicHero: true },
    },
    {
      productId: 'season_pass_standard', name: 'Стандартный боевой пропуск', category: 'season_pass',
      paymentType: 'crypto', finalPriceUsd: 10, priceUsd: 10, starsPrice: 750,
      reward: { battlePassPremium: true },
    },
    {
      productId: 'chest_epic', name: 'Эпический сундук босса', category: 'chests',
      paymentType: 'crypto', finalPriceUsd: 8, priceUsd: 8, starsPrice: 600,
      reward: { chests: { boss_epic_chest: 1 } },
    },
    {
      productId: 'resources_starter', name: 'Стартовый набор ресурсов', category: 'resources',
      paymentType: 'crypto', finalPriceUsd: 4, priceUsd: 4, starsPrice: 300,
      reward: { gold: 1000000 },
    },
    {
      productId: 'vip_bundle', name: 'VIP-бандл', category: 'vip',
      paymentType: 'crypto', finalPriceUsd: 20, priceUsd: 20, starsPrice: 1550,
      reward: { vipCredit: 2500 },
    },
    {
      // Категория 'battle_pass' сейчас не занята ни одним реальным товаром
      // каталога (все пропуска идут под 'season_pass'), но SECTION_ORDER и
      // shop.cat её поддерживают — лейбл проверяем синтетическим фикстуром.
      productId: 'synthetic_battle_pass', name: 'Синтетический пропуск', category: 'battle_pass',
      paymentType: 'crypto', finalPriceUsd: 18, priceUsd: 18, starsPrice: 1400,
      reward: {},
    },
    {
      productId: 'cosmetic_arena_crown', name: 'Корона арены', category: 'cosmetics',
      paymentType: 'crypto', finalPriceUsd: 6, priceUsd: 6, starsPrice: 450,
      reward: { cosmeticId: 'arena_crown' },
    },
    {
      productId: 'founder_pack', name: 'Founder Pack', category: 'founder',
      paymentType: 'crypto', finalPriceUsd: 40, priceUsd: 40, starsPrice: 3100,
      reward: { crystals: 2000 },
    },
  ],
};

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

describe('RealShopPanel — Stars-лейблы для всех 7 небазовых категорий (feat/tg-stars-full-catalog)', () => {
  it('внутри Telegram: каждая секция берёт <id>Tg-лейбл — Stars ⭐, без USDC/SOL/алмазов-как-валюты/зашитых $', async () => {
    isTGMock.mockReturnValue(true);
    api.mockImplementation((path) => {
      if (String(path) === '/api/real-shop/catalog/stars') return Promise.resolve(FULL_STARS_CATALOG);
      if (String(path) === '/api/real-shop/catalog') return Promise.reject(new Error('must not be called'));
      return Promise.resolve({ orders: [] });
    });

    render(
      <I18nProvider initialLocale="ru">
        <RealShopPanel userId="u1" onUserUpdate={() => {}} lordLevel={5} />
      </I18nProvider>,
    );

    // Имя товара берётся из shop.products.founder_pack.name (i18n), не из
    // raw product.name с бэкенда — там осталось 'Founder Pack' по решению
    // владельца, но фронт переводит его в 'Набор основателя'.
    await waitFor(() => expect(screen.getByText('Набор основателя')).toBeTruthy());

    const expectedTgLabels = [
      'Стартовые наборы · за Stars ⭐',
      'Боевые пропуски · за Stars ⭐',
      'Сундуки · за Stars ⭐',
      'Ресурсы · за Stars ⭐',
      'VIP · за Stars ⭐',
      'Боевой пропуск · за Stars ⭐',
      'Косметика · за Stars ⭐',
      'Founder Pack · за Stars ⭐',
    ];
    for (const label of expectedTgLabels) {
      expect(screen.getByText(label), label).toBeTruthy();
    }

    // Старые формулировки для этих секций (крипто/алмазы-как-валюта/зашитые
    // $-цены) не должны остаться на экране — иначе игрок в Stars-режиме видит
    // враждебно неверную подпись валюты.
    expect(screen.queryByText('Сундуки · за алмазы')).toBeNull();
    expect(screen.queryByText('Ресурсы · за алмазы')).toBeNull();
    expect(screen.queryByText('VIP · за алмазы')).toBeNull();
    expect(screen.queryByText('Боевой пропуск · за алмазы')).toBeNull();
    expect(screen.queryByText('Косметика · за алмазы')).toBeNull();
    expect(screen.queryByText('Founder Pack · за алмазы')).toBeNull();
    expect(screen.queryByText(/стандартный \$10 \/ элитный \$18/)).toBeNull();
    expect(screen.queryByText(/USDC\/SOL/)).toBeNull();
  });

  it('вне Telegram: те же 7 категорий держат прежние (не-Tg) лейблы без изменений', async () => {
    isTGMock.mockReturnValue(false);
    const cryptoProducts = FULL_STARS_CATALOG.products.map(({ starsPrice, ...p }) => p);
    api.mockImplementation((path) => {
      if (String(path) === '/api/real-shop/catalog') return Promise.resolve({ ...CRYPTO_CATALOG, products: cryptoProducts });
      if (String(path) === '/api/real-shop/catalog/stars') return Promise.reject(new Error('must not be called'));
      return Promise.resolve({ orders: [] });
    });

    render(
      <I18nProvider initialLocale="ru">
        <RealShopPanel userId="u1" onUserUpdate={() => {}} lordLevel={5} />
      </I18nProvider>,
    );

    // Имя товара берётся из shop.products.founder_pack.name (i18n), не из
    // raw product.name с бэкенда — там осталось 'Founder Pack' по решению
    // владельца, но фронт переводит его в 'Набор основателя'.
    await waitFor(() => expect(screen.getByText('Набор основателя')).toBeTruthy());

    const expectedOldLabels = [
      'Стартовые наборы · за деньги',
      'Боевые пропуски · стандартный $10 / элитный $18',
      'Сундуки · за алмазы',
      'Ресурсы · за алмазы',
      'VIP · за алмазы',
      'Боевой пропуск · за алмазы',
      'Косметика · за алмазы',
      'Founder Pack · за алмазы',
    ];
    for (const label of expectedOldLabels) {
      expect(screen.getByText(label), label).toBeTruthy();
    }
    expect(screen.queryByText(/Stars ⭐/)).toBeNull();
  });
});
