import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';

// Все панели «Вестника» ходят в сеть на монтировании — отдаём предсказуемые
// ответы и заодно смотрим, ЧТО именно уходит на сервер.
const api = vi.fn();
vi.mock('../utils/api.js', async () => {
  const actual = await vi.importActual('../utils/api.js');
  return { ...actual, api: (...args) => api(...args) };
});

import VestnikModal from './VestnikModal';
import { I18nProvider } from '../i18n';

const DAY = 86400000;
const now = Date.now();

const letters = [
  {
    id: 'm1', type: 'gift', title: 'Награда мирового босса', body: 'Вы нанесли урон',
    rewards: { gold: 500000, crystals: 300 }, hasReward: true,
    createdAt: now - 1000, expiresAt: now + 6 * DAY, readAt: null, claimedAt: null,
  },
  {
    id: 'm2', type: 'system', title: 'Событие началось', body: 'Кровавые земли уже доступны',
    rewards: {}, hasReward: false,
    createdAt: now - 2000, expiresAt: now + 2 * DAY, readAt: now - 100, claimedAt: null,
  },
  {
    id: 'm3', type: 'compensation', title: 'Компенсация', body: 'Спасибо за понимание',
    rewards: { crystals: 300 }, hasReward: true,
    createdAt: now - 3000, expiresAt: now + DAY, readAt: now - 50, claimedAt: now - 40,
  },
];

const mailbox = { messages: letters, summary: { unreadCount: 1, claimableCount: 1 } };

function route(path) {
  if (path.startsWith('/api/mail/claim-all')) {
    return { claimed: 1, rewards: { gold: 500000, crystals: 300 }, failed: [], messages: letters, summary: mailbox.summary };
  }
  if (path.startsWith('/api/mail/')) return mailbox;
  if (path.startsWith('/api/world-boss/state')) {
    return {
      boss: { id: 'varkhan_world_devourer', name: 'Varkhan', nameKey: 'worldBoss.name.varkhan_world_devourer' },
      window: { active: false, msLeft: 0, msUntilNext: 24 * 60000, attacksLeft: 0, attacksPerWindow: 3 },
    };
  }
  if (path.startsWith('/api/social/muted')) return { muted: [] };
  if (path.startsWith('/api/world-chat')) {
    return { messages: [{ id: 'w1', userId: 'other', userName: 'Варгуль', text: 'Кто на босса?', at: now }] };
  }
  if (path.startsWith('/api/friends/')) return { friends: [], reqIn: [], reqOut: [] };
  if (path.startsWith('/api/dm/')) return { threads: [] };
  return {};
}

function renderVestnik(props = {}) {
  return render(
    <I18nProvider initialLocale="ru">
      <VestnikModal userId="u1" onClose={() => {}} onUserUpdate={() => {}} {...props} />
    </I18nProvider>,
  );
}

describe('Вестник', () => {
  beforeEach(() => {
    api.mockReset();
    api.mockImplementation((path) => Promise.resolve(route(path)));
  });

  it('открывается на почте и показывает четыре вкладки раздела', async () => {
    renderVestnik();
    expect(screen.getByText('Вестник')).toBeInTheDocument();
    for (const label of ['Почта', 'Новости', 'Чат', 'Друзья']) {
      expect(screen.getByRole('tab', { name: new RegExp(label) })).toBeInTheDocument();
    }
    await waitFor(() => expect(screen.getByText('Награда мирового босса')).toBeInTheDocument());
  });

  it('фильтр «Награды» прячет системные письма, «Система» — наградные', async () => {
    renderVestnik();
    await waitFor(() => expect(screen.getByText('Событие началось')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('tab', { name: /Награды/ }));
    expect(screen.queryByText('Событие началось')).not.toBeInTheDocument();
    expect(screen.getByText('Награда мирового босса')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Система/ }));
    expect(screen.getByText('Событие началось')).toBeInTheDocument();
    expect(screen.queryByText('Награда мирового босса')).not.toBeInTheDocument();
  });

  it('«Забрать всё» шлёт один запрос, а не по письму на каждое', async () => {
    renderVestnik();
    await waitFor(() => expect(screen.getByText('Награда мирового босса')).toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /Забрать всё/ }));
    await waitFor(() => expect(api.mock.calls.some(([p]) => p === '/api/mail/claim-all')).toBe(true));
    expect(api.mock.calls.filter(([p]) => p === '/api/mail/claim').length).toBe(0);
  });

  it('полученное письмо помечено и не предлагает забрать награду ещё раз', async () => {
    renderVestnik();
    await waitFor(() => expect(screen.getByText('Компенсация')).toBeInTheDocument());
    // Кнопка «Забрать» есть только у неполученного письма (m1), у m3 — штамп.
    expect(screen.getAllByRole('button', { name: 'Забрать' }).length).toBe(1);
    expect(screen.getAllByText('Получено').length).toBeGreaterThan(0);
  });

  it('в чате видно закреплённое сообщение мирового босса и ленту мира', async () => {
    renderVestnik();
    fireEvent.click(screen.getByRole('tab', { name: /Чат/ }));
    await waitFor(() => expect(screen.getByText('Кто на босса?')).toBeInTheDocument());
    expect(screen.getByText(/Мировой босс через 24 мин/)).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Альянс/ })).toBeInTheDocument();
  });

  it('меню сообщения даёт пожаловаться, и жалоба уходит на сервер', async () => {
    renderVestnik();
    fireEvent.click(screen.getByRole('tab', { name: /Чат/ }));
    await waitFor(() => expect(screen.getByText('Кто на босса?')).toBeInTheDocument());

    fireEvent.click(screen.getByText('Кто на босса?'));
    fireEvent.click(screen.getByRole('menuitem', { name: /Пожаловаться/ }));
    await waitFor(() => {
      const call = api.mock.calls.find(([p]) => p === '/api/social/report');
      expect(call).toBeTruthy();
      expect(call[1]).toMatchObject({ targetId: 'other', messageId: 'w1', channel: 'world' });
    });
  });

  it('поиск игроков живёт внутри «Друзей», отдельной вкладки поиска больше нет', async () => {
    renderVestnik();
    fireEvent.click(screen.getByRole('tab', { name: /Друзья/ }));
    await waitFor(() => expect(screen.getByPlaceholderText(/Имя лорда или ID/)).toBeInTheDocument());
    expect(screen.queryByRole('tab', { name: /Поиск/ })).not.toBeInTheDocument();
  });

  it('новости показывают живой таймер события, а не текст из картинки', async () => {
    renderVestnik();
    fireEvent.click(screen.getByRole('tab', { name: /Новости/ }));
    await waitFor(() => expect(screen.getByText('Мировой босс пробудился')).toBeInTheDocument());
    expect(screen.getByText('До начала:')).toBeInTheDocument();
    expect(screen.getByText(/00:2[34]:\d\d/)).toBeInTheDocument();
  });
});
