import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('../utils/api.js', () => ({ api: vi.fn(() => Promise.resolve({})) }));
vi.mock('../components/BattleScene', () => ({ default: () => <div data-testid="battle-scene-stub" /> }));

import { api } from '../utils/api.js';
import { I18nProvider } from '../i18n';
import { InfoProvider } from '../components/InfoTooltip';
import AllianceTab from './AllianceTab';

/**
 * Вкладка альянса по макету alliance-ui-pack-v1 (1.9.22).
 *
 * Проверяем ровно то, что требует пакет: пять разделов, верхнюю полосу
 * ресурсов, состав «Обзора» (показатели → «Сегодня» → недельная шкала с тремя
 * сундуками → казна → объявление → две кнопки) и «Битвы» как ВХОД в уже
 * работающие режимы, а не новую механику.
 */

const wrap = (node) => render(
  <I18nProvider initialLocale="ru">
    <InfoProvider>{node}</InfoProvider>
  </I18nProvider>,
);

const GUILD = {
  id: 'g1',
  name: 'Wrath Vanguard',
  tag: 'WRTH',
  level: 8,
  gloryXp: 12840,
  gloryXpNext: 20000,
  memberCount: 24,
  maxMembers: 32,
  totalPower: 8420000,
  ownerId: 'u1',
  emblem: { shield: 'kite', symbol: '🐺', color: '#8b1a1a' },
  treasury: { gold: 5240000, wood: 3180000, stone: 2470000, iron: 1920000 },
  buildings: { council_hall: 8, barracks: 5, treasury: 7, academy: 6 },
  tech: {},
  techBonuses: {},
  benefits: [],
  chests: [],
  members: [
    { id: 'u1', firstName: 'Vanguard', power: 620000, role: 'magister', isOwner: true, gloryDonated: 1420 },
    { id: 'u2', firstName: 'Bloodraven', power: 584000, role: 'officer', gloryDonated: 1180 },
  ],
  activity: {
    totalStars: 62,
    target: 90,
    members: [],
    chests: [
      { id: 'bronze', icon: 'weekly-chest-1', need: 30, reached: true, claimed: true, rewards: {} },
      { id: 'silver', icon: 'weekly-chest-2', need: 60, reached: true, claimed: false, rewards: {} },
      { id: 'gold', icon: 'weekly-chest-3', need: 90, reached: false, claimed: false, rewards: {} },
    ],
  },
  today: {
    arena: { used: 4, max: 10 },
    boss: { used: 3, max: 5 },
    help: { used: 8, max: 20 },
    stars: { used: 2, max: 3 },
  },
  announcement: { text: 'Подготовка к мировому боссу в 20:00', authorName: 'Vanguard', updatedAt: Date.now() },
  boss: { level: 3, name: 'Вархан', hp: 500, maxHp: 1000, active: true, endsAt: Date.now() + 3600000, dailyLimit: 5, attacksRemaining: 2, damageLog: [], skills: [], rewards: {} },
  activeWar: null,
  ownedForts: ['frost_spire', 'ash_bastion'],
  ratingPoints: 340,
  warHistory: [],
};

const RESOURCES = { gold: 5240000, wood: 3180000, stone: 2470000, iron: 1920000 };
const onHome = vi.fn();

const renderTab = () => wrap(
  <AllianceTab
    userId="u1"
    resources={RESOURCES}
    onHome={onHome}
    heroes={[]}
    battleTeam={[]}
    onUserUpdate={() => {}}
  />,
);

beforeEach(() => {
  api.mockReset();
  api.mockImplementation((url) => {
    if (String(url).startsWith('/api/guild/mine/')) return Promise.resolve({ guild: GUILD });
    if (url === '/api/guild/list') return Promise.resolve({ guilds: [] });
    if (url === '/api/alliance/war/leaderboard') return Promise.resolve({ wars: [] });
    if (String(url).startsWith('/api/alliance/chat/')) return Promise.resolve({ messages: [] });
    return Promise.resolve({});
  });
});

describe('альянс: каркас по макету', () => {
  it('пять разделов и шапка с гербом, уровнем и составом', async () => {
    renderTab();
    for (const name of ['Обзор', 'Развитие', 'Битвы', 'Участники', 'Чат']) {
      expect(await screen.findByRole('button', { name: new RegExp(name) })).toBeTruthy();
    }
    expect(await screen.findByText(/\[WRTH\] Wrath Vanguard/)).toBeTruthy();
    // «24 / 32» есть и в шапке, и в карточке показателей — это ожидаемо.
    expect(screen.getAllByText(/24 \/ 32/).length).toBeGreaterThan(0);
  });

  it('сверху — планка «‹ HOME» и четыре ресурса в ячейках (макет)', async () => {
    const { container } = renderTab();
    await screen.findByText(/\[WRTH\] Wrath Vanguard/);
    const bar = container.querySelector('.alliance-v2__res .al-top');
    expect(bar).toBeTruthy();
    // Ровно четыре ячейки — те же ресурсы, что принимает казна альянса.
    expect(container.querySelectorAll('.al-top__cell').length).toBe(4);
    const values = [...container.querySelectorAll('.al-top__value')].map((n) => n.textContent);
    expect(values[0]).toMatch(/5\.2/); // 5 240 000 золота
  });

  it('кнопка «HOME» уводит на главный экран', async () => {
    onHome.mockClear();
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: /Домой/i }));
    expect(onHome).toHaveBeenCalled();
  });
});

