import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('../utils/api', () => ({ api: vi.fn(() => Promise.resolve({})) }));

import { api } from '../utils/api';
import { I18nProvider } from '../i18n';
import { InfoProvider } from '../components/InfoTooltip';
import MarketTab from './MarketTab';

/**
 * Рынок игроков (1.9.84, макет market-v1).
 *
 * Правила задал владелец: замок 10, герои от одной звезды и только легендарки
 * с мификами, экипировка только легендарная, 500K за выставление, 10% с
 * продажи, место 1M золота на 7 дней.
 *
 * Главное, что держат тесты: экран НЕ считает эти правила сам, а рисует
 * присланные сервером. Пороги и проценты в этом проекте уже дважды расходились
 * именно из-за второй копии на клиенте.
 */
const CONFIG = {
  minCastleLevel: 10,
  listingFeeGold: 500000,
  saleCommissionPct: 0.1,
  slot: { priceGold: 1000000, days: 7, max: 10, free: 1 },
  heroRarities: ['legendary', 'mythic'],
  heroMinStars: 1,
  heroMinStarsByRarity: { legendary: 2, mythic: 1 },
  requiresUntouchedHero: true,
  equipmentRarities: ['legendary'],
  materialsEnabled: false,
  // По умолчанию в тестах торговля ВКЛЮЧЕНА: так проверяются пороги и покупка.
  // Закрытие до сезона — отдельный блок ниже.
  tradingEnabled: true,
  opensInSeason: 1,
  castleReady: true,
  access: { allowed: true, code: null, error: null },
  castleLevel: 12,
  slots: { total: 1, purchased: 0 },
};

const wrap = (node) => render(
  <I18nProvider initialLocale="ru"><InfoProvider>{node}</InfoProvider></I18nProvider>,
);

function setup({ cfg = CONFIG, gold = 5_000_000, ...props } = {}) {
  api.mockImplementation((path) => (String(path).startsWith('/api/market/config')
    ? Promise.resolve(cfg)
    : Promise.resolve({})));
  return wrap(
    <MarketTab userId="u1" user={{ resources: { gold } }} {...props} />,
  );
}

describe('рынок: правила приходят с сервера', () => {
  beforeEach(() => { api.mockReset(); });

  it('экран спрашивает конфиг, а не считает пороги сам', async () => {
    setup();
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/market/config/u1'));
  });

  it('комиссии показаны обе и ровно те, что прислал сервер', async () => {
    setup();
    await waitFor(() => expect(screen.getByText('10%')).toBeTruthy());
    expect(screen.getByText(/500/)).toBeTruthy();
  });

  it('цена места и срок — из конфига', async () => {
    const { container } = setup();
    await waitFor(() => expect(container.querySelector('.market-slots__buy')).toBeTruthy());
    expect(container.querySelector('.market-slots__buy').textContent).toMatch(/7/);
  });
});

describe('рынок: порог по замку', () => {
  beforeEach(() => { api.mockReset(); });

  it('до 10 уровня показывает замок и ТЕКУЩИЙ уровень игрока', async () => {
    // Без текущего уровня «откроется на 10-м» не говорит, сколько осталось.
    setup({ cfg: { ...CONFIG, castleLevel: 4, castleReady: false, access: { allowed: false, code: 'MARKET_CASTLE_TOO_LOW', error: 'x' } } });
    await waitFor(() => expect(screen.getByText(/откроется на 10/i)).toBeTruthy());
    expect(screen.getByText(/у вас 4 уровень/i)).toBeTruthy();
  });

  it('запертому игроку кнопка покупки места недоступна', async () => {
    const { container } = setup({
      cfg: { ...CONFIG, castleLevel: 4, castleReady: false, access: { allowed: false, code: 'MARKET_CASTLE_TOO_LOW', error: 'x' } },
    });
    await waitFor(() => expect(container.querySelector('.market-slots__buy')).toBeTruthy());
    expect(container.querySelector('.market-slots__buy').disabled).toBe(true);
  });

  it('открытому — доступна', async () => {
    const { container } = setup();
    await waitFor(() => expect(container.querySelector('.market-slots__buy')).toBeTruthy());
    expect(container.querySelector('.market-slots__buy').disabled).toBe(false);
  });
});

