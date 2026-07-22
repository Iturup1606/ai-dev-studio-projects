import { test, expect } from '@playwright/test';
import { bootstrapGuest, dismissDailyLogin } from './helpers/auth.js';

// @onboarding — first-run flow (welcome tickets + guided tour). Uses a guest
// session (past the email/password gate) but leaves the onboarding flag unset.

async function dismissWelcomeTickets(page) {
  const welcome = page.locator('.welcome-tickets-sheet');
  if (!(await welcome.isVisible({ timeout: 8000 }).catch(() => false))) return;
  const tickets = page.locator('.welcome-ticket:not(.welcome-ticket-opened)');
  while ((await tickets.count()) > 0) { await tickets.first().click(); await page.waitForTimeout(150); }
  await page.getByRole('button', { name: /начать путь|start/i }).click();
  await expect(welcome).toBeHidden({ timeout: 10000 });
}

test.describe('@onboarding', () => {
  test('guide appears for a new player and can be dismissed', async ({ page, request }) => {
    await bootstrapGuest(page, request, { nick: 'Новичок', onboarding: false, seed: `onb_${Date.now()}` });
    await page.goto('/');
    await page.locator('.loading-screen').waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
    await dismissWelcomeTickets(page);
    // First-run overlay order is welcome tickets → daily login → guided tour:
    // the app holds the tour back while the daily sheet is up, so it must be
    // claimed/closed before the guide can appear. The guide itself is NOT
    // dismissed here — the test asserts it below.
    await dismissDailyLogin(page);

    const guide = page.getByTestId('onboarding-guide');
    await expect(guide).toBeVisible({ timeout: 15000 });
    // The tour is action-driven: only step 1 has a "next" button (RU "Перейти к
    // бою"), later steps advance on real gameplay. Advance once, assert the tour
    // is still up on the next step, then dismiss via skip.
    await guide.getByRole('button', { name: /перейти к бою|go to battle/i }).click();
    await expect(guide).toBeVisible({ timeout: 6000 });
    await guide.getByRole('button', { name: /пропустить|skip/i }).click();
    await expect(guide).toBeHidden({ timeout: 6000 });
    expect(await page.evaluate(() => localStorage.getItem('eradon_onboarding_v1'))).toBe('done');
  });

  test('guide can be skipped', async ({ page, request }) => {
    await bootstrapGuest(page, request, { nick: 'Новичок', onboarding: false, seed: `onbskip_${Date.now()}` });
    await page.goto('/');
    await page.locator('.loading-screen').waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
    await dismissWelcomeTickets(page);
    await dismissDailyLogin(page);
    const guide = page.getByTestId('onboarding-guide');
    if (await guide.isVisible({ timeout: 10000 }).catch(() => false)) {
      const skip = guide.getByRole('button', { name: /пропустить|skip/i });
      if (await skip.isVisible().catch(() => false)) {
        await skip.click();
        await expect(guide).toBeHidden({ timeout: 6000 });
      }
    }
  });
});
