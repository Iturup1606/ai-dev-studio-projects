import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('../utils/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }));

import { api } from '../utils/api.js';
import { I18nProvider } from '../i18n';
import BackpackTab from './BackpackTab';

/**
 * Рюкзак: владелец предмета и «Апгрейд» (1.9.80, макет backpack-v2).
 *
 * Смысл в том, что рюкзак перестаёт быть складом: игрок видит, на ком вещь и
 * кому она усилит слот. Прирост мощи считает СЕРВЕР — тест держит именно это:
 * экран рисует присланное число и не пытается вывести его сам.
 */

const wrap = (node) => render(<I18nProvider initialLocale="ru">{node}</I18nProvider>);

const HEROES = [
  { uid: 'h1', name: 'Аврок', templateId: 'blood_titan_arvok', gear: { weapon: 'sword_worn' } },
  { uid: 'h2', name: 'Вдова', templateId: 'widow_matriarch', gear: {} },
];

// Сетка рюкзака: надетый меч, меч-апгрейд и обычный шлем.
const GRID = [
  { type: 'equip', id: 'sword_worn', count: 1 },
  { type: 'equip', id: 'sword_new', count: 1 },
  { type: 'equip', id: 'helm_plain', count: 1 },
];

const ROLLS = {
  sword_worn: { recipeId: 'iron_sword', bonus: { atk: 10 } },
  sword_new: { recipeId: 'iron_sword', bonus: { atk: 30 } },
  helm_plain: { recipeId: 'iron_helm', bonus: { def: 5 } },
};

const CATALOG = [
  { id: 'iron_sword', name: 'Железный меч', slot: 'weapon', rarity: 'rare' },
  { id: 'iron_helm', name: 'Железный шлем', slot: 'head', rarity: 'common' },
];

const UPGRADES = {
  upgrades: {
    sword_new: { heroUid: 'h1', heroName: 'Аврок', slot: 'weapon', delta: 412, replaces: 'sword_worn' },
  },
  junk: ['helm_plain'],
  equipped: { sword_worn: { heroUid: 'h1', heroName: 'Аврок', slot: 'weapon' } },
};

function mount() {
  return wrap(
    <BackpackTab
      backpackGrid={GRID}
      backpackSlots={12}
      backpackUsed={3}
      backpackItems={{}}
      materials={{}}
      resources={{ crystals: 9999 }}
      equipmentCatalog={CATALOG}
      equipmentRolls={ROLLS}
      heroes={HEROES}
      userId="u1"
      craftConfig={null}
    />,
  );
}

describe('рюкзак: владелец и апгрейд', () => {
  beforeEach(() => {
    api.mockReset();
    api.mockImplementation((path) => (String(path).includes('/api/backpack/upgrades')
      ? Promise.resolve(UPGRADES)
      : Promise.resolve({})));
  });

  it('спрашивает вердикт у сервера, а не считает мощь сам', async () => {
    mount();
    await waitFor(() => {
      expect(api).toHaveBeenCalledWith('/api/backpack/upgrades/u1');
    });
  });

  it('показывает, на ком надет предмет', async () => {
    const { container } = mount();
    await waitFor(() => {
      expect(container.querySelector('.backpack-slot--worn')).toBeTruthy();
    });
    // Имя носителя — лентой внутри ячейки (в макете так же).
    expect(screen.getByText('Аврок')).toBeTruthy();
  });

  it('рисует присланный сервером прирост, не пересчитывая его', async () => {
    const { container } = mount();
    await waitFor(() => {
      expect(container.querySelector('.backpack-slot__upgrade')).toBeTruthy();
    });
    expect(container.querySelector('.backpack-slot__upgrade').textContent).toContain('412');
  });

  it('счётчик у фильтра равен числу апгрейдов с сервера', async () => {
    const { container } = mount();
    await waitFor(() => {
      expect(container.querySelector('.backpack-filter__count')).toBeTruthy();
    });
    expect(container.querySelector('.backpack-filter__count').textContent).toBe('1');
  });

  it('фильтр «Апгрейд» оставляет только предметы с приростом', async () => {
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('.backpack-slot__upgrade')).toBeTruthy());
    fireEvent.click(screen.getByText(/Апгрейд/));
    await waitFor(() => {
      expect(container.querySelectorAll('.backpack-slot--filled').length).toBe(1);
    });
    expect(container.querySelector('.backpack-slot--upgrade')).toBeTruthy();
  });

  it('фильтр «Надето» оставляет только носимое', async () => {
    const { container } = mount();
    await waitFor(() => expect(container.querySelector('.backpack-slot--worn')).toBeTruthy());
    fireEvent.click(screen.getByText(/Надето/));
    await waitFor(() => {
      expect(container.querySelectorAll('.backpack-slot--filled').length).toBe(1);
    });
    expect(container.querySelector('.backpack-slot--worn')).toBeTruthy();
  });

  it('упавший запрос подсказки не ломает рюкзак', async () => {
    api.mockImplementation(() => Promise.reject(new Error('offline')));
    const { container } = mount();
    await waitFor(() => {
      expect(container.querySelectorAll('.backpack-slot--filled').length).toBe(3);
    });
    expect(container.querySelector('.backpack-slot__upgrade')).toBeNull();
    // Владелец известен из hero.gear и без сервера — эта часть не должна пропасть.
    expect(container.querySelector('.backpack-slot--worn')).toBeTruthy();
  });
});
