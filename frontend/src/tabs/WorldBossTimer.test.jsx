import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act, waitFor } from '@testing-library/react';

// Жалоба игрока 01.08: таймер мирового босса «осталось 21:56» стоит на месте,
// помогает только перезаход на вкладку.
//
// Сервер тикает верно (замер на проде: два чтения /api/world-boss/state с
// интервалом 14 с дали ровно −14 с). Дефект был на клиенте: экран заводил
// интервал на секунду и звал re-render, но рисовал КОНСТАНТУ `window.msLeft`
// из последнего ответа — перерисовка того же числа часы не двигает.
const api = vi.fn();
vi.mock('../utils/api.js', async () => {
  const actual = await vi.importActual('../utils/api.js');
  return { ...actual, api: (...args) => api(...args) };
});

globalThis.ResizeObserver = globalThis.ResizeObserver || class {
  observe() {} unobserve() {} disconnect() {}
};

import WorldBossTab from './WorldBossTab';
import { I18nProvider } from '../i18n';

const stateWith = (win) => ({
  boss: { id: 'morvella_blood_eclipse', name: 'Morvella', nameKey: 'worldBoss.name.morvella_blood_eclipse', art: '/x.webp' },
  hp: 49_000_000, maxHp: 49_000_000, totalDamage: 0, progressPct: 0,
  window: { attacksLeft: 3, attacksPerWindow: 3, ...win },
  personal: { damage: 0, best: 0, rank: 0, participants: 0, pct: 0 },
  milestones: [],
  ranking: { closed: false, top: [], rewardClaimed: false, rewards: [] },
});

const renderTab = () => render(
  <I18nProvider initialLocale="ru">
    <WorldBossTab userId="u1" lordLevel={10} onUserUpdate={() => {}} onHome={() => {}} resources={{}} shards={0} />
  </I18nProvider>,
);

/** Текст таймера на экране: «Осталось 21:56» / «Начнётся через 1:32:30». */
const timerText = () => document.querySelector('.wb-head__timer')?.textContent || '';

describe('таймер мирового босса идёт сам, без перезахода', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    api.mockReset();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('открытое окно: за 30 секунд на экране уходит 30 секунд', async () => {
    api.mockResolvedValue(stateWith({ active: true, msLeft: 21 * 60_000 + 56_000, msUntilNext: 0 }));
    renderTab();
    await act(async () => { await Promise.resolve(); });

    const before = timerText();
    expect(before).toContain('21:56');

    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });

    const after = timerText();
    expect(after).not.toBe(before);
    expect(after).toContain('21:26');
  });

  it('закрытое окно: тикает время до следующего', async () => {
    api.mockResolvedValue(stateWith({ active: false, msLeft: 0, msUntilNext: 92 * 60_000 + 30_000 }));
    renderTab();
    await act(async () => { await Promise.resolve(); });

    const before = timerText();
    await act(async () => { await vi.advanceTimersByTimeAsync(14_000); });

    expect(timerText()).not.toBe(before);
    expect(timerText()).toContain('1:32:16');
  });

  it('отсчёт добежал до нуля → состояние перезапрашивается (окно сменилось)', async () => {
    api.mockResolvedValue(stateWith({ active: false, msLeft: 0, msUntilNext: 5_000 }));
    renderTab();
    await act(async () => { await Promise.resolve(); });

    const callsAfterMount = api.mock.calls.filter((c) => String(c[0]).includes('/api/world-boss/state')).length;
    expect(callsAfterMount).toBe(1);

    await act(async () => { await vi.advanceTimersByTimeAsync(6_000); });

    const callsAfterCross = api.mock.calls.filter((c) => String(c[0]).includes('/api/world-boss/state')).length;
    expect(callsAfterCross).toBeGreaterThan(callsAfterMount);
  });

  it('пока время идёт, лишних запросов к серверу нет', async () => {
    api.mockResolvedValue(stateWith({ active: true, msLeft: 30 * 60_000, msUntilNext: 0 }));
    renderTab();
    await act(async () => { await Promise.resolve(); });

    // 50 секунд тика — ни одного дополнительного запроса (опрос состояния
    // раз в минуту, поэтому до 60 с их быть не должно).
    await act(async () => { await vi.advanceTimersByTimeAsync(50_000); });

    const calls = api.mock.calls.filter((c) => String(c[0]).includes('/api/world-boss/state')).length;
    expect(calls).toBe(1);
  });

  it('таймер не уходит в минус после закрытия окна', async () => {
    api.mockResolvedValue(stateWith({ active: true, msLeft: 3_000, msUntilNext: 0 }));
    renderTab();
    await act(async () => { await Promise.resolve(); });

    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });

    expect(timerText()).not.toContain('-');
  });
});
