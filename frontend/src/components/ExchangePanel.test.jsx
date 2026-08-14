// Обменник — первая вкладка Базара (1.9.89).
//
// Экран стережёт одно: он НИЧЕГО не считает сам. Курс, лимиты и рецепты
// приходят с сервера, и если завтра курс станет 3:1, интерфейс обязан
// показать 3:1 без правок здесь. Копии серверных формул на клиенте в этом
// проекте — главная причина багов «интерфейс врёт».
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('../utils/api.js', () => ({ api: vi.fn() }));
vi.mock('../utils/api', () => ({ api: vi.fn() }));

import { api } from '../utils/api';
import ExchangePanel from './ExchangePanel';
import { I18nProvider } from '../i18n';

const lot = (id, cost, gain, limit = 3) => ({ id, cost, gain, limit, left: limit });

const CONFIG = {
  rate: 2,
  resources: ['gold', 'wood', 'stone', 'iron'],
  daily: { cap: 500_000, left: 500_000 },
  recipes: [
    lot('gold', { gold: 200_000 }, { summonCards: 1 }),
    lot('surplus', { wood: 60_000, stone: 60_000, iron: 60_000 }, { summonCards: 1 }),
    lot('crystals', { gold: 1_000_000 }, { crystals: 100 }, 1),
    lot('bloodRubies', { gold: 1_000_000 }, { bloodRubies: 100 }, 2),
  ],
};

const RES = { gold: 500_000, wood: 400_000, stone: 100_000, iron: 100_000 };

const show = (over = {}) => render(
  <I18nProvider initialLocale="ru">
    <ExchangePanel
      userId="u1"
      resources={{ ...RES, ...(over.resources || {}) }}
      user={{ bloodRubies: over.bloodRubies ?? 0 }}
      onUserUpdate={vi.fn()}
    />
  </I18nProvider>,
);

beforeEach(() => {
  api.mockReset();
  api.mockImplementation((path) => {
    if (String(path).startsWith('/api/exchange/config')) return Promise.resolve(CONFIG);
    return Promise.resolve({ user: { id: 'u1' }, exchange: CONFIG });
  });
});

describe('обменник ресурсов', () => {
  it('курс показывается тот, что прислал сервер', async () => {
    api.mockImplementation((path) => (String(path).startsWith('/api/exchange/config')
      ? Promise.resolve({ ...CONFIG, rate: 3 })
      : Promise.resolve({})));
    show();
    await screen.findByTestId('exchange-panel');
    expect(screen.getByText(/курс 3 : 1/)).toBeTruthy();
  });

  it('«Всё» берёт минимум из склада и остатка лимита', async () => {
    // Лимит 60 000 при складе 400 000 — отдать можно только 60 000.
    api.mockImplementation((path) => (String(path).startsWith('/api/exchange/config')
      ? Promise.resolve({ ...CONFIG, daily: { ...CONFIG.daily, left: 60_000 } })
      : Promise.resolve({})));
    show();
    await screen.findByTestId('exchange-panel');
    fireEvent.click(screen.getByText('Всё'));
    const vals = [...document.querySelectorAll('.xchg-side__val b')].map((b) => b.textContent);
    expect(vals[0].replace(/\s/g, '')).toBe('60000');
    expect(vals[1].replace(/\s/g, '')).toBe('30000');
  });

  it('склад меньше лимита — отдаём столько, сколько есть', async () => {
    show({ resources: { wood: 5_000 } });
    await screen.findByTestId('exchange-panel');
    fireEvent.click(screen.getByText('Всё'));
    const vals = [...document.querySelectorAll('.xchg-side__val b')].map((b) => b.textContent);
    expect(vals[0].replace(/\s/g, '')).toBe('5000');
  });

  it('приёмник не может совпасть с источником', async () => {
    // Иначе сервер вернёт отказ, а игрок не поймёт, что нажал не то.
    show();
    await screen.findByTestId('exchange-panel');
    fireEvent.click(screen.getByTestId('xchg-from-gold'));
    const receiveRow = document.querySelectorAll('.xchg-row')[1];
    expect(receiveRow.textContent).not.toMatch(/Золото/);
  });

  it('обмен уходит на сервер с выбранной парой и количеством', async () => {
    show();
    await screen.findByTestId('exchange-panel');
    fireEvent.click(screen.getByText('50%'));
    fireEvent.click(screen.getByTestId('exchange-swap-btn'));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/exchange/swap', {
      userId: 'u1', from: 'wood', to: 'gold', amount: 200_000,
    }));
  });

  it('пустой обмен не нажимается', async () => {
    show();
    await screen.findByTestId('exchange-panel');
    expect(screen.getByTestId('exchange-swap-btn').disabled).toBe(true);
  });

  it('исчерпанный лимит объясняется словами, а не мёртвой кнопкой', async () => {
    api.mockImplementation((path) => (String(path).startsWith('/api/exchange/config')
      ? Promise.resolve({ ...CONFIG, daily: { ...CONFIG.daily, left: 0 } })
      : Promise.resolve({})));
    show();
    await screen.findByTestId('exchange-panel');
    expect(screen.getByText(/Суточный лимит обмена исчерпан/)).toBeTruthy();
  });

  it('отказ сервера виден на месте', async () => {
    api.mockImplementation((path) => {
      if (String(path).startsWith('/api/exchange/config')) return Promise.resolve(CONFIG);
      return Promise.reject(new Error('Сегодня осталось обменять 0'));
    });
    show();
    await screen.findByTestId('exchange-panel');
    fireEvent.click(screen.getByText('50%'));
    fireEvent.click(screen.getByTestId('exchange-swap-btn'));
    await screen.findByTestId('exchange-error');
  });
});

