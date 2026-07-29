import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// api мокаем на уровне модуля — таб не ходит в сеть при маунте.
vi.mock('../utils/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }));
// BattleScene тяжёлый (canvas/спрайты) — подменяем заглушкой, которая
// рендерит extraResultInfo (итог боя с боссом дня).
vi.mock('../components/BattleScene', () => ({
  default: (props) => <div data-testid="battle-scene-stub">{props.extraResultInfo}</div>,
}));

import { api } from '../utils/api.js';
import { I18nProvider } from '../i18n';
import DailyBossTab, { DAILY_BOSS_ROTATION } from './DailyBossTab';
import { CastleHubScreen } from './CastleTab';

const wrap = (node, locale = 'ru') => render(
  <I18nProvider initialLocale={locale}>{node}</I18nProvider>,
);

const BOSS = {
  date: '2026-07-29',
  bossId: 'boss_gravemaw_colossus',
  name: 'Колосс Могильной Пасти',
  image: '/images/monsters/battle-stance/boss_gravemaw_colossus.webp',
  skills: [
    { id: 'slam', name: 'Могильный Разлом', desc: 'Бьёт по всем', icon: '/images/skills/slam.webp' },
  ],
};

// Форма ответа backend 1.8.1: { boss, pool: { battles, max, regenMs, msUntilNext } }.
function stateOf(overrides = {}) {
  return {
    boss: BOSS,
    pool: { battles: 3, max: 5, regenMs: 720000, msUntilNext: 600000 },
    ...overrides,
  };
}

beforeEach(() => { api.mockReset(); });

describe('DailyBossTab · панель босса дня (1.8.1)', () => {
  it('заблокирован до 3 уровня Лорда и не дёргает api', async () => {
    wrap(<DailyBossTab userId="u1" lordLevel={1} />);
    expect(await screen.findByTestId('daily-boss-locked')).toBeTruthy();
    expect(screen.getByTestId('daily-boss-locked').textContent).toContain('3 уровне Лорда');
    expect(api).not.toHaveBeenCalled();
  });

  it('рендерит карточку босса: имя, уровень, скилы, счётчик и таймер', async () => {
    api.mockImplementation((url) => {
      if (url.startsWith('/api/daily-boss/state/')) {
        return Promise.resolve(stateOf({ boss: { ...BOSS, level: 7 } }));
      }
      return Promise.resolve({});
    });
    wrap(<DailyBossTab userId="u1" lordLevel={5} />);

    const card = await screen.findByTestId('daily-boss-card');
    expect(card.textContent).toContain('Колосс Могильной Пасти');
    expect(card.textContent).toContain('Ур.7');
    // Счётчик попыток и таймер восстановления (+1 через ~10 минут).
    expect(screen.getByTestId('daily-boss-counter').textContent).toContain('Попыток: 3/5');
    expect(screen.getByTestId('daily-boss-timer').textContent).toMatch(/\+1 через 10:0\d/);
    // Скилы босса показаны.
    expect(screen.getByTestId('daily-boss-skills').textContent).toContain('Могильный Разлом');
    // Кнопка атаки активна — попытки есть.
    expect(screen.getByTestId('daily-boss-attack-btn').disabled).toBe(false);
  });

  it('атака: POST daily-boss/attack → BattleScene-оверлей с наградой, счётчик уменьшается', async () => {
    api.mockImplementation((url, body) => {
      if (url.startsWith('/api/daily-boss/state/')) return Promise.resolve(stateOf());
      if (url === '/api/daily-boss/attack') {
        return Promise.resolve({
          result: { winner: 'A', rounds: [] },
          battleMeta: { theme: 'daily_boss' },
          reward: { gold: 1500, heroDust: 3, crystals: 3 },
          won: true,
          boss: BOSS,
          pool: { battles: 2, max: 5, regenMs: 720000, msUntilNext: 600000 },
        });
      }
      return Promise.resolve({});
    });
    wrap(<DailyBossTab userId="u1" lordLevel={5} />);

    await screen.findByTestId('daily-boss-card');
    fireEvent.click(screen.getByTestId('daily-boss-attack-btn'));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/daily-boss/attack', { userId: 'u1' }));

    const scene = await screen.findByTestId('battle-scene-stub');
    expect(scene.textContent).toContain('Победа!');
    expect(scene.textContent).toContain('1.5К');
    // Счётчик попыток обновился из pool ответа атаки.
    expect(screen.getByTestId('daily-boss-counter').textContent).toContain('Попыток: 2/5');
  });

  it('при 0 попыток кнопка атаки отключена', async () => {
    api.mockImplementation((url) => {
      if (url.startsWith('/api/daily-boss/state/')) {
        return Promise.resolve(stateOf({ pool: { battles: 0, max: 5, regenMs: 720000, msUntilNext: 300000 } }));
      }
      return Promise.resolve({});
    });
    wrap(<DailyBossTab userId="u1" lordLevel={5} />);

    await screen.findByTestId('daily-boss-card');
    expect(screen.getByTestId('daily-boss-attack-btn').disabled).toBe(true);
    fireEvent.click(screen.getByTestId('daily-boss-attack-btn'));
    expect(api).not.toHaveBeenCalledWith('/api/daily-boss/attack', expect.anything());
  });

  it('превью наград и строка вчерашнего/завтрашнего босса из state.rewards', async () => {
    api.mockImplementation((url) => {
      if (url.startsWith('/api/daily-boss/state/')) {
        return Promise.resolve(stateOf({
          rewards: { battle: { gold: 1000 }, win: { gold: 3000, crystals: 3 } },
          yesterdayBoss: { name: 'Матриарх Кровавых Корней' },
          tomorrowBoss: { name: 'Тиран Бездонных Цепей' },
        }));
      }
      return Promise.resolve({});
    });
    wrap(<DailyBossTab userId="u1" lordLevel={5} />);

    await screen.findByTestId('daily-boss-card');
    const rewards = screen.getByTestId('daily-boss-rewards');
    expect(rewards.textContent).toContain('За бой');
    expect(rewards.textContent).toContain('За победу');
    const meta = screen.getByTestId('daily-boss-meta');
    expect(meta.textContent).toContain('Вчера: Матриарх Кровавых Корней');
    expect(meta.textContent).toContain('Завтра: Тиран Бездонных Цепей');
  });

  it('без полей yesterdayBoss/tomorrowBoss соседние боссы вычисляются по ротации (день года UTC % 5)', async () => {
    api.mockImplementation((url) => {
      if (url.startsWith('/api/daily-boss/state/')) return Promise.resolve(stateOf());
      return Promise.resolve({});
    });
    wrap(<DailyBossTab userId="u1" lordLevel={5} />);

    await screen.findByTestId('daily-boss-card');
    // Тот же алгоритм, что в компоненте: индекс по дате босса.
    const [y, m, d] = BOSS.date.split('-').map(Number);
    const day = Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 0)) / 86400000);
    const idx = ((day % 5) + 5) % 5;
    const prev = DAILY_BOSS_ROTATION[(idx + 4) % 5].name;
    const next = DAILY_BOSS_ROTATION[(idx + 1) % 5].name;
    const meta = screen.getByTestId('daily-boss-meta');
    expect(meta.textContent).toContain(`Вчера: ${prev}`);
    expect(meta.textContent).toContain(`Завтра: ${next}`);
  });
});

