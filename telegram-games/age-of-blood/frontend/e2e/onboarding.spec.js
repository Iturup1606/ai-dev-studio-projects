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

test.describe('onboarding guide', () => {
  test('appears for new player and can be dismissed', async ({ page }) => {
    const guestId = `guest_e2e_${Date.now()}`;

    await page.addInitScript((id) => {
      localStorage.setItem('eradon_nick', 'Новичок');
      localStorage.setItem('eradon_guest_id', id);
      localStorage.removeItem('eradon_canonical_user_id');
      localStorage.removeItem('eradon_onboarding_v1');
    }, guestId);

    await page.goto('/');
    await page.locator('.loading-screen').waitFor({ state: 'hidden', timeout: 30000 });

    await dismissWelcomeTicketsIfPresent(page);

    const guide = page.getByTestId('onboarding-guide');
    await expect(guide).toBeVisible({ timeout: 15000 });
    await expect(guide).toContainText(/шаг 1 из 3/i);

    await guide.getByRole('button', { name: /далее/i }).click();
    await expect(guide).toContainText(/шаг 2 из 3/i);

    await guide.getByRole('button', { name: /далее/i }).click();
    await expect(page.getByTestId('altar-panel')).toBeVisible({ timeout: 10000 });
    await expect(guide).toContainText(/шаг 3 из 3/i);

    await guide.getByRole('button', { name: /понятно/i }).click();
    await expect(guide).toBeHidden({ timeout: 5000 });

    const onboardingDone = await page.evaluate(() => localStorage.getItem('eradon_onboarding_v1'));
    expect(onboardingDone).toBe('done');
  });

  test('can be skipped on first step', async ({ page }) => {
    const guestId = `guest_e2e_skip_${Date.now()}`;

    await page.addInitScript((id) => {
      localStorage.setItem('eradon_nick', 'Новичок');
      localStorage.setItem('eradon_guest_id', id);
      localStorage.removeItem('eradon_canonical_user_id');
      localStorage.removeItem('eradon_onboarding_v1');
    }, guestId);

    await page.goto('/');
    await page.locator('.loading-screen').waitFor({ state: 'hidden', timeout: 30000 });
    await dismissWelcomeTicketsIfPresent(page);

    const guide = page.getByTestId('onboarding-guide');
    await expect(guide).toBeVisible({ timeout: 15000 });
    await guide.getByRole('button', { name: /пропустить/i }).click();
    await expect(guide).toBeHidden({ timeout: 5000 });
  });
});
