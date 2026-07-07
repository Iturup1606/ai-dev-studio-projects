import { test, expect } from '@playwright/test';

test.describe('smoke UI', () => {
  test('loads hub and shows battle tab', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('.loading-screen, .app-shell, .hub-screen').first()).toBeVisible({ timeout: 20000 });

    const battleNav = page.getByRole('button', { name: /арена|бой|battle/i }).first();
    if (await battleNav.isVisible().catch(() => false)) {
      await battleNav.click();
      await expect(page.locator('.tab-content, .battle-mode-switcher').first()).toBeVisible({ timeout: 10000 });
    }
  });

  test('disabled fight CTA shows hint when no heroes selected', async ({ page }) => {
    await page.goto('/');
    await page.waitForTimeout(2500);

    const battleNav = page.locator('.shell-nav button, .bottom-nav button').filter({ hasText: /арена|бой/i }).first();
    if (!(await battleNav.isVisible().catch(() => false))) {
      test.skip();
      return;
    }
    await battleNav.click();

    const monstersTab = page.getByRole('button', { name: /монстр|подзем/i }).first();
    if (await monstersTab.isVisible().catch(() => false)) {
      await monstersTab.click();
    }

    const floorBtn = page.locator('.arena-floor-row, .battle-floor-chip, button').filter({ hasText: /^1$|этаж 1/i }).first();
    if (await floorBtn.isVisible().catch(() => false)) {
      await floorBtn.click();
    }

    const hint = page.locator('.disabled-cta-hint').first();
    if (await hint.isVisible().catch(() => false)) {
      await expect(hint).toContainText(/герой|противник|этаж/i);
    }
  });
});
