import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';

vi.mock('../utils/api', async () => {
  const actual = await vi.importActual('../utils/api');
  return { ...actual, api: vi.fn(() => Promise.resolve({ deals: [], packs: [] })) };
});

import { api } from '../utils/api';
import GoldShopPanel from './GoldShopPanel';
import { I18nProvider } from '../i18n';

const STATUS = {
  deals: [
    {
      id: 'deal_wood', packId: 'wood_pack', discount: 0.2, dayKey: '2026-07-21',
      give: { wood: 5000 },
      price: { gold: 2400 }, originalPrice: { gold: 3000 },
    },
  ],
  packs: [
    { id: 'wood_pack', price: { gold: 3000 }, give: { wood: 5000 }, cooldownDays: 0, cooldownUntil: null },
    { id: 'hero_shards', price: { gold: 200000 }, give: { summonCards: 1 }, cooldownDays: 1, cooldownUntil: Date.now() + 3600000 },
    { id: 'xp_boost', price: { gold: 4000 }, give: { lordXp: 50 }, cooldownDays: 0, cooldownUntil: null },
  ],
};

function renderPanel({ resources = { gold: 100000 }, onBuy = vi.fn() } = {}) {
  return render(
    <I18nProvider initialLocale="ru">
      <GoldShopPanel userId="guest_90000001" resources={resources} onBuy={onBuy} />
    </I18nProvider>,
  );
}

describe('GoldShopPanel', () => {
  beforeEach(() => {
    api.mockResolvedValue(STATUS);
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });
  afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

  it('загружает статус магазина и рендерит пакеты и сделку дня', async () => {
    await act(async () => { renderPanel(); });
    expect(api).toHaveBeenCalledWith('/api/shop/status/guest_90000001');
    // «Мешок дерева» — и в сделке дня, и в каталоге.
    expect(screen.getAllByText('Мешок дерева').length).toBe(2);
    expect(screen.getByText('Карта призыва')).toBeInTheDocument();
    expect(screen.getByText('Сделки дня')).toBeInTheDocument();
    expect(screen.getByText('−20%')).toBeInTheDocument();
  });

  it('пакет на кулдауне недоступен для покупки', async () => {
    await act(async () => { renderPanel(); });
    const card = screen.getByText('Карта призыва').closest('.shop-card');
    const btn = card.querySelector('button');
    expect(btn.disabled).toBe(true);
    expect(btn.textContent).toContain('Доступно через');
  });

  it('кнопка неактивна, если не хватает ресурсов', async () => {
    await act(async () => { renderPanel({ resources: { gold: 100 } }); });
    // Каталожная карточка wood_pack (не сделка) — 3 000 золота при 100 на балансе.
    const catalogCard = screen.getAllByText('Мешок дерева')
      .map((el) => el.closest('.shop-card'))
      .find((card) => !card.classList.contains('shop-card--deal'));
    expect(catalogCard.querySelector('button').disabled).toBe(true);
  });

  it('покупка пакета: confirm → onBuy с packId, без dealId', async () => {
    const onBuy = vi.fn(() => Promise.resolve());
    await act(async () => { renderPanel({ onBuy }); });
    const cards = document.querySelectorAll('.shop-card');
    // Последняя секция — каталог; xp_boost без кулдауна и по карману.
    const xpCard = screen.getByText('Опыт лорда').closest('.shop-card');
    await act(async () => { fireEvent.click(xpCard.querySelector('button')); });
    expect(window.confirm).toHaveBeenCalled();
    expect(onBuy).toHaveBeenCalledWith({ id: 'xp_boost' }, null);
    expect(cards.length).toBeGreaterThan(0);
  });

  it('покупка сделки дня передаёт dealId', async () => {
    const onBuy = vi.fn(() => Promise.resolve());
    await act(async () => { renderPanel({ onBuy }); });
    const dealCard = document.querySelector('.shop-card--deal');
    await act(async () => { fireEvent.click(dealCard.querySelector('button')); });
    expect(onBuy).toHaveBeenCalledWith({ id: 'wood_pack' }, 'deal_wood');
  });

  it('отмена в confirm не вызывает покупку', async () => {
    window.confirm.mockReturnValue(false);
    const onBuy = vi.fn();
    await act(async () => { renderPanel({ onBuy }); });
    const xpCard = screen.getByText('Опыт лорда').closest('.shop-card');
    await act(async () => { fireEvent.click(xpCard.querySelector('button')); });
    expect(onBuy).not.toHaveBeenCalled();
  });
});
