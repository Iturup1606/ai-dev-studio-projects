import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { I18nProvider } from '../i18n';
import TerritoryTab from './TerritoryTab';

/**
 * Жалоба игрока (Nobrakes, 01.08): «can't recall my squad or collect either».
 *
 * Причина оказалась не в самих действиях — они работают, — а в том, что экран
 * территорий НЕ ПОКАЗЫВАЛ отказы сервера вообще. Игрок упирался в дневной лимит
 * сборов (24 в сутки) и видел ровно одно: кнопка «Собрать» ничего не делает.
 *
 * Эти тесты держат две вещи: лимит виден заранее, а любой отказ сервера
 * появляется на экране.
 */

const OWNED = {
  iron_1: { claimed: true, claimedAt: Date.now() - 3 * 3600 * 1000, resType: 'iron', squadIndex: 0 },
};

function renderTab(props = {}) {
  return render(
    <I18nProvider initialLocale="ru">
      <TerritoryTab
        territory={OWNED}
        territorySlots={{ gold: 2, wood: 2, stone: 2, iron: 2 }}
        territoryStats={{ collectsToday: 0, collectDailyMax: 24, pendingManual: 5000 }}
        territorySquads={{ 0: 'iron_1' }}
        freeSquads={[1, 2]}
        squadPowers={[1200, 0, 0]}
        castleLevel={7}
        resources={{ gold: 0, wood: 0, stone: 0, iron: 0 }}
        lordLevel={10}
        onAttack={() => {}}
        onCollect={() => {}}
        onCollectAll={() => {}}
        onRelease={() => {}}
        onExpand={() => {}}
        {...props}
      />
    </I18nProvider>,
  );
}

/** Открыть карточку захваченной шахты (iron_1 — единственная наша). */
function openOwnedPlot(container) {
  const owned = container.querySelector('.iso-ter__plot--owned');
  fireEvent.click(owned);
}

describe('Территории — дневной лимит сборов виден игроку', () => {
  it('лимит не исчерпан: «Собрать» доступна, предупреждения нет', () => {
    const { container } = renderTab();
    openOwnedPlot(container);
    const collect = Array.from(container.querySelectorAll('.ter-sheet button')).find((b) => /Собрать/.test(b.textContent));
    expect(collect).toBeTruthy();
    expect(collect.disabled).toBe(false);
    expect(container.querySelector('.ter-error')).toBeNull();
  });

  it('лимит исчерпан: кнопка гаснет и на экране висит объяснение', () => {
    const { container } = renderTab({
      territoryStats: { collectsToday: 24, collectDailyMax: 24, pendingManual: 5000 },
    });
    openOwnedPlot(container);
    const collect = Array.from(container.querySelectorAll('.ter-sheet button')).find((b) => /Собрать/.test(b.textContent));
    expect(collect.disabled).toBe(true);
    // Раньше экран молчал — игрок видел только неработающую кнопку.
    expect(container.querySelector('.ter-error')).toBeTruthy();
    expect(container.querySelector('.ter-error').textContent).toMatch(/лимит/i);
  });
});

describe('Территории — статус автосбора и сгоревшее', () => {
  it('автосбор закрыт: видна подсказка про замок 2 ур.', () => {
    const { container } = renderTab({
      territoryStats: { collectsToday: 0, collectDailyMax: 24, pendingManual: 5000, autoUnlocked: false, nextAutoUnlock: { castleLevel: 2, pct: 22 } },
    });
    const el = container.querySelector('.ter-auto');
    expect(el).toBeTruthy();
    expect(el.textContent).toMatch(/Автосбор откроется на замке 2 ур\./);
  });

  it('автосбор активен: виден процент', () => {
    const { container } = renderTab({
      territoryStats: { collectsToday: 0, collectDailyMax: 24, pendingManual: 5000, autoUnlocked: true, autoCollectPct: 22 },
    });
    const el = container.querySelector('.ter-auto--on');
    expect(el).toBeTruthy();
    expect(el.textContent).toMatch(/Автосбор активен/);
    expect(el.textContent).toMatch(/22%/);
  });

  it('«Собрать всё» гаснет при дневном капе — как и одиночный сбор', () => {
    const { container } = renderTab({
      territoryStats: { collectsToday: 24, collectDailyMax: 24, pendingManual: 5000 },
    });
    const collectAll = container.querySelector('.ter-hud__collect');
    expect(collectAll.disabled).toBe(true);
  });

  it('лимит не исчерпан: «Собрать всё» доступна', () => {
    const { container } = renderTab();
    const collectAll = container.querySelector('.ter-hud__collect');
    expect(collectAll.disabled).toBe(false);
  });

  it('слот новой схемы: накопленное из accruedManual, строка «сгорело» по lostAmount', () => {
    const { container } = renderTab({
      territory: {
        iron_1: {
          claimed: true,
          claimedAt: Date.now() - 3600 * 1000,
          lastAccrueAt: Date.now(),
          accruedManual: 3000,
          lostAmount: 500,
          resType: 'iron',
          squadIndex: 0,
        },
      },
    });
    openOwnedPlot(container);
    const sheet = container.querySelector('.ter-sheet');
    expect(sheet.textContent).toMatch(/Сгорело/);
    expect(sheet.textContent).toMatch(/500/);
  });
});

describe('Территории — отказ сервера виден на экране', () => {
  it('ошибка сбора показывается прямо в разделе', async () => {
    const onCollect = vi.fn().mockResolvedValue('Дневной лимит сбора с участков исчерпан');
    const { container } = renderTab({ onCollect });
    openOwnedPlot(container);
    const collect = Array.from(container.querySelectorAll('.ter-sheet button')).find((b) => /Собрать/.test(b.textContent));
    fireEvent.click(collect);
    await waitFor(() => expect(onCollect).toHaveBeenCalledWith('iron_1'));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/лимит/i));
  });

  it('ошибка отзыва отряда тоже показывается, а не теряется', async () => {
    const onRelease = vi.fn().mockResolvedValue('Отряд занят другим делом');
    const { container } = renderTab({ onRelease });
    openOwnedPlot(container);
    const recall = Array.from(container.querySelectorAll('.ter-sheet button')).find((b) => /Забрать отряд|Отозвать/.test(b.textContent));
    fireEvent.click(recall);
    await waitFor(() => expect(onRelease).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(/занят/i));
  });
});
