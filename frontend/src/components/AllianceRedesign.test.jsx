import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';

// api мокаем на уровне модуля — компоненты не ходят в сеть при маунте.
vi.mock('../utils/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }));
// BattleScene тяжёлый (canvas/спрайты) — в тестах WarRoom подменяем заглушкой,
// которая рендерит extraResultInfo (итог боя войны).
vi.mock('./BattleScene', () => ({
  default: (props) => <div data-testid="battle-scene-stub">{props.extraResultInfo}</div>,
}));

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

describe('AllianceBrowser · экраны до вступления (V3)', () => {
  // Пакет alliance-complete-pack: ровно три вкладки, рейтинга и таблицы мест
  // здесь нет, а слава — главный показатель карточки.
  const listOnly = (extra = {}) => api.mockImplementation((url, body) => {
    if (url === '/api/guild/list') return Promise.resolve({ guilds: GUILDS });
    if (url === '/api/alliance/config') return Promise.resolve({ createCostCrystals: 500, createFreeLordLevel: 15 });
    if (String(url).startsWith('/api/guild/applications/')) return Promise.resolve({ applications: extra.applications || [] });
    if (url === '/api/guild/join') return Promise.resolve(extra.join ? extra.join(body) : { guild: { id: body.guildId } });
    if (url === '/api/guild/application/cancel') return Promise.resolve({ ok: true });
    return Promise.resolve({});
  });

  it('показывает три вкладки и карточки альянсов без рейтинга', async () => {
    listOnly();
    const { container } = wrap(<AllianceBrowser userId="u9" lordLevel={20} onJoined={() => {}} />);
    await waitFor(() => expect(container.querySelectorAll('.al-br__card').length).toBe(2));

    for (const name of ['Find alliance', 'My applications', 'Create']) {
      expect(screen.getByText(name)).toBeTruthy();
    }
    // Вкладки поиска и рейтинга пакетом запрещены.
    expect(screen.queryByText('Rating')).toBeNull();
    const first = container.querySelector('.al-br__card');
    expect(first.textContent).toContain('Blood Wolves');
    expect(first.textContent).toContain('12/30');
    // Слава — крупным, мощь — второстепенным: оба показателя на месте.
    expect(first.querySelector('.al-br__glory')).toBeTruthy();
    expect(first.querySelector('.al-br__power')).toBeTruthy();
  });

  it('поиск фильтрует по имени и тегу прямо во вкладке «Найти»', async () => {
    listOnly();
    const { container } = wrap(<AllianceBrowser userId="u9" lordLevel={20} onJoined={() => {}} />);
    await waitFor(() => expect(container.querySelectorAll('.al-br__card').length).toBe(2));

    fireEvent.change(screen.getByPlaceholderText(/Alliance name or tag/i), { target: { value: 'iron' } });
    const cards = container.querySelectorAll('.al-br__card');
    expect(cards.length).toBe(1);
    expect(cards[0].textContent).toContain('Iron Pact');
  });

  it('«Подобрать альянс» открывает карточку, и вступление идёт из неё', async () => {
    const onJoined = vi.fn();
    listOnly();
    wrap(<AllianceBrowser userId="u9" lordLevel={20} onJoined={onJoined} />);
    await waitFor(() => expect(document.querySelectorAll('.al-br__card').length).toBe(2));

    fireEvent.click(screen.getByText(/Match me/i));
    // Пакет требует подробную карточку ДО вступления, а не мгновенный join.
    await waitFor(() => expect(document.querySelector('.al-br__details')).toBeTruthy());
    expect(onJoined).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Join' }));
    await waitFor(() => expect(onJoined).toHaveBeenCalledWith({ id: 'g1' }));
  });

  it('вкладка «Мои заявки» показывает статусы и отзывает только ожидающую', async () => {
    listOnly({
      applications: [
        { guildId: 'g2', name: 'Iron Pact', tag: 'IP', status: 'pending', at: Date.now(), expiresAt: Date.now() + 86400000 },
        { guildId: 'g3', name: 'Ash Order', tag: 'ASH', status: 'rejected', at: Date.now(), resolvedAt: Date.now() },
      ],
    });
    const { container } = wrap(<AllianceBrowser userId="u9" lordLevel={20} onJoined={() => {}} />);
    await waitFor(() => expect(container.querySelectorAll('.al-br__card').length).toBe(2));

    fireEvent.click(screen.getByText('My applications'));
    await waitFor(() => expect(container.querySelectorAll('.al-br__app').length).toBe(2));
    expect(screen.getByText('Pending')).toBeTruthy();
    expect(screen.getByText('Rejected')).toBeTruthy();
    // Отозвать можно только ожидающую — кнопка ровно одна.
    const cancels = screen.getAllByText('Withdraw');
    expect(cancels.length).toBe(1);
    fireEvent.click(cancels[0]);
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/guild/application/cancel', { userId: 'u9', guildId: 'g2' }));
  });

  it('создание проверяет название и тег до отправки', async () => {
    listOnly();
    const { container } = wrap(<AllianceBrowser userId="u9" lordLevel={20} onJoined={() => {}} />);
    await waitFor(() => expect(container.querySelectorAll('.al-br__card').length).toBe(2));

    fireEvent.click(screen.getByText('Create'));
    const submit = container.querySelector('.al-br__submit');
    expect(submit.disabled).toBe(true);

    // Поля формы теперь лежат в своих рамках фона, а не в общем блоке.
    const nameInput = container.querySelectorAll('.al-br__input input')[0];
    fireEvent.change(nameInput, { target: { value: 'Blood Wolves' } });
    expect(screen.getByText('Name is taken')).toBeTruthy();
    expect(submit.disabled).toBe(true);

    fireEvent.change(nameInput, { target: { value: 'Night Vigil' } });
    await waitFor(() => expect(container.querySelector('.al-br__submit').disabled).toBe(false));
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
    // 1.9.24: звёзды и «был в сети» — одна подпись строки участника
    // (.al-mem__seen), поэтому ищем по началу текста, а не по точному совпадению.
    const seen = [...document.querySelectorAll('.al-mem__seen')].map((n) => n.textContent);
    expect(seen.some((x) => x.startsWith('★★★'))).toBe(true); // u1 — 3 звезды
    expect(seen.some((x) => x.startsWith('★☆☆'))).toBe(true); // u2 — 1 звезда
    // 1.9.23: слово «Online» теперь есть и у фильтра состава — ищем подпись
    // именно в строке участника, а не кнопку фильтра.
    const onlineLabels = screen.getAllByText(/online/i).filter((n) => n.tagName !== 'BUTTON');
    expect(onlineLabels.length).toBeGreaterThan(0); // u1 был 30 секунд назад
    expect(screen.getByText(/5m ago/i)).toBeTruthy(); // u2 — 5 минут назад
  });

  it('1.8.0: starsToday/3 в тултипе глифа, weekStars в строке участника', () => {
    const guild = {
      ...GUILD,
      activity: {
        ...GUILD.activity,
        members: [
          { userId: 'u1', starsToday: 2, weekStars: 11, lastSeenAt: Date.now() - 30 * 1000 },
          { userId: 'u2', starsToday: 0, weekStars: 4, lastSeenAt: Date.now() - 5 * 60 * 1000 },
        ],
      },
    };
    wrap(
      <AllianceMembersPanel userId="u1" guild={guild} isMagister onUpdate={() => {}} onLeave={() => {}} />,
    );
    // Глиф рисуется по дневным звёздам, тултип — «2/3 stars today».
    const glyph = [...document.querySelectorAll('.al-mem__seen')].find((n) => n.textContent.startsWith('★★☆'));
    expect(glyph).toBeTruthy();
    expect(glyph.title).toContain('2/3 stars today');
    // В списке — недельная сумма. 1.9.24: она вынесена в колонку «Вклад недели»
    // (крупное число), а не в подпись строки.
    const contrib = [...document.querySelectorAll('.al-mem__contrib b')].map((n) => n.textContent);
    expect(contrib).toContain('11');
    expect(contrib).toContain('4');
  });

  it('кик для Магистра: кнопка → Confirm-модалка → POST /api/guild/kick', async () => {
    api.mockResolvedValue({ ok: true, guild: { id: 'g1' } });
    const onUpdate = vi.fn();
    wrap(
      <AllianceMembersPanel userId="u1" guild={GUILD} isMagister onUpdate={onUpdate} onLeave={() => {}} />,
    );
    // 1.9.24: действия участника спрятаны за кнопкой «⋯» — как в макете.
    const menus = screen.getAllByRole('button', { name: /Actions/i });
    expect(menus.length).toBe(1); // только для не-владельца
    fireEvent.click(menus[0]);
    fireEvent.click(screen.getByText('Kick', { selector: '.al-mem__menu-kick' }));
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

describe('AllianceWarRoom · война 1.8.0 (фазы по спеке)', () => {
  const OPPONENT = { id: 'g2', name: 'Iron Pact', tag: 'IP', emblem: { shield: 'round', symbol: '⚔️', color: '#1a3a6b' } };
  const LIST = [
    { id: 'g1', name: 'Blood Wolves', tag: 'BW', level: 5, memberCount: 12 },
    { id: 'g2', name: 'Iron Pact', tag: 'IP', level: 3, memberCount: 30 },
    { id: 'g3', name: 'Tiny Crew', tag: 'TC', level: 1, memberCount: 3 },
  ];
  const ACTIVE_STATE = {
    phase: 'active',
    war: {
      opponent: OPPONENT,
      prepEndsAt: Date.now() - 3600000,
      endsAt: Date.now() + 7200000,
      damage: { ours: 950, theirs: 800 },
      targets: [
        { userId: 'e1', nick: 'Weakling', power: 10000, beaten: false },
        { userId: 'e2', nick: 'Bossman', power: 90000, beaten: true },
        { userId: 'e3', nick: 'Midgard', power: 50000, beaten: false },
      ],
      myProgress: { beatenCount: 1, totalTargets: 3, cycle: 2, battlesLeft: 2, hourResetsAt: Date.now() + 600000 },
      groupBonus: { attackers: 3, mult: 1.5, expiresAt: Date.now() + 300000 },
      allies: [{ userId: 'a1', nick: 'Ally Nick', side: 'ours', warId: 'w9' }],
      canDeclare: false,
    },
  };

  it('фаза active: полоса урона, бои часа, групповой бонус, цели по убыванию мощи', async () => {
    api.mockImplementation((url) => {
      if (url.startsWith('/api/alliance/war/state/')) return Promise.resolve(ACTIVE_STATE);
      return Promise.resolve({});
    });
    wrap(
      <AllianceWarRoom userId="u1" guild={GUILD} canManage guildList={LIST} warBoard={[]} onUpdate={() => {}} />,
    );
    const card = await screen.findByTestId('war-phase-active');
    expect(card.textContent).toContain('Iron Pact');
    // Полоса урона наша/ихняя с числами.
    const bar = screen.getByTestId('war-damage-bar');
    expect(bar.textContent).toContain('950');
    expect(bar.textContent).toContain('800');
    // Счётчик боёв часа и прогресс целей/цикла.
    const progress = screen.getByTestId('war-progress');
    expect(progress.textContent).toContain('Battles this hour: 2');
    expect(progress.textContent).toContain('1/3');
    expect(progress.textContent).toContain('cycle 2');
    // Индикатор группового бонуса: множитель и число атакующих.
    const bonus = screen.getByTestId('war-group-bonus');
    expect(bonus.textContent).toContain('×1.5');
    expect(bonus.textContent).toContain('attackers: 3');
    // Цели отсортированы по убыванию мощи (backend отдал неотсортированно — сортируем на фронте).
    const targets = screen.getAllByTestId(/^war-target-/);
    expect(targets[0].textContent).toContain('Bossman');
    expect(targets[1].textContent).toContain('Midgard');
    expect(targets[2].textContent).toContain('Weakling');
    // Побитая цель помечена и без кнопки атаки.
    expect(targets[0].textContent).toContain('beaten');
    expect(within(targets[0]).queryByRole('button')).toBeNull();
    expect(within(targets[1]).getByRole('button', { name: /Attack/ })).toBeTruthy();
  });

  it('неактивный групповой бонус показывает подсказку', async () => {
    api.mockImplementation((url) => {
      if (url.startsWith('/api/alliance/war/state/')) {
        return Promise.resolve({
          phase: 'active',
          war: { ...ACTIVE_STATE.war, groupBonus: { attackers: 0, mult: 1, expiresAt: Date.now() - 1000 } },
        });
      }
      return Promise.resolve({});
    });
    wrap(
      <AllianceWarRoom userId="u1" guild={GUILD} canManage guildList={LIST} warBoard={[]} onUpdate={() => {}} />,
    );
    await screen.findByTestId('war-phase-active');
    expect(screen.getByTestId('war-group-bonus').textContent).toContain('Group bonus inactive');
  });

  it('атака по цели: POST war/attack → BattleScene с уроном и бонусом', async () => {
    api.mockImplementation((url) => {
      if (url.startsWith('/api/alliance/war/state/')) return Promise.resolve(ACTIVE_STATE);
      if (url === '/api/alliance/war/attack') {
        // Контракт бэкенда: damage / target.beaten / groupBonus.mult —
        // оверлей сам приводит поля (фикс 1.8.1 в AllianceWarRoom).
        return Promise.resolve({
          result: { winner: 'A', rounds: [] },
          battleMeta: { theme: 'war' },
          damage: 5000,
          groupBonus: { mult: 0.5 },
          target: { beaten: true },
          war: ACTIVE_STATE.war,
        });
      }
      return Promise.resolve({});
    });
    wrap(
      <AllianceWarRoom userId="u1" guild={GUILD} canManage guildList={LIST} warBoard={[]} onUpdate={() => {}} />,
    );
    await screen.findByTestId('war-phase-active');
    fireEvent.click(within(screen.getByTestId('war-target-e3')).getByRole('button', { name: /Attack/ }));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/alliance/war/attack', { userId: 'u1', targetUserId: 'e3' }));
    const scene = await screen.findByTestId('battle-scene-stub');
    expect(scene.textContent).toContain('War damage: 5.0K');
    expect(scene.textContent).toContain('Group bonus ×1.5');
    expect(scene.textContent).toContain('Target beaten!');
  });

  it('assist: кнопка «помочь» шлёт warId и сторону союзника', async () => {
    api.mockImplementation((url) => {
      if (url.startsWith('/api/alliance/war/state/')) return Promise.resolve(ACTIVE_STATE);
      if (url === '/api/alliance/war/assist') return Promise.resolve({ ok: true });
      return Promise.resolve({});
    });
    wrap(
      <AllianceWarRoom userId="u1" guild={GUILD} canManage guildList={LIST} warBoard={[]} onUpdate={() => {}} />,
    );
    await screen.findByTestId('war-phase-active');
    fireEvent.click(screen.getByRole('button', { name: 'Assist' }));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/alliance/war/assist', { userId: 'u1', warId: 'w9', side: 'ours' }));
  });

  it('фаза preparing: карточка «Война через X ч» с обратным отсчётом', async () => {
    api.mockImplementation((url) => {
      if (url.startsWith('/api/alliance/war/state/')) {
        return Promise.resolve({ phase: 'preparing', war: { opponent: OPPONENT, prepEndsAt: Date.now() + 2 * 3600000 } });
      }
      return Promise.resolve({});
    });
    wrap(
      <AllianceWarRoom userId="u1" guild={GUILD} canManage guildList={LIST} warBoard={[]} onUpdate={() => {}} />,
    );
    const card = await screen.findByTestId('war-phase-preparing');
    expect(card.textContent).toContain('Iron Pact');
    expect(card.textContent).toMatch(/War starts in: 2:/);
  });

  it('фаза none: список кланов с ценой, гейт ≥5 участников, объявление войны', async () => {
    api.mockImplementation((url) => {
      if (url.startsWith('/api/alliance/war/state/')) {
        return Promise.resolve({ phase: 'none', canDeclare: true, declareCost: { gold: 500 }, assistable: [] });
      }
      if (url === '/api/alliance/war/declare') return Promise.resolve({ ok: true });
      return Promise.resolve({});
    });
    wrap(
      <AllianceWarRoom userId="u1" guild={GUILD} canManage guildList={LIST} warBoard={[]} onUpdate={() => {}} />,
    );
    const card = await screen.findByTestId('war-phase-none');
    // Цена объявления (declareCost.gold) из state.
    expect(card.textContent).toContain('500');
    // Альянс с <5 участников — вместо кнопки причина.
    expect(card.textContent).toContain('needs ≥5 members');
    expect(screen.queryByTestId('war-declare-g3')).toBeNull();
    // Валидная цель — сначала подтверждение (война тратит казну и втягивает
    // весь альянс), и только потом POST declare с каноническим targetAllianceId.
    fireEvent.click(screen.getByTestId('war-declare-g2'));
    expect(api).not.toHaveBeenCalledWith('/api/alliance/war/declare', expect.anything());
    fireEvent.click(await screen.findByTestId('war-declare-confirm'));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/alliance/war/declare', { userId: 'u1', targetAllianceId: 'g2' }));
  });

  it('фаза none: обычный член не видит список объявления', async () => {
    api.mockImplementation((url) => {
      if (url.startsWith('/api/alliance/war/state/')) return Promise.resolve({ phase: 'none', canDeclare: true });
      return Promise.resolve({});
    });
    wrap(
      <AllianceWarRoom userId="u2" guild={GUILD} canManage={false} guildList={LIST} warBoard={[]} onUpdate={() => {}} />,
    );
    await screen.findByTestId('war-phase-none');
    expect(screen.queryByTestId('war-declare')).toBeNull();
  });

  it('assistable: строка «тег vs тег», клик «За атакующих» шлёт side=allianceId атакующего', async () => {
    api.mockImplementation((url) => {
      if (url.startsWith('/api/alliance/war/state/')) {
        return Promise.resolve({
          phase: 'none',
          war: null,
          canDeclare: true,
          declareCost: { gold: 500 },
          assistable: [{
            warId: 'w7',
            attacker: { allianceId: 'g9', tag: 'AAA', name: 'Axe Alliance', full: false },
            defender: { allianceId: 'g10', tag: 'DDD', name: 'Shield Order', full: false },
            endsAt: Date.now() + 3600000,
          }],
        });
      }
      if (url === '/api/alliance/war/assist') return Promise.resolve({ ok: true });
      return Promise.resolve({});
    });
    wrap(
      <AllianceWarRoom userId="u1" guild={GUILD} canManage guildList={LIST} warBoard={[]} onUpdate={() => {}} />,
    );
    await screen.findByTestId('war-phase-none');
    const row = await screen.findByTestId('war-assistable-w7');
    expect(row.textContent).toContain('[AAA]');
    expect(row.textContent).toContain('[DDD]');
    expect(row.textContent).toMatch(/Ends in: 1:/);
    fireEvent.click(within(row).getByRole('button', { name: 'For attackers' }));
    await waitFor(() => expect(api).toHaveBeenCalledWith('/api/alliance/war/assist', { userId: 'u1', warId: 'w7', side: 'g9' }));
  });

  it('assistable: full=true блокирует кнопку стороны, пустой список — блок не показывается', async () => {
    api.mockImplementation((url) => {
      if (url.startsWith('/api/alliance/war/state/')) {
        return Promise.resolve({
          phase: 'none',
          war: null,
          canDeclare: true,
          declareCost: { gold: 500 },
          assistable: [{
            warId: 'w8',
            attacker: { allianceId: 'g9', tag: 'AAA', name: 'Axe Alliance', full: true },
            defender: { allianceId: 'g10', tag: 'DDD', name: 'Shield Order', full: false },
            endsAt: Date.now() + 3600000,
          }],
        });
      }
      return Promise.resolve({});
    });
    wrap(
      <AllianceWarRoom userId="u1" guild={GUILD} canManage guildList={LIST} warBoard={[]} onUpdate={() => {}} />,
    );
    const row = await screen.findByTestId('war-assistable-w8');
    // Сторона с full — disabled + подсказка про лимит 3 союзников.
    const attackersBtn = within(row).getByRole('button', { name: 'For attackers' });
    expect(attackersBtn.disabled).toBe(true);
    expect(attackersBtn.title).toContain('max 3');
    expect(within(row).getByRole('button', { name: 'For defenders' }).disabled).toBe(false);
    fireEvent.click(attackersBtn);
    expect(api).not.toHaveBeenCalledWith('/api/alliance/war/assist', expect.anything());
  });

  it('assistable пуст — блок «Помочь союзником» не рендерится', async () => {
    api.mockImplementation((url) => {
      if (url.startsWith('/api/alliance/war/state/')) {
        return Promise.resolve({ phase: 'none', canDeclare: true, declareCost: { gold: 500 }, assistable: [] });
      }
      return Promise.resolve({});
    });
    wrap(
      <AllianceWarRoom userId="u1" guild={GUILD} canManage guildList={LIST} warBoard={[]} onUpdate={() => {}} />,
    );
    await screen.findByTestId('war-phase-none');
    expect(screen.queryByTestId('war-assistable')).toBeNull();
  });
});


describe('AllianceWarRoom · вклад сторон 1.8.1 (сворачиваемые секции)', () => {
  const OPPONENT = { id: 'g2', name: 'Iron Pact', tag: 'IP', emblem: { shield: 'round', symbol: '⚔️', color: '#1a3a6b' } };
  const LIST = [
    { id: 'g1', name: 'Blood Wolves', tag: 'BW', level: 5, memberCount: 12 },
    { id: 'g2', name: 'Iron Pact', tag: 'IP', level: 3, memberCount: 30 },
  ];
  const ACTIVE_WITH_CONTRIBUTORS = {
    phase: 'active',
    war: {
      opponent: OPPONENT,
      endsAt: Date.now() + 7200000,
      damage: { ours: 950, theirs: 800 },
      targets: [],
      myProgress: { beatenCount: 0, totalTargets: 0, cycle: 1, battlesLeft: 3, hourResetsAt: 0 },
      contributors: {
        // ours — все, кто бил ЗА нас: члены клана (isAlly=false) + союзники.
        // theirs — вражеская сторона, в секциях «Игроки клана»/«Союзники» не показывается.
        ours: [
          { userId: 'u2', nick: 'Bravo', damage: 300, isAlly: false },
          { userId: 'u1', nick: 'Alpha', damage: 1200, isAlly: false },
          { userId: 'a9', nick: 'Friendly Hand', damage: 450, isAlly: true },
        ],
        theirs: [
          { userId: 'e7', nick: 'Enemy Blade', damage: 900, isAlly: false },
        ],
      },
    },
  };

  it('секции свёрнуты по умолчанию, раскрываются по клику, сортировка по урону', async () => {
    api.mockImplementation((url) => {
      if (url.startsWith('/api/alliance/war/state/')) return Promise.resolve(ACTIVE_WITH_CONTRIBUTORS);
      return Promise.resolve({});
    });
    wrap(
      <AllianceWarRoom userId="u1" guild={GUILD} canManage guildList={LIST} warBoard={[]} onUpdate={() => {}} />,
    );
    await screen.findByTestId('war-phase-active');

    // Обе секции есть, строки скрыты (свёрнуто по умолчанию).
    const clan = screen.getByTestId('war-contributors-clan');
    const allies = screen.getByTestId('war-contributors-allies');
    expect(clan.textContent).toContain('Clan players');
    expect(allies.textContent).toContain('Allies');
    expect(screen.queryByTestId('war-contributor-clan-u1')).toBeNull();
    expect(screen.queryByTestId('war-contributor-allies-a9')).toBeNull();

    // Раскрыли «Игроки клана» — только свои (isAlly=false), по убыванию урона.
    fireEvent.click(screen.getByTestId('war-contributors-toggle-clan'));
    const rowAlpha = await screen.findByTestId('war-contributor-clan-u1');
    const rowBravo = screen.getByTestId('war-contributor-clan-u2');
    expect(rowAlpha.compareDocumentPosition(rowBravo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(rowAlpha.textContent).toContain('Alpha');
    expect(rowAlpha.textContent).toContain('1.2K');
    // Вражеский вкладчик (contributors.theirs) нигде не отображается.
    expect(screen.queryByText(/Enemy Blade/)).toBeNull();

    // Раскрыли «Союзники» — пометка (ally) у союзного вкладчика.
    fireEvent.click(screen.getByTestId('war-contributors-toggle-allies'));
    const rowAlly = await screen.findByTestId('war-contributor-allies-a9');
    expect(rowAlly.textContent).toContain('Friendly Hand');
    expect(rowAlly.textContent).toContain('(ally)');
    expect(rowAlly.textContent).toContain('450');
  });

  it('без war.contributors блок не рендерится', async () => {
    api.mockImplementation((url) => {
      if (url.startsWith('/api/alliance/war/state/')) {
        return Promise.resolve({
          phase: 'active',
          war: { ...ACTIVE_WITH_CONTRIBUTORS.war, contributors: undefined },
        });
      }
      return Promise.resolve({});
    });
    wrap(
      <AllianceWarRoom userId="u1" guild={GUILD} canManage guildList={LIST} warBoard={[]} onUpdate={() => {}} />,
    );
    await screen.findByTestId('war-phase-active');
    expect(screen.queryByTestId('war-contributors')).toBeNull();
  });

  it('пустая секция показывает «No damage dealt yet» при раскрытии', async () => {
    api.mockImplementation((url) => {
      if (url.startsWith('/api/alliance/war/state/')) {
        return Promise.resolve({
          phase: 'active',
          war: { ...ACTIVE_WITH_CONTRIBUTORS.war, contributors: { ours: [], theirs: [] } },
        });
      }
      return Promise.resolve({});
    });
    wrap(
      <AllianceWarRoom userId="u1" guild={GUILD} canManage guildList={LIST} warBoard={[]} onUpdate={() => {}} />,
    );
    await screen.findByTestId('war-phase-active');
    fireEvent.click(screen.getByTestId('war-contributors-toggle-clan'));
    expect(screen.getByTestId('war-contributors-clan').textContent).toContain('No damage dealt yet');
  });
});
