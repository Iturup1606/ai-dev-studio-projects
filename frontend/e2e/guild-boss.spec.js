import { test, expect } from '@playwright/test';
import { bootstrapGuest, dismissOverlays } from './helpers/auth.js';

// @guild-boss — вкладка «Босс» альянса:
// 1) карточка босса, полоса HP, таймер рейда, кнопка атаки;
// 2) атака (мок ответа): попытка списывается, кнопка переключается на таймер
//    восстановления отряда.
// Гильдию мокаем на уровне /api/guild/mine: свежему гостю создать альянс
// нечем (500💎), а рейдовое окно босса (4 дня из 7) зависит от календаря.
// Остальное — реальный локальный backend (сессия, герои, /api/init).

// Альянс открывается с 4 уровня Лорда (BottomNav), свежий гость — 1.
// Подменяем lord.level в ЛЮБОМ JSON-ответе /api/* (init, poll /api/user/:id,
// team/update и т.п. — каждый несёт свежий publicState с реальным уровнем).
// Серверное состояние не трогаем, бой/экономика не затронуты.
async function stubLordLevel(page, level = 5) {
  await page.route('**/api/**', async (route) => {
    const res = await route.fetch();
    const ct = res.headers()['content-type'] || '';
    if (!ct.includes('application/json')) return route.fulfill({ response: res });
    const json = await res.json();
    if (json?.user?.lord) json.user.lord.level = level;
    await route.fulfill({ response: res, json });
  });
}

// Форма ответа — зеркало backend alliance.publicAlliance (routes/guild.js).
function mockGuildWithBoss(userId, { active = true } = {}) {
  const now = Date.now();
  const member = {
    id: userId, firstName: 'E2E Player', lordLevel: 5, power: 1234,
    role: 'magister', roleLabel: 'Магистр', isOwner: true,
    gloryDonated: 0, gloryEarned: 0, damageDealt: 0,
  };
  return {
    id: 'g_e2e_boss',
    name: 'E2E Альянс',
    tag: 'E2E',
    icon: '🛡️',
    emblem: { shield: 'kite', symbol: '🛡️', color: '#8b1a1a' },
    ownerId: userId,
    joinMode: 'open',
    minLordLevel: 1,
    level: 3,
    gloryXp: 0,
    gloryXpNext: 1000,
    memberCount: 1,
    maxMembers: 30,
    totalPower: 1234,
    members: [member],
    leaderboard: [member],
    buildings: { council_hall: 1, barracks: 1, treasury: 1, academy: 1 },
    tech: {},
    techBonuses: {},
    combatBonusPct: 0,
    treasury: { gold: 0, wood: 0, stone: 0, iron: 0 },
    applications: [],
    helpRequests: 0,
    chests: [],
    activeWar: null,
    ownedForts: [],
    boss: {
      level: 1,
      name: 'Вархан, Кровавый Колосс',
      icon: '/images/alliance/boss/varkhan-battle.webp',
      hp: 500000,
      maxHp: 500000,
      defeatedCount: 0,
      active,
      startsAt: now - 3600e3,
      endsAt: now + 3600e3,
      nextStartsAt: now + 7 * 24 * 3600e3,
      dailyLimit: 5,
      skills: [
        { id: 'cleave', name: 'Кровокованный раскол', icon: '/images/alliance/boss/skill-cleave.webp', desc: 'Мощный удар по переднему ряду.' },
        { id: 'chains', name: 'Цепи погибели', icon: '/images/alliance/boss/skill-chains.webp', desc: 'Поражает весь отряд и снижает скорость.' },
      ],
      rewards: { gold: 650, crystals: 12, bloodRubies: 18, chest: 'Усиленный сундук босса' },
      damageLog: [],
      attacksRemaining: 5,
      recoverUntil: 0,
    },
  };
}

