import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

/**
 * Экраны денежного пути, которые не рендерились НИ В ОДНОМ тесте. Поломка в
 * любом из них видна игроку в худший момент: модалка успеха открывается сразу
 * после списания средств — если она падает, игрок видит «Раздел временно
 * недоступен» с уже оплаченного кошелька и идёт в поддержку, хотя товар выдан.
 *
 * Именно так тихо сломался RealShopPanel при выносе общего кода: весь сьют был
 * зелёным, потому что рендера не было (см. RealShopPanel.smoke.test.jsx).
 */
import RealShopPurchaseSuccess from './RealShopPurchaseSuccess';
import RealShopRewardPopover from './RealShopRewardPopover';
import { I18nProvider } from '../i18n';

const PRODUCT = {
  productId: 'diamonds_small',
  name: 'Горсть кристаллов',
  category: 'diamonds',
  paymentType: 'crypto',
  finalPriceUsd: 5,
  reward: { crystals: 200, gold: 1000 },
};

const wrap = (node) => render(<I18nProvider initialLocale="ru">{node}</I18nProvider>);

describe('экраны после оплаты рисуются', () => {
  it('модалка успеха: товар, валюта и выданное', () => {
    wrap(
      <RealShopPurchaseSuccess
        product={PRODUCT}
        granted={{ crystals: 200, gold: 1000 }}
        currency="SOL"
        paidAmount={0.068}
        signature="5xSig"
        notice={null}
        onNavigate={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText(/Горсть кристаллов/)).toBeTruthy();
  });

  it('модалка успеха не падает на пустой выдаче', () => {
    // granted может прийти пустым, если заказ подтверждён, а начисление
    // отражено только в профиле — экран всё равно обязан открыться.
    wrap(
      <RealShopPurchaseSuccess
        product={PRODUCT} granted={null} currency="USDC" paidAmount={5}
        signature={null} notice={null} onNavigate={vi.fn()} onClose={vi.fn()}
      />,
    );
    expect(screen.getByText(/Горсть кристаллов/)).toBeTruthy();
  });

  it('поповер состава награды', () => {
    wrap(<RealShopRewardPopover product={PRODUCT} onClose={vi.fn()} />);
    expect(document.body.textContent.length).toBeGreaterThan(0);
  });
});
