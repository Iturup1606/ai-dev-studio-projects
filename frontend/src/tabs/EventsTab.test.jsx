import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

const api = vi.fn();
vi.mock('../utils/api.js', async () => {
  const actual = await vi.importActual('../utils/api.js');
  return { ...actual, api: (...args) => api(...args) };
});

import EventsTab from './EventsTab';
import { I18nProvider } from '../i18n';

// Вкладка «События» (1.9.16) по пакету events-ui-pack-v1: три внутренних
// фильтра, карточка-переход мирового босса и шкала дневной активности.
const BOSS = {
  boss: { id: 'varkhan_world_devourer', name: 'Varkhan', nameKey: 'worldBoss.name.varkhan_world_devourer', art: '/images/monsters/world-boss/varkhan_world_devourer.webp' },
  window: { active: false, msLeft: 0, msUntilNext: 35 * 60000 },
  personal: { damage: 850000, rank: 2 },
  progressPct: 3.2,
  milestones: [
    { pct: 10, gold: 20000, crystals: 0, summonCards: 0, shards: 0, reached: false, claimed: false },
    { pct: 25, gold: 35000, crystals: 0, summonCards: 0, shards: 0, reached: false, claimed: false },
  ],
};

const ACTIVITY = {
  points: 30, max: 100, pointsPerQuest: 15,
  milestones: [
    { points: 20, chest: 'bronze', reward: { gold: 50000 }, reached: true, claimed: false },
    { points: 40, chest: 'bronze', reward: { wood: 40000 }, reached: false, claimed: false },
    { points: 60, chest: 'silver', reward: { iron: 20000 }, reached: false, claimed: false },
    { points: 80, chest: 'silver', reward: { crystals: 5 }, reached: false, claimed: false },
    { points: 100, chest: 'gold', reward: { crystals: 10 }, reached: false, claimed: false },
  ],
};

const QUESTS = [
  { id: 'battles3', metric: 'battles', target: 3, progress: 0, reward: { gold: 16000 }, claimed: false, claimable: false },
  { id: 'chest1', metric: 'chestsOpened', target: 1, progress: 1, reward: { gold: 12000 }, claimed: true, claimable: false },
  { id: 'craft1', metric: 'crafts', target: 1, progress: 1, reward: { gold: 7000 }, claimed: false, claimable: true },
];

const renderTab = (props = {}) => render(
  <I18nProvider initialLocale="ru">
    <EventsTab
      userId="u1"
      quests={QUESTS}
      dailyActivity={ACTIVITY}
      onClaim={() => {}}
      onNavigate={() => {}}
      {...props}
    />
  </I18nProvider>,
);

describe('Вкладка «События»', () => {
  beforeEach(() => {
    api.mockReset();
    api.mockImplementation((path) => {
      if (path.startsWith('/api/world-boss/state')) return Promise.resolve(BOSS);
      if (path.startsWith('/api/quests/activity/claim')) {
        return Promise.resolve({ activity: { ...ACTIVITY, milestones: ACTIVITY.milestones.map((m) => (m.points === 20 ? { ...m, claimed: true } : m)) } });
      }
      return Promise.resolve({});
    });
  });

  it('три внутренних фильтра вкладки, без нижней навигации', async () => {
    renderTab();
    for (const label of ['Активные', 'Ежедневные', 'Календарь']) {
      expect(screen.getByRole('tab', { name: new RegExp(label) })).toBeTruthy();
    }
  });

  it('карточка мирового босса — переход, а не копия механики', async () => {
    const onNavigate = vi.fn();
    renderTab({ onNavigate });
    await waitFor(() => expect(screen.getByText(/Вархан/)).toBeTruthy());
    // Имя, таймер, урон, место — всё из состояния мирового босса.
    expect(screen.getByText(/850\.0/)).toBeTruthy();
    expect(screen.getByText('#2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Перейти' }));
    expect(onNavigate).toHaveBeenCalledWith('worldBoss', null);
    // Атаки/награды босса тут не выдаются — только его же state-роут.
    expect(api.mock.calls.every(([p]) => !p.includes('/attack') && !p.includes('/claim-rank'))).toBe(true);
  });

  it('«следующая награда» показывает ближайший невзятый порог', async () => {
    renderTab();
    await waitFor(() => expect(screen.getByText(/Следующая награда/i)).toBeTruthy());
    expect(screen.getByText(/20\.0/)).toBeTruthy();
  });

  it('шкала активности: три вида сундуков и выдача открытого порога', async () => {
    renderTab();
    fireEvent.click(screen.getByRole('tab', { name: /Ежедневные/ }));
    expect(screen.getByText('30/100')).toBeTruthy();
    const chests = screen.getAllByRole('button', { name: /^\d+ —/ });
    expect(chests.length).toBe(5);

    fireEvent.click(chests[0]);
    await waitFor(() => {
      const call = api.mock.calls.find(([p]) => p === '/api/quests/activity/claim');
      expect(call).toBeTruthy();
      expect(call[1]).toMatchObject({ milestone: 20 });
    });
  });

  it('закрытый порог нажать нельзя', () => {
    renderTab();
    fireEvent.click(screen.getByRole('tab', { name: /Ежедневные/ }));
    const chests = screen.getAllByRole('button', { name: /^\d+ —/ });
    expect(chests[1].disabled).toBe(true);
  });

  it('выполненные задания уезжают вниз', () => {
    renderTab();
    fireEvent.click(screen.getByRole('tab', { name: /Ежедневные/ }));
    const titles = [...document.querySelectorAll('.quest-card .quest-title')].map((el) => el.textContent);
    // Забранное «Открой сундук» должно оказаться последним.
    expect(titles[titles.length - 1]).toMatch(/сундук/i);
  });

  it('календарь показывает окна босса, сброс и награду за вход', async () => {
    renderTab();
    fireEvent.click(screen.getByRole('tab', { name: /Календарь/ }));
    await waitFor(() => expect(screen.getByText(/Окна мирового босса/)).toBeTruthy());
    expect(screen.getByText(/06:00 · 12:00 · 18:00 UTC/)).toBeTruthy();
    expect(screen.getByText(/Сброс заданий/)).toBeTruthy();
    expect(screen.getByText(/Награда за вход/)).toBeTruthy();
  });
});