async function loadHome(page, request, seed) {
  const guest = await bootstrapGuest(page, request, { seed });
  await page.goto('/');
  await page.locator('.loading-screen').waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
  const card = page.getByTestId('iso-town-map');
  for (let i = 0; i < 25; i++) {
    await dismissOverlays(page).catch(() => {});
    if (await card.isVisible().catch(() => false)) break;
    await page.waitForTimeout(1000);
  }
  await expect(card).toBeVisible({ timeout: 15000 });
  await dismissOverlays(page).catch(() => {});
  return guest;
}

async function openBossTab(page) {
  await page.getByTestId('nav-guild').click();
  const skip = page.locator('.alliance-onboarding__skip');
  if (await skip.isVisible({ timeout: 3000 }).catch(() => false)) await skip.click();
  const bossTab = page.locator('.alliance-tabs .cit-btn', { hasText: /босс|boss/i });
  await expect(bossTab).toBeVisible({ timeout: 10000 });
  await bossTab.click();
}

test.describe('@guild-boss', () => {
  test('boss tab shows boss card, HP bar, raid timer and attack button', async ({ page, request }, info) => {
    test.setTimeout(120000);
    await stubLordLevel(page);
    const { userId } = await loadHome(page, request, `boss_${info.project.name}`);
    await page.route('**/api/guild/mine/**', (route) =>
      route.fulfill({ json: { guild: mockGuildWithBoss(userId, { active: true }) } }));
    await openBossTab(page);

    // Босс, уровень рейда, полоса и текст HP.
    await expect(page.locator('.guild-boss-name')).toContainText(/Вархан|Varkhan/i, { timeout: 10000 });
    await expect(page.locator('.guild-boss-lvl')).toBeVisible();
    await expect(page.locator('.guild-boss-hp-fill')).toBeVisible();
    await expect(page.locator('.guild-boss-hp-text')).toContainText(/HP/);
    // Таймер рейда (до ухода босса) и счётчик попыток 5/5.
    await expect(page.locator('.guild-boss-event-meta')).toContainText(/⏳/);
    await expect(page.locator('.guild-boss-event-meta')).toContainText(/5\/5/);
    // Кнопка атаки активна (рейд в окне, стартовый отряд у гостя есть).
    const fightBtn = page.locator('.guild-boss-fight-btn');
    await expect(fightBtn).toBeVisible();
    await expect(fightBtn).toBeEnabled();
  });

  test('boss attack (mocked) spends an attempt and shows squad recovery timer', async ({ page, request }, info) => {
    test.setTimeout(120000);
    await stubLordLevel(page);
    const { userId } = await loadHome(page, request, `bossatk_${info.project.name}`);
    const guild = mockGuildWithBoss(userId, { active: true });
    await page.route('**/api/guild/mine/**', (route) =>
      route.fulfill({ json: { guild } }));
    // Мок атаки: ответ без battle-лога — панель просто обновляет попытки и
    // таймер восстановления (тот же путь, что и быстрый ответ сервера).
    await page.route('**/api/guild/boss/attack', (route) => route.fulfill({
      json: {
        result: null,
        attacksRemaining: 4,
        recoverUntil: Date.now() + 5 * 60e3,
        guild: { ...guild, boss: { ...guild.boss, attacksRemaining: 4 } },
      },
    }));

    await openBossTab(page);

    const fightBtn = page.locator('.guild-boss-fight-btn');
    await expect(fightBtn).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.guild-boss-event-meta')).toContainText(/5\/5/);
    await expect(fightBtn).toBeEnabled({ timeout: 10000 });
    await fightBtn.click();

    // Попытка списалась, кнопка переключилась на таймер восстановления отряда.
    await expect(page.locator('.guild-boss-event-meta')).toContainText(/4\/5/, { timeout: 10000 });
    await expect(fightBtn).toContainText(/восстанавливается|recover/i, { timeout: 10000 });
    await expect(fightBtn).toBeDisabled();
  });
});
