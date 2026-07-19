import { test, expect } from '@playwright/test';
import { bootstrapGuest, dismissOverlays, collectProblems } from './helpers/auth.js';

// @shop-dry-run — open the shop and confirm it renders. NO real payment is ever
// triggered: we never click a crypto buy button, never connect a wallet, never
// submit a transaction. Screenshot only.

async function loadHome(page, request, seed) {
  await bootstrapGuest(page, request, { seed });
  await page.goto('/');
  await page.locator('.loading-screen').waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
  const card = page.getByTestId('hub-profile-card');
  for (let i = 0; i < 12; i++) {
    await dismissOverlays(page).catch(() => {});
    if (await card.isVisible().catch(() => false)) break;
    await page.waitForTimeout(1000);
  }
  await expect(card).toBeVisible({ timeout: 8000 });
  await dismissOverlays(page).catch(() => {});
}

test.describe('@shop-dry-run', () => {
  test('shop opens without any real payment', async ({ page, request }, info) => {
    const dev = info.project.name;
    const problems = collectProblems(page);
    await loadHome(page, request, `shop_${dev}`);

    // Shop entry: home hub → «Замок» → room «Магазин» (or the «Рынок» map
    // building, both navigate to the shop tab). There is no nav-shop testid.
    const castleNav = page.getByRole('button', { name: /^замок$|castle|城堡/i }).first();
    await expect(castleNav).toBeVisible({ timeout: 10000 });
    await castleNav.click();
    await dismissOverlays(page).catch(() => {});

    const shopEntry = page.getByRole('button', { name: /магазин|рынок|shop|market/i }).first();
    await expect(shopEntry).toBeVisible({ timeout: 10000 });
    await shopEntry.click();
    await expect(page.locator('.shop-tab, .real-shop, [class*="shop"]').first()).toBeVisible({ timeout: 10000 });
    await page.screenshot({ path: `e2e/shots/${dev}-shop.png`, fullPage: true });

    // No image 404s in the storefront (product art etc.).
    expect(problems.badImages, problems.badImages.join('\n')).toEqual([]);
  });
});
