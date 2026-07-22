import { test, expect } from '@playwright/test';
import { bootstrapGuest, dismissOverlays, collectProblems } from './helpers/auth.js';

// @smoke — the game opens, authenticates as a guest, and the hub + nav render
// with no console errors or 404 images.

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

test.describe('@smoke', () => {
  test('home hub opens and squad panel is present', async ({ page, request }, info) => {
    const problems = collectProblems(page);
    await loadHome(page, request, `smoke_${info.project.name}`);

    await expect(page.getByTestId('hub-squad-panel')).toBeVisible();
    const overflow = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, 'horizontal overflow').toBeLessThanOrEqual(2);

    expect(problems.consoleErrors, problems.consoleErrors.join('\n')).toEqual([]);
    expect(problems.badImages, problems.badImages.join('\n')).toEqual([]);
  });

  test('reload keeps the guest session (persistence)', async ({ page, request }, info) => {
    await loadHome(page, request, `smoke_reload_${info.project.name}`);
    await page.reload();
    await page.locator('.loading-screen').waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
    await dismissOverlays(page).catch(() => {});
    await expect(page.getByTestId('iso-town-map')).toBeVisible({ timeout: 20000 });
  });
});
