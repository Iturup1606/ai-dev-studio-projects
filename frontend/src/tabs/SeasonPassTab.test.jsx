import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor, fireEvent } from '@testing-library/react';

// Светлый экран сезонного пропуска: регрессионные проверки по багам прода —
// (а) подсказка ровно в одном узле (двойной текст EN+RU), (б) замки убраны
// из ячеек, один оверлей на неприобретённую колонку, (в) маркеры дней
// показывают номера строк 1..30, (г) числа полные (fmtFull, без «K»).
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

  it('(б) замков в ячейках нет; неприобретённые колонки закрыты одним оверлеем с CTA', async () => {
    await renderTab();
    expect(document.body.querySelectorAll('.sp-tab__cell-lock').length).toBe(0);
    // Ни одного символа 🔒 внутри ячеек наград.
    document.body.querySelectorAll('.sp-tab__cell').forEach((c) => {
      expect(c.textContent).not.toContain('🔒');
    });
    const overlays = document.body.querySelectorAll('.sp-tab__coloverlay');
    expect(overlays.length).toBe(2); // gold + diamond не куплены
    expect(document.body.querySelectorAll('.sp-tab__coloverlay--gold').length).toBe(1);
    expect(document.body.querySelectorAll('.sp-tab__coloverlay--diamond').length).toBe(1);
    // Залоченные по тиру ячейки некликабельны по награде.
    const locked = document.body.querySelectorAll('.sp-tab__cell.is-track-locked');
    expect(locked.length).toBeGreaterThan(0);
    locked.forEach((c) => expect(c.disabled).toBe(true));
    // Клик по CTA оверлея открывает панель покупки.
    fireEvent.click(document.body.querySelector('.sp-tab__coloverlay--gold .sp-tab__coloverlay-cta'));
    expect(document.body.querySelector('.sp-tab__buy')).toBeTruthy();
  });

  it('(б) купленная колонка оверлеем не закрывается', async () => {
    await renderTab({ ...SEASON_PASS, goldOwned: true });
    expect(document.body.querySelectorAll('.sp-tab__coloverlay--gold').length).toBe(0);
    expect(document.body.querySelectorAll('.sp-tab__coloverlay--diamond').length).toBe(1);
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

  it('(г) числа в ячейках и панели ресурсов — полные (fmtFull, без «K»)', async () => {
    await renderTab();
    const amounts = [...document.body.querySelectorAll('.sp-tab__cell-amount')].map((n) => n.textContent);
    expect(amounts.length).toBeGreaterThan(0);
    amounts.forEach((s) => expect(s).not.toMatch(/K|M|К|М$/));
    // 87500 и 1250000 выводятся целиком с разделителями разрядов.
    expect(amounts.some((s) => /^87[,\s\u00a0]?500$/.test(s))).toBe(true);
    expect(amounts.some((s) => /^1[,\s\u00a0]?250[,\s\u00a0]?000$/.test(s))).toBe(true);
    const res = [...document.body.querySelectorAll('.sp-tab__res b')].map((n) => n.textContent);
    res.forEach((s) => expect(s).not.toMatch(/K|M|К|М$/));
    expect(res.some((s) => /^1[,\s\u00a0]?250[,\s\u00a0]?000$/.test(s))).toBe(true);
  });
});
