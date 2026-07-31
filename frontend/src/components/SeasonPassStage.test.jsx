import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';

// Экран пропуска (1.9.30). Проверяем ровно то, о чём просил владелец и что
// ломалось на прошлых итерациях: подсветка стоит на СВОЁМ дне, а не на
// четвёртой строке экрана; иконки помечены ключами правки поштучно.
vi.mock('../utils/api.js', () => ({ api: vi.fn() }));

import { api } from '../utils/api.js';
import { I18nProvider } from '../i18n';
import { InfoProvider } from './InfoTooltip';
import SeasonPassModal from './SeasonPassModal';

const cell = (reward) => ({ reward, claimed: false, claimable: false });
const LEVELS = Array.from({ length: 30 }, (_, i) => {
  const level = i + 1;
  if (level === 1) {
    return {
      level,
      unlocked: true,
      free: cell({ heroChoice: 'rare' }),
      gold: cell({ heroChoice: 'epic' }),
      diamond: cell({ heroChoice: 'legendary' }),
    };
  }
  if (level === 7) {
    return {
      level,
      unlocked: true,
      free: cell({ summonCards: 1 }),
      gold: cell({ summonCards: 1 }),
      diamond: cell({ summonCards: 2 }),
    };
  }
  return {
    level,
    unlocked: level <= 15,
    free: cell({ crystals: 50 }),
    gold: cell({ crystals: 50 }),
    diamond: cell({ crystals: 50 }),
  };
});

const SEASON_PASS = {
  seasonPassId: 'sp_test', currentDay: 15, totalDays: 30,
  msRemaining: 15 * 86400000, tier: 'free', goldOwned: false, diamondOwned: false,
  unclaimedCount: 0, maxLevel: 30, levels: LEVELS,
};

// Модал рендерится через createPortal в document.body, поэтому ищем там, а не
// в container: внутри контейнера рендера пусто.
const wrap = () => render(
  <I18nProvider initialLocale="ru">
    <InfoProvider>
      <SeasonPassModal userId="u1" resources={{ gold: 100, wood: 0, stone: 0, iron: 0 }} onClose={() => {}} onUserUpdate={() => {}} navigate={() => {}} />
    </InfoProvider>
  </I18nProvider>,
);

beforeEach(() => {
  api.mockReset();
  api.mockImplementation((url) => {
    if (String(url).includes('/api/season-pass/')) return Promise.resolve({ seasonPass: SEASON_PASS });
    return Promise.resolve({ products: [] });
  });
});

describe('экран сезонного пропуска', () => {
  it('подсвечивает строку текущего дня, а не фиксированное окно фона', async () => {
    wrap();
    await waitFor(() => expect(document.body.querySelector('.sp-lrow.is-current')).toBeTruthy());
    const current = document.body.querySelectorAll('.sp-lrow.is-current');
    expect(current.length).toBe(1);
    // Подсветка живёт на СТРОКЕ: при прокрутке она уезжает вместе с ней.
    expect(within(current[0]).getByText('15')).toBeTruthy();
  });

  it('показывает все 30 дней — игрок должен видеть, что впереди', async () => {
    wrap();
    await waitFor(() => expect(document.body.querySelectorAll('.sp-lrow').length).toBe(30));
  });

  it('каждая иконка награды помечена своим ключом правки', async () => {
    wrap();
    await waitFor(() => expect(document.body.querySelector('.sp-lrow')).toBeTruthy());
    const keys = new Set(
      [...document.body.querySelectorAll('[data-edit-inline]')].map((el) => el.dataset.editKey),
    );
    // Ключ один на ТИП награды: одно движение переставляет все такие иконки.
    for (const key of ['pass.icon.crystals', 'pass.icon.cards', 'pass.icon.hero', 'pass.icon.dayBadge', 'pass.icon.tierArt', 'pass.icon.topRes']) {
      expect(keys.has(key)).toBe(true);
    }
  });

  it('карты призыва на бесплатной дорожке — золотые, на платных — красные', async () => {
    wrap();
    await waitFor(() => expect(document.body.querySelector('.sp-lrow')).toBeTruthy());
    const row = [...document.body.querySelectorAll('.sp-lrow')].find((r) => within(r).queryByText('7'));
    const cards = [...row.querySelectorAll('img[data-edit-key="pass.icon.cards"]')];
    expect(cards).toHaveLength(3);
    expect(cards[0].getAttribute('src')).toContain('reward-summon-cards-gold');
    expect(cards[1].getAttribute('src')).toContain('reward-summon-cards.webp');
    expect(cards[2].getAttribute('src')).toContain('reward-summon-cards.webp');
  });

  it('веха с героем подписана редкостью, а не полной фразой', async () => {
    // «Легендарный герой на выбор» не влезал в ячейку и лез на соседние.
    wrap();
    await waitFor(() => expect(document.body.querySelector('.sp-lrow')).toBeTruthy());
    const row = [...document.body.querySelectorAll('.sp-lrow')].find((r) => within(r).queryByText('1'));
    expect(within(row).getByText('Легендарный')).toBeTruthy();
  });

  it('вкладок на экране больше нет — только награды', async () => {
    wrap();
    await waitFor(() => expect(screen.queryByText(/задани/i)).toBeNull());
  });
});
