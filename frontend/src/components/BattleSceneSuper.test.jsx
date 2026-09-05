import React from 'react';
import { act, render } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../i18n';
import BattleScene, { resolveUnitSheet } from './BattleScene';

beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});

afterEach(() => vi.useRealTimers());

// Герой нового ростера с animatedSheets (idle/attack/super) — ba_stormherald
// есть в shared/heroes-config.json, HERO_LOCAL поднимает его листы сам.
const battleResult = {
  winner: 'A',
  log: [{
    round: 1,
    attacker: 'Stormherald',
    attackerId: 'a1',
    attackerSide: 'A',
    target: 'Foe',
    targetId: 'b1',
    targetSide: 'B',
    damage: 500,
    targetHpLeft: 500,
    kind: 'ultimate',
    isUltimate: true,
    skillName: 'Гром Катаклизма',
  }],
  teamAResult: [{
    name: 'Stormherald',
    combatantId: 'a1',
    templateId: 'ba_stormherald',
    hpLeft: 100,
    maxHp: 100,
  }],
  teamBResult: [{
    name: 'Foe',
    combatantId: 'b1',
    hpLeft: 500,
    maxHp: 1000,
  }],
  powerA: 100,
  powerB: 100,
};

const SHEETS = {
  idle: { src: '/idle.webp', cols: 1, rows: 1, frames: 4 },
  attack: { src: '/attack.webp', cols: 1, rows: 1, frames: 6, hit: 3 },
  super: { src: '/super.webp', cols: 1, rows: 1, frames: 8, hit: 4 },
};

describe('resolveUnitSheet · выбор листа юнита', () => {
  it('ульта (attackKind ultimate) → super-лист', () => {
    const { sheet, oneShot, isSuper } = resolveUnitSheet(SHEETS, { isAttacking: true, attackKind: 'ultimate' });
    expect(isSuper).toBe(true);
    expect(sheet).toBe(SHEETS.super);
    expect(oneShot).toBe(true);
  });

  it('крит ульты тоже приходит как ultimate — super-лист сохраняется', () => {
    const { sheet } = resolveUnitSheet(SHEETS, { isAttacking: true, attackKind: 'ultimate' });
    expect(sheet).toBe(SHEETS.super);
  });

  it('обычный ход → attack-лист, нет super-листа → fallback на attack', () => {
    expect(resolveUnitSheet(SHEETS, { isAttacking: true, attackKind: 'skill' }).sheet).toBe(SHEETS.attack);
    const noSuper = { idle: SHEETS.idle, attack: SHEETS.attack };
    const r = resolveUnitSheet(noSuper, { isAttacking: true, attackKind: 'ultimate' });
    expect(r.isSuper).toBe(false);
    expect(r.sheet).toBe(noSuper.attack);
  });

  it('завершённый проход (finished) → возврат в idle, без one-shot', () => {
    const r = resolveUnitSheet(SHEETS, { isAttacking: true, attackKind: 'skill', finished: true });
    expect(r.sheet).toBe(SHEETS.idle);
    expect(r.oneShot).toBe(false);
  });

  it('не атакует → idle', () => {
    expect(resolveUnitSheet(SHEETS, { isAttacking: false, attackKind: null }).sheet).toBe(SHEETS.idle);
  });
});

describe('BattleScene · ульта оживляет super-конвейер', () => {
  it('super-баннер с именем навыка и fx_nuke на цели', async () => {
    vi.useFakeTimers();
    render(
      <I18nProvider initialLocale="ru">
        <BattleScene
          battleResult={battleResult}
          heroesCatalog={[{ templateId: 'ba_stormherald', class: 'маг', name: 'Stormherald' }]}
          onDone={() => {}}
        />
      </I18nProvider>,
    );

    // Записи лога нет — баннера нет.
    expect(document.querySelector('.battle-super-banner')).toBeNull();

    await act(async () => {
      vi.advanceTimersByTime(4600);
      await Promise.resolve();
    });

    // Баннер с именем ульты по центру (active.kind теперь 'ultimate').
    const banner = document.querySelector('.battle-super-banner');
    expect(banner).toBeTruthy();
    expect(banner.textContent).toContain('Гром Катаклизма');

    // fx_nuke на цели (SheetFxLive над юнитом B-b1).
    expect(document.querySelector('[data-vfxkey="B-b1"] .battle-sheet-fx')).toBeTruthy();

    // Атакующий с animatedSheets рисуется canvas-листом (AnimatedSprite).
    expect(document.querySelector('[data-vfxkey="A-a1"] canvas')).toBeTruthy();
  });
});
