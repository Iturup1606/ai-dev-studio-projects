import { test, expect } from '@playwright/test';
import { bootstrapGuest, dismissOverlays, collectProblems } from './helpers/auth.js';

// @responsive — on every device viewport, the key screens must not scroll
// horizontally and must not 404 images. Runs across all 4 projects.

async function loadHome(page, request, seed) {
  await bootstrapGuest(page, request, { seed });
  await page.goto('/');
  await page.locator('.loading-screen').waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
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

async function assertNoHScroll(page, where) {
  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `horizontal overflow on ${where}`).toBeLessThanOrEqual(2);
}

test.describe('@responsive', () => {
  test('home / profile / heroes have no horizontal scroll', async ({ page, request }, info) => {
    const dev = info.project.name;
    const problems = collectProblems(page);
    await loadHome(page, request, `resp_${dev}`);
    await assertNoHScroll(page, 'home');
    await page.screenshot({ path: `e2e/shots/${dev}-home.png` });

    // 1.4.0: профиль открывается круглым аватаром в шапке хаба (hub-profile-card убран).
    await page.locator('.hub-avatar').click();
    await expect(page.locator('.profile-rok-name, .profile-tab').first()).toBeVisible({ timeout: 10000 });
    await assertNoHScroll(page, 'profile');
    await page.screenshot({ path: `e2e/shots/${dev}-profile.png`, fullPage: true });

    // The bottom nav is intentionally hidden off the home tab (profile shows a
    // back bar instead), so return home before using it to reach the heroes tab.
    // Локатор по классу, а не по имени: подпись кнопки зависит от локали
    // ('На главную' / 'Home'), тест не должен от неё зависеть.
    await page.locator('.tab-back-bar .tab-back-btn').click();
    await expect(page.getByTestId('iso-town-map')).toBeVisible({ timeout: 10000 });

    const heroesNav = page.getByTestId('nav-heroes').or(page.getByRole('button', { name: /геро|hero/i }).first());
    if (await heroesNav.first().isVisible({ timeout: 4000 }).catch(() => false)) {
      await heroesNav.first().click();
      await expect(page.locator('.heroes-codex-screen, .cdx-card').first()).toBeVisible({ timeout: 10000 });
      await assertNoHScroll(page, 'heroes');
      await page.screenshot({ path: `e2e/shots/${dev}-heroes.png`, fullPage: true });
    }

    expect(problems.badImages, problems.badImages.join('\n')).toEqual([]);
  });
});
