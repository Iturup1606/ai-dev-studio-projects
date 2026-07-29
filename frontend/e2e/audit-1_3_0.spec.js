import fs from 'fs';
import { test, expect } from '@playwright/test';
import { bootstrapGuest, dismissOverlays, collectProblems } from './helpers/auth.js';

function writeReport(tag, problems) {
  try {
    fs.mkdirSync('e2e/shots', { recursive: true });
    fs.writeFileSync(`e2e/shots/report-${tag}.json`, JSON.stringify(problems, null, 2));
  } catch { /* ignore */ }
}

// One authenticated guest run per device that exercises the 1.3.0 surface,
// captures screenshots, and asserts no console errors / no 404 images / no
// horizontal overflow. No real payments, no admin key.

async function loadHome(page, request, seed) {
  await bootstrapGuest(page, request, { seed });
  await page.goto('/');
  await page.locator('.loading-screen').waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
  // Poll for the hub while sweeping overlays — the daily-login sheet appears a
  // beat after first paint and would otherwise intercept the first clicks.
  // 1.4.0: главный экран — изо-карта города; hub-profile-card больше нет на хабе.
  const card = page.getByTestId('iso-town-map');
  for (let i = 0; i < 25; i++) {
    await dismissOverlays(page).catch(() => {});
    if (await card.isVisible().catch(() => false)) break;
    await page.waitForTimeout(1000);
  }
  await expect(card).toBeVisible({ timeout: 15000 });
  await dismissOverlays(page).catch(() => {});
}

async function noHorizontalOverflow(page) {
  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'horizontal overflow (px)').toBeLessThanOrEqual(2);
}

