import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// api мокаем на уровне модуля — компоненты не ходят в сеть при маунте.
vi.mock('../utils/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }));

import { api } from '../utils/api.js';
import { I18nProvider } from '../i18n';
import { InfoProvider } from './InfoTooltip';
import AllianceBrowser from './AllianceBrowser';
import AllianceOverview, { AllianceBenefitsModal, AllianceActivityBar } from './AllianceOverview';
import AllianceMembersPanel, { AllianceRoleModal, lastSeenLabel, starsLabel } from './AllianceMembersPanel';
import AllianceWarRoom from './AllianceWarRoom';

const wrap = (node) => render(
  <I18nProvider initialLocale="en">
    <InfoProvider>{node}</InfoProvider>
  </I18nProvider>,
);

const GUILDS = [
  { id: 'g1', name: 'Blood Wolves', tag: 'BW', level: 5, memberCount: 12, maxMembers: 30, joinMode: 'open', minLordLevel: 1, totalPower: 150000, ratingPoints: 420, emblem: { shield: 'kite', symbol: '🐺', color: '#8b1a1a' } },
  { id: 'g2', name: 'Iron Pact', tag: 'IP', level: 3, memberCount: 30, maxMembers: 30, joinMode: 'application', minLordLevel: 10, totalPower: 90000, emblem: { shield: 'round', symbol: '⚔️', color: '#1a3a6b' } },
];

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
  benefits: [
    { level: 1, maxMembers: 20, combatPct: 2, incomePct: 2 },
    { level: 5, maxMembers: 30, combatPct: 12, incomePct: 8, current: true },
  ],
  activity: {
    myStars: 2,
    myToday: 2,
    totalStars: 90,
    target: 90,
    members: [
      { userId: 'u1', stars: 3, lastSeenAt: Date.now() - 30 * 1000 },
      { userId: 'u2', stars: 1, lastSeenAt: Date.now() - 5 * 60 * 1000 },
    ],
  },
};

beforeEach(() => { api.mockReset(); });

