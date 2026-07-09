import { test, expect } from '@playwright/test';

async function dismissWelcomeTicketsIfPresent(page) {
  const welcome = page.locator('.welcome-tickets-sheet');
  if (!(await welcome.isVisible({ timeout: 5000 }).catch(() => false))) return;

  const tickets = page.locator('.welcome-ticket:not(.welcome-ticket-opened)');
  while ((await tickets.count()) > 0) {
    await tickets.first().click();
    await page.waitForTimeout(150);
  }

  await page.getByRole('button', { name: /начать путь/i }).click();
  await expect(welcome).toBeHidden({ timeout: 10000 });
}

async function dismissOnboardingIfPresent(page) {
  const guide = page.getByTestId('onboarding-guide');
  if (await guide.isVisible({ timeout: 2000 }).catch(() => false)) {
    await guide.getByRole('button', { name: /пропустить/i }).click();
    await expect(guide).toBeHidden({ timeout: 5000 });
  }
}

async function prepareReturningPlayer(page) {
  await page.addInitScript(() => {
    localStorage.setItem('eradon_nick', 'E2E Tester');
    localStorage.setItem('eradon_guest_id', 'guest_e2e_smoke');
    localStorage.removeItem('eradon_canonical_user_id');
    localStorage.setItem('eradon_onboarding_v1', 'done');
  });
  await page.goto('/');
  await page.locator('.loading-screen').waitFor({ state: 'hidden', timeout: 30000 });
  await dismissWelcomeTicketsIfPresent(page);
  await dismissOnboardingIfPresent(page);
  await expect(page.locator('.castle-hub')).toBeVisible({ timeout: 30000 });
}

test.describe('smoke UI', () => {
  test.beforeEach(async ({ page }) => {
    await prepareReturningPlayer(page);
  });

  test('shows home hub and bottom navigation', async ({ page }) => {
    await expect(page.locator('.bottom-nav')).toBeVisible();
    await expect(page.getByTestId('nav-heroes')).toBeVisible();
    await expect(page.getByTestId('hub-squad-panel')).toBeVisible();
  });

  test('navigates to heroes tab', async ({ page }) => {
    await page.getByTestId('nav-heroes').click();
    await expect(page.locator('.heroes-codex-screen')).toBeVisible({ timeout: 10000 });
  });

  test('navigates to arena from home hub', async ({ page }) => {
    await page.getByTestId('hub-arena-btn').click();
    await expect(page.locator('.battle-mode-tabs')).toBeVisible({ timeout: 10000 });
  });

  test('starts PvE battle and shows battle scene', async ({ page }) => {
    await page.getByTestId('hub-arena-btn').click();
    await expect(page.locator('.battle-mode-tabs')).toBeVisible({ timeout: 10000 });

    const monstersTab = page.getByRole('button', { name: /монстр/i }).first();
    if (await monstersTab.isVisible().catch(() => false)) {
      await monstersTab.click();
    }

    const floorBtn = page.locator('button[data-floor="1"]').first();
    if (await floorBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await floorBtn.click();
    }

    const fightBtn = page.getByRole('button', { name: /бой.*этаж\s*1/i });
    await expect(fightBtn).toBeEnabled({ timeout: 20000 });
    await fightBtn.click();

    await expect(page.locator('.battle-scene--immersive')).toBeVisible({ timeout: 45000 });
  });

  test('completes PvE battle and shows post-battle controls', async ({ page }) => {
    test.setTimeout(120000);

    await page.getByTestId('hub-arena-btn').click();
    await expect(page.locator('.battle-mode-tabs')).toBeVisible({ timeout: 10000 });

    const monstersTab = page.getByRole('button', { name: /монстр/i }).first();
    if (await monstersTab.isVisible().catch(() => false)) {
      await monstersTab.click();
    }

    const fightBtn = page.getByRole('button', { name: /бой.*этаж\s*1/i });
    await expect(fightBtn).toBeEnabled({ timeout: 20000 });
    await fightBtn.click();

    await expect(page.locator('.battle-scene--immersive')).toBeVisible({ timeout: 45000 });

    const returnBtn = page.getByRole('button', { name: /вернуться на арену/i });
    const nextBtn = page.getByRole('button', { name: /следующий/i });
    await expect(returnBtn.or(nextBtn)).toBeVisible({ timeout: 90000 });
  });
});