describe('CastleHubScreen · кнопка «Босс дня» над кошельком (1.8.1)', () => {
  function renderHub({ lordLevel = 5, onNavigate = vi.fn(), onLockedNav = vi.fn() } = {}) {
    const utils = wrap(
      <CastleHubScreen
        onNavigate={onNavigate}
        onNavigateTo={() => {}}
        progressGoals={null}
        lordLevel={lordLevel}
        lordNick="Тест"
        lord={{ level: lordLevel, xp: 0, xpToNext: 100 }}
        lordAvatarSrc="/images/heroes/placeholder.png"
        resources={{}}
        income={{}}
        heroes={[]}
        activeSquad={[]}
        onOpenMail={() => {}}
        mailSummary={null}
        socialSummary={null}
        user={{ id: 'u1' }}
        userId="u1"
        onUserUpdate={() => {}}
        onLockedNav={onLockedNav}
        power={0}
      />,
    );
    return { ...utils, onNavigate, onLockedNav };
  }

  it('кнопка рендерится в левом сайд-наве ПЕРЕД кошельком, клик ведёт на dailyBoss', async () => {
    const { onNavigate } = renderHub();
    const bossBtn = await screen.findByTestId('hub-daily-boss-btn');
    const walletBtn = screen.getByTestId('hub-wallet-btn');
    // Порядок в DOM: босс дня строго выше (перед) кошелька.
    expect(bossBtn.compareDocumentPosition(walletBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bossBtn.textContent).toContain('Босс дня');

    fireEvent.click(bossBtn);
    expect(onNavigate).toHaveBeenCalledWith('dailyBoss');
  });

  it('до 3 уровня Лорда — замок: клик зовёт onLockedNav, а не navigate', async () => {
    const { onNavigate, onLockedNav } = renderHub({ lordLevel: 1 });
    const bossBtn = await screen.findByTestId('hub-daily-boss-btn');
    expect(bossBtn.textContent).toContain('🔒');

    fireEvent.click(bossBtn);
    expect(onNavigate).not.toHaveBeenCalled();
    expect(onLockedNav).toHaveBeenCalledTimes(1);
    expect(onLockedNav.mock.calls[0][0]).toContain('3 уровне Лорда');
  });
});
