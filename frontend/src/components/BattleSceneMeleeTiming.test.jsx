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

const battleResult = {
  winner: 'A',
  log: [{
    round: 1,
    attacker: 'Velvet Hellblade',
    attackerId: 'a1',
    attackerSide: 'A',
    target: 'Voidweaver Arachnid',
    targetId: 'b1',
    targetSide: 'B',
    damage: 30,
    targetHpLeft: 70,
    kind: 'attack',
  }],
  teamAResult: [{
    name: 'Velvet Hellblade',
    combatantId: 'a1',
    templateId: 'velvet_hellblade',
    image: '/images/heroes/battle-stance/velvet_hellblade_rig_v4/body.webp',
    hpLeft: 100,
    maxHp: 100,
  }],
  teamBResult: [{
    name: 'Voidweaver Arachnid',
    combatantId: 'b1',
    templateId: 'ba_arachnid',
    unitType: 'hero',
    hpLeft: 70,
    maxHp: 100,
  }],
  powerA: 100,
  powerB: 100,
};

describe('BattleScene · melee contact timing', () => {
  it('сначала запускает подход, затем показывает попадание и урон', async () => {
    vi.useFakeTimers();
    render(
      <I18nProvider initialLocale="ru">
        <BattleScene
          battleResult={battleResult}
          heroesCatalog={[{ templateId: 'velvet_hellblade', class: 'assassin' }]}
          onDone={() => {}}
        />
      </I18nProvider>,
    );

    await act(async () => {
      vi.advanceTimersByTime(4500);
      await Promise.resolve();
    });

    const attacker = document.querySelector('[data-vfxkey="A-a1"] .battle-unit');
    const target = document.querySelector('[data-vfxkey="B-b1"] .battle-unit');
    expect(attacker).toHaveClass('battle-unit--approach');
    expect(target).not.toHaveClass('battle-unit--hit');
    expect(document.querySelector('.battle-damage-float')).toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(749);
      await Promise.resolve();
    });
    expect(target).not.toHaveClass('battle-unit--hit');

    await act(async () => {
      vi.advanceTimersByTime(1);
      await Promise.resolve();
    });
    expect(target).toHaveClass('battle-unit--hit');
    expect(document.querySelector('.battle-damage-float')).toBeTruthy();
  });
});