describe('AllianceBrowser · поиск альянса', () => {
  it('рендерит вкладки и таблицу с рангами и кнопками Join/Заявка', async () => {
    api.mockImplementation((url) => {
      if (url === '/api/guild/list') return Promise.resolve({ guilds: GUILDS });
      if (url === '/api/alliance/config') return Promise.resolve({ createCostCrystals: 500, createFreeLordLevel: 15 });
      return Promise.resolve({});
    });
    wrap(<AllianceBrowser userId="u9" lordLevel={20} onJoined={() => {}} />);

    await waitFor(() => expect(screen.getAllByTestId('alliance-row').length).toBeGreaterThan(0));
    // Открытый альянс — Join, по заявке и полный — Full/Apply без возможности нажать.
    const rows = screen.getAllByTestId('alliance-row');
    expect(rows[0].textContent).toContain('Blood Wolves');
    expect(rows[0].textContent).toContain('12/30');
    // Поля мощи/рейтинга приехали — показаны, а не прочерк.
    expect(rows[0].textContent).toContain('420');
    // Вкладки навигации.
    expect(screen.getByRole('tab', { name: 'Search' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Rating' })).toBeTruthy();
  });

  it('быстрый вход зовёт join первого открытого альянса', async () => {
    api.mockImplementation((url, body) => {
      if (url === '/api/guild/list') return Promise.resolve({ guilds: GUILDS });
      if (url === '/api/alliance/config') return Promise.resolve({});
      if (url === '/api/guild/join') return Promise.resolve({ guild: { id: body.guildId } });
      return Promise.resolve({});
    });
    const onJoined = vi.fn();
    wrap(<AllianceBrowser userId="u9" lordLevel={20} onJoined={onJoined} />);

    await waitFor(() => expect(screen.getAllByTestId('alliance-row').length).toBeGreaterThan(0));
    fireEvent.click(screen.getByText(/Quick join/i));
    await waitFor(() => expect(onJoined).toHaveBeenCalledWith({ id: 'g1' }));
  });

  it('вкладка поиска фильтрует по имени/тегу', async () => {
    api.mockImplementation((url) => {
      if (url === '/api/guild/list') return Promise.resolve({ guilds: GUILDS });
      return Promise.resolve({});
    });
    wrap(<AllianceBrowser userId="u9" lordLevel={20} onJoined={() => {}} />);
    await waitFor(() => expect(screen.getAllByTestId('alliance-row').length).toBeGreaterThan(0));

    fireEvent.click(screen.getByRole('tab', { name: 'Search' }));
    fireEvent.change(screen.getByPlaceholderText(/Search by name or tag/i), { target: { value: 'iron' } });
    const rows = screen.getAllByTestId('alliance-row');
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toContain('Iron Pact');
  });
});

describe('AllianceBenefitsModal · таблица бонусов', () => {
  it('рендерит строки из benefits и подсвечивает текущий уровень', () => {
    wrap(<AllianceBenefitsModal guild={GUILD} onClose={() => {}} />);
    const table = screen.getByTestId('benefits-table');
    expect(table.textContent).toContain('Lv.1');
    expect(table.textContent).toContain('Lv.5');
    const current = table.querySelector('.alliance-benefits-row--current');
    expect(current).toBeTruthy();
    expect(current.textContent).toContain('current');
  });

  it('fallback: без массива benefits показывает текущие поля гильдии', () => {
    const guildNoBenefits = { ...GUILD, benefits: undefined };
    wrap(<AllianceBenefitsModal guild={guildNoBenefits} onClose={() => {}} />);
    const table = screen.getByTestId('benefits-table');
    expect(table.textContent).toContain('Lv.5');
    expect(table.querySelector('.alliance-benefits-row--current')).toBeTruthy();
  });
});

describe('AllianceActivityBar · звёзды альянса', () => {
  it('показывает прогресс X/90 и кнопку клейма для Магистра при достижении', () => {
    wrap(
      <AllianceActivityBar userId="u1" guild={GUILD} isMagister onUpdate={() => {}} />,
    );
    const bar = screen.getByTestId('alliance-activity');
    expect(bar.textContent).toContain('90/90');
    expect(screen.getByText(/Claim chest/i)).toBeTruthy();
  });

  it('без activity блок не рендерится (backend-контракт ещё не приехал)', () => {
    const guildNoActivity = { ...GUILD, activity: undefined };
    const { container } = wrap(
      <AllianceActivityBar userId="u1" guild={guildNoActivity} isMagister onUpdate={() => {}} />,
    );
    expect(container.querySelector('[data-testid="alliance-activity"]')).toBeNull();
  });

  it('не-Магистр видит прогресс, но не кнопку клейма', () => {
    wrap(
      <AllianceActivityBar userId="u2" guild={GUILD} isMagister={false} onUpdate={() => {}} />,
    );
    expect(screen.getByTestId('alliance-activity').textContent).toContain('90/90');
    expect(screen.queryByText(/Claim chest/i)).toBeNull();
  });

  it('клейм вызывает POST /api/alliance/activity/claim и обновляет гильдию', async () => {
    api.mockResolvedValue({ alliance: { id: 'g1' }, user: { id: 'u1' } });
    const onUpdate = vi.fn();
    const onUserUpdate = vi.fn();
    wrap(
      <AllianceActivityBar userId="u1" guild={GUILD} isMagister onUpdate={onUpdate} onUserUpdate={onUserUpdate} />,
    );
    fireEvent.click(screen.getByText(/Claim chest/i));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ id: 'g1' }));
    expect(api).toHaveBeenCalledWith('/api/alliance/activity/claim', { userId: 'u1' });
    expect(onUserUpdate).toHaveBeenCalledWith({ id: 'u1' });
  });
});

describe('AllianceRoleModal · смена роли с Confirm', () => {
  const member = { id: 'u2', firstName: 'Bravo', role: 'recruit' };

  it('Confirm отключён, пока роль не изменилась', () => {
    wrap(<AllianceRoleModal member={member} t={(k) => k} onConfirm={() => {}} onClose={() => {}} />);
    const ok = screen.getByText('alliance.members.roleConfirm');
    expect(ok.disabled).toBe(true);
  });

  it('выбор роли и Confirm вызывают onConfirm с новой ролью', () => {
    const onConfirm = vi.fn();
    wrap(<AllianceRoleModal member={member} t={(k) => k} onConfirm={onConfirm} onClose={() => {}} />);
    fireEvent.click(screen.getByText('alliance.roles.veteran'));
    const ok = screen.getByText('alliance.members.roleConfirm');
    expect(ok.disabled).toBe(false);
    fireEvent.click(ok);
    expect(onConfirm).toHaveBeenCalledWith('veteran');
  });
});

describe('AllianceMembersPanel · участники', () => {
  it('показывает звёзды активности и lastSeen из activity.members', () => {
    wrap(
      <AllianceMembersPanel userId="u1" guild={GUILD} isMagister onUpdate={() => {}} onLeave={() => {}} />,
    );
    expect(screen.getByText('★★★')).toBeTruthy(); // u1 — 3 звезды
    expect(screen.getByText('★☆☆')).toBeTruthy(); // u2 — 1 звезда
    expect(screen.getByText(/online/i)).toBeTruthy(); // u1 был 30 секунд назад
    expect(screen.getByText(/5m ago/i)).toBeTruthy(); // u2 — 5 минут назад
  });

  it('кик для Магистра: кнопка → Confirm-модалка → POST /api/guild/kick', async () => {
    api.mockResolvedValue({ ok: true, guild: { id: 'g1' } });
    const onUpdate = vi.fn();
    wrap(
      <AllianceMembersPanel userId="u1" guild={GUILD} isMagister onUpdate={onUpdate} onLeave={() => {}} />,
    );
    const kickBtns = screen.getAllByTitle('Kick');
    expect(kickBtns.length).toBe(1); // только для не-владельца
    fireEvent.click(kickBtns[0]);
    fireEvent.click(screen.getByText('Kick', { selector: '.confirm-sheet__ok' }));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/guild/kick', { userId: 'u1', targetUserId: 'u2' }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith({ id: 'g1' }));
  });
});

