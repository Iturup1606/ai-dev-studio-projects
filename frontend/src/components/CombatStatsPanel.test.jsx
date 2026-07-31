import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

const api = vi.fn();
vi.mock('../utils/api.js', async () => {
  const actual = await vi.importActual('../utils/api.js');
  return { ...actual, api: (...args) => api(...args) };
});

import CombatStatsPanel from './CombatStatsPanel';
import { I18nProvider } from '../i18n';

// Запрос владельца: «добавь в профиле вкладку характеристики, где показываются
// все наши характеристики. только характеристики — не добавляй количество
// золота, вип и так далее».
const SUMMARY = {
  teamSize: 3,
  attack: 205, intellect: 151, maxHp: 11742,
  defensePct: 2, critChancePct: 8.2, critDamagePct: 85, attackSpeedPct: 3,
  speed: 54, accuracy: 54, power: 1209,
  heroes: [
    { uid: 'h1', name: 'Копейщик', level: 6, attack: 61, intellect: 42, maxHp: 4082, defensePct: 2, critChancePct: 9.8, critDamagePct: 85, attackSpeedPct: 3, speed: 57, accuracy: 66, power: 394 },
  ],
};

const renderPanel = () => render(
  <I18nProvider initialLocale="ru">
    <CombatStatsPanel userId="u1" />
  </I18nProvider>,
);

describe('Профиль · Характеристики', () => {
  beforeEach(() => {
    api.mockReset();
    api.mockImplementation(() => Promise.resolve(SUMMARY));
  });

  it('показывает боевые характеристики отряда', async () => {
    renderPanel();
    await waitFor(() => expect(screen.getByTestId('combat-stats-panel')).toBeTruthy());
    const text = screen.getByTestId('combat-stats-panel').textContent;
    for (const label of ['Атака', 'Макс. HP', 'Защита', 'Интеллект', 'Крит шанс', 'Крит урон', 'Скорость атаки', 'Точность', 'Мощь отряда']) {
      expect(text).toContain(label);
    }
    expect(text).toContain('205');
    expect(text).toContain('8.2%');
  });

  it('НЕ показывает экономику: золото, VIP, монеты', async () => {
    renderPanel();
    await waitFor(() => expect(screen.getByTestId('combat-stats-panel')).toBeTruthy());
    const text = screen.getByTestId('combat-stats-panel').textContent.toLowerCase();
    for (const forbidden of ['золот', 'vip', 'монет', 'алмаз', 'ресурс']) {
      expect(text).not.toContain(forbidden);
    }
  });

  it('берёт числа из боевого отряда, а не считает сама', async () => {
    renderPanel();
    await waitFor(() => expect(api).toHaveBeenCalled());
    expect(api.mock.calls[0][0]).toBe('/api/hero/combat-summary/u1');
  });

  it('раскрывает разбивку по героям', async () => {
    renderPanel();
    await waitFor(() => expect(screen.getByTestId('combat-stats-panel')).toBeTruthy());
    expect(screen.queryByText(/Копейщик/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /По героям/ }));
    expect(screen.getByText(/Копейщик/)).toBeTruthy();
  });
});
