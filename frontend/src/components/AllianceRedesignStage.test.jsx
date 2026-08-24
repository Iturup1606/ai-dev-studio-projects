import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// Обзор альянса — редизайн, этап 1 (design-previews/alliance-redesign).
// Гонимся за пограничными случаями живых данных: произвольный масштаб опыта
// уровня, пустая и полная казна, разный дневной пул арены (Elite 15 вместо 10).
vi.mock('../utils/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }));

import { api } from '../utils/api.js';
import { I18nProvider } from '../i18n';
import { InfoProvider } from './InfoTooltip';
import AllianceRedesignStage from './AllianceRedesignStage';

const wrap = (node) => render(
  <I18nProvider initialLocale="ru">
    <InfoProvider>{node}</InfoProvider>
  </I18nProvider>,
);

/** Базовая гильдия: конкретный случай задаёт только отличающиеся поля. */
function makeGuild(overrides = {}) {
  return {
    id: 'g1',
    name: 'Night Union',
    tag: 'RUS',
    level: 2,
    gloryXp: 578,
    gloryXpNext: 696,
    memberCount: 16,
    maxMembers: 45,
    emblem: { art: 'dragon-fang', tint: 'jade' },
    treasury: { gold: 0, wood: 0, stone: 0, iron: 0, crystals: 0 },
    treasuryCap: 800000,
    today: {
      arena: { used: 0, max: 10 },
      boss: { used: 0, max: 5 },
      help: { used: 0, max: 20 },
      stars: { used: 0, max: 3 },
    },
    activity: { totalStars: 0, target: 90, members: [], chests: [] },
    announcement: null,
    members: [],
    ...overrides,
  };
}

const renderStage = (guild, props = {}) => wrap(
  <AllianceRedesignStage
    userId="u1"
    guild={guild}
    resources={{ gold: 100, wood: 100, stone: 100, iron: 100, crystals: 5 }}
    canManage={false}
    onHome={() => {}}
    onTab={() => {}}
    onUpdate={() => {}}
    onUserUpdate={() => {}}
    {...props}
  />,
);

beforeEach(() => { api.mockReset(); api.mockResolvedValue({}); });

describe('обзор альянса (редизайн): баннер и опыт уровня', () => {
  it('клан ур.2 (578/696) — полоса ~83%, подпись с реальными числами', () => {
    const { container } = renderStage(makeGuild());
    const fill = container.querySelector('.alrd__b-xp-fill');
    const pct = parseFloat(fill.style.width);
    expect(pct).toBeGreaterThan(82);
    expect(pct).toBeLessThan(84);
    expect(screen.getByText(/578 \/ 696/)).toBeTruthy();
  });

  it('клан ур.23 (18489/237279) — полоса ~8%, без переполнения и NaN', () => {
    const { container } = renderStage(makeGuild({ level: 23, gloryXp: 18489, gloryXpNext: 237279 }));
    const fill = container.querySelector('.alrd__b-xp-fill');
    const pct = parseFloat(fill.style.width);
    expect(Number.isNaN(pct)).toBe(false);
    expect(pct).toBeGreaterThan(7);
    expect(pct).toBeLessThan(9);
  });

  it('клан ур.30 (максимум) — «MAX» вместо полосы опыта', () => {
    const { container } = renderStage(makeGuild({ level: 30, gloryXp: 0, gloryXpNext: 0 }));
    expect(container.querySelector('.alrd__b-xp-fill')).toBeNull();
    expect(screen.getByText('MAX')).toBeTruthy();
  });

  it('слава и мощь клана видны на баннере (привычные показатели, компактно)', () => {
    renderStage(makeGuild({ glory: 12345, totalPower: 987654 }));
    expect(screen.getByText('Слава')).toBeTruthy();
    expect(screen.getByText('Мощь')).toBeTruthy();
    expect(screen.getByText(/12[., ]?345|12\.3|12K/i)).toBeTruthy();
  });

  it('состав: «2 / 45» и «37 / 45» рендерятся как есть', () => {
    const two = renderStage(makeGuild({ memberCount: 2 }));
    expect(screen.getByText('2', { selector: '.alrd__b-row b' })).toBeTruthy();
    expect(screen.getByText(/\/ 45/)).toBeTruthy();
    two.unmount();
    renderStage(makeGuild({ memberCount: 37 }));
    expect(screen.getByText('37', { selector: '.alrd__b-row b' })).toBeTruthy();
  });
});

describe('обзор альянса (редизайн): кольца активности', () => {
  it('арена Elite {used:3,max:15} — текст «3 / 15», а не «/10»', () => {
    renderStage(makeGuild({ today: { arena: { used: 3, max: 15 }, boss: { used: 1, max: 5 }, help: { used: 2, max: 20 } } }));
    expect(screen.getByText('3 / 15')).toBeTruthy();
    expect(screen.getByText('1 / 5')).toBeTruthy();
    expect(screen.getByText('2 / 20')).toBeTruthy();
  });

  it('0/10 — штатное состояние, рендерится «0 / 10»', () => {
    renderStage(makeGuild());
    expect(screen.getByText('0 / 10')).toBeTruthy();
    expect(screen.getByText('0 / 5')).toBeTruthy();
    expect(screen.getByText('0 / 20')).toBeTruthy();
  });

  it('подпись блока — персональная («твоя активность сегодня»), не альянса', () => {
    renderStage(makeGuild());
    expect(screen.getByText('Твоя активность сегодня')).toBeTruthy();
  });

  it('кольцо «Помощь» — кнопка: клик шлёт help/click', async () => {
    renderStage(makeGuild());
    fireEvent.click(screen.getByText('Помощь').closest('button'));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/alliance/help/click', { userId: 'u1' }));
  });
});

describe('обзор альянса (редизайн): казна', () => {
  it('пустая казна — пять нулей без скелетона и NaN', () => {
    const { container } = renderStage(makeGuild());
    const values = [...container.querySelectorAll('.alrd__treas-item b')].map((n) => n.textContent);
    expect(values).toEqual(['0', '0', '0', '0', '0']);
    expect(container.querySelector('.alrd__treas-full')).toBeNull();
  });

  it('ресурс на потолке (gold === treasuryCap) — виден индикатор «казна полна»', () => {
    const { container } = renderStage(makeGuild({
      treasury: { gold: 800000, wood: 10, stone: 0, iron: 0, crystals: 0 },
      treasuryCap: 800000,
    }));
    expect(screen.getByText('Казна полна — улучшите Сокровищницу')).toBeTruthy();
    expect(container.querySelector('.alrd__treas-item.is-full')).toBeTruthy();
  });

  it('кнопка DONATE открывает существующий лист вклада', () => {
    renderStage(makeGuild());
    fireEvent.click(screen.getByRole('button', { name: 'Внести ресурсы' }));
    expect(screen.getByText('Внести в казну')).toBeTruthy();
  });
});

describe('обзор альянса (редизайн): навигация', () => {
  it('четыре карточки ведут на свои экраны, «Обзор» помечен текущим', () => {
    const onTab = vi.fn();
    renderStage(makeGuild(), { onTab });
    const overview = screen.getByRole('button', { name: 'Обзор' });
    expect(overview.getAttribute('aria-current')).toBe('page');
    fireEvent.click(screen.getByRole('button', { name: 'Битвы' }));
    expect(onTab).toHaveBeenCalledWith('battles');
    fireEvent.click(screen.getByRole('button', { name: 'Развитие' }));
    expect(onTab).toHaveBeenCalledWith('development');
  });

  it('нижний ряд: «Настройки» активны, задания и события — «Скоро» без бейджа', () => {
    const onTab = vi.fn();
    const { container } = renderStage(makeGuild(), { onTab });
    fireEvent.click(screen.getByRole('button', { name: /Настройки/ }));
    expect(onTab).toHaveBeenCalledWith('settings');
    const disabled = container.querySelectorAll('.alrd__foot-item.is-disabled');
    expect(disabled.length).toBe(2);
    expect(screen.getAllByText('Скоро').length).toBe(2);
    // Фальшивого бейджа с числом событий быть не должно.
    expect(container.querySelector('.foot-badge, .alrd__badge')).toBeNull();
  });
});
