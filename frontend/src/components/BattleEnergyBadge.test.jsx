// Счётчик боёв с таймером восполнения (1.9.39).
//
// Жалоба владельца: «надо в арене во все вкладки время восполнения боя возле
// боёв». Таймер жил только на вкладке PvP; подземелье и башня показывали голое
// «⚔ 3/12», и игрок не понимал, ждать ему пять минут или час.
//
// Тесты держат три вещи: таймер появляется, когда есть чего ждать; при полном
// запасе его нет (иначе он врал бы «ещё 5:00» на 12/12); и отсчёт живой — он
// идёт от локального времени, а не замирает до следующего ответа API.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import BattleEnergyBadge, { formatLeft } from './BattleEnergyBadge';
import { I18nProvider } from '../i18n';

const withI18n = (ui) => render(<I18nProvider>{ui}</I18nProvider>);

afterEach(() => { vi.useRealTimers(); });

describe('формат остатка', () => {
  it('под час — минуты и секунды', () => {
    expect(formatLeft(65_000)).toBe('1:05');
    expect(formatLeft(9_000)).toBe('0:09');
  });

  it('свыше часа — часы тоже видно', () => {
    expect(formatLeft(3 * 3600_000 + 4 * 60_000 + 5000)).toBe('3:04:05');
  });

  it('отрицательное и нулевое не ломают строку', () => {
    expect(formatLeft(0)).toBe('0:00');
    expect(formatLeft(-500)).toBe('0:00');
  });
});

describe('бейдж боёв', () => {
  it('показывает запас и таймер, когда бои неполные', () => {
    withI18n(<BattleEnergyBadge energy={{ current: 3, max: 12, msUntilNext: 125_000 }} />);
    expect(screen.getByText(/3\/12/)).toBeTruthy();
    expect(screen.getByText('2:05')).toBeTruthy();
  });

  it('при полном запасе таймера нет — ждать нечего', () => {
    const { container } = withI18n(<BattleEnergyBadge energy={{ current: 12, max: 12, msUntilNext: 300_000 }} />);
    expect(container.querySelector('.battle-energy-badge__timer')).toBeNull();
  });

  it('пустой запас помечается отдельно — по нему красится подсказка', () => {
    const { container } = withI18n(<BattleEnergyBadge energy={{ current: 0, max: 12, msUntilNext: 60_000 }} />);
    expect(container.querySelector('.battle-energy-badge--empty')).toBeTruthy();
  });

  it('без данных о боях бейдж не рисуется вовсе', () => {
    const { container } = withI18n(<BattleEnergyBadge energy={null} />);
    expect(container.querySelector('.battle-energy-badge')).toBeNull();
  });

  it('отсчёт живой: через 5 секунд на экране на 5 секунд меньше', () => {
    vi.useFakeTimers();
    withI18n(<BattleEnergyBadge energy={{ current: 1, max: 12, msUntilNext: 30_000 }} />);
    expect(screen.getByText('0:30')).toBeTruthy();
    act(() => { vi.advanceTimersByTime(5000); });
    expect(screen.getByText('0:25')).toBeTruthy();
  });

  it('кнопка покупки появляется только когда есть куда её вести', () => {
    const { container, rerender } = withI18n(<BattleEnergyBadge energy={{ current: 1, max: 12, msUntilNext: 1000 }} />);
    expect(container.querySelector('.battle-energy-badge__plus')).toBeNull();
    rerender(
      <I18nProvider>
        <BattleEnergyBadge energy={{ current: 1, max: 12, msUntilNext: 1000 }} onBuy={() => {}} />
      </I18nProvider>,
    );
    expect(container.querySelector('.battle-energy-badge__plus')).toBeTruthy();
  });
});
