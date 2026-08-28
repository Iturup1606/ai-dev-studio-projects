// Скриншоты РЕСТАЙЛ-экранов альянса (members / buildings / tech / settings)
// на 390×844 для визуального аудита по эталону mockups/ + references/.
//
// Работает против изолированного стенда (vite 5176 → backend 3101 с
// AOB_LOCAL_DATA_FILE в /tmp), живую игру на 3001 НЕ трогает. Данные альянса
// мокаются на уровне сети (как в shot-alliance.mjs).
//
// Запуск: node e2e/shot-alliance-restyle.mjs
// Результат: e2e/shots/restyle-*.png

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
    weekStars, lastSeenAt: NOW - lastSeenAgoMs, glory: power / 100 | 0,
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
    buildings: { council_hall: 8, barracks: 5, treasury: 7, academy: 6 },
    tech: { war_drill: 3, harvest_rite: 2 },
    techBonuses: {},
    combatBonusPct: 8,
    treasury: { gold: 5240000, wood: 3180000, stone: 2470000, iron: 1920000, crystals: 0 },
    applications: [{ userId: 'u_app1', firstName: 'Заявкин', at: NOW - 3600e3 }],
    chests: [],
    ownedForts: [{ id: 'frost_spire' }, { id: 'ash_bastion' }],
    today: {
      arena: { used: 4, max: 10 },
      boss: { used: 3, max: 5 },
      help: { used: 8, max: 10 },
    },
    activity: {
      totalStars: 132,
      target: 180,
      chests: [],
      members: members.map((m) => ({ userId: m.id, weekStars: m.weekStars, stars: m.weekStars, lastSeenAt: m.lastSeenAt })),
    },
    announcement: { text: 'Подготовка к мировому боссу в 20:00', by: userId, at: NOW - 7200e3 },
  };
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
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true });
  console.log(`shot: ${name}.png`);
}

// Контент вкладки прокручивается внутри своего контейнера, поэтому «низ»
// экрана ловим отдельным кадром после прокрутки в самый низ.
async function shotBottom(page, name) {
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('*')) {
      if (el.scrollHeight > el.clientHeight + 40) el.scrollTop = el.scrollHeight;
    }
  });
  await page.waitForTimeout(500);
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

  const { userId } = await bootstrapGuest(page, request, 'restyle');
  const guild = mockGuild(userId);
  await page.route('**/api/guild/mine/**', (route) => route.fulfill({ json: { guild } }));
  await page.route('**/api/guild/list**', (route) => route.fulfill({ json: { guilds: [] } }));

  await loadHome(page);
  // Help-модалка на свежем госте перехватывает клики — сносим её из DOM
  // прямо перед навигацией (она может открываться с задержкой).
  await page.waitForTimeout(1500);
  await page.evaluate(() => {
    for (const o of document.querySelectorAll('.help-modal-overlay')) o.remove();
  });
  await page.getByTestId('nav-guild').click({ force: true });
  // «Обзор» — эталон (.alrd), он уже был готов до рестайла.
  await page.locator('.alrd').waitFor({ state: 'visible', timeout: 15000 });
  await dismissAllianceOnboarding(page);

  // Обзор: эталонный экран — сверяем с «Обзор (эталон).png».
  await shot(page, 'restyle-00-overview');
  await shotBottom(page, 'restyle-00b-overview-bottom');

  // Участники: вторая карточка навигации обзора.
  await page.locator('.alrd__navcard').nth(1).click();
  await page.locator('.al-mems__row').first().waitFor({ state: 'visible', timeout: 10000 });
  await shot(page, 'restyle-01-members');
  await shotBottom(page, 'restyle-01b-members-bottom');

  // Развитие → Здания: вторая вкладка каркаса.
  await page.locator('.alt-tab').nth(1).click();
  await page.locator('.al-dev__card').first().waitFor({ state: 'visible', timeout: 10000 });
  await shot(page, 'restyle-02-buildings');

  // Развитие → Технологии: вторая подвкладка.
  await page.locator('.alt-subtab').nth(1).click();
  await page.locator('.al-tech__cat').first().waitFor({ state: 'visible', timeout: 10000 });
  await shot(page, 'restyle-03-tech');

  // Настройки: пятая вкладка каркаса.
  await page.locator('.alt-tab').nth(4).click();
  await page.locator('.al-set__identity').waitFor({ state: 'visible', timeout: 10000 });
  await shot(page, 'restyle-04-settings');
  await shotBottom(page, 'restyle-04b-settings-bottom');

  // Битвы: третья вкладка каркаса — экран на нарисованном фоне (AllianceStage).
  await page.locator('.alt-tab').nth(2).click();
  await page.locator('.al-battles__cta').first().waitFor({ state: 'visible', timeout: 10000 });
  await shot(page, 'restyle-05-battles');

  await browser.close();
  console.log('done');
}

main().catch((e) => { console.error(e); process.exit(1); });
