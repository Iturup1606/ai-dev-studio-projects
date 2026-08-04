import React from 'react';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { I18nProvider } from '../i18n';
import BattleOutcomePanel from './BattleOutcomePanel';

const fmt = (n) => String(n);

function mkCombatReport() {
  const side = (dmg) => ({
    directDamage: dmg, dotDamage: 0, healing: 0, crits: 0, dodges: 0,
    statusTicks: 0, skillUses: {}, estimatedCombatValue: dmg,
  });
  return {
    winner: 'A',
    powerA: 1200,
    powerB: 900,
    contributions: { A: side(100), B: side(50) },
  };
}

function mkSnapshot({ isPvp = false, arenaAtkPct = 0 } = {}) {
  return {
    isPvp,
    power: {
      base: 1000, afterBuildings: 1100, afterEquipment: 1150, final: 1200,
      deltas: { buildings: 100, equipment: 50, synergy: 50 },
    },
    bonuses: { buildings: { arenaAtkPct } },
  };
}

const battleResult = { winner: 'A', log: [] };

const wrap = (node) => render(<I18nProvider initialLocale="ru">{node}</I18nProvider>);

function renderPanel(context) {
  wrap(<BattleOutcomePanel battleResult={battleResult} context={context} fmt={fmt} />);
  // Сводка за сворачиваемым заголовком.
  fireEvent.click(screen.getByText(/Сводка боя/));
}

describe('BattleOutcomePanel · шкала мощи в сводке (PvP помечена)', () => {
  it('PvP: заголовок «с бонусом арены» и строка процента арены', () => {
    renderPanel({ combatReport: mkCombatReport(), teamSnapshot: mkSnapshot({ isPvp: true, arenaAtkPct: 12 }) });
    expect(screen.getByText('Оценка силы в бою (с бонусом арены)')).toBeTruthy();
    expect(screen.getByText('в т.ч. бонус арены к атаке')).toBeTruthy();
    expect(screen.getByText('+12%')).toBeTruthy();
  });

  it('PvE: обычный заголовок, строки арены нет', () => {
    renderPanel({ combatReport: mkCombatReport(), teamSnapshot: mkSnapshot({ isPvp: false }) });
    expect(screen.getByText('Оценка силы (приблизительно)')).toBeTruthy();
    expect(screen.queryByText('в т.ч. бонус арены к атаке')).toBeNull();
  });

  it('PvP без прокачанной арены (0%): пометка в заголовке есть, строки процента нет', () => {
    renderPanel({ combatReport: mkCombatReport(), teamSnapshot: mkSnapshot({ isPvp: true, arenaAtkPct: 0 }) });
    expect(screen.getByText('Оценка силы в бою (с бонусом арены)')).toBeTruthy();
    expect(screen.queryByText('в т.ч. бонус арены к атаке')).toBeNull();
  });
});