describe('альянс: обзор', () => {
  it('четыре показателя: слава, мощь, участники, уровень', async () => {
    const { container } = renderTab();
    await screen.findByText(/\[WRTH\] Wrath Vanguard/);
    const labels = [...container.querySelectorAll('.al-ov__stat-label')].map((n) => n.textContent);
    expect(labels).toEqual(['Слава', 'Мощь', 'Участники', 'Уровень']);
    const values = [...container.querySelectorAll('.al-ov__stat-value')].map((n) => n.textContent);
    expect(values[3]).toBe('8');
  });

  it('«Сегодня» показывает арену, атаки босса и помощь по дневным лимитам', async () => {
    const { container } = renderTab();
    await screen.findByText('Сегодня');
    const cells = [...container.querySelectorAll('.al-ov__today-value')].map((n) => n.textContent);
    expect(cells).toEqual(['4 / 10', '3 / 5', '8 / 20']);
  });

  it('недельная шкала: три сундука, забранный помечен, недобранный не кликается', async () => {
    const { container } = renderTab();
    await screen.findByText('Недельная активность');
    const chests = container.querySelectorAll('.al-ov__chest');
    expect(chests.length).toBe(3);
    expect(chests[0].classList.contains('is-claimed')).toBe(true);
    expect(chests[2].disabled).toBe(true); // 90 звёзд ещё не набрано
    expect(screen.getByText('62 / 90')).toBeTruthy();
  });

  it('доступный сундук забирается с указанием порога', async () => {
    const { container } = renderTab();
    await screen.findByText('Недельная активность');
    const silver = container.querySelectorAll('.al-ov__chest')[1];
    expect(silver.disabled).toBe(false);
    fireEvent.click(silver);
    expect(api).toHaveBeenCalledWith('/api/alliance/activity/claim', { userId: 'u1', tierId: 'silver' });
  });

  it('казна на четыре ресурса и объявление альянса', async () => {
    renderTab();
    expect(await screen.findByText('Казна')).toBeTruthy();
    expect(screen.getByText('Подготовка к мировому боссу в 20:00')).toBeTruthy();
  });

  it('рейтинга славы на обзоре нет — пакет требует держать его в общих рейтингах', async () => {
    const { container } = renderTab();
    await screen.findByText('Сегодня');
    expect(container.querySelector('.al-ov__leaderboard')).toBeNull();
    expect(screen.queryByText(/Таблица лидеров|Рейтинг альянсов/i)).toBeNull();
  });
});

describe('альянс: битвы', () => {
  it('три карточки-входа: босс, осада, война', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: /Битвы/ }));
    expect(await screen.findByText('Босс альянса')).toBeTruthy();
    expect(screen.getByText('Осада крепостей')).toBeTruthy();
    expect(screen.getByText('Война альянсов')).toBeTruthy();
    expect(screen.getByText(/Крепостей под контролем: 2/)).toBeTruthy();
  });

  it('карточка открывает существующий режим и даёт вернуться назад', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: /Битвы/ }));
    const openButtons = await screen.findAllByRole('button', { name: 'Открыть' });
    fireEvent.click(openButtons[0]);
    const back = await screen.findByRole('button', { name: /К битвам/ });
    fireEvent.click(back);
    expect(await screen.findByText('Осада крепостей')).toBeTruthy();
  });
});

describe('альянс: чат', () => {
  it('объявление закреплено над лентой', async () => {
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: /Чат/ }));
    expect(await screen.findByText(/Закреплено альянсом/)).toBeTruthy();
    expect(screen.getByText('Подготовка к мировому боссу в 20:00')).toBeTruthy();
  });
});

