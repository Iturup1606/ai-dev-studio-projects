import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

/**
 * Гейт !isTG() на крипто-вкладку Базара (кошелёк = Solana/USDC/SOL):
 * внутри Telegram вкладки «Кошелёк» нет и легаси-маршрут initialTab='wallet'
 * сворачивается на витрину; вне Telegram всё работает как раньше.
 */
const isTGMock = vi.fn(() => false);
vi.mock('../platform', () => ({
  isTG: () => isTGMock(),
}));

vi.mock('../components/RealShopPanel', () => ({
  default: () => <div data-testid="real-shop-panel" />,
}));
// Шапка с HelpButton требует InfoProvider — к гейту вкладок отношения не имеет.
vi.mock('../components/TabTitleRow', () => ({
  default: () => <div data-testid="tab-title-row" />,
}));
vi.mock('../components/ExchangePanel', () => ({
  default: () => <div data-testid="exchange-panel" />,
}));
vi.mock('./WalletTab', () => ({
  default: () => <div data-testid="wallet-tab" />,
}));

import ShopTab from './ShopTab';
import { I18nProvider } from '../i18n';

function renderShop(props = {}) {
  return render(
    <I18nProvider>
      <ShopTab userId="u1" resources={{ gold: 0, crystals: 0 }} {...props} />
    </I18nProvider>,
  );
}

describe('ShopTab (Базар) — гейт крипто-вкладки по платформе', () => {
  beforeEach(() => {
    isTGMock.mockReset().mockReturnValue(false);
  });

  it('вне Telegram: три вкладки, кошелёк доступен по клику', () => {
    renderShop();
    expect(screen.getByTestId('shop-tab-exchange')).toBeTruthy();
    expect(screen.getByTestId('shop-tab-store')).toBeTruthy();
    expect(screen.getByTestId('shop-tab-wallet')).toBeTruthy();
    // по умолчанию — витрина
    expect(screen.getByTestId('real-shop-panel')).toBeTruthy();
    expect(screen.queryByTestId('wallet-tab')).toBeNull();

    fireEvent.click(screen.getByTestId('shop-tab-wallet'));
    expect(screen.getByTestId('wallet-tab')).toBeTruthy();
    expect(screen.queryByTestId('real-shop-panel')).toBeNull();
  });

  it('вне Telegram: initialTab="wallet" открывает кошелёк сразу (легаси-маршрут)', () => {
    renderShop({ initialTab: 'wallet' });
    expect(screen.getByTestId('wallet-tab')).toBeTruthy();
  });

  it('внутри Telegram: вкладки кошелька нет, крипто-экран не рендерится', () => {
    isTGMock.mockReturnValue(true);
    renderShop();
    expect(screen.getByTestId('shop-tab-exchange')).toBeTruthy();
    expect(screen.getByTestId('shop-tab-store')).toBeTruthy();
    expect(screen.queryByTestId('shop-tab-wallet')).toBeNull();
    expect(screen.queryByTestId('wallet-tab')).toBeNull();
    expect(screen.getByTestId('real-shop-panel')).toBeTruthy();
  });

  it('внутри Telegram: initialTab="wallet" сворачивается на витрину, не на крипто', () => {
    isTGMock.mockReturnValue(true);
    renderShop({ initialTab: 'wallet' });
    expect(screen.queryByTestId('wallet-tab')).toBeNull();
    expect(screen.getByTestId('real-shop-panel')).toBeTruthy();
    expect(screen.getByTestId('shop-tab-store').getAttribute('aria-selected')).toBe('true');
  });
});
