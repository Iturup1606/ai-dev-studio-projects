import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor, fireEvent } from '@testing-library/react';

// Светлый экран сезонного пропуска: регрессионные проверки по багам прода —
// (а) подсказка ровно в одном узле (двойной текст EN+RU), (б) замочек в углу
// залоченной ячейки + тап ведёт в покупку, кнопки колонок под списком,
// (в) маркеры дней показывают номера строк 1..30, (г) числа в ячейках полные
// (fmtFull), а в узкой панели ресурсов — компактные (fmt).
vi.mock('../utils/api.js', () => ({ api: vi.fn() }));
import { api } from '../utils/api.js';
import { I18nProvider } from '../i18n';
import { InfoProvider } from '../components/InfoTooltip';
import SeasonPassTab from './SeasonPassTab';

const cell = (reward) => ({ reward, claimed: false, claimable: false });
const LEVELS = Array.from({ length: 30 }, (_, i) => ({
  level: i + 1,
  unlocked: i + 1 <= 8,
  free: cell({ crystals: 50 }),
  gold: cell({ crystals: 87500 }),
  diamond: cell({ gold: 1250000 }),
}));
const SEASON_PASS = {
  seasonPassId: 'sp_test', currentDay: 8, totalDays: 30,
  msRemaining: 22 * 86400000, tier: 'free', goldOwned: false, diamondOwned: false,
  unclaimedCount: 0, maxLevel: 30, levels: LEVELS,
};

// Колонки в строке: [free, gold, diamond] (без маркера дня).
const colCell = (row, idx) => row.querySelectorAll('.sp-tab__cell')[idx];

function renderTab(sp = SEASON_PASS, locale = 'en') {
  api.mockImplementation((url) => {
    if (String(url).includes('/api/season-pass/')) return Promise.resolve({ seasonPass: sp });
    return Promise.resolve({ products: [] });
  });
  render(
    <I18nProvider initialLocale={locale}>
      <InfoProvider>
        <SeasonPassTab
          userId="u1"
          resources={{ gold: 1250000, stone: 3400, wood: 120, crystals: 56 }}
          onClose={() => {}}
          onUserUpdate={() => {}}
          onNavigate={() => {}}
        />
      </InfoProvider>
    </I18nProvider>,
  );
  return waitFor(() => expect(document.body.querySelector('.sp-tab__row.is-current')).toBeTruthy());
}

