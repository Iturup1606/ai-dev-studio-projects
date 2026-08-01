import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';

const api = vi.fn();
vi.mock('../utils/api', async () => {
  const actual = await vi.importActual('../utils/api');
  return { ...actual, api: (...args) => api(...args) };
});
vi.mock('../hooks/useMainnetWallet', () => ({ useMainnetWallet: () => ({ connected: false }) }));

import LimitedOfferTab from './LimitedOfferTab';
import { I18nProvider } from '../i18n';

/**
 * Акция «Мифики дня» (1.9.37, заказ владельца): три мифика, 120 зачёркнуто и
 * 60, скидка 50%, сутки на всё, лимит три покупки одного героя. Пока тумблер в
 * админке выключен, сервер не присылает блок — раздел его не рисует.
 */

const HEROES = [
  { heroId: 'abyssal_crown_leviathan', productId: 'offer_d12_abyssal_crown_leviathan', bought: 0 },
  { heroId: 'crimson_throne_warden', productId: 'offer_d12_crimson_throne_warden', bought: 1 },
  { heroId: 'void_harbinger', productId: 'offer_d12_void_harbinger', bought: 3 },
];

function payload(mythicOffer) {
  return {
    dryRun: true,
    offer: {
      weekId: 3, endAt: Date.now() + 3 * 86400000, priceUsd: 30, anchorUsd: 60,
      discountPercent: 50, purchaseLimit: 1, heroes: [],
    },
    mythicOffer,
    contest: {
      name: 'blood_rally', monthId: 1, endAt: Date.now() + 86400000, myRefs: 0,
      prizes: [], leaderboard: [], requirement: { lordLevel: 6, wins: 5 },
    },
  };
}

function renderTab() {
  return render(
    <I18nProvider initialLocale="ru">
      <LimitedOfferTab userId="u1" onUserUpdate={() => {}} />
    </I18nProvider>,
  );
}

describe('Мифики дня — витрина акции', () => {
  beforeEach(() => { api.mockReset(); });

  it('акция выключена — блока в разделе нет', async () => {
    api.mockResolvedValue(payload(null));
    renderTab();
    await waitFor(() => expect(api).toHaveBeenCalled());
    expect(screen.queryByText(/Мифики дня/)).toBeNull();
  });

  it('акция включена — три героя, зачёркнутые $120 и цена $60, скидка 50%', async () => {
    api.mockResolvedValue(payload({
      dayId: 12, endAt: Date.now() + 86400000, priceUsd: 60, anchorUsd: 120,
      discountPercent: 50, purchaseLimit: 3, heroes: HEROES,
    }));
    const { container } = renderTab();
    await waitFor(() => expect(screen.getByText(/Мифики дня/)).toBeTruthy());

    const section = container.querySelector('.lo-section--mythic');
    expect(section).toBeTruthy();
    expect(section.querySelectorAll('.lo-card--mythic').length).toBe(3);
    expect(section.textContent).toMatch(/\$120/);
    expect(section.textContent).toMatch(/\$60/);
    expect(section.textContent).toMatch(/−50%/);
  });

  it('лимит показывает остаток, исчерпавший героя купить нельзя', async () => {
    api.mockResolvedValue(payload({
      dayId: 12, endAt: Date.now() + 86400000, priceUsd: 60, anchorUsd: 120,
      discountPercent: 50, purchaseLimit: 3, heroes: HEROES,
    }));
    const { container } = renderTab();
    await waitFor(() => expect(screen.getByText(/Мифики дня/)).toBeTruthy());

    const cards = container.querySelectorAll('.lo-card--mythic');
    // 0 покупок → осталось 3, кнопка активна.
    expect(cards[0].textContent).toMatch(/3 из 3/);
    expect(cards[0].querySelector('.lo-card__buy').disabled).toBe(false);
    // 1 покупка → осталось 2.
    expect(cards[1].textContent).toMatch(/2 из 3/);
    // 3 покупки → лимит исчерпан, кнопка выключена.
    expect(cards[2].textContent).toMatch(/0 из 3/);
    expect(cards[2].querySelector('.lo-card__buy').disabled).toBe(true);
  });
});
