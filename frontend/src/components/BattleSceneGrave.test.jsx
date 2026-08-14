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
 * Надгробие павшего (2.0.3).
 *
 * Баг, который эти проверки стерегут: строй смыкается, и раскладка строилась
 * ТОЛЬКО из живых — мёртвые отсеивались до рендера, поэтому надгробие не
 * появлялось ни в одном бою. Вдобавок слот павшего носил класс `--empty`, у
 * которого стоит visibility: hidden.
 */
const wrap = (node) => render(<I18nProvider initialLocale="ru">{node}</I18nProvider>);

/**
 * Доигрываем бой кнопкой «Пропустить»: она проставляет финальные HP из лога
 * сразу. Ждать воспроизведение бессмысленно — шаг короткого лога длится 4.5 с.
 */
async function skipToEnd() {
  await waitFor(() => expect(document.querySelector('.battle-scene__skip-btn')).toBeTruthy());
  fireEvent.click(document.querySelector('.battle-scene__skip-btn'));
}

/**
 * Текущее HP сцена берёт ИЗ ЛОГА, а не из hpLeft в итоговых составах: она
 * проигрывает бой по записям. Поэтому павшего в тест нужно именно «убить»
 * записью лога — иначе он останется на полном здоровье.
 */
const killEntry = (targetId, target, targetSide) => ({
  round: 1, attacker: 'Враг', attackerId: 'b1', attackerSide: targetSide === 'A' ? 'B' : 'A',
  target, targetId, targetSide, damage: 100, targetHpLeft: 0, kind: 'attack',
});

function mkResult(allies, { log, foes } = {}) {
  return {
    winner: 'B',
    log: log || allies.filter((h) => h.hpLeft <= 0).map((h) => killEntry(h.combatantId, h.name, 'A')),
    teamAResult: allies,
    teamBResult: foes || [{ name: 'Враг', combatantId: 'b1', hpLeft: 500, maxHp: 1000 }],
    powerA: 1000,
    powerB: 1500,
  };
}

const ALIVE = { name: 'Живой', combatantId: 'a1', hpLeft: 100, maxHp: 100 };
const FALLEN = { name: 'Павший', combatantId: 'a2', hpLeft: 0, maxHp: 100 };

describe('BattleScene · надгробие павшего', () => {
  it('павший союзник оставляет надгробие в строю', async () => {
    wrap(<BattleScene battleResult={mkResult([ALIVE, FALLEN])} onDone={() => {}} />);
    await skipToEnd();
    await waitFor(() => expect(document.querySelector('.battle-unit-slot--grave')).toBeTruthy());
    expect(document.querySelectorAll('.battle-unit__grave').length).toBe(1);
  });

  it('надгробие НЕ помечено классом пустого слота — иначе его скрывает visibility', async () => {
    wrap(<BattleScene battleResult={mkResult([ALIVE, FALLEN])} onDone={() => {}} />);
    await skipToEnd();
    await waitFor(() => expect(document.querySelector('.battle-unit-slot--grave')).toBeTruthy());
    const grave = document.querySelector('.battle-unit-slot--grave');
    expect(grave.classList.contains('battle-unit-slot--empty')).toBe(false);
  });

  it('камней ровно столько, сколько павших', async () => {
    wrap(<BattleScene
      battleResult={mkResult([ALIVE, FALLEN, { ...FALLEN, name: 'Второй', combatantId: 'a3' }])}
      onDone={() => {}}
    />);
    await skipToEnd();
    await waitFor(() => expect(document.querySelectorAll('.battle-unit__grave').length).toBe(2));
  });

  it('пока никто не пал — надгробий нет', async () => {
    wrap(<BattleScene battleResult={mkResult([ALIVE])} onDone={() => {}} />);
    await waitFor(() => expect(document.querySelector('.battle-arena')).toBeTruthy());
    expect(document.querySelector('.battle-unit__grave')).toBeNull();
  });

  it('павший враг тоже оставляет камень — сторона роли не играет', async () => {
    const result = mkResult([ALIVE], {
      foes: [
        { name: 'Враг', combatantId: 'b1', hpLeft: 500, maxHp: 1000 },
        { name: 'Добитый', combatantId: 'b2', hpLeft: 0, maxHp: 800 },
      ],
      log: [killEntry('b2', 'Добитый', 'B')],
    });
    wrap(<BattleScene battleResult={result} onDone={() => {}} />);
    await skipToEnd();
    await waitFor(() => expect(document.querySelector('.battle-unit-slot--grave')).toBeTruthy());
    expect(document.querySelectorAll('.battle-unit__grave').length).toBe(1);
  });
});
