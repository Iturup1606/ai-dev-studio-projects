import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within, fireEvent } from '@testing-library/react';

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
const wrap = (props = {}) => render(
  <I18nProvider initialLocale="ru">
    <InfoProvider>
      <SeasonPassModal
        userId="u1"
        resources={{ gold: 100, wood: 0, stone: 0, iron: 0 }}
        onClose={() => {}}
        onUserUpdate={() => {}}
        navigate={() => {}}
        {...props}
      />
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

  it('режима правки на экране нет, а раскладка не зависит от localStorage', () => {
    // Правки владельца сняты в passLayout.js. Инструмент убран: его сохранённая
    // координата уводила кнопку «домой» за край сцены (overflow: hidden), и
    // кнопка переставала нажиматься.
    localStorage.setItem('aob_alliance_layout_edit', JSON.stringify({ 'pass.home': { left: '0%', top: '-4.5%' } }));
    wrap();
    expect(document.body.querySelector('.sp-stage__editor')).toBeNull();
    expect(document.body.querySelector('[data-edit-key]')).toBeNull();
    const home = document.body.querySelector('.sp-stage__home');
    expect(home.style.top).toBe('0.5%');
  });

  it('карты призыва на бесплатной дорожке — золотые, на платных — красные', async () => {
    wrap();
    await waitFor(() => expect(document.body.querySelector('.sp-lrow')).toBeTruthy());
    const row = [...document.body.querySelectorAll('.sp-lrow')].find((r) => within(r).queryByText('7'));
    const cards = [...row.querySelectorAll('img.sp-reward-emoji')];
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

  it('кнопка «домой» закрывает экран', async () => {
    const onClose = vi.fn();
    wrap({ onClose });
    await waitFor(() => expect(document.body.querySelector('.sp-stage__home')).toBeTruthy());
    fireEvent.click(document.body.querySelector('.sp-stage__home'));
    expect(onClose).toHaveBeenCalled();
  });

  it('«Улучшить пропуск» закрывает экран и ведёт в магазин', async () => {
    const onClose = vi.fn();
    const navigate = vi.fn();
    wrap({ onClose, navigate });
    await waitFor(() => expect(document.body.querySelector('.sp-stage__upgrade')).toBeTruthy());
    const upgrade = document.body.querySelector('.sp-stage__upgrade');
    expect(upgrade.disabled).toBe(false);
    fireEvent.click(upgrade);
    expect(onClose).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('shop');
  });

  it('карточки платных дорожек ведут в магазин, бесплатная не нажимается', async () => {
    const navigate = vi.fn();
    wrap({ navigate });
    await waitFor(() => expect(document.body.querySelector('.sp-stage__tier--gold')).toBeTruthy());
    expect(document.body.querySelector('.sp-stage__tier--free').disabled).toBe(true);
    fireEvent.click(document.body.querySelector('.sp-stage__tier--gold'));
    expect(navigate).toHaveBeenCalledWith('shop');
    fireEvent.click(document.body.querySelector('.sp-stage__tier--diamond'));
    expect(navigate).toHaveBeenCalledTimes(2);
  });

  it('«Забрать всё» зовёт сервер, когда есть что забирать', async () => {
    api.mockImplementation((url) => {
      if (String(url).includes('/api/season-pass/claim-all')) return Promise.resolve({ seasonPass: SEASON_PASS, claimedCount: 3 });
      if (String(url).includes('/api/season-pass/')) return Promise.resolve({ seasonPass: { ...SEASON_PASS, unclaimedCount: 3 } });
      return Promise.resolve({ products: [] });
    });
    wrap();
    await waitFor(() => expect(document.body.querySelector('.sp-stage__claim')).toBeTruthy());
    const claimAll = document.body.querySelector('.sp-stage__claim');
    expect(claimAll.disabled).toBe(false);
    fireEvent.click(claimAll);
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/season-pass/claim-all', { userId: 'u1' }));
  });

  it('без покупки доступна только бесплатная дорожка', async () => {
    // Сервер отдаёт claimable только по купленным дорожкам; экран обязан это
    // показывать — иначе игрок жмёт по платной награде и получает отказ.
    const day = { ...LEVELS[1], level: 2, unlocked: true };
    api.mockImplementation((url) => {
      if (String(url).includes('/api/season-pass/')) {
        return Promise.resolve({
          seasonPass: {
            ...SEASON_PASS,
            goldOwned: false,
            diamondOwned: false,
            levels: [{
              ...day,
              free: { ...day.free, claimable: true },
              gold: { ...day.gold, claimable: false },
              diamond: { ...day.diamond, claimable: false },
            }],
          },
        });
      }
      return Promise.resolve({ products: [] });
    });
    wrap();
    await waitFor(() => expect(document.body.querySelector('.sp-lrow')).toBeTruthy());
    const cells = [...document.body.querySelectorAll('.sp-lrow__cell')];
    expect(cells).toHaveLength(3);
    expect(cells[0].disabled).toBe(false);
    expect(cells[0].className).not.toContain('is-track-locked');
    for (const paid of cells.slice(1)) {
      expect(paid.disabled).toBe(true);
      expect(paid.className).toContain('is-track-locked');
      expect(within(paid).getByText('🔒')).toBeTruthy();
    }
  });

  it('после покупки Gold его дорожка открывается, Diamond остаётся под замком', async () => {
    const day = { ...LEVELS[1], level: 2, unlocked: true };
    api.mockImplementation((url) => {
      if (String(url).includes('/api/season-pass/')) {
        return Promise.resolve({
          seasonPass: {
            ...SEASON_PASS,
            tier: 'gold',
            goldOwned: true,
            diamondOwned: false,
            levels: [{
              ...day,
              free: { ...day.free, claimable: true },
              gold: { ...day.gold, claimable: true },
              diamond: { ...day.diamond, claimable: false },
            }],
          },
        });
      }
      return Promise.resolve({ products: [] });
    });
    wrap();
    await waitFor(() => expect(document.body.querySelector('.sp-lrow')).toBeTruthy());
    const cells = [...document.body.querySelectorAll('.sp-lrow__cell')];
    expect(cells[1].disabled).toBe(false);
    expect(cells[1].className).not.toContain('is-track-locked');
    expect(cells[2].className).toContain('is-track-locked');
  });

  it('вкладок на экране больше нет — только награды', async () => {
    wrap();
    await waitFor(() => expect(screen.queryByText(/задани/i)).toBeNull());
  });
});
