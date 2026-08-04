import React from 'react';
import { describe, it, expect, beforeAll } from 'vitest';
import { render, waitFor } from '@testing-library/react';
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

// PvP: боевая мощь в итоговом ряду включает бонус здания арены у обеих
// сторон, поэтому выше паспортной из превью — ряд помечается, чтобы числа
// «до/после боя» не выглядели рассинхроном (жалоба игрока).
const battleResult = {
  winner: 'A',
  log: [],
  teamAResult: [{ name: 'Герой', combatantId: 'a1', hpLeft: 100, maxHp: 100, templateId: 'bloodline_militia_spearman' }],
  teamBResult: [{ name: 'Враг', combatantId: 'b1', hpLeft: 0, maxHp: 1000, templateId: 'varkhan_world_devourer' }],
  powerA: 1000,
  powerB: 900,
};

const wrap = (node) => render(<I18nProvider initialLocale="ru">{node}</I18nProvider>);

describe('BattleScene · пометка боевой мощи арены', () => {
  it('PvP (есть соперник): ряд силы помечен «с бонусом арены»', async () => {
    wrap(<BattleScene battleResult={battleResult} opponentName="Лорд X" onDone={() => {}} />);
    // Оверлей результата — portal в document.body, container его не видит.
    await waitFor(() => expect(document.querySelector('.power-vs-row')).toBeTruthy());
    const note = document.querySelector('.power-vs-arena-note');
    expect(note).toBeTruthy();
    expect(note.textContent).toBe('с бонусом арены');
    expect(document.querySelector('.power-vs-row').getAttribute('title')).toContain('арен');
  });

  it('PvE (без соперника): пометки нет', async () => {
    wrap(<BattleScene battleResult={battleResult} onDone={() => {}} />);
    await waitFor(() => expect(document.querySelector('.power-vs-row')).toBeTruthy());
    expect(document.querySelector('.power-vs-arena-note')).toBeNull();
  });
});
