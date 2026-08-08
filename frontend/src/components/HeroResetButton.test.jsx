// Кнопка сброса прокачки (1.9.87).
//
// Стережём три вещи: подтверждение обязательно, сумма берётся С СЕРВЕРА, и
// нечего сбрасывать — значит кнопка не нажимается. Действие необратимое и
// стоит игроку четверть вложенного.
import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { I18nProvider } from '../i18n';
import HeroResetButton from './HeroResetButton';

const show = (props) => render(
  <I18nProvider initialLocale="ru">
    <HeroResetButton onReset={vi.fn()} {...props} />
  </I18nProvider>,
);

describe('сброс прокачки героя', () => {
  it('с первого нажатия ничего не сбрасывает — сначала подтверждение', () => {
    const onReset = vi.fn();
    show({ what: 'level', refund: { gold: 1000 }, onReset });
    fireEvent.click(screen.getByTestId('hero-reset-level'));
    expect(onReset).not.toHaveBeenCalled();
    expect(screen.getByTestId('hero-reset-confirm-level')).toBeTruthy();
  });

  it('показывает сумму возврата, присланную сервером', () => {
    // Клиент НЕ считает её сам: копии формул на клиенте в этом проекте уже
    // приводили к тому, что экран обещал одно, а начислялось другое.
    show({ what: 'level', refund: { gold: 12345, wood: 600 } });
    fireEvent.click(screen.getByTestId('hero-reset-level'));
    const box = screen.getByTestId('hero-reset-confirm-level');
    expect(box.textContent).toContain('12');
    expect(box.querySelectorAll('.hero-reset-confirm__res').length).toBe(2);
  });

  it('нулевые ресурсы в подтверждение не попадают', () => {
    show({ what: 'level', refund: { gold: 500, wood: 0 } });
    fireEvent.click(screen.getByTestId('hero-reset-level'));
    expect(
      screen.getByTestId('hero-reset-confirm-level').querySelectorAll('.hero-reset-confirm__res').length,
    ).toBe(1);
  });

  it('сбрасывать нечего — кнопка заблокирована', () => {
    show({ what: 'skills', refund: { crystals: 0 } });
    expect(screen.getByTestId('hero-reset-skills').disabled).toBe(true);
  });

  it('подтверждение вызывает сброс с нужным ключом', async () => {
    const onReset = vi.fn().mockResolvedValue({});
    show({ what: 'stats', refund: { crystals: 90 }, onReset });
    fireEvent.click(screen.getByTestId('hero-reset-stats'));
    fireEvent.click(screen.getByTestId('hero-reset-yes-stats'));
    await waitFor(() => expect(onReset).toHaveBeenCalledWith('stats'));
  });

  it('отказ сервера виден на месте, а не теряется', async () => {
    const onReset = vi.fn().mockRejectedValue(new Error('Герой выставлен на рынке'));
    show({ what: 'level', refund: { gold: 100 }, onReset });
    fireEvent.click(screen.getByTestId('hero-reset-level'));
    fireEvent.click(screen.getByTestId('hero-reset-yes-level'));
    await screen.findByText(/выставлен на рынке/);
    // Панель осталась открытой: игрок видит причину и может закрыть сам.
    expect(screen.getByTestId('hero-reset-confirm-level')).toBeTruthy();
  });

  it('отмена возвращает обычную кнопку', () => {
    show({ what: 'level', refund: { gold: 100 } });
    fireEvent.click(screen.getByTestId('hero-reset-level'));
    fireEvent.click(screen.getByText('Отмена'));
    expect(screen.getByTestId('hero-reset-level')).toBeTruthy();
  });
});
