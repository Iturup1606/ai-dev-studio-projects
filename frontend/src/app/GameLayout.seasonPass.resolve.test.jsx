import React, { Suspense } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor, within } from '@testing-library/react';
import { lazyTab } from './lazyWithRetry';

// GameLayout.jsx оборачивает SeasonPassModal тем же lazyTab, что и обычные
// вкладки (было — голый lazy()), после прод-краха offer/Season Pass:
// "Cannot read properties of undefined (reading 'default')" — тихий resolve()
// без default мимо всех перехватчиков (см. lazyWithRetry.test.js). Здесь —
// не мок, а РЕАЛЬНЫЙ import модуля через ту же обёртку, что стоит в
// GameLayout.jsx, чтобы доказать: обёртка не сломала ни резолв модуля, ни
// рендер экрана (награды, прогресс Day X/30).
vi.mock('../utils/api.js', () => ({ api: vi.fn() }));
import { api } from '../utils/api.js';
import { I18nProvider } from '../i18n';
import { InfoProvider } from '../components/InfoTooltip';

const cell = (reward) => ({ reward, claimed: false, claimable: false });
const LEVELS = Array.from({ length: 30 }, (_, i) => {
  const level = i + 1;
  return {
    level,
    unlocked: level <= 15,
    free: cell({ crystals: 50 }),
    gold: cell({ crystals: 50 }),
    diamond: cell({ crystals: 50 }),
  };
});
const SEASON_PASS = {
  seasonPassId: 'sp_test', currentDay: 15, totalDays: 30,
  msRemaining: 15 * 86400000, tier: 'free', goldOwned: false, diamondOwned: false,
  unclaimedCount: 0, maxLevel: 30, levels: LEVELS,
};

beforeEach(() => {
  api.mockReset();
  api.mockImplementation((url) => {
    if (String(url).includes('/api/season-pass/')) return Promise.resolve({ seasonPass: SEASON_PASS });
    return Promise.resolve({ products: [] });
  });
});

describe('SeasonPassModal через lazyTab (та же обёртка, что в GameLayout.jsx)', () => {
  it('модуль реально резолвится и отдаёт default-компонент', async () => {
    const LazySeasonPassModal = lazyTab(() => import('../components/SeasonPassModal'), 'SeasonPassModal');
    const factory = LazySeasonPassModal._payload?._result;
    expect(typeof factory).toBe('function');
    const mod = await factory();
    expect(mod).toBeTruthy();
    expect(typeof mod.default).toBe('function');
  });

  it('открывается и показывает прогресс Day 15/30 и награды — обёртка не сломала рендер', async () => {
    const LazySeasonPassModal = lazyTab(() => import('../components/SeasonPassModal'), 'SeasonPassModal');
    render(
      <I18nProvider initialLocale="ru">
        <InfoProvider>
          <Suspense fallback={null}>
            <LazySeasonPassModal
              userId="u1"
              resources={{ gold: 100, wood: 0, stone: 0, iron: 0 }}
              onClose={() => {}}
              onUserUpdate={() => {}}
              navigate={() => {}}
            />
          </Suspense>
        </InfoProvider>
      </I18nProvider>,
    );
    // Модал рендерится через createPortal в document.body.
    await waitFor(() => expect(document.body.querySelector('.sp-lrow.is-current')).toBeTruthy());
    const current = document.body.querySelectorAll('.sp-lrow.is-current');
    expect(current.length).toBe(1);
    expect(within(current[0]).getByText('15')).toBeTruthy();
    expect(document.body.querySelectorAll('.sp-lrow').length).toBe(30);
  });
});
