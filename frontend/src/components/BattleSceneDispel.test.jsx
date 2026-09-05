import React from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../i18n';
import BattleScene from './BattleScene';

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});

afterEach(() => vi.useRealTimers());

// Раунд 1: бафф щита на врага → диспел снимает его. Записи по 4500 мс
// (baseDelay 1800 / 0.4), проверяем сразу после каждой.
const battleResult = {
  winner: 'A',
  log: [
    {
      round: 1,
      attacker: 'Hero',
      attackerId: 'a1',
      attackerSide: 'A',
      target: 'Foe',
      targetId: 'b1',
      targetSide: 'B',
      damage: 0,
      targetHpLeft: 100,
      kind: 'buff',
      statusApply: 'shield',
      statusDuration: 2,
      appliedStatuses: [{ type: 'shield', target: 'Foe', targetId: 'b1', targetSide: 'B', duration: 2 }],
    },
    {
      round: 1,
      attacker: 'Hero',
      attackerId: 'a1',
      attackerSide: 'A',
      target: 'Foe',
      targetId: 'b1',
      targetSide: 'B',
      damage: 0,
      targetHpLeft: 100,
      kind: 'buff',
      appliedStatuses: [{ type: 'dispel', target: 'Foe', targetId: 'b1', targetSide: 'B', duration: 0 }],
    },
  ],
  teamAResult: [{ name: 'Hero', combatantId: 'a1', hpLeft: 100, maxHp: 100 }],
  teamBResult: [{ name: 'Foe', combatantId: 'b1', hpLeft: 100, maxHp: 100 }],
  powerA: 100,
  powerB: 100,
};

const buffsOfTarget = () => document.querySelectorAll('[data-vfxkey="B-b1"] .battle-status-live');

describe('BattleScene · dispel', () => {
  it('событие dispel снимает бафф-иконки с цели и показывает флоатер, без ✦-пустышки', async () => {
    vi.useFakeTimers();
    render(
      <I18nProvider initialLocale="ru">
        <BattleScene battleResult={battleResult} heroesCatalog={[]} onDone={() => {}} />
      </I18nProvider>,
    );

    // Запись 1: щит лёг на врага — иконка статуса видна.
    await act(async () => {
      vi.advanceTimersByTime(4500);
      await Promise.resolve();
    });
    expect(buffsOfTarget().length).toBeGreaterThan(0);

    // Запись 2: dispel — иконка щита исчезает СРАЗУ, а не по раунду истечения.
    await act(async () => {
      vi.advanceTimersByTime(4500);
      await Promise.resolve();
    });
    expect(buffsOfTarget().length).toBe(0);

    // Понятный визуал: флоатер-тег «Снятие усилений» над целью.
    const floats = [...document.querySelectorAll('.battle-damage-float')].map((el) => el.textContent);
    expect(floats.some((text) => text.includes('Снятие усилений'))).toBe(true);

    // ✦-пустышки (dispel как «статус» без иконки) нет и не было.
    expect(document.body.textContent).not.toContain('✦');
  });
});