describe('lastSeenLabel / starsLabel · хелперы', () => {
  const t = (key, params) => `${key}:${params ? JSON.stringify(params) : ''}`;
  it('lastSeenLabel: online / минуты / часы / дни', () => {
    const now = 1000000000;
    expect(lastSeenLabel(now - 30000, now, t)).toContain('online');
    expect(lastSeenLabel(now - 10 * 60000, now, t)).toContain('lastSeenM');
    expect(lastSeenLabel(now - 3 * 3600000, now, t)).toContain('lastSeenH');
    expect(lastSeenLabel(now - 2 * 86400000, now, t)).toContain('lastSeenD');
    expect(lastSeenLabel(0, now, t)).toBe('');
  });
  it('starsLabel клампит 0..3', () => {
    expect(starsLabel(0)).toBe('☆☆☆');
    expect(starsLabel(2)).toBe('★★☆');
    expect(starsLabel(9)).toBe('★★★');
  });
});

describe('AllianceWarRoom · война', () => {
  const WAR_GUILD = {
    ...GUILD,
    activeWar: {
      id: 'w1',
      attackerId: 'g1',
      defenderId: 'g2',
      startedAt: Date.now() - 3600000,
      endsAt: Date.now() + 3600000,
      points: { g1: 40, g2: 25 },
      battles: [],
    },
  };
  const LIST = [
    { id: 'g1', name: 'Blood Wolves', tag: 'BW', level: 5 },
    { id: 'g2', name: 'Iron Pact', tag: 'IP', level: 3 },
  ];

  it('рендерит текущую войну: противник, очки, таймер', async () => {
    api.mockResolvedValue({ targets: [] });
    wrap(
      <AllianceWarRoom userId="u1" guild={WAR_GUILD} canManage guildList={LIST} warBoard={[]} onUpdate={() => {}} />,
    );
    const card = await screen.findByTestId('war-card');
    expect(card.textContent).toContain('Iron Pact');
    expect(card.textContent).toContain('40');
    expect(card.textContent).toContain('25');
    expect(card.textContent).toMatch(/Ends in/);
  });

  it('рейд по цели: POST raid → карточка результата', async () => {
    api.mockImplementation((url, body) => {
      if (url.startsWith('/api/alliance/war/targets/')) {
        return Promise.resolve({ targets: [{ id: 'e1', firstName: 'Enemy', power: 50000 }] });
      }
      if (url === '/api/alliance/war/raid') {
        return Promise.resolve({ won: true, warPoints: 30, result: { winner: 'A', powerA: 90000, powerB: 50000 }, alliance: { id: 'g1' } });
      }
      return Promise.resolve({});
    });
    const onUpdate = vi.fn();
    wrap(
      <AllianceWarRoom userId="u1" guild={WAR_GUILD} canManage guildList={LIST} warBoard={[]} onUpdate={onUpdate} />,
    );
    await screen.findByTestId('war-card');
    await waitFor(() => {
      const select = document.querySelector('.alliance-war-raid-row select');
      expect(select.options.length).toBe(2);
    });
    fireEvent.change(document.querySelector('.alliance-war-raid-row select'), { target: { value: 'e1' } });
    fireEvent.click(screen.getByRole('button', { name: '⚔ Raid' }));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/alliance/war/raid', { userId: 'u1', targetUserId: 'e1' }));
    const result = await screen.findByTestId('raid-result');
    expect(result.textContent).toContain('Victory');
    expect(result.textContent).toContain('30');
  });

  it('без войны — офицер видит форму объявления войны', () => {
    wrap(
      <AllianceWarRoom userId="u1" guild={GUILD} canManage guildList={LIST} warBoard={[]} onUpdate={() => {}} />,
    );
    expect(screen.getByText(/No active war/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Declare war/i })).toBeTruthy();
  });

  it('без войны — обычный член не видит кнопку объявления', () => {
    wrap(
      <AllianceWarRoom userId="u2" guild={GUILD} canManage={false} guildList={LIST} warBoard={[]} onUpdate={() => {}} />,
    );
    expect(screen.queryByRole('button', { name: /Declare war/i })).toBeNull();
  });
});
