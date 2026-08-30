import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

// api подгружается на импорте CastleTab (useSummonOdds и др.) — глушим сеть.
vi.mock('../utils/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }));

import { I18nProvider, LANG_STORAGE_KEY } from '../i18n';
import { InfoProvider } from '../components/InfoTooltip';
import { AltarPanel } from './CastleTab';

// 1.8.2: золотой алтарь — 200К🪙 за призыв / 2М🪙 за ×10 (вкладка за 50К убрана),
// цена приходит с сервера (user.goldSummonCost), кнопка покупки карты призыва
// за золото скрыта (избыточна при новой цене; backend-роут оставлен для
// совместимости). Пити 1/40 не тронуто.
// 2.0.28: локальный фолбэк цены удалён — без goldSummonCost кнопка показывает
// загрузку, а не угаданное число.

const wrap = (node) => render(
  <I18nProvider initialLocale="ru">
    <InfoProvider>{node}</InfoProvider>
  </I18nProvider>,
);

function renderGoldBanner(props = {}) {
  const utils = wrap(
    <AltarPanel
      onSummon={() => Promise.resolve()}
      onGoldSummon={() => Promise.resolve()}
      onBack={() => {}}
      resources={{ gold: 3000000, crystals: 0, summonCards: 0 }}
      goldSummonLeft={30}
      goldSummonPity={5}
      goldSummonPityMax={40}
      {...props}
    />,
  );
  // Переключаемся с кристального баннера на золотой.
  fireEvent.click(screen.getByLabelText('Следующий баннер'));
  return utils;
}

// Тексты цен вида «{fmt(gold)}/{fmt(cost)}» внутри кнопок призыва.
function summonCostTexts(container) {
  return [...container.querySelectorAll('.altar-summon-btn__cost')].map((el) => el.textContent);
}

beforeEach(() => {
  // fmt() читает локаль из localStorage — фиксируем ru («200.0К», «2.0М»).
  localStorage.setItem(LANG_STORAGE_KEY, 'ru');
});

describe('AltarPanel · золотой алтарь (1.8.2)', () => {
  it('без goldSummonCost цена не угадывается — кнопки в состоянии загрузки', () => {
    const { container } = renderGoldBanner();
    const costs = summonCostTexts(container);
    expect(costs).toHaveLength(2);
    expect(costs[0]).toContain('Загрузка');
    expect(costs[1]).toContain('Загрузка');
    // Никакой «фолбэк-цены»: ни 200К, ни 50К подглядывать нельзя.
    expect(costs.join(' ')).not.toContain('200.0К');
    expect(costs.join(' ')).not.toContain('50.0К');
    const buttons = container.querySelectorAll('.altar-summon-btn--gold');
    expect(buttons[0].disabled).toBe(true);
    expect(buttons[1].disabled).toBe(true);
  });

  it('цена берётся с сервера (goldSummonCost), а не из локальной константы', () => {
    const { container } = renderGoldBanner({ goldSummonCost: { single: 250000, multi: 2500000 } });
    const costs = summonCostTexts(container);
    expect(costs[0]).toContain('250.0К');
    expect(costs[1]).toContain('2.5М');
  });

  it('кнопка покупки карты призыва за золото скрыта', () => {
    renderGoldBanner();
    expect(screen.queryByText('Карта призыва')).toBeNull();
    expect(document.querySelector('.altar-summon-row--card')).toBeNull();
  });

  it('пити 1/40 отображается как раньше', () => {
    renderGoldBanner();
    expect(screen.getByText('5/40')).toBeTruthy();
  });

  it('одиночный призыв недоступен при золоте меньше серверной цены', () => {
    const { container } = renderGoldBanner({
      resources: { gold: 150000, crystals: 0, summonCards: 0 },
      goldSummonCost: { single: 200000, multi: 2000000 },
    });
    const buttons = container.querySelectorAll('.altar-summon-btn--gold');
    expect(buttons[0].disabled).toBe(true);
    expect(buttons[1].disabled).toBe(true);
  });
});
