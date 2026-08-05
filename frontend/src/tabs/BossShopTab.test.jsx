/**
 * Экран обменника осколков (1.9.65).
 *
 * Проверяем то, из-за чего игрок теряет валюту: подтверждение обязано
 * появляться ДО списания, показывать честный остаток и уходить в сервер ровно
 * один раз. Цены и лимиты экран не считает — он их только показывает, поэтому
 * тест кормит его серверной выдачей.
 */
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';

const apiMock = vi.fn();
vi.mock('../utils/api.js', () => ({ api: (...a) => apiMock(...a) }));
vi.mock('../i18n', () => ({
  useI18n: () => ({
    // Возвращаем ключ и подставленные значения — тест смотрит на данные,
    // а не на конкретные формулировки перевода.
    t: (key, vars) => (vars ? `${key}:${Object.values(vars).join(',')}` : key),
  }),
}));

import BossShopTab from './BossShopTab';

const SHOP = {
  currency: 'world_boss_shard',
  shards: 500,
  resetAt: Date.now() + 3 * 86_400_000,
  lots: [
    { id: 'temper_core', kind: 'material', key: 'temper_core', amount: 1, cost: 120, limit: 5, left: 5, affordable: true },
    { id: 'summon_card', kind: 'resource', key: 'summonCards', amount: 1, cost: 100, limit: 3, left: 0, affordable: false },
  ],
};

beforeEach(() => {
  apiMock.mockReset();
  apiMock.mockResolvedValue({ shop: SHOP });
});

describe('обменник осколков', () => {
  it('показывает витрину, которую отдал сервер', async () => {
    render(<BossShopTab userId="u1" />);
    await waitFor(() => expect(screen.getByText('bossShop.lot.temper_core:1')).toBeTruthy());
    // Цена приходит с сервера и выводится как есть.
    expect(screen.getByText('120')).toBeTruthy();
  });

  it('раскупленный лот нельзя купить', async () => {
    render(<BossShopTab userId="u1" />);
    await waitFor(() => expect(screen.getByText('bossShop.lot.summon_card:1')).toBeTruthy());
    const soldBtn = screen.getByText('bossShop.soldOut').closest('button');
    expect(soldBtn.disabled).toBe(true);
  });

  it('покупка идёт ТОЛЬКО после подтверждения и показывает честный остаток', async () => {
    render(<BossShopTab userId="u1" />);
    await waitFor(() => expect(screen.getByText('bossShop.lot.temper_core:1')).toBeTruthy());

    fireEvent.click(screen.getByText('120').closest('button'));

    // Окно подтверждения: что берут, сколько спишется, сколько останется.
    expect(screen.getByText('bossShop.confirmTitle')).toBeTruthy();
    expect(screen.getByText('380')).toBeTruthy();     // 500 − 120, считает экран
    // До подтверждения в сервер ушёл только запрос витрины.
    expect(apiMock.mock.calls.filter((c) => String(c[0]).includes('/shop/buy'))).toHaveLength(0);

    apiMock.mockResolvedValueOnce({ shop: { ...SHOP, shards: 380 }, user: {}, granted: {} });
    fireEvent.click(screen.getByText('bossShop.doExchange'));

    await waitFor(() => {
      const buys = apiMock.mock.calls.filter((c) => String(c[0]).includes('/shop/buy'));
      expect(buys).toHaveLength(1);
      expect(buys[0][1]).toMatchObject({ userId: 'u1', lotId: 'temper_core', qty: 1 });
    });
  });

  it('отмена закрывает окно и ничего не покупает', async () => {
    render(<BossShopTab userId="u1" />);
    await waitFor(() => expect(screen.getByText('bossShop.lot.temper_core:1')).toBeTruthy());
    fireEvent.click(screen.getByText('120').closest('button'));
    fireEvent.click(screen.getByText('common.cancel'));
    await waitFor(() => expect(screen.queryByText('bossShop.confirmTitle')).toBeNull());
    expect(apiMock.mock.calls.filter((c) => String(c[0]).includes('/shop/buy'))).toHaveLength(0);
  });

  it('отказ сервера показывается человеческим текстом', async () => {
    render(<BossShopTab userId="u1" />);
    await waitFor(() => expect(screen.getByText('bossShop.lot.temper_core:1')).toBeTruthy());
    fireEvent.click(screen.getByText('120').closest('button'));
    apiMock.mockRejectedValueOnce({ code: 'NOT_ENOUGH_SHARDS' });
    fireEvent.click(screen.getByText('bossShop.doExchange'));
    await waitFor(() => expect(screen.getByText('bossShop.errNotEnough')).toBeTruthy());
  });
});
