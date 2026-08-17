// Вкладка перековки (1.9.71).
//
// Экран не считает ничего сам: цены и редкости приходят с сервера
// (craftConfig.gearReforge). Тесты держат то, что игрок видит и чем рискует:
// какие предметы показываются, что первая характеристика не закрепляется,
// сколько стоит замок и что уходит на сервер.
import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import ReforgeSection from './ReforgeSection';
import { I18nProvider } from '../i18n';

const api = vi.hoisted(() => vi.fn());
vi.mock('../utils/api', () => ({ api }));

const RECIPES = [
  { id: 'epic_blade', name: 'Эпический клинок', slot: 'weapon', rarity: 'epic' },
  { id: 'common_stick', name: 'Палка', slot: 'weapon', rarity: 'common' },
];

const CRAFT_CONFIG = {
  gearReforge: {
    material: 'reforge_rune',
    costByLocks: [20, 50, 100],
    maxLocks: 2,
    rarities: ['epic', 'legendary', 'mythic'],
    bonusSlotChance: 0.05,
  },
};

const ROLL = {
  itemUid: 'eq_1',
  recipeId: 'epic_blade',
  power: 420,
  // 1.9.71: у эпика четыре характеристики, как у легендарки.
  props: [
    { key: 'atk', value: 40, min: 30, max: 48, quality: 'mid', display: '+40%', primary: true },
    { key: 'hp', value: 16, min: 15, max: 24, quality: 'low', display: '+16%' },
    { key: 'def', value: 22, min: 15, max: 24, quality: 'high', display: '+22%' },
    { key: 'spd', value: 18, min: 15, max: 24, quality: 'mid', display: '+18%' },
  ],
};

function wrap(extra = {}) {
  return render(
    <I18nProvider initialLocale="ru">
      <ReforgeSection
        userId="u1"
        ownedIds={['eq_1', 'eq_2']}
        recipes={RECIPES}
        equipmentRolls={{
          eq_1: ROLL,
          eq_2: { itemUid: 'eq_2', recipeId: 'common_stick', props: [] },
        }}
        materials={{ reforge_rune: 120 }}
        craftConfig={CRAFT_CONFIG}
        onUserUpdate={vi.fn()}
        {...extra}
      />
    </I18nProvider>,
  );
}