describe('альянс: развитие', () => {
  const CONFIG = {
    buildings: {
      council_hall: { id: 'council_hall', name: 'Зал Совета', maxLevel: 10, costScale: 1.45, baseCost: { glory: 800, gold: 5000, wood: 2500, stone: 2000, iron: 800 }, desc: 'Лимит участников' },
      academy: { id: 'academy', name: 'Академия', maxLevel: 10, costScale: 1.42, baseCost: { glory: 700, gold: 4500, wood: 2200, stone: 1800, iron: 900 }, desc: 'Технологии' },
    },
    techTree: [
      { id: 'war_drill', name: 'Боевой Устав', maxLevel: 5, perLevel: 2, baseCost: 400, costScale: 1.5, requiresAcademy: 1, unit: '%', desc: 'Сила в боях', resCost: { wood: 300 } },
      { id: 'war_horn', name: 'Рог Войны', maxLevel: 3, perLevel: 8, baseCost: 600, costScale: 1.6, requiresAcademy: 9, unit: '%', desc: 'Урон в войне', resCost: { iron: 300 } },
    ],
  };

  const openDev = async () => {
    api.mockImplementation((url) => {
      if (String(url).startsWith('/api/guild/mine/')) return Promise.resolve({ guild: GUILD });
      if (url === '/api/alliance/config') return Promise.resolve(CONFIG);
      if (url === '/api/guild/list') return Promise.resolve({ guilds: [] });
      if (url === '/api/alliance/war/leaderboard') return Promise.resolve({ wars: [] });
      return Promise.resolve({});
    });
    const view = renderTab();
    fireEvent.click(await screen.findByRole('button', { name: /Развитие/ }));
    return view;
  };

  it('уровень и опыт альянса вынесены отдельным блоком', async () => {
    const { container } = await openDev();
    await screen.findByText('Опыт альянса');
    expect(container.querySelector('.al-dev__level-badge').textContent).toBe('8');
    expect(screen.getByText(/12\.8К \/ 20\.0К|12840 \/ 20000/)).toBeTruthy();
  });

  it('здания стоят на вертикальном пути, раскрыта одна карточка', async () => {
    const { container } = await openDev();
    await screen.findByText('Зал Совета');
    expect(container.querySelectorAll('.al-dev__card').length).toBe(2);
    expect(container.querySelectorAll('.al-dev__card.is-open').length).toBe(1);
    expect(container.querySelector('.al-dev__path')).toBeTruthy();
  });

  it('раскрытая карточка показывает стоимость и улучшает здание', async () => {
    const { container } = await openDev();
    await screen.findByText('Зал Совета');
    // Стоимость следующего уровня — та же формула, что на сервере.
    expect(container.querySelectorAll('.al-dev__cost').length).toBeGreaterThanOrEqual(4);
    fireEvent.click(screen.getByRole('button', { name: /Улучшить/i }));
    expect(api).toHaveBeenCalledWith('/api/alliance/building/upgrade', { userId: 'u1', buildingId: 'council_hall' });
  });

  it('клик по свёрнутой карточке раскрывает её, а прежнюю сворачивает', async () => {
    const { container } = await openDev();
    const heads = await screen.findAllByRole('button', { expanded: false });
    fireEvent.click(heads[0]);
    const open = container.querySelectorAll('.al-dev__card.is-open');
    expect(open.length).toBe(1);
    expect(open[0].textContent).toMatch(/Академия/);
  });

  it('вкладка «Технологии» показывает эффект и гейт Академии', async () => {
    await openDev();
    fireEvent.click(await screen.findByRole('button', { name: 'Технологии' }));
    expect(await screen.findByText(/Боевой Устав/)).toBeTruthy();
    // Рог Войны требует Академию 9, у альянса — 6: улучшать нельзя.
    expect(screen.getByText(/Требуется Академия ур\. 9/)).toBeTruthy();
  });
});

describe('альянс: участники', () => {
  const openMembers = async () => {
    const view = renderTab();
    fireEvent.click(await screen.findByRole('button', { name: /Участники/ }));
    return view;
  };

  it('поиск и три фильтра со счётчиками', async () => {
    await openMembers();
    expect(await screen.findByPlaceholderText('Поиск участника')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Все 2/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /Офицеры 2/ })).toBeTruthy();
  });

  it('поиск отфильтровывает состав по имени', async () => {
    await openMembers();
    const search = await screen.findByPlaceholderText('Поиск участника');
    fireEvent.change(search, { target: { value: 'blood' } });
    // «Vanguard» встречается и в названии альянса — проверяем строки состава.
    const rows = () => [...document.querySelectorAll('.guild-member-name')].map((n) => n.textContent);
    expect(rows().some((r) => /Bloodraven/.test(r))).toBe(true);
    expect(rows().some((r) => /Vanguard/.test(r))).toBe(false);
    fireEvent.change(search, { target: { value: 'никого' } });
    expect(screen.getByText('Никого не нашлось')).toBeTruthy();
  });

  it('внизу — «Пригласить» и «Управление»', async () => {
    await openMembers();
    expect(await screen.findByRole('button', { name: 'Пригласить' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Управление' })).toBeTruthy();
  });
});
