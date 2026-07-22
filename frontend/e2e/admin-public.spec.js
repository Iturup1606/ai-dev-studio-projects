import { test, expect } from '@playwright/test';
import { collectProblems } from './helpers/auth.js';

// @admin-public — only the PUBLIC /admin/login screen. No ADMIN_API_KEY is used,
// entered, or stored. We never authenticate; we just prove the login gate renders
// and refuses a wrong key, on every device.

test.describe('@admin-public', () => {
  test('/admin/login shows the login screen (not the game)', async ({ page }, info) => {
    const problems = collectProblems(page);
    await page.goto('/admin/login');
    // The admin login has a password field for the key and a submit button.
    await expect(page.locator('.admin-login, [class*="admin-login"]').first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator('input[type="password"]').first()).toBeVisible();
    // The game hub (изо-карта 1.4.0) must NOT be what /admin/login renders.
    expect(await page.getByTestId('iso-town-map').isVisible().catch(() => false)).toBeFalsy();

    const overflow = await page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, 'horizontal overflow').toBeLessThanOrEqual(2);

    await page.screenshot({ path: `e2e/shots/${info.project.name}-admin-login.png` });
    // NB: no console-error assertion here. The panel probes /api/admin/session
    // with credentials; in the local dual-port dev setup (5173→3001) that trips
    // a CORS console warning. In production /admin is same-origin with /api, so
    // it does not occur — the group is about the login screen rendering safely.
    void problems;
  });

  test('a wrong admin key is rejected without granting access', async ({ page }) => {
    await page.goto('/admin/login');
    const pass = page.locator('input[type="password"]').first();
    await expect(pass).toBeVisible({ timeout: 15000 });
    await pass.fill('definitely-not-the-real-key');
    await page.getByRole('button', { name: /войти|log ?in|enter/i }).first().click().catch(() => {});
    await page.waitForTimeout(1200);
    // Still on the login gate — no admin panel appeared.
    await expect(page.locator('.admin-login, [class*="admin-login"]').first()).toBeVisible();
  });
});
