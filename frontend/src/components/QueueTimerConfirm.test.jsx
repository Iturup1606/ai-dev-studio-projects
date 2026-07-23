import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';

// api подгружается на импорте CastleTab — глушим, чтобы не было сети.
vi.mock('../utils/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }));

import { QueueTimer } from '../tabs/CastleTab';
import { I18nProvider } from '../i18n';
import { ConfirmProvider } from './ConfirmDialog';

function renderTimer(onSpeedup) {
  return render(
    <I18nProvider initialLocale="ru">
      <ConfirmProvider>
        <QueueTimer
          finishAt={Date.now() + 60_000}
          label="Стройка"
          onSpeedup={onSpeedup}
          resources={{ crystals: 100 }}
        />
      </ConfirmProvider>
    </I18nProvider>,
  );
}

// Релиз 1.4.9: ускорение строительства/исследования тратит 💎 — до API
// доходит только после подтверждения с ценой.
describe('QueueTimer · подтверждение ускорения за 💎', () => {
  it('onSpeedup не вызывается без подтверждения и вызывается после «Ускорить»', async () => {
    const onSpeedup = vi.fn();
    renderTimer(onSpeedup);

    await act(async () => {
      fireEvent.click(document.querySelector('.queue-speedup-btn'));
    });
    // Диалог с ценой показан, API ещё не дёрнут.
    expect(document.querySelector('.confirm-sheet')).toBeTruthy();
    expect(document.querySelector('.confirm-sheet__msg').textContent).toContain('💎');
    expect(onSpeedup).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(document.querySelector('.confirm-sheet__ok'));
    });
    expect(onSpeedup).toHaveBeenCalledTimes(1);
  });

  it('отмена в диалоге не ускоряет', async () => {
    const onSpeedup = vi.fn();
    renderTimer(onSpeedup);

    await act(async () => {
      fireEvent.click(document.querySelector('.queue-speedup-btn'));
    });
    await act(async () => {
      fireEvent.click(document.querySelector('.confirm-sheet__cancel'));
    });
    expect(onSpeedup).not.toHaveBeenCalled();
  });
});
