import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import BottomNav, { NAV_HIDE_MS } from './BottomNav';
import { I18nProvider } from '../i18n';

// Жалоба десктопных игроков: по краям игры ДВЕ полосы прокрутки.
//
// Замер на проде (1440×900, экран Героев): body 480×900, а scrollHeight 991 —
// лишние 91px давала СКРЫТАЯ нижняя навигация. Она прячется через
// translateY(110%), то есть уезжает вниз; на десктопе body — колонка с
// transform, значит containing block для position:fixed, и уехавшая панель
// растягивает прокручиваемую область документа. Отсюда браузерная полоса
// поверх внутренней.
//
// Лечение: после анимации панель уходит в display:none. Здесь проверяется и
// это, и то, что обе анимации (уезд вниз, въезд обратно) остались.
const renderNav = (hidden) => render(
  <I18nProvider initialLocale="ru">
    <BottomNav active="home" onChange={() => {}} onSoon={() => {}} lordLevel={10} hidden={hidden} />
  </I18nProvider>,
);

const nav = () => document.querySelector('nav.bottom-nav');

describe('нижняя навигация не растягивает документ, когда скрыта', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('видимая панель — в потоке и без классов скрытия', () => {
    renderNav(false);
    expect(nav().className).toContain('bottom-nav');
    expect(nav().className).not.toContain('bottom-nav--hidden');
    expect(nav().className).not.toContain('bottom-nav--gone');
  });

  it('скрытие: сначала едет вниз, и только ПОТОМ уходит из потока', () => {
    const { rerender } = renderNav(false);

    act(() => {
      rerender(
        <I18nProvider initialLocale="ru">
          <BottomNav active="home" onChange={() => {}} onSoon={() => {}} lordLevel={10} hidden />
        </I18nProvider>,
      );
    });
    // Кадр анимации: класс уезда есть, из потока НЕ убрана — иначе не было бы
    // видно, как она уходит.
    expect(nav().className).toContain('bottom-nav--hidden');
    expect(nav().className).not.toContain('bottom-nav--gone');

    act(() => { vi.advanceTimersByTime(NAV_HIDE_MS + 20); });

    // Анимация закончилась → display:none, документ больше не растянут.
    expect(nav().className).toContain('bottom-nav--gone');
  });

  it('панель, скрытая изначально, сразу вне потока (без кадра анимации)', () => {
    renderNav(true);
    expect(nav().className).toContain('bottom-nav--gone');
    expect(nav().getAttribute('aria-hidden')).toBe('true');
  });

  it('показ обратно: сначала кадр «внизу и в потоке», затем въезд', () => {
    const { rerender } = renderNav(true);
    expect(nav().className).toContain('bottom-nav--gone');

    act(() => {
      rerender(
        <I18nProvider initialLocale="ru">
          <BottomNav active="home" onChange={() => {}} onSoon={() => {}} lordLevel={10} hidden={false} />
        </I18nProvider>,
      );
    });
    // Промежуточный кадр: уже в потоке (иначе transition из display:none не
    // проигрывается), но ещё внизу.
    expect(nav().className).not.toContain('bottom-nav--gone');
    expect(nav().className).toContain('bottom-nav--hidden');

    act(() => { vi.advanceTimersByTime(50); });
    expect(nav().className).not.toContain('bottom-nav--hidden');
  });

  it('скрытая панель не ловит клики и не читается скринридером', () => {
    renderNav(true);
    expect(nav().getAttribute('aria-hidden')).toBe('true');
    // pointer-events: none задан в CSS для --hidden; класс на месте.
    expect(nav().className).toContain('bottom-nav--hidden');
  });

  it('быстрое переключение туда-обратно не оставляет панель невидимой', () => {
    const { rerender } = renderNav(false);
    const show = (h) => act(() => {
      rerender(
        <I18nProvider initialLocale="ru">
          <BottomNav active="home" onChange={() => {}} onSoon={() => {}} lordLevel={10} hidden={h} />
        </I18nProvider>,
      );
    });
    show(true);
    act(() => { vi.advanceTimersByTime(100); }); // ещё едет вниз
    show(false);
    act(() => { vi.advanceTimersByTime(NAV_HIDE_MS + 50); });
    // Отложенный таймер скрытия не должен сработать после возврата.
    expect(nav().className).not.toContain('bottom-nav--gone');
    expect(nav().className).not.toContain('bottom-nav--hidden');
  });

  it('кнопки вкладок на месте (панель не сломана)', () => {
    renderNav(false);
    expect(screen.getAllByRole('button').length).toBeGreaterThan(2);
  });
});
