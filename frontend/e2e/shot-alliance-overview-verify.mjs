// Verification-only script (not committed to the team's e2e suite): proves
// Overview renders real, varying data - not the "8.0M everywhere" preview
// placeholder - across 3 distinct guilds (incl. fmt() boundary values) and
// all 3 project locales (ru/en/zh).
// Run against the SAME isolated stand as shot-alliance.mjs (5176 / 3101).

import { chromium } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = process.env.SHOT_BASE || 'http://127.0.0.1:5176';
const API = process.env.SHOT_API || 'http://127.0.0.1:3101';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shots');

const NOW = Date.now();

function baseGuild(overrides) {
  return {
    id: 'g_shot', name: 'Wrath Vanguard', tag: 'WRTH', icon: '🛡️',
    emblem: { art: 'vanguard-blade', tint: 'crimson' },
    joinMode: 'open', minLordLevel: 1, language: 'ru',
    level: 8, gloryXp: 12840, gloryXpNext: 15000,
    memberCount: 5, maxMembers: 32, totalPower: 2487000, ratingPoints: 340,
    members: [], leaderboard: [],
    buildings: { council_hall: 8, barracks: 5, treasury: 7, academy: 6 },
    tech: {}, techBonuses: {}, combatBonusPct: 8,
    applications: [], helpRequests: 0, chests: [],
    announcement: { text: 'Test announcement', by: 'x', at: NOW },
    ...overrides,
  };
}

// Guild A: fmt() boundary values (999 stays plain, 1000 crosses to K,
// 999999 is the "1000.0K" quirk right below the M threshold, 1000000
// crosses to M) + near-empty activity bar + mixed ring states.
const GUILD_BOUNDARY = baseGuild({
  name: 'Boundary Test',
  treasury: { gold: 999, wood: 1000, stone: 999999, iron: 1000000 },
  today: { arena: { used: 0, max: 10 }, boss: { used: 5, max: 5 }, help: { used: 20, max: 20 } },
  activity: { totalStars: 1, target: 900, chests: [] },
});

// Guild B: the team's existing mock (already distinct, non-uniform values:
// 5.2M/3.2M/2.5M/1.9M) - reused here as the "everyday" middle case and as
// the locale test subject.
const GUILD_EVERYDAY = baseGuild({
  name: 'Wrath Vanguard',
  treasury: { gold: 5240000, wood: 3180000, stone: 2470000, iron: 1920000 },
  today: { arena: { used: 4, max: 10 }, boss: { used: 3, max: 5 }, help: { used: 8, max: 10 } },
  activity: { totalStars: 132, target: 180, chests: [] },
});

// Guild C: zero values + fully-complete rings/bar (100%) - opposite edge
// from Guild A.
const GUILD_FULL = baseGuild({
  name: 'Full Bars',
  treasury: { gold: 0, wood: 1234567, stone: 42, iron: 8000000 },
  today: { arena: { used: 10, max: 10 }, boss: { used: 0, max: 5 }, help: { used: 0, max: 20 } },
  activity: { totalStars: 900, target: 900, chests: [] },
});

async function bootstrapGuest(page, request, seed) {
  const clientId = `guest_shot_${seed}`;
  const deviceId = `dev-shot-${seed}`;
  const res = await request.post(`${API}/api/init`, {
    data: { userId: clientId, deviceId, createGuest: true, profile: { first_name: 'Vanguard' } },
  });
  if (!res.ok()) throw new Error(`init failed: ${res.status()}`);
  const data = await res.json();
  const id = data.user?.id || data.userId || clientId;
  return { id, session: data.sessionToken, secret: data.guestSecret, deviceId };
}

async function primeLocalStorage(page, boot, locale) {
  await page.addInitScript((s) => {
    localStorage.setItem('aob_session', s.session);
    localStorage.setItem('aob_guest_secret', s.secret || '');
    localStorage.setItem('aob_guest_device', s.deviceId);
    localStorage.setItem('eradon_canonical_user_id', s.id);
    localStorage.setItem('eradon_canonical_user_id_v2', s.id);
    localStorage.setItem('eradon_guest_id', s.id);
    localStorage.setItem('eradon_nick', 'Vanguard');
    localStorage.setItem('eradon_onboarding_v1', 'done');
    localStorage.setItem('eradon_locale', s.locale);
  }, { ...boot, locale });
}

