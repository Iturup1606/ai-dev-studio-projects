import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

// Прод-баг 1.9.16: после атаки на мирового босса вкладка уходила в error
// boundary («Раздел временно недоступен»), хотя урон на сервере уже засчитан.
// Причина — BattleScene вызывался без heroesCatalog и падал на .find().
const api = vi.fn();
vi.mock('../utils/api.js', async () => {
  const actual = await vi.importActual('../utils/api.js');
  return { ...actual, api: (...args) => api(...args) };
});

// jsdom не знает ResizeObserver, а сцена боя его использует — заглушка нужна
// только окружению теста, к продовому багу отношения не имеет.
globalThis.ResizeObserver = globalThis.ResizeObserver || class {
  observe() {} unobserve() {} disconnect() {}
};

import WorldBossTab from './WorldBossTab';
import { I18nProvider } from '../i18n';

const STATE = {
  boss: { id: 'varkhan_world_devourer', name: 'Varkhan', nameKey: 'worldBoss.name.varkhan_world_devourer', art: '/images/monsters/world-boss/varkhan_world_devourer.webp' },
  hp: 30_000_000, maxHp: 40_000_000, totalDamage: 10_000_000, progressPct: 25,
  window: { active: true, msLeft: 600000, msUntilNext: 0, attacksLeft: 2, attacksPerWindow: 3 },
  personal: { damage: 850000, best: 300000, rank: 2, participants: 6, pct: 40 },
  milestones: [{ pct: 10, gold: 20000, crystals: 0, summonCards: 0, shards: 0, materials: null, reached: true, claimed: false }],
  ranking: { closed: false, top: [{ rank: 1, damage: 900000, name: 'Вархан', isMe: false }], rewardClaimed: false, rewards: [] },
};

const renderTab = () => render(
  <I18nProvider initialLocale="ru">
    <WorldBossTab userId="u1" lordLevel={10} onUserUpdate={() => {}} onHome={() => {}} resources={{}} shards={0} />
  </I18nProvider>,
);

describe('Мировой босс', () => {
  beforeEach(() => {
    api.mockReset();
    api.mockImplementation((path) => {
      if (path.startsWith('/api/world-boss/attack')) {
        return Promise.resolve({
          damage: 120000,
          battleMeta: { mode: 'world_boss', backgroundTheme: 'siege-throne', enemies: [{ name: 'Varkhan', isBoss: true }] },
          result: {
            winner: 'A',
            log: [],
            teamAResult: [{ name: 'Герой', combatantId: 'a1', hpLeft: 100, maxHp: 100 }],
            teamBResult: [{ name: 'Varkhan', combatantId: 'b1', hpLeft: 0, maxHp: 1000, templateId: 'varkhan_world_devourer' }],
            powerA: 1000, powerB: 2000,
          },
          worldBoss: STATE,
        });
      }
      return Promise.resolve(STATE);
    });
  });

  it('экран открывается и показывает босса', async () => {
    renderTab();
    await waitFor(() => expect(screen.getByText(/Вархан/)).toBeTruthy());
  });

  /**
   * Баг 2.0.8: нижний ряд нарисован на фоне ровно на ТРИ ячейки, а вкладок
   * стало четыре — «Рейтинг» переносился на вторую строку и уезжал вниз, за
   * пределы плиты. Досье уехало в кнопку-вопрос в шапке, ряд снова из трёх.
   */
  it('в нижнем ряду ровно три вкладки, рейтинг среди них', async () => {
    const { container } = renderTab();
    await waitFor(() => expect(screen.getByText(/Вархан/)).toBeTruthy());

    const tabs = [...container.querySelectorAll('.wb-tabs__btn')].map((b) => b.textContent.trim());
    expect(tabs).toHaveLength(3);
    expect(tabs.join(' ')).toMatch(/Рейтинг/);
    expect(tabs.join(' ')).not.toMatch(/Досье/);
  });

  it('досье открывается вопросом в шапке и закрывается им же', async () => {
    const { container } = renderTab();
    await waitFor(() => expect(screen.getByText(/Вархан/)).toBeTruthy());

    const btn = container.querySelector('.wb-dossier-btn');
    expect(btn).toBeTruthy();
    expect(btn.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(btn);
    await waitFor(() => expect(container.querySelector('.wb-dossier-btn').getAttribute('aria-pressed')).toBe('true'));

    // Повторное нажатие возвращает в бой: отдельной кнопки «назад» у справки нет.
    fireEvent.click(container.querySelector('.wb-dossier-btn'));
    await waitFor(() => expect(container.querySelector('.wb-dossier-btn').getAttribute('aria-pressed')).toBe('false'));
  });

  it('сцена боя не падает без каталога героев — раздел больше не уходит в ошибку', async () => {
    // Ровно то, что ломало прод: BattleScene вызывали без heroesCatalog, и
    // heroesCatalog.find бросал TypeError на первом же рендере боя.
    const { default: BattleScene } = await import('../components/BattleScene');
    const battleResult = {
      winner: 'A',
      log: [],
      teamAResult: [{ name: 'Герой', combatantId: 'a1', hpLeft: 100, maxHp: 100, templateId: 'bloodline_militia_spearman' }],
      teamBResult: [{ name: 'Varkhan', combatantId: 'b1', hpLeft: 0, maxHp: 1000, templateId: 'varkhan_world_devourer' }],
      powerA: 1000, powerB: 2000,
    };
    expect(() => render(
      <I18nProvider initialLocale="ru">
        <BattleScene battleResult={battleResult} onDone={() => {}} />
      </I18nProvider>,
    )).not.toThrow();
  });
});