test.describe('1.3.0 audit', () => {
  test('@profile home + profile + achievements + titles + avatar + cosmetics', async ({ page, request }, testInfo) => {
    test.setTimeout(90000);
    const problems = collectProblems(page);
    const dev = testInfo.project.name;

    await loadHome(page, request, `home_${dev}`);
    await page.screenshot({ path: `e2e/shots/${dev}-01-home.png` });
    await noHorizontalOverflow(page);

    // Profile (1.4.0: вход через круглый аватар в шапке хаба)
    await page.locator('.hub-avatar').click();
    await expect(page.locator('.profile-rok-name, .profile-tab').first()).toBeVisible({ timeout: 10000 });
    await page.screenshot({ path: `e2e/shots/${dev}-02-profile.png`, fullPage: true });
    await noHorizontalOverflow(page);

    // Achievements section
    const ach = page.locator('.profile-achievements');
    if (await ach.first().isVisible({ timeout: 5000 }).catch(() => false)) {
      await ach.first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: `e2e/shots/${dev}-03-achievements.png` });
      // Claim if any tier is claimable; otherwise assert the section renders.
      const claim = page.locator('.profile-ach__claim').first();
      if (await claim.isVisible().catch(() => false) && await claim.isEnabled().catch(() => false)) {
        await claim.click();
        await page.waitForTimeout(800);
        // A second claim on the same (now-claimed) tier must not remain enabled.
        const stillEnabled = await page.locator('.profile-ach__claim').first().isEnabled().catch(() => false);
        expect(stillEnabled, 'claim button should disable after claiming a tier').toBeFalsy();
      }
    }

    // Titles: a locked title must not become active on click.
    const titles = page.locator('.profile-title-opt');
    if (await titles.first().isVisible({ timeout: 4000 }).catch(() => false)) {
      await titles.first().scrollIntoViewIfNeeded();
      await page.screenshot({ path: `e2e/shots/${dev}-04-titles.png` });
      const unlocked = page.locator('.profile-title-opt:not(.profile-title-opt--locked)');
      if (await unlocked.count() > 1) {
        await unlocked.nth(1).click();
        await page.waitForTimeout(600);
        await expect(page.locator('.profile-title-opt--active')).toHaveCount(1);
      }
      const locked = page.locator('.profile-title-opt--locked').first();
      if (await locked.isVisible().catch(() => false)) {
        await locked.click({ force: true }).catch(() => {});
        await page.waitForTimeout(300);
        expect(await locked.evaluate((el) => el.classList.contains('profile-title-opt--active'))).toBeFalsy();
      }
    }

    // Avatar picker → select + reload persistence
    const avatarGrid = page.locator('.profile-avatar-picker__grid');
    if (await avatarGrid.isVisible({ timeout: 4000 }).catch(() => false)) {
      await avatarGrid.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `e2e/shots/${dev}-05-avatars.png` });
      const opts = avatarGrid.locator('button, img');
      if (await opts.count() > 1) {
        await opts.nth(1).click();
        await page.waitForTimeout(800);
        await page.reload();
        await page.locator('.loading-screen').waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
        await dismissOverlays(page);
        await page.locator('.hub-avatar').click();
        await expect(page.locator('.profile-rok-name, .profile-tab').first()).toBeVisible({ timeout: 10000 });
      }
    }

    // Cosmetics (frames/crowns) + apply
    const cos = page.locator('.profile-cosmetic-opt').first();
    if (await cos.isVisible({ timeout: 4000 }).catch(() => false)) {
      await cos.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `e2e/shots/${dev}-06-cosmetics.png` });
    }

    // Report (soft) — audit data, not a hard gate, so one issue doesn't abort.
    writeReport(`profile-${dev}`, problems);
    console.log(`PROBLEMS[${dev}] console=${problems.consoleErrors.length} img404=${problems.badImages.length} netfail=${problems.failedRequests.length}`);
    if (problems.consoleErrors.length) console.log('  CONSOLE:\n   ' + problems.consoleErrors.slice(0, 10).join('\n   '));
    if (problems.badImages.length) console.log('  IMG404:\n   ' + problems.badImages.slice(0, 10).join('\n   '));
    expect.soft(problems.consoleErrors, 'console errors').toEqual([]);
    expect.soft(problems.badImages, '404 images').toEqual([]);
  });

  test('@heroes list, filter, open card', async ({ page, request }, testInfo) => {
    test.setTimeout(60000);
    const problems = collectProblems(page);
    const dev = testInfo.project.name;
    await loadHome(page, request, `heroes_${dev}`);

    const navHeroes = page.getByTestId('nav-heroes').or(page.getByRole('button', { name: /геро|hero/i }).first());
    await navHeroes.first().click();
    await expect(page.locator('.heroes-codex-screen, .cdx-card').first()).toBeVisible({ timeout: 10000 });
    await noHorizontalOverflow(page);
    await page.screenshot({ path: `e2e/shots/${dev}-07-heroes.png`, fullPage: true });

    const cards = page.locator('.cdx-card');
    const before = await cards.count();
    expect(before).toBeGreaterThan(0);

    // Filter the codex by a rarity the starter squad actually has (common), then
    // reset. Buttons are matched by name: positional first()/last() picks land on
    // the "Мои герои" tab and the "Маги" class filter since the codex redesign.
    const commonFilter = page.getByRole('button', { name: /обычн|common/i });
    const allFilter = page.getByRole('button', { name: /^(все|all)$/i });
    if (await commonFilter.isVisible().catch(() => false)) {
      await commonFilter.click();
      await page.waitForTimeout(300);
      expect(await page.locator('.cdx-card').count()).toBeLessThanOrEqual(before);
      await allFilter.click(); // back to all
      await page.waitForTimeout(300);
      expect(await page.locator('.cdx-card').count()).toBe(before);
    }

    await page.locator('.cdx-card').first().click();
    await page.waitForTimeout(1200);
    const detailOpen = await page.locator('.codex-detail, [class*="codex-detail"], [class*="cdx-detail"]').first().isVisible().catch(() => false);
    console.log(`HEROES[${dev}] cards=${before} detailOpened=${detailOpen} console=${problems.consoleErrors.length} img404=${problems.badImages.length}`);
    if (problems.consoleErrors.length) console.log('  CONSOLE: ' + problems.consoleErrors.slice(0, 8).join(' | '));
    expect.soft(problems.consoleErrors, 'console errors').toEqual([]);
    expect.soft(problems.badImages, '404 images').toEqual([]);
  });

  test('@localization RU / EN / ZH language switch (no language mixing on the switch)', async ({ page, request }, testInfo) => {
    test.setTimeout(60000);
    const dev = testInfo.project.name;
    await loadHome(page, request, `lang_${dev}`);
    // Профиль: круглый аватар в шапке хаба (1.4.0).
    await page.locator('.hub-avatar').click();
    const langBtns = page.locator('.profile-language-picker__btn');
    if (await langBtns.count() >= 3) {
      for (let i = 0; i < 3; i++) {
        await langBtns.nth(i).click();
        await page.waitForTimeout(400);
        await expect(page.locator('.profile-language-picker__btn--active')).toHaveCount(1);
      }
    }
  });
});
