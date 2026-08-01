// Скриншоты вкладок альянса (V3) на 390×844 для визуального аудита.
//
// Работает против изолированного стенда (vite 5176 → backend 3101 с
// AOB_LOCAL_DATA_FILE в /tmp), живую игру на 3001 НЕ трогает. Данные альянса
// мокаются на уровне сети (как в guild-boss.spec.js), поэтому на стенде
// не создаются ни альянсы, ни заявки — только гостевая сессия.
//
// Запуск: node e2e/shot-alliance.mjs
// Результат: e2e/shots/alliance-*.png

import { chromium } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.SHOT_BASE || 'http://127.0.0.1:5176';
const API = process.env.SHOT_API || 'http://127.0.0.1:3101';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');

const NOW = Date.now();

function member(id, firstName, role, roleLabel, power, weekStars, lastSeenAgoMs) {
  return {
    id, firstName, lordLevel: 12, power, role, roleLabel,
    isOwner: role === 'magister', gloryDonated: 100, gloryEarned: 50, damageDealt: 0,
    weekStars, lastSeenAt: NOW - lastSeenAgoMs,
  };
}

function mockGuild(userId) {
  const members = [
    member(userId, 'Vanguard', 'magister', 'Магистр', 620000, 1420, 60e3),
    member('u_bloodraven', 'Bloodraven', 'officer', 'Офицер', 584000, 1180, 120e3),
    member('u_morvella', 'Morvella', 'officer', 'Офицер', 510000, 960, 300e3),
    member('u_taros', 'Taros', 'veteran', 'Участник', 472000, 740, 26 * 3600e3),
    member('u_ashka', 'Ashka', 'recruit', 'Новобранец', 301000, 320, 3 * 24 * 3600e3),
  ];
  return {
    id: 'g_shot',
    name: 'Wrath Vanguard',
    tag: 'WRTH',
    icon: '🛡️',
    emblem: { art: 'vanguard-blade', tint: 'crimson' },
    ownerId: userId,
    joinMode: 'open',
    minLordLevel: 1,
    language: 'ru',
    level: 8,
    gloryXp: 12840,
    gloryXpNext: 15000,
    memberCount: members.length,
    maxMembers: 32,
    totalPower: 2487000,
    ratingPoints: 340,
    members,
    leaderboard: members,
    buildings: { council_hall: 8, barracks: 5, treasury: 7, academy: 6 },
    tech: { war_drill: 3, harvest_rite: 2 },
    techBonuses: {},
    combatBonusPct: 8,
    treasury: { gold: 5240000, wood: 3180000, stone: 2470000, iron: 1920000 },
    applications: [{ userId: 'u_app1', firstName: 'Заявкин', at: NOW - 3600e3 }],
    helpRequests: 0,
    chests: [],
    activeWar: {
      attackerId: 'g_shot', defenderId: 'g_enemy', startsAt: NOW - 3600e3,
      endsAt: NOW + 14 * 3600e3 + 32 * 60e3,
    },
    ownedForts: [{ id: 'frost_spire' }, { id: 'ash_bastion' }],
    today: {
      arena: { used: 4, max: 10 },
      boss: { used: 3, max: 5 },
      help: { used: 8, max: 10 },
    },
    activity: {
      totalStars: 132,
      target: 180,
      chests: [
        { id: 'week1', need: 60, reached: true, claimed: true },
        { id: 'week2', need: 120, reached: true, claimed: false },
        { id: 'week3', need: 180, reached: false, claimed: false },
      ],
      members: members.map((m) => ({ userId: m.id, weekStars: m.weekStars, stars: m.weekStars, lastSeenAt: m.lastSeenAt })),
    },
    announcement: { text: 'Подготовка к мировому боссу в 20:00', by: userId, at: NOW - 7200e3 },
    boss: {
      level: 3,
      name: 'Вархан, Кровавый Колосс',
      icon: '/images/alliance/boss/varkhan-battle.webp',
      hp: 412000,
      maxHp: 500000,
      defeatedCount: 2,
      active: true,
      startsAt: NOW - 3600e3,
      endsAt: NOW + 2 * 3600e3 + 18 * 60e3,
      nextStartsAt: NOW + 7 * 24 * 3600e3,
      dailyLimit: 5,
      attacksRemaining: 3,
      recoverUntil: 0,
      skills: [
        { id: 'cleave', name: 'Кровокованный раскол', icon: '/images/alliance/boss/skill-cleave.webp', desc: 'Мощный удар по переднему ряду.' },
        { id: 'chains', name: 'Цепи погибели', icon: '/images/alliance/boss/skill-chains.webp', desc: 'Поражает весь отряд и снижает скорость.' },
      ],
      rewards: { gold: 650, crystals: 12, bloodRubies: 18, chest: 'Усиленный сундук босса' },
      damageLog: [
        { userId: 'u_bloodraven', name: 'Bloodraven', damage: 12400 },
        { userId: 'u_morvella', name: 'Morvella', damage: 9800 },
      ],
    },
  };
}

