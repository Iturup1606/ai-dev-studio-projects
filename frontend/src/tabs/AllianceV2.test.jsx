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
  it('четыре раздела и шапка с гербом, уровнем и составом', async () => {
    // 1.9.26: чата в альянсе нет — переписка живёт в почте на главной.
    const { container } = renderTab();
    for (const name of ['Обзор', 'Развитие', 'Битвы', 'Участники']) {
      expect(await screen.findByRole('button', { name: new RegExp(name) })).toBeTruthy();
    }
    expect(screen.queryByRole('button', { name: /Чат/ })).toBeNull();
    expect(await screen.findByText(/\[WRTH\] Wrath Vanguard/)).toBeTruthy();
    // Состав в баннере редизайна: число и максимум разнесены по элементам,
    // поэтому проверяем собранный текст строки.
    expect(container.textContent).toContain('24 / 32');
  });

  it('сверху — планка «‹ ДОМОЙ», казна — одна, в карточке рядом с DONATE', async () => {
    const { container } = renderTab();
    await screen.findByText(/\[WRTH\] Wrath Vanguard/);
    expect(container.querySelector('.alrd__home')).toBeTruthy();
    // Осознанное изменение поведения (UX-ревизия): дубль казны из верхней
    // планки убран — числа показываются в одном месте, в карточке «Казна»
    // рядом с кнопкой «Внести ресурсы» (дубль съедал вертикаль и путал,
    // чьи это ресурсы).
    expect(container.querySelectorAll('.alrd__res').length).toBe(0);
    const values = [...container.querySelectorAll('.alrd__treas-item')].map((n) => n.textContent);
    expect(values.length).toBe(5);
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
  it('баннер: уровень, состав и полоса опыта альянса (редизайн, этап 1)', async () => {
    const { container } = renderTab();
    await screen.findByText(/\[WRTH\] Wrath Vanguard/);
    // Осознанное изменение поведения: прежние четыре стат-карточки
    // (слава/мощь/участники/уровень) убраны макетом этапа 1 — уровень и состав
    // переехали в баннер, слава и мощь вернутся своим блоком позже.
    expect(container.querySelector('.al-ov__stat')).toBeNull();
    expect(container.querySelector('.alrd__b-lvl').textContent).toBe('8');
    expect(container.querySelector('.alrd__banner').textContent).toContain('24 / 32');
    expect(container.querySelector('.alrd__b-xp-fill')).toBeTruthy();
  });

  it('кольца «Твоя активность сегодня»: арена, атаки босса и помощь по лимитам', async () => {
    const { container } = renderTab();
    await screen.findByText('Твоя активность сегодня');
    const cells = [...container.querySelectorAll('.alrd__ring-value')].map((n) => n.textContent);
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
    await screen.findByText('Твоя активность сегодня');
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
