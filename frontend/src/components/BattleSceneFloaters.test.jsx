import React from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../i18n';
import BattleScene, { classifyHit } from './BattleScene';

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});

afterEach(() => vi.useRealTimers());

// Три записи: бафф без урона («-0» красным больше не показываем), воскрешение
// («+N HP» зелёным вместо «-0»), ответ на уклонение (isRiposte — пометка ↺).
const battleResult = {
  winner: 'A',
  log: [
    {
      round: 1,
      attacker: 'Hero',
      attackerId: 'a1',
      attackerSide: 'A',
      target: 'Hero',
      targetId: 'a1',
      targetSide: 'A',
      damage: 0,
      targetHpLeft: 100,
      kind: 'buff',
      statusApply: 'buff',
      statusDuration: 2,
    },
    {
      round: 1,
      attacker: 'Hero',
      attackerId: 'a1',
      attackerSide: 'A',
      target: 'Fallen',
      targetId: 'a2',
      targetSide: 'A',
      damage: 0,
      targetHpLeft: 40,
      kind: 'revive',
      skillName: 'Возвращение',
    },
    {
      round: 1,
      attacker: 'Hero',
      attackerId: 'a1',
      attackerSide: 'A',
      target: 'Foe',
      targetId: 'b1',
      targetSide: 'B',
      damage: 50,
      targetHpLeft: 50,
      kind: 'attack',
      isRiposte: true,
    },
  ],
  teamAResult: [
    { name: 'Hero', combatantId: 'a1', hpLeft: 100, maxHp: 100 },
    { name: 'Fallen', combatantId: 'a2', hpLeft: 0, maxHp: 100 },
  ],
  teamBResult: [{ name: 'Foe', combatantId: 'b1', hpLeft: 50, maxHp: 100 }],
  powerA: 100,
  powerB: 100,
};

const floatTexts = () => [...document.querySelectorAll('.battle-damage-float')].map((el) => el.textContent);

describe('BattleScene · флоатеры неуронных событий', () => {
  it('бафф с damage=0 не даёт «-0», revive даёт «+N HP» зелёным, riposte помечен ↺', async () => {
    vi.useFakeTimers();
    render(
      <I18nProvider initialLocale="ru">
        <BattleScene battleResult={battleResult} heroesCatalog={[]} onDone={() => {}} />
      </I18nProvider>,
    );

    // Запись 1 (бафф): числового «-0» нет (статус-тег «Усиление» — это норма).
    await act(async () => {
      vi.advanceTimersByTime(4500);
      await Promise.resolve();
    });
    expect(floatTexts().some((text) => text.includes('-0'))).toBe(false);

    // Запись 2 (revive): «+40» с зелёным стилем лечения.
    await act(async () => {
      vi.advanceTimersByTime(4500);
      await Promise.resolve();
    });
    expect(floatTexts().some((text) => text.includes('-0'))).toBe(false);
    const healFloat = [...document.querySelectorAll('.battle-damage-float')]
      .find((el) => el.textContent.includes('+40'));
    expect(healFloat).toBeTruthy();
    expect(healFloat.className).toContain('battle-damage-float--heal');

    // Запись 3 (riposte): урон с пометкой ответа. Ближний бой — флоатер встаёт
    // в момент контакта (+750 мс после записи).
    await act(async () => {
      vi.advanceTimersByTime(4500 + 800);
      await Promise.resolve();
    });
    expect(floatTexts().some((text) => text.includes('↺') && text.includes('50'))).toBe(true);
  });
});

describe('classifyHit · пометки особых ударов', () => {
  it('isRiposte — иконка ответа и свой цвет, до ветки isCounter', () => {
    const meta = classifyHit({ kind: 'attack', damage: 50, isRiposte: true });
    expect(meta.icon).toBe('↺');
    expect(meta.color).toBe('#7ec8ff');
  });

  it('isRiposte не перекрывает dodge/heal', () => {
    expect(classifyHit({ kind: 'dodge', isRiposte: true }).icon).toBe('💨');
    expect(classifyHit({ kind: 'heal', isRiposte: true }).icon).toBe('💚');
  });

  it('isCounter без riposte — прежняя плашка', () => {
    expect(classifyHit({ kind: 'attack', isCounter: true }).icon).toBe('🪨');
  });

  it('revive — зелёный, как лечение', () => {
    const meta = classifyHit({ kind: 'revive', damage: 0 });
    expect(meta.color).toBe('#6fcf97');
    expect(meta.icon).toBe('💚');
  });
});