function mockGuildList() {
  const mk = (id, name, tag, level, count, max, glory, power, joinMode, lang, art, tint, stars, minLord = 1) => ({
    id, name, tag, level, memberCount: count, maxMembers: max, glory, totalPower: power,
    joinMode, language: lang, activityStars: stars, minLordLevel: minLord,
    emblem: { art, tint },
  });
  return [
    mk('g1', 'Wrath Vanguard', 'WRTH', 8, 24, 32, 12840, 8420000, 'open', 'ru', 'vanguard-blade', 'crimson', 132),
    mk('g2', 'Blood Ravens', 'RAVN', 6, 18, 30, 9400, 5100000, 'application', 'ru', 'blood-raven', 'violet', 98),
    mk('g3', 'Iron Crown', 'IRON', 5, 30, 30, 7200, 4300000, 'open', 'en', 'iron-crown', 'gold', 61, 10),
    mk('g4', 'Dragon Fang', 'FANG', 4, 11, 30, 4800, 2900000, 'open', 'zh', 'dragon-fang', 'crimson', 44),
  ];
}

function mockApplications() {
  return [
    {
      guildId: 'g2', name: 'Blood Ravens', tag: 'RAVN', status: 'pending',
      at: NOW - 26 * 3600e3, expiresAt: NOW + 46 * 3600e3,
      emblem: { art: 'blood-raven', tint: 'violet' },
    },
    {
      guildId: 'g4', name: 'Dragon Fang', tag: 'FANG', status: 'rejected',
      at: NOW - 4 * 24 * 3600e3, resolvedAt: NOW - 3 * 24 * 3600e3,
      emblem: { art: 'dragon-fang', tint: 'crimson' },
    },
  ];
}

async function bootstrapGuest(page, request, seed) {
  const clientId = `guest_shot_${seed}`;
  const deviceId = `dev-shot-${seed}`;
  const res = await request.post(`${API}/api/init`, {
    data: { userId: clientId, deviceId, createGuest: true, profile: { first_name: 'Vanguard' } },
  });
  if (!res.ok()) throw new Error(`init failed: ${res.status()}`);
  const data = await res.json();
  const id = data.user?.id || data.userId || clientId;
  await page.addInitScript((s) => {
    localStorage.setItem('aob_session', s.session);
    localStorage.setItem('aob_guest_secret', s.secret || '');
    localStorage.setItem('aob_guest_device', s.deviceId);
    localStorage.setItem('eradon_canonical_user_id', s.id);
    localStorage.setItem('eradon_canonical_user_id_v2', s.id);
    localStorage.setItem('eradon_guest_id', s.id);
    localStorage.setItem('eradon_nick', s.nick);
    localStorage.setItem('eradon_onboarding_v1', 'done');
    localStorage.setItem('eradon_locale', 'ru');
  }, { session: data.sessionToken, secret: data.guestSecret, deviceId, id, nick: 'Vanguard' });
  return { userId: id };
}

async function stubLordLevel(page, level = 12) {
  await page.route('**/api/**', async (route) => {
    const res = await route.fetch();
    const ct = res.headers()['content-type'] || '';
    if (!ct.includes('application/json')) return route.fulfill({ response: res });
    try {
      const json = await res.json();
      if (json?.user?.lord) json.user.lord.level = level;
      // Профиль перекрывает localStorage-локаль (App.jsx следит за user.locale).
      if (json?.user) json.user.locale = 'ru';
      return route.fulfill({ response: res, json });
    } catch {
      return route.fulfill({ response: res });
    }
  });
}

