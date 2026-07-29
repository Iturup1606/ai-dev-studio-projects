import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

// api мокаем на уровне модуля — вкладка не ходит в сеть при маунте.
vi.mock('../utils/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }));
// BattleScene тяжёлый (canvas/спрайты) — вкладкам он не нужен, подменяем заглушкой.
vi.mock('../components/BattleScene', () => ({ default: () => <div data-testid="battle-scene-stub" /> }));

import { api } from '../utils/api.js';
import { I18nProvider } from '../i18n';
import { InfoProvider } from '../components/InfoTooltip';
import AllianceTab from './AllianceTab';

const wrap = (node) => render(
  <I18nProvider initialLocale="en">
    <InfoProvider>{node}</InfoProvider>
  </I18nProvider>,
);

const GUILD = {
  id: 'g1',
  name: 'Blood Wolves',
  tag: 'BW',
  level: 5,
  gloryXp: 300,
  gloryXpNext: 1000,
  memberCount: 2,
  maxMembers: 30,
  totalPower: 150000,
  combatBonusPct: 12,
  ownerId: 'u1',
  minLordLevel: 3,
  emblem: { shield: 'kite', symbol: '🐺', color: '#8b1a1a' },
  members: [
    { id: 'u1', firstName: 'Alpha', power: 90000, role: 'magister', isOwner: true, gloryDonated: 50 },
    { id: 'u2', firstName: 'Bravo', power: 60000, role: 'recruit', gloryDonated: 10 },
  ],
};

beforeEach(() => { api.mockReset(); });

describe('AllianceTab · вкладка чата (1.8.0)', () => {
  it('таб «Chat» рендерит AllianceChatPanel и грузит сообщения альянса', async () => {
    api.mockImplementation((url) => {
      if (url.startsWith('/api/guild/mine/')) return Promise.resolve({ guild: GUILD });
      if (url === '/api/guild/list') return Promise.resolve({ guilds: [] });
      if (url === '/api/alliance/war/leaderboard') return Promise.resolve({ wars: [] });
      if (url.startsWith('/api/alliance/chat/')) {
        return Promise.resolve({ messages: [{ id: 'm1', userId: 'u2', userName: 'Bravo', text: 'Hello allies' }] });
      }
      return Promise.resolve({});
    });
    wrap(<AllianceTab userId="u1" heroes={[]} battleTeam={[]} onUserUpdate={() => {}} />);

    // Дождались гильдию (табы на экране), затем открываем вкладку чата.
    fireEvent.click(await screen.findByRole('button', { name: /Chat/ }));

    // Панель чата подтянула сообщения с /api/alliance/chat/:userId.
    await screen.findByText('Hello allies');
    expect(api).toHaveBeenCalledWith('/api/alliance/chat/u1');
  });

  it('отправка сообщения: POST /api/alliance/chat/send с текстом', async () => {
    api.mockImplementation((url, body) => {
      if (url.startsWith('/api/guild/mine/')) return Promise.resolve({ guild: GUILD });
      if (url.startsWith('/api/alliance/chat/send')) {
        return Promise.resolve({ message: {}, messages: [{ id: 'm2', userId: 'u1', userName: 'Alpha', text: body.text }] });
      }
      if (url.startsWith('/api/alliance/chat/')) return Promise.resolve({ messages: [] });
      return Promise.resolve({});
    });
    wrap(<AllianceTab userId="u1" heroes={[]} battleTeam={[]} onUserUpdate={() => {}} />);
    fireEvent.click(await screen.findByRole('button', { name: /Chat/ }));
    const input = await screen.findByPlaceholderText(/message/i);
    fireEvent.change(input, { target: { value: 'For the Horde' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await screen.findByText('For the Horde');
    expect(api).toHaveBeenCalledWith('/api/alliance/chat/send', { userId: 'u1', text: 'For the Horde' });
  });
});
