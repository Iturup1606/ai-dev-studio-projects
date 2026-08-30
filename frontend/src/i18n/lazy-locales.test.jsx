import { describe, it, expect } from 'vitest';
import React, { Suspense } from 'react';
import { render, screen, waitFor, act } from '@testing-library/react';
import { I18nProvider, useI18n, loadLocaleMessages, getLoadedMessages } from './index';

/**
 * 5-1: словари ru/zh (~340 КБ) больше не влетают в main-чанк статическим
 * импортом — провайдер догружает их динамическим import при выборе локали.
 * Тест гоняет РЕАЛЬНЫЕ словари: если lazy-загрузка сломается (локаль не
 * переключится, t() зависнет на en-фолбэке), это видно сразу.
 */

function Probe() {
  const { locale, setLocale, t, loading } = useI18n();
  return (
    <div>
      <span data-testid="locale">{locale}</span>
      <span data-testid="loading">{String(loading)}</span>
      <span data-testid="text">{t('common.loading')}</span>
      <button type="button" onClick={() => setLocale('ru')}>to-ru</button>
      <button type="button" onClick={() => setLocale('zh')}>to-zh</button>
    </div>
  );
}

describe('i18n lazy-загрузка словарей', () => {
  it('старт на ru подгружает русский словарь асинхронно', async () => {
    render(
      <I18nProvider initialLocale="ru">
        <Probe />
      </I18nProvider>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('text').textContent).toBe('Загрузка…');
    });
    expect(screen.getByTestId('loading').textContent).toBe('false');
  });

  it('смена локали подгружает нужный словарь (ru → zh)', async () => {
    render(
      <I18nProvider initialLocale="en">
        <Probe />
      </I18nProvider>,
    );
    // en — дефолтный словарь, он в main и доступен сразу.
    expect(screen.getByTestId('text').textContent).toBe('Loading…');

    act(() => screen.getByText('to-ru').click());
    await waitFor(() => {
      expect(screen.getByTestId('text').textContent).toBe('Загрузка…');
    });

    act(() => screen.getByText('to-zh').click());
    await waitFor(() => {
      expect(screen.getByTestId('loading').textContent).toBe('false');
      expect(screen.getByTestId('locale').textContent).toBe('zh');
    });
    // Ключ common.loading в zh отличается от en/ru — значит дошёл именно zh.
    expect(screen.getByTestId('text').textContent).not.toBe('Loading…');
    expect(screen.getByTestId('text').textContent).not.toBe('Загрузка…');
  });

  it('loadLocaleMessages кэширует словарь в getLoadedMessages', async () => {
    await loadLocaleMessages('ru');
    expect(getLoadedMessages('ru')).toBeTruthy();
    expect(getLoadedMessages('ru').common.loading).toBe('Загрузка…');
    // en всегда загружен (дефолт/фолбэк).
    expect(getLoadedMessages('en')).toBeTruthy();
  });
});
