import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';

import DailyLoginModal from './DailyLoginModal';
import { I18nProvider } from '../i18n';

/**
 * Жалоба игрока: «после первой недели награды не обновляются».
 *
 * Сервер считал верно, ломался показ: ячейки сравнивались напрямую с
 * `loginStreak`, а он с 1.9.40 растёт бесконечно. С восьмого дня «сегодня» не
 * подсвечивалось вовсе, а все семь дней получали галочку «пройдено» — календарь
 * выглядел застывшим и начатым заново.
 */
const wrap = (ui) => render(<I18nProvider>{ui}</I18nProvider>);
const cells = () => [...document.querySelectorAll('.daily-cell')];

describe('DailyLoginModal · серия длиннее недели', () => {
  it('первая неделя: подсвечен свой день', () => {
    wrap(<DailyLoginModal streak={3} onClaim={() => {}} onClose={() => {}} />);
    const today = cells().filter((c) => c.classList.contains('daily-cell-today'));
    expect(today).toHaveLength(1);
    expect(today[0].textContent).toContain('3');
    expect(cells().filter((c) => c.classList.contains('daily-cell-past'))).toHaveLength(2);
  });

  it('девятый день серии = второй день таблицы, а не пустой календарь', () => {
    wrap(<DailyLoginModal streak={9} multiplier={1.08} onClaim={() => {}} onClose={() => {}} />);
    const today = cells().filter((c) => c.classList.contains('daily-cell-today'));
    expect(today).toHaveLength(1);
    expect(today[0].textContent).toContain('2');
    // Ровно один день позади, а не все семь.
    expect(cells().filter((c) => c.classList.contains('daily-cell-past'))).toHaveLength(1);
  });

  it('со второй недели видно, что серия продолжается', () => {
    wrap(<DailyLoginModal streak={9} multiplier={1.08} onClaim={() => {}} onClose={() => {}} />);
    const line = document.querySelector('.daily-streak-line');
    expect(line).toBeTruthy();
    expect(line.textContent).toContain('9');
    expect(line.textContent).toContain('1.08');
  });

  it('на первой неделе строка серии не показывается', () => {
    wrap(<DailyLoginModal streak={4} onClaim={() => {}} onClose={() => {}} />);
    expect(document.querySelector('.daily-streak-line')).toBeNull();
  });

  it('седьмой день показывает две карты призыва', () => {
    wrap(<DailyLoginModal streak={7} onClaim={() => {}} onClose={() => {}} />);
    const today = cells().find((c) => c.classList.contains('daily-cell-today'));
    expect(today.textContent).toContain('2');
    expect(today.querySelector('img[alt*="Карта"], img[src*="summon-card"]')).toBeTruthy();
  });
});