async function stubLordLevel(page, level = 12, locale = 'ru') {
  await page.route('**/api/**', async (route) => {
    const res = await route.fetch();
    const ct = res.headers()['content-type'] || '';
    if (!ct.includes('application/json')) return route.fulfill({ response: res });
    try {
      const json = await res.json();
      if (json?.user?.lord) json.user.lord.level = level;
      // App.jsx watches user.locale and overrides the localStorage locale
      // with it - must patch the profile too, not just localStorage
      // (same fix already present in shot-alliance.mjs's stubLordLevel).
      if (json?.user) json.user.locale = locale;
      return route.fulfill({ response: res, json });
    } catch {
      return route.fulfill({ response: res });
    }
  });
}

async function loadHomeAndOpenAlliance(page) {
  await page.goto('/');
  await page.locator('.loading-screen').waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
  for (let i = 0; i < 6; i += 1) {
    const daily = page.locator('.daily-login-overlay');
    if (await daily.isVisible().catch(() => false)) {
      const claim = daily.getByRole('button', { name: /забрать|claim|领取/i }).first();
      await claim.click().catch(() => {});
      await daily.waitFor({ state: 'hidden', timeout: 4000 }).catch(() => {});
    }
    const guide = page.getByTestId('onboarding-guide');
    if (await guide.isVisible().catch(() => false)) {
      const skip = guide.getByRole('button', { name: /пропустить|skip|跳过/i });
      await skip.click().catch(() => {});
    }
    const card = page.getByTestId('iso-town-map');
    if (await card.isVisible().catch(() => false)) break;
    await page.waitForTimeout(800);
  }
  await page.waitForTimeout(600);
  await page.getByTestId('nav-guild').click();
  await page.locator('.al-stage').waitFor({ state: 'visible', timeout: 15000 });
  const skip = page.locator('.alliance-onboarding__skip');
  for (let i = 0; i < 3; i += 1) {
    if (await skip.isVisible({ timeout: 1500 }).catch(() => false)) {
      await skip.click().catch(() => {});
      await page.waitForTimeout(400);
    } else break;
  }
  await page.waitForTimeout(700);
}

async function shotGuild(browser, { seed, guild, locale, name }) {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, baseURL: BASE,
    locale: locale === 'zh' ? 'zh-CN' : locale === 'en' ? 'en-US' : 'ru-RU',
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await stubLordLevel(page, 12, locale);
  const boot = await bootstrapGuest(page, context.request, seed);
  await primeLocalStorage(page, boot, locale);
  await page.route('**/api/guild/mine/**', (route) => route.fulfill({ json: { guild } }));

  await loadHomeAndOpenAlliance(page);
  await page.screenshot({ path: path.join(OUT, `overview-verify-${name}.png`), fullPage: true });
  await context.close();
  console.log(`shot: overview-verify-${name}.png`, errors.length ? `pageerrors: ${errors.join(' | ')}` : 'no page errors');
}

async function main() {
  const browser = await chromium.launch();

  await shotGuild(browser, { seed: 'boundary', guild: GUILD_BOUNDARY, locale: 'ru', name: 'A-boundary-ru' });
  await shotGuild(browser, { seed: 'everyday-ru', guild: GUILD_EVERYDAY, locale: 'ru', name: 'B-everyday-ru' });
  await shotGuild(browser, { seed: 'everyday-en', guild: GUILD_EVERYDAY, locale: 'en', name: 'B-everyday-en' });
  await shotGuild(browser, { seed: 'everyday-zh', guild: GUILD_EVERYDAY, locale: 'zh', name: 'B-everyday-zh' });
  await shotGuild(browser, { seed: 'full', guild: GUILD_FULL, locale: 'ru', name: 'C-full-ru' });

  await browser.close();
  console.log('done');
}

main().catch((e) => { console.error(e); process.exit(1); });