describe('рынок: три категории', () => {
  beforeEach(() => { api.mockReset(); });

  it('вкладки герои, экипировка и материалы', async () => {
    const { container } = setup();
    await waitFor(() => expect(container.querySelectorAll('.market-tab-btn').length).toBe(3));
    expect([...container.querySelectorAll('.market-tab-btn')].map((b) => b.textContent))
      .toEqual(['Герои', 'Экипировка', 'Материалы']);
  });

  it('у каждой вкладки своё правило, что продаётся', async () => {
    const { container } = setup();
    await waitFor(() => expect(container.querySelector('.market-rule')).toBeTruthy());
    // Пороги по звёздам РАЗНЫЕ (легендарки от 2★, мифики от 1★) — это защита
    // от мультов, и подпись обязана называть оба числа, а не одно на всех.
    const heroesRule = container.querySelector('.market-rule').textContent;
    expect(heroesRule).toMatch(/легендарные от 2/i);
    expect(heroesRule).toMatch(/мифические от 1/i);
    expect(heroesRule).toMatch(/без прокачки/i);

    fireEvent.click(screen.getByText('Экипировка'));
    expect(container.querySelector('.market-rule').textContent).toMatch(/легендарные/i);
    expect(container.querySelector('.market-rule').textContent).not.toMatch(/мифические/i);
  });

  it('материалы честно помечены выключенными, а не пустой витриной', async () => {
    // Материалов в игре пока 31 штука на 229 игроков — обещать торговлю нельзя.
    const { container } = setup();
    await waitFor(() => expect(container.querySelector('.market-board')).toBeTruthy());
    fireEvent.click(screen.getByText('Материалы'));
    expect(container.querySelector('.market-board__title').textContent).toMatch(/выключена/i);
  });
});

describe('рынок: покупка торгового места', () => {
  beforeEach(() => { api.mockReset(); });

  it('не хватает золота — кнопка заблокирована и сказано, сколько не хватает', async () => {
    const { container } = setup({ gold: 400_000 });
    await waitFor(() => expect(container.querySelector('.market-slots__buy')).toBeTruthy());
    expect(container.querySelector('.market-slots__buy').disabled).toBe(true);
    expect(container.querySelector('.market-slots__warn').textContent).toMatch(/600/);
  });

  it('покупка уходит на сервер и обновляет профиль игрока', async () => {
    const onUserUpdate = vi.fn();
    const bought = {
      market: { ...CONFIG, slots: { total: 2, purchased: 1 } },
      user: { resources: { gold: 4_000_000 } },
    };
    api.mockImplementation((path) => (String(path).startsWith('/api/market/config')
      ? Promise.resolve(CONFIG)
      : Promise.resolve(bought)));
    const { container } = wrap(
      <MarketTab userId="u1" user={{ resources: { gold: 5_000_000 } }} onUserUpdate={onUserUpdate} />,
    );
    await waitFor(() => expect(container.querySelector('.market-slots__buy')).toBeTruthy());
    fireEvent.click(container.querySelector('.market-slots__buy'));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/market/slot/buy', { userId: 'u1' }));
    await waitFor(() => expect(onUserUpdate).toHaveBeenCalledWith(bought.user));
    expect(container.querySelector('.market-slots__count b').textContent).toBe('2 / 10');
  });

  it('упавший конфиг не роняет вкладку', async () => {
    api.mockImplementation(() => Promise.reject(new Error('offline')));
    const { container } = wrap(<MarketTab userId="u1" user={{ resources: { gold: 0 } }} />);
    await waitFor(() => expect(container.querySelector('.market-tabs')).toBeTruthy());
    expect(container.querySelector('.market-fees')).toBeNull();
  });
});

describe('рынок закрыт до 1 сезона', () => {
  beforeEach(() => { api.mockReset(); });

  const CLOSED = {
    ...CONFIG,
    tradingEnabled: false,
    access: { allowed: false, code: 'MARKET_CLOSED_UNTIL_SEASON', error: 'Торговля откроется в 1 сезоне' },
  };

  it('показывает сезон, а не порог по замку', async () => {
    // «Качай замок» для того, чего ещё нет, только сбивает с толку.
    setup({ cfg: CLOSED });
    await waitFor(() => expect(screen.getByText(/откроется в 1 сезоне/i)).toBeTruthy());
    expect(screen.queryByText(/откроется на 10 уровне/i)).toBeNull();
  });

  it('но условие по замку всё равно названо', async () => {
    // Игрок должен знать оба условия сразу, а не узнавать про второе потом.
    setup({ cfg: CLOSED });
    await waitFor(() => expect(screen.getByText(/замок уже подходит/i)).toBeTruthy());
  });

  it('кнопки покупки лотов заблокированы', async () => {
    api.mockImplementation((path) => {
      if (String(path).startsWith('/api/market/config')) return Promise.resolve(CLOSED);
      if (String(path).startsWith('/api/market/listings')) {
        return Promise.resolve({ listings: [{
          id: 'l1', category: 'heroes', itemId: 'h1', price: 10, sellerName: 'Zevs',
          snapshot: { templateId: 't', name: 'Герой', rarity: 'legendary', stars: 3, level: 40 },
        }] });
      }
      return Promise.resolve({});
    });
    const { container } = wrap(<MarketTab userId="u1" user={{ resources: { gold: 0 } }} />);
    await waitFor(() => expect(container.querySelector('.market-lot__buy')).toBeTruthy());
    expect(container.querySelector('.market-lot__buy').disabled).toBe(true);
  });
});