beforeEach(() => {
  api.mockReset();
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('SeasonPassTab — светлый экран пропуска', () => {
  it('(а) подсказка hint рендерится ровно в одном узле (никакого дубля EN+RU в DOM)', async () => {
    await renderTab();
    const hints = document.body.querySelectorAll('.sp-tab__hint');
    expect(hints.length).toBe(1);
    expect(hints[0].textContent).toBe('Claim rewards every day!');
    // И dayOf — тоже один узел с текстом текущей локали.
    const labels = document.body.querySelectorAll('.sp-tab__progress-label');
    expect(labels.length).toBe(1);
    expect(labels[0].textContent).toContain('Day 8');
    // Экран смонтирован один раз (портал не задвоен).
    expect(document.body.querySelectorAll('.sp-tab').length).toBe(1);
    // Русских строк на EN-локали в DOM нет вообще.
    expect(document.body.textContent).not.toContain('Получайте награды');
    expect(document.body.textContent).not.toContain('День 8');
  });

  it('(б) замочек в углу залоченной ячейки, тап открывает покупку; оверлея колонки нет', async () => {
    await renderTab();
    // Оверлей на всю колонку убран — награды видны сквозь приглушение.
    expect(document.body.querySelectorAll('.sp-tab__coloverlay').length).toBe(0);
    const locked = document.body.querySelectorAll('.sp-tab__cell.is-track-locked');
    expect(locked.length).toBeGreaterThan(0);
    locked.forEach((c) => {
      // Один маленький замочек в углу ячейки, ячейка кликабельна (ведёт в покупку).
      expect(c.querySelectorAll('.sp-tab__cell-lock').length).toBe(1);
      expect(c.disabled).toBe(false);
    });
    fireEvent.click(locked[0]);
    expect(document.body.querySelector('.sp-tab__buy')).toBeTruthy();
  });

  it('(б) под списком — кнопки покупки неприобретённых колонок с ценой', async () => {
    await renderTab();
    const strip = document.body.querySelector('.sp-tab__colcta');
    expect(strip).toBeTruthy();
    const gold = strip.querySelector('.sp-tab__colcta-btn--gold');
    const diamond = strip.querySelector('.sp-tab__colcta-btn--diamond');
    expect(gold.textContent).toContain('$10');
    expect(diamond.textContent).toContain('$30');
    fireEvent.click(gold);
    expect(document.body.querySelector('.sp-tab__buy')).toBeTruthy();
  });

  it('(б) купленная колонка — без замочков в ячейках и без кнопки покупки', async () => {
    await renderTab({ ...SEASON_PASS, goldOwned: true });
    const rows = document.body.querySelectorAll('.sp-tab__row:not(.sp-tab__row--head)');
    rows.forEach((row) => {
      // gold — вторая ячейка строки: ни замочка, ни приглушения тира.
      const gold = colCell(row, 1);
      expect(gold.querySelectorAll('.sp-tab__cell-lock').length).toBe(0);
      expect(gold.classList.contains('is-track-locked')).toBe(false);
      // diamond остаётся залоченной.
      expect(colCell(row, 2).querySelectorAll('.sp-tab__cell-lock').length).toBe(1);
    });
    const strip = document.body.querySelector('.sp-tab__colcta');
    expect(strip.querySelector('.sp-tab__colcta-btn--gold')).toBeNull();
    expect(strip.querySelector('.sp-tab__colcta-btn--diamond')).toBeTruthy();
  });

  it('(в) маркеры дней показывают номера строк 1..30, а не впечатанную «8»', async () => {
    await renderTab();
    const rows = document.body.querySelectorAll('.sp-tab__row:not(.sp-tab__row--head)');
    expect(rows.length).toBe(30);
    rows.forEach((row, i) => {
      const mark = row.querySelector('.sp-tab__daymark b');
      expect(mark).toBeTruthy();
      expect(mark.textContent).toBe(String(i + 1));
    });
    // Ассет маркера — версия без впечатанной цифры.
    const img = document.body.querySelector('.sp-tab__daymark img');
    expect(img.getAttribute('src')).toContain('37_day_marker_blank');
  });

  it('(г) числа в ячейках — полные (fmtFull), в панели ресурсов — компактные (fmt)', async () => {
    await renderTab();
    const amounts = [...document.body.querySelectorAll('.sp-tab__cell-amount')].map((n) => n.textContent);
    expect(amounts.length).toBeGreaterThan(0);
    amounts.forEach((s) => expect(s).not.toMatch(/K|M|К|М$/));
    // 87500 и 1250000 в ячейках выводятся целиком с разделителями разрядов.
    expect(amounts.some((s) => /^87[,\s\u00a0]?500$/.test(s))).toBe(true);
    expect(amounts.some((s) => /^1[,\s\u00a0]?250[,\s\u00a0]?000$/.test(s))).toBe(true);
    // Панель ресурсов узкая — там компактная форма: 1250000 → 1.3M, 3400 → 3.4K.
    const res = [...document.body.querySelectorAll('.sp-tab__res b')].map((n) => n.textContent);
    expect(res).toContain('1.3M');
    expect(res).toContain('3.4K');
    expect(res).toContain('120');
  });

  it('(д) нижние кнопки — PNG-ассеты 39/40; для EN текст поверх на непрозрачной подложке', async () => {
    await renderTab();
    const upgrade = document.body.querySelector('.sp-tab__upgrade');
    expect(upgrade).toBeTruthy();
    const img = upgrade.querySelector('img');
    expect(img).toBeTruthy();
    expect(img.getAttribute('src')).toContain('40_get_pass_button');
    // EN-локаль: поверх впечатанного RU — свой текст на подложке в цвет кнопки.
    const overlay = upgrade.querySelector('.sp-tab__btn-text--gold');
    expect(overlay).toBeTruthy();
    expect(overlay.textContent).toContain('Upgrade pass');
    const claimAll = document.body.querySelector('.sp-tab__claimall');
    expect(claimAll.querySelector('img').getAttribute('src')).toContain('39_claim_all_button');
    expect(claimAll.querySelector('.sp-tab__btn-text--light')).toBeTruthy();
  });
});