describe('ReforgeSection', () => {
  beforeEach(() => api.mockReset());

  it('показывает только эпические и выше — обычной палки в списке нет', () => {
    wrap();
    expect(screen.getByText('Эпический клинок')).toBeTruthy();
    expect(screen.queryByText('Палка')).toBeNull();
  });

  it('первая характеристика помечена несменяемой и замка не имеет', () => {
    wrap();
    fireEvent.click(screen.getByText('Эпический клинок'));
    expect(screen.getByText('не меняется')).toBeTruthy();
    // Замки — у всех характеристик, кроме первой.
    expect(screen.getAllByRole('button', { name: /Закрепить/ }).length).toBe(3);
    // Пока ничего не закреплено — ни одного «Закреплено».
    expect(screen.queryAllByRole('button', { name: /Закреплено/ }).length).toBe(0);
  });

  it('цена растёт с замком', () => {
    wrap();
    fireEvent.click(screen.getByText('Эпический клинок'));
    expect(screen.getByText('20')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: /Закрепить/ })[0]);
    expect(screen.getByText('50')).toBeTruthy();
  });

  it('два замка на эпике доступны, третий — нет', () => {
    wrap();
    fireEvent.click(screen.getByText('Эпический клинок'));
    fireEvent.click(screen.getAllByRole('button', { name: /Закрепить/ })[0]);
    fireEvent.click(screen.getAllByRole('button', { name: /Закрепить/ })[0]);
    expect(screen.getByText('100')).toBeTruthy();
    // Третий замок закрепить нечем — перекатывать станет нечего.
    const rest = screen.getAllByRole('button', { name: /Закрепить/ });
    expect(rest.every((b) => b.disabled)).toBe(true);
  });

  it('на сервер уходит экземпляр и список замков', async () => {
    api.mockResolvedValue({ user: {}, roll: ROLL, before: ROLL.props });
    wrap();
    fireEvent.click(screen.getByText('Эпический клинок'));
    fireEvent.click(screen.getAllByRole('button', { name: /Закрепить/ })[0]);
    fireEvent.click(screen.getByRole('button', { name: /Перековать/i }));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/gear/reforge', {
      userId: 'u1', itemId: 'eq_1', locks: [1],
    }));
  });

  it('без рун кнопка заблокирована и видно предупреждение', () => {
    wrap({ materials: { reforge_rune: 5 } });
    fireEvent.click(screen.getByText('Эпический клинок'));
    expect(screen.getByRole('button', { name: /Перековать/i }).disabled).toBe(true);
    expect(screen.getByText(/Не хватает рун/i)).toBeTruthy();
  });

  it('на вещи носителя виден его портрет, у лежащей в рюкзаке — нет', () => {
    // 2.0.21 (замечание владельца: «не понятно, на кого они одеты»). Имя
    // носителя подписью читается медленно, а перековка меняет характеристики
    // НАДЕТОЙ вещи — перепутать здесь дорого.
    const { container } = wrap({
      heroes: [{
        uid: 'h1', name: 'Мракобор', templateId: 'graveyard_brawler', gear: { weapon: 'eq_1' },
      }],
    });
    const faces = container.querySelectorAll('.reforge-pick__owner-face');
    expect(faces.length).toBe(1);
    const worn = screen.getByText('Эпический клинок').closest('button');
    expect(worn.querySelector('.reforge-pick__owner-face')).toBeTruthy();
  });

  it('мощь предмета видна у кнопки, а после перековки — насколько она изменилась', async () => {
    // 2.0.21 (замечание владельца: «постоянно вверх надо смотреть»). Число мощи
    // жило только в витрине выбора, наверху экрана: игрок перековывал и
    // возвращался глазами к списку, чтобы понять, стало лучше или хуже.
    api.mockResolvedValue({
      user: {},
      roll: { ...ROLL, power: 480 },
      before: ROLL.props,
    });
    const { container } = wrap();
    fireEvent.click(screen.getByText('Эпический клинок'));
    expect(container.querySelector('.reforge-card__power-value').textContent).toBe('420');

    fireEvent.click(screen.getByRole('button', { name: /Перековать/i }));
    await waitFor(() => expect(container.querySelector('.reforge-card__power-delta')).toBeTruthy());
    const delta = container.querySelector('.reforge-card__power-delta');
    expect(delta.textContent).toMatch(/60/);
    expect(delta.className).toMatch(/is-up/);
  });

  it('упавшая мощь показывается как потеря, а не как рост', async () => {
    // Перековка — это риск: характеристики могут выпасть хуже прежних. Если
    // подсветить падение тем же цветом, что и рост, экран будет врать игроку
    // ровно в тот момент, когда он потерял руны.
    api.mockResolvedValue({ user: {}, roll: { ...ROLL, power: 300 }, before: ROLL.props });
    const { container } = wrap();
    fireEvent.click(screen.getByText('Эпический клинок'));
    fireEvent.click(screen.getByRole('button', { name: /Перековать/i }));
    await waitFor(() => expect(container.querySelector('.reforge-card__power-delta')).toBeTruthy());
    const delta = container.querySelector('.reforge-card__power-delta');
    expect(delta.textContent).toMatch(/120/);
    expect(delta.className).toMatch(/is-down/);
  });

  it('выпавший дополнительный слот отмечается отдельным сообщением', async () => {
    api.mockResolvedValue({
      user: {},
      roll: { ...ROLL, props: [...ROLL.props, { key: 'bossDamage', value: 9, display: '+9%', bonusSlot: true }] },
      before: ROLL.props,
      bonusSlotAdded: { key: 'bossDamage', value: 9 },
    });
    wrap();
    fireEvent.click(screen.getByText('Эпический клинок'));
    fireEvent.click(screen.getByRole('button', { name: /Перековать/i }));
    await waitFor(() => expect(screen.getByText(/дополнительный слот/i)).toBeTruthy());
  });
});
