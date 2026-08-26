import React from 'react';
import { describe, it, expect, beforeAll } from 'vitest';
import { render, waitFor, fireEvent } from '@testing-library/react';
import { I18nProvider } from '../i18n';
import BattleScene from './BattleScene';

// jsdom не знает ResizeObserver, а сцена следит за размером поля боя.
beforeAll(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

/**
 * Прод-жалоба: герой помечен "ПЕРЕДНИЙ" в расстановке, но в бою стоит не
 * спереди. Причина — renderTeamSlots сам гадал "фронт" по роли "танк"/
 * среднему живому (frontlineOf — фолбэк сервера ДЛЯ ВРАГОВ без разметки, не
 * правило для игрока), полностью игнорируя formationSlot с сервера.
 *
 * Эти тесты проверяют, что визуальный центр строя теперь строго следует
 * formationSlot (0 = передний), а старая эвристика остаётся только фолбэком
 * для отрядов без этого поля (PvE-враги без разметки, старые ответы).
 */
const wrap = (node) => render(<I18nProvider initialLocale="ru">{node}</I18nProvider>);

async function skipToEnd() {
  await waitFor(() => expect(document.querySelector('.battle-scene__skip-btn')).toBeTruthy());
  fireEvent.click(document.querySelector('.battle-scene__skip-btn'));
}

const killEntry = (targetId, target, targetSide) => ({
  round: 1, attacker: 'Враг', attackerId: 'b1', attackerSide: targetSide === 'A' ? 'B' : 'A',
  target, targetId, targetSide, damage: 999, targetHpLeft: 0, kind: 'attack',
});

function mkResult(allies, { log, foes } = {}) {
  return {
    winner: 'A',
    log: log || [],
    teamAResult: allies,
    teamBResult: foes || [{ name: 'Враг', combatantId: 'b1', hpLeft: 500, maxHp: 1000 }],
    powerA: 1000,
    powerB: 800,
  };
}

/** Слот, в котором реально отрисован боец с этим именем. */
function slotIndexOf(name) {
  const el = document.querySelector(`[data-combatant="${name}"]`);
  if (!el) return null;
  const cls = [...el.classList].find((c) => /^battle-unit-slot--\d$/.test(c));
  return cls ? Number(cls.split('--')[1]) : null;
}

describe('BattleScene · строй рисуется по formationSlot, а не по роли', () => {
  it('танк во фронте (formationSlot 0) — визуально в центре, как и раньше', async () => {
    const tank = { name: 'Танк', combatantId: 'a1', hpLeft: 100, maxHp: 100, role: 'tank', formationSlot: 0 };
    const dps = { name: 'ДПС', combatantId: 'a2', hpLeft: 100, maxHp: 100, role: 'assassin', formationSlot: 1 };
    const heal = { name: 'Лекарь', combatantId: 'a3', hpLeft: 100, maxHp: 100, role: 'healer', formationSlot: 2 };
    wrap(<BattleScene battleResult={mkResult([tank, dps, heal])} onDone={() => {}} />);
    await waitFor(() => expect(slotIndexOf('Танк')).not.toBeNull());
    expect(slotIndexOf('Танк')).toBe(1); // центр из 3 слотов (0,1,2)
  });

  it('НЕ-танк во фронте (formationSlot 0) — центр строя следует за ним, а не за танком', async () => {
    // Ровно баг из жалобы: игрок поставил лекаря вперёд, танк — в тыл.
    const heal = { name: 'Лекарь', combatantId: 'a1', hpLeft: 100, maxHp: 100, role: 'healer', formationSlot: 0 };
    const tank = { name: 'Танк', combatantId: 'a2', hpLeft: 100, maxHp: 100, role: 'tank', formationSlot: 1 };
    const dps = { name: 'ДПС', combatantId: 'a3', hpLeft: 100, maxHp: 100, role: 'assassin', formationSlot: 2 };
    wrap(<BattleScene battleResult={mkResult([heal, tank, dps])} onDone={() => {}} />);
    await waitFor(() => expect(slotIndexOf('Лекарь')).not.toBeNull());
    // Старая эвристика поставила бы в центр Танка — теперь там Лекарь, как и в реальном бою.
    expect(slotIndexOf('Лекарь')).toBe(1);
    expect(slotIndexOf('Танк')).not.toBe(1);
  });

  it('смерть переднего: визуальный центр смыкается на следующего по слоту живого', async () => {
    const front = { name: 'Передний', combatantId: 'a1', hpLeft: 0, maxHp: 100, role: 'healer', formationSlot: 0 };
    const next = { name: 'Второй', combatantId: 'a2', hpLeft: 100, maxHp: 100, role: 'tank', formationSlot: 1 };
    const back = { name: 'Тыл', combatantId: 'a3', hpLeft: 100, maxHp: 100, role: 'assassin', formationSlot: 2 };
    wrap(<BattleScene
      battleResult={mkResult([front, next, back], { log: [killEntry('a1', 'Передний', 'A')] })}
      onDone={() => {}}
    />);
    await skipToEnd();
    await waitFor(() => expect(document.querySelector('.battle-unit-slot--grave')).toBeTruthy());
    // Живых двое — центр из живых достаётся ближайшему по слоту (formationSlot=1), не Танку по эвристике.
    expect(slotIndexOf('Второй')).toBe(1);
  });

  it('пустые слоты (2 героя из 3): раскладка компактная и центрированная по formationSlot', async () => {
    const front = { name: 'Передний', combatantId: 'a1', hpLeft: 100, maxHp: 100, role: 'healer', formationSlot: 0 };
    const back = { name: 'Тыл', combatantId: 'a2', hpLeft: 100, maxHp: 100, role: 'tank', formationSlot: 2 };
    wrap(<BattleScene battleResult={mkResult([front, back])} onDone={() => {}} />);
    await waitFor(() => expect(slotIndexOf('Передний')).not.toBeNull());
    // Двое живых центрируются в средние два слота (0 и 1 из 0..2); передний — в центре пары.
    expect(slotIndexOf('Передний')).toBe(1);
  });

  it('вражеская команда БЕЗ разметки строя — прежняя эвристика "танк в центре" остаётся фолбэком', async () => {
    const tank = { name: 'ВражескийТанк', combatantId: 'b1', hpLeft: 100, maxHp: 100, role: 'tank' };
    const dps = { name: 'ВражескийДПС', combatantId: 'b2', hpLeft: 100, maxHp: 100, role: 'assassin' };
    const heal = { name: 'ВражескийЛекарь', combatantId: 'b3', hpLeft: 100, maxHp: 100, role: 'healer' };
    wrap(<BattleScene
      battleResult={mkResult(
        [{ name: 'Союзник', combatantId: 'a1', hpLeft: 100, maxHp: 100 }],
        { foes: [dps, tank, heal] },
      )}
      onDone={() => {}}
    />);
    await waitFor(() => expect(slotIndexOf('ВражескийТанк')).not.toBeNull());
    expect(slotIndexOf('ВражескийТанк')).toBe(1); // без formationSlot — как раньше, танк в центре
  });
});
