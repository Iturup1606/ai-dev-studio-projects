import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';

vi.mock('../../utils/api.js', () => ({ api: vi.fn() }));
import { api } from '../../utils/api.js';
import VestnikNews from './VestnikNews';
import { I18nProvider } from '../../i18n';

/**
 * Таймер события в «Вестнике» стоял на месте: сервер отдаёт остаток окна ОДНИМ
 * числом, компонент тикал раз в секунду, но пересчитывать было нечего — на
 * экране висело одно и то же время. Здесь стережём, что отсчёт идёт.
 */
const bossState = {
  boss: { name: 'Вархан' },
  window: { active: false, msUntilNext: 2 * 60 * 60 * 1000, msLeft: 0 },
};

describe('VestnikNews · таймер события', () => {
  beforeEach(() => {
    api.mockReset();
    api.mockImplementation((url) => (url.includes('world-boss')
      ? Promise.resolve(bossState)
      : Promise.resolve({ messages: [] })));
  });

  it('часы идут, а не стоят на значении с сервера', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<I18nProvider><VestnikNews userId="u1" onOpenWorldBoss={() => {}} /></I18nProvider>);

    const readClock = () => [...document.querySelectorAll('b')]
      .map((el) => el.textContent.trim())
      .find((txt) => /^\d\d:\d\d:\d\d$/.test(txt));

    await waitFor(() => expect(readClock()).toBeTruthy());
    const before = readClock();

    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    const after = readClock();

    expect(after).not.toBe(before);
    vi.useRealTimers();
  });
});