describe('карты призыва', () => {
  it('рецепты приходят с сервера, а не зашиты в экран', async () => {
    show();
    await screen.findByTestId('exchange-panel');
    expect(screen.getByTestId('exchange-recipe-gold')).toBeTruthy();
    expect(screen.getByTestId('exchange-recipe-surplus')).toBeTruthy();
  });

  it('цена пишется полностью — 200 000, а не 200.0К', async () => {
    // Это сумма, которую игрок ОТДАЁТ: точность важнее компактности.
    show();
    await screen.findByTestId('exchange-panel');
    expect(screen.getByTestId('exchange-recipe-gold').textContent).toMatch(/200\s?000/);
  });

  it('не хватает ресурсов — кнопка отмечена aria-disabled', async () => {
    show({ resources: { wood: 10, stone: 10, iron: 10 } });
    await screen.findByTestId('exchange-panel');
    expect(screen.getByTestId('exchange-craft-surplus').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('exchange-craft-gold').getAttribute('aria-disabled')).toBe('false');
  });

  it('у каждого лота СВОЙ дневной остаток', async () => {
    // Общий счётчик означал бы, что покупка алмазов съедает дневные призывы.
    api.mockImplementation((path) => (String(path).startsWith('/api/exchange/config')
      ? Promise.resolve({
        ...CONFIG,
        recipes: CONFIG.recipes.map((r) => (r.id === 'gold' ? { ...r, left: 0 } : r)),
      })
      : Promise.resolve({})));
    show();
    await screen.findByTestId('exchange-panel');
    expect(screen.getByTestId('exchange-craft-gold').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('exchange-craft-surplus').getAttribute('aria-disabled')).toBe('false');
  });

  it('алмазы и рубины — такие же лоты, экран не знает про них ничего особенного', async () => {
    show({ resources: { gold: 2_000_000 } });
    await screen.findByTestId('exchange-panel');
    expect(screen.getByTestId('exchange-recipe-crystals').textContent).toMatch(/1\s?000\s?000/);
    expect(screen.getByTestId('exchange-recipe-crystals').textContent).toMatch(/сегодня 1 из 1/);
    expect(screen.getByTestId('exchange-recipe-bloodRubies').textContent).toMatch(/1\s?000\s?000/);
    expect(screen.getByTestId('exchange-craft-crystals').getAttribute('aria-disabled')).toBe('false');
    expect(screen.getByTestId('exchange-craft-bloodRubies').getAttribute('aria-disabled')).toBe('false');
  });

  it('клик по исчерпанному лоту — сообщение о лимите, на сервер не ходим', async () => {
    api.mockImplementation((path) => (String(path).startsWith('/api/exchange/config')
      ? Promise.resolve({
        ...CONFIG,
        recipes: CONFIG.recipes.map((r) => (r.id === 'gold' ? { ...r, left: 0 } : r)),
      })
      : Promise.resolve({})));
    show();
    await screen.findByTestId('exchange-panel');
    api.mockClear();
    fireEvent.click(screen.getByTestId('exchange-craft-gold'));
    await screen.findByTestId('exchange-error');
    expect(screen.getByTestId('exchange-error').textContent).toMatch(/лимит.*исчерпан.*00:00 UTC/i);
    expect(api).not.toHaveBeenCalledWith('/api/exchange/card', expect.anything());
  });

  it('клик по каждому из четырёх исчерпанных лотов — верное сообщение о лимите', async () => {
    for (const id of ['gold', 'surplus', 'crystals', 'bloodRubies']) {
      api.mockImplementation((path) => (String(path).startsWith('/api/exchange/config')
        ? Promise.resolve({
          ...CONFIG,
          recipes: CONFIG.recipes.map((r) => (r.id === id ? { ...r, left: 0 } : r)),
        })
        : Promise.resolve({})));
      const { unmount } = show();
      await screen.findByTestId('exchange-panel');
      api.mockClear();
      fireEvent.click(screen.getByTestId(`exchange-craft-${id}`));
      await screen.findByTestId('exchange-error');
      expect(screen.getByTestId('exchange-error').textContent).toMatch(/лимит.*исчерпан.*00:00 UTC/i);
      expect(api).not.toHaveBeenCalledWith('/api/exchange/card', expect.anything());
      unmount();
    }
  });

  it('клик при нехватке ресурсов — отдельное сообщение, не про лимит', async () => {
    show({ resources: { wood: 10, stone: 10, iron: 10 } }); // surplus не по карману, лимит цел
    await screen.findByTestId('exchange-panel');
    api.mockClear();
    fireEvent.click(screen.getByTestId('exchange-craft-surplus'));
    await screen.findByTestId('exchange-error');
    expect(screen.getByTestId('exchange-error').textContent).toMatch(/не хватает ресурсов/i);
    expect(screen.getByTestId('exchange-error').textContent).not.toMatch(/лимит/i);
    expect(api).not.toHaveBeenCalledWith('/api/exchange/card', expect.anything());
  });

  it('доступный лот по клику по-прежнему уходит на сервер', async () => {
    show();
    await screen.findByTestId('exchange-panel');
    api.mockClear();
    fireEvent.click(screen.getByTestId('exchange-craft-gold'));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/exchange/card', {
      userId: 'u1', recipeId: 'gold',
    }));
    expect(screen.queryByTestId('exchange-error')).toBeNull();
  });

  it('незнакомый лот рисуется без правок экрана', async () => {
    // Проверка того, что таблица лотов живёт на сервере: добавили — показалось.
    api.mockImplementation((path) => (String(path).startsWith('/api/exchange/config')
      ? Promise.resolve({ ...CONFIG, recipes: [lot('heroDust', { gold: 300_000 }, { heroDust: 50 })] })
      : Promise.resolve({})));
    show();
    await screen.findByTestId('exchange-panel');
    expect(screen.getByTestId('exchange-recipe-heroDust').textContent).toMatch(/300\s?000/);
  });

  it('сборка уходит на сервер по идентификатору рецепта', async () => {
    show();
    await screen.findByTestId('exchange-panel');
    fireEvent.click(screen.getByTestId('exchange-craft-surplus'));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/exchange/card', {
      userId: 'u1', recipeId: 'surplus',
    }));
  });

  /**
   * Жалоба игрока (2.0.8): «лимит один на всех, а не на аккаунт». Лимиты
   * персональные — обманывал экран: лот писал «2 из 2 сегодня», а крафт
   * отбивался дневным потолком НАЧИСЛЕНИЯ рубинов, выбранным в боях. Со стороны
   * это и выглядело как чужой, общий лимит.
   */
  const withCap = (over) => ({
    ...CONFIG,
    recipes: CONFIG.recipes.map((r) => (r.id === 'bloodRubies' ? { ...r, ...over } : r)),
  });

  it('остаток дневного потолка виден на рубиновом лоте', async () => {
    api.mockImplementation((path) => (String(path).startsWith('/api/exchange/config')
      ? Promise.resolve(withCap({ gainCapLeft: 200, gainCapTotal: 300, gainCapBlocked: false }))
      : Promise.resolve({})));
    show();
    await screen.findByTestId('exchange-panel');
    expect(screen.getByTestId('exchange-recipe-bloodRubies').textContent).toMatch(/200.*300/);
  });

  it('выбранный потолок гасит кнопку, хотя покупки лота остались', async () => {
    api.mockImplementation((path) => (String(path).startsWith('/api/exchange/config')
      ? Promise.resolve(withCap({ left: 2, gainCapLeft: 0, gainCapTotal: 300, gainCapBlocked: true }))
      : Promise.resolve({})));
    show({ resources: { gold: 5_000_000 } });
    await screen.findByTestId('exchange-panel');

    // Лот не тронут — и ровно поэтому игрок не понимал, почему крафт не идёт.
    expect(screen.getByTestId('exchange-recipe-bloodRubies').textContent).toMatch(/2 из 2/);
    expect(screen.getByTestId('exchange-craft-bloodRubies').getAttribute('aria-disabled')).toBe('true');
  });

  it('лоты без своего потолка строку о нём не показывают', async () => {
    show();
    await screen.findByTestId('exchange-panel');
    expect(screen.getByTestId('exchange-recipe-gold').textContent).not.toMatch(/потолок/i);
  });
});
