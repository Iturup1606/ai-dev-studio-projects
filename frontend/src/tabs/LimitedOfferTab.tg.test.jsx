import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

/**
 * isTG() ветвление в LimitedOfferTab: внутри Telegram крипто-покупка героев
 * (недельные легендарки и мифики дня) не рендерится — у лимит-офферов нет
 * starsPrice. Бесплатный реферальный конкурс «Кровавый Призыв» остаётся,
 * вместо секции покупки — заглушка «Доступно на сайте».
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

const isTGMock = vi.fn(() => true);
vi.mock('../platform', () => ({
  isTG: () => isTGMock(),
  openStarsInvoice: vi.fn(),
}));

import LimitedOfferTab from './LimitedOfferTab';
import { I18nProvider } from '../i18n';

const DATA = {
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
  contest: {
    name: 'blood_rally', monthId: 1, endAt: Date.now() + 86400000, myRefs: 0,
    prizes: [], leaderboard: [], requirement: { lordLevel: 6, wins: 5 },
  },
  commissionPct: 5,
  dryRun: false,
  currencies: ['USDC', 'SOL'],
  usdcMint: 'UsdcMint111',
  solUsdPrice: 100,
};

beforeEach(() => {
  localStorage.clear();
  isTGMock.mockReset();
  api.mockReset();
  api.mockImplementation(() => Promise.resolve(DATA));
});

describe('LimitedOfferTab — isTG() ветвление', () => {
  it('внутри Telegram: покупка не рендерится, конкурс и заглушка — на месте', async () => {
    isTGMock.mockReturnValue(true);
    render(
      <I18nProvider initialLocale="ru">
        <LimitedOfferTab userId="u1" onInvite={() => {}} onUserUpdate={() => {}} />
      </I18nProvider>,
    );

    await waitFor(() => expect(screen.getByText('Кровавый Призыв')).toBeTruthy());
    // Заглушка вместо секции покупки.
    expect(screen.getByText(/ageofblood\.net/)).toBeTruthy();
    // Ни недельных легендарок, ни мификов, ни крипто-кнопок.
    expect(screen.queryByText('Легендарка недели')).toBeNull();
    expect(screen.queryByText('Мифики дня')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Купить' })).toBeNull();
    expect(screen.queryByText(/USDC/)).toBeNull();
    expect(screen.queryByText(/SOL/)).toBeNull();
  });

  it('вне Telegram: недельные легендарки и мифики рендерятся как раньше', async () => {
    isTGMock.mockReturnValue(false);
    render(
      <I18nProvider initialLocale="ru">
        <LimitedOfferTab userId="u1" onInvite={() => {}} onUserUpdate={() => {}} />
      </I18nProvider>,
    );

    await waitFor(() => expect(screen.getByText('Легендарка недели')).toBeTruthy());
    expect(screen.getByText('Мифики дня')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Купить' }).length).toBe(2);
    expect(screen.getByText('Кровавый Призыв')).toBeTruthy();
    expect(screen.queryByText(/ageofblood\.net/)).toBeNull();
  });
});
