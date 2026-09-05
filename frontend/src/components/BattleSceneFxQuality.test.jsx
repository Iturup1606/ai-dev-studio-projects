import React from 'react';
import { render } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../i18n';
import BattleScene from './BattleScene';

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});

beforeEach(() => localStorage.clear());
afterEach(() => vi.useRealTimers());

const battleResult = {
  winner: 'A',
  log: [{
    round: 1,
    attacker: 'Hero',
    attackerId: 'a1',
    attackerSide: 'A',
    target: 'Foe',
    targetId: 'b1',
    targetSide: 'B',
    damage: 10,
    targetHpLeft: 90,
    kind: 'attack',
  }],
  teamAResult: [{ name: 'Hero', combatantId: 'a1', hpLeft: 100, maxHp: 100 }],
  teamBResult: [{ name: 'Foe', combatantId: 'b1', hpLeft: 90, maxHp: 100 }],
  powerA: 100,
  powerB: 100,
};

function renderScene() {
  return render(
    <I18nProvider initialLocale="ru">
      <BattleScene battleResult={battleResult} heroesCatalog={[]} onDone={() => {}} />
    </I18nProvider>,
  );
}

describe('BattleScene · миграция fxQuality v3', () => {
  it('явный low игрока уважается — принудительного апгрейда low→high больше нет', () => {
    vi.useFakeTimers();
    localStorage.setItem('aob_fx_quality', 'low');
    renderScene();
    expect(localStorage.getItem('aob_fx_quality')).toBe('low');
    expect(localStorage.getItem('aob_fx_quality_v3')).toBe('1');
  });

  it('явный low после старой v2-миграции тоже уважается', () => {
    vi.useFakeTimers();
    localStorage.setItem('aob_fx_quality', 'low');
    localStorage.setItem('aob_fx_quality_v2', '1'); // v2 уже отработала раньше
    renderScene();
    expect(localStorage.getItem('aob_fx_quality')).toBe('low');
  });

  it('неопределившемуся (нет сохранённого значения) ставится high', () => {
    vi.useFakeTimers();
    renderScene();
    expect(localStorage.getItem('aob_fx_quality')).toBe('high');
    expect(localStorage.getItem('aob_fx_quality_v3')).toBe('1');
  });

  it('после миграции сохранённое значение читается как есть', () => {
    vi.useFakeTimers();
    localStorage.setItem('aob_fx_quality', 'medium');
    localStorage.setItem('aob_fx_quality_v3', '1');
    renderScene();
    expect(localStorage.getItem('aob_fx_quality')).toBe('medium');
  });
});