async function loadHome(page) {
  await page.goto('/');
  await page.locator('.loading-screen').waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
  // Снимаем возможные оверлеи (daily login, приветственные билеты).
  for (let i = 0; i < 6; i += 1) {
    const daily = page.locator('.daily-login-overlay');
    if (await daily.isVisible().catch(() => false)) {
      const claim = daily.getByRole('button', { name: /забрать|claim/i }).first();
      await claim.click().catch(() => {});
      await daily.waitFor({ state: 'hidden', timeout: 4000 }).catch(() => {});
    }
    const guide = page.getByTestId('onboarding-guide');
    if (await guide.isVisible().catch(() => false)) {
      const skip = guide.getByRole('button', { name: /пропустить|skip/i });
      await skip.click().catch(() => {});
    }
    const card = page.getByTestId('iso-town-map');
    if (await card.isVisible().catch(() => false)) break;
    await page.waitForTimeout(800);
  }
  await page.waitForTimeout(600);
}

async function shot(page, name) {
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(OUT, `${name}.png`) });
  console.log(`shot: ${name}.png`);
}

// Онбординг альянса (1/3 … Next →) перекрывает верх сцены — скипаем всегда.
async function dismissAllianceOnboarding(page) {
  const skip = page.locator('.alliance-onboarding__skip');
  for (let i = 0; i < 3; i += 1) {
    if (await skip.isVisible({ timeout: 1500 }).catch(() => false)) {
      await skip.click().catch(() => {});
      await page.waitForTimeout(400);
    } else break;
  }
}

// Вкладки сцены имеют стабильные data-edit-key вида «<экран>.tab<i>» —
// селектор не зависит от локали. i: 0 обзор, 1 развитие, 2 битвы,
// 3 участники, 4 настройки (до вступления: 0 найти, 1 заявки, 2 создать).
async function clickStageTab(page, i) {
  const btn = page.locator(`[data-edit-key$=".tab${i}"]`).first();
  await btn.waitFor({ state: 'visible', timeout: 10000 });
  await btn.click();
  await page.waitForTimeout(450);
}

async function main() {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    baseURL: BASE,
    locale: 'ru-RU',
  });
  const page = await context.newPage();
  const request = context.request;
  page.on('pageerror', (e) => console.log('pageerror:', e.message));

  await stubLordLevel(page, 12);

  // ── Сценарий 1: игрок ВНУТРИ альянса ──
  const { userId } = await bootstrapGuest(page, request, 'inside');
  const guild = mockGuild(userId);
  await page.route('**/api/guild/mine/**', (route) => route.fulfill({ json: { guild } }));
  await page.route('**/api/guild/list**', (route) => route.fulfill({ json: { guilds: mockGuildList() } }));

  await loadHome(page);
  await page.getByTestId('nav-guild').click();
  await page.locator('.al-stage').waitFor({ state: 'visible', timeout: 15000 });
  await dismissAllianceOnboarding(page);

  await shot(page, 'alliance-01-overview');
  await clickStageTab(page, 1);
  await shot(page, 'alliance-02-development-buildings');
  // Подвкладка «Технологии» — единственные .al-stage__tab без data-edit-key.
  await page.locator('.al-stage__tab:not([data-edit-key])').nth(1).click();
  await page.waitForTimeout(600);
  await shot(page, 'alliance-03-development-tech');
  await clickStageTab(page, 2);
  await shot(page, 'alliance-04-battles');
  // Открытый режим «Мировой босс».
  await page.locator('.al-battles__cta').first().click();
  await page.waitForTimeout(700);
  await shot(page, 'alliance-05-battles-boss');
  await page.locator('.alliance-v2__back').click();
  await page.waitForTimeout(400);
  await clickStageTab(page, 3);
  await shot(page, 'alliance-06-members');
  await clickStageTab(page, 4);
  await shot(page, 'alliance-07-settings');

  // ── Сценарий 2: игрок БЕЗ альянса (поиск) ──
  await page.unroute('**/api/guild/mine/**');
  await page.route('**/api/guild/mine/**', (route) => route.fulfill({ json: { guild: null } }));
  await page.route('**/api/guild/applications/**', (route) => route.fulfill({ json: { applications: mockApplications() } }));
  await page.reload();
  await loadHome(page);
  await page.getByTestId('nav-guild').click();
  await page.locator('.al-stage').waitFor({ state: 'visible', timeout: 15000 });
  await shot(page, 'alliance-08-browser-find');
  // У вкладок браузера data-edit-key нет — берём по порядку внутри сцены.
  await page.locator('.al-stage--browser .al-stage__tab').nth(1).click();
  await page.waitForTimeout(600);
  await shot(page, 'alliance-09-browser-applications');
  await page.locator('.al-stage--browser .al-stage__tab').nth(2).click();
  await page.waitForTimeout(600);
  await shot(page, 'alliance-10-browser-create');

  await browser.close();
  console.log('done');
}

main().catch((e) => { console.error(e); process.exit(1); });
