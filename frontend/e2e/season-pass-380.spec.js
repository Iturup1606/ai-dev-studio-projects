import { test, expect } from '@playwright/test';
import { bootstrapGuest, dismissOverlays } from './helpers/auth.js';

// Визуальная проверка светлого экрана сезонного пропуска на ширине Telegram
// Mini App (380px): нет горизонтального скролла, оверлеи неприобретённых
// колонок, полные числа (fmtFull), номера дней на маркерах.
// Скриншоты: e2e/shots/season-pass-380*.png
test.use({ viewport: { width: 380, height: 800 } });

const cell = (reward) => ({ reward, claimed: false, claimable: false });
const LEVELS = Array.from({ length: 30 }, (_, i) => ({
  level: i + 1,
  unlocked: i + 1 <= 8,
  free: cell({ crystals: 50 }),
  gold: cell({ gold: 1250000 }),
  diamond: cell({ bloodRubies: 87500, heroDust: 4200 }),
}));
const SEASON_PASS = {
  seasonPassId: 'sp_shot', currentDay: 8, totalDays: 30,
  msRemaining: 22 * 86400000, tier: 'free', goldOwned: false, diamondOwned: false,
  unclaimedCount: 0, maxLevel: 30, levels: LEVELS,
};

test('season pass на 380px: вёрстка, оверлеи колонок, скриншоты', async ({ page, request }) => {
  await page.addInitScript(() => localStorage.setItem('eradon_locale', 'en'));
  await page.route('**/api/season-pass/**', (route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { seasonPass: SEASON_PASS } });
    return route.fulfill({ json: { ok: true } });
  });

  await bootstrapGuest(page, request, { seed: 'sp380' });
  await page.goto('/');
  await page.locator('.loading-screen').waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
  const map = page.getByTestId('iso-town-map');
  for (let i = 0; i < 25; i++) {
    await dismissOverlays(page).catch(() => {});
    if (await map.isVisible().catch(() => false)) break;
    await page.waitForTimeout(1000);
  }
  await expect(map).toBeVisible({ timeout: 15000 });
  await dismissOverlays(page).catch(() => {});

  // Изо-город → здание замка → «Войти» → назад в хаб замка → кнопка пропуска.
  await page.locator('.iso-town__bld', { has: page.locator('img[src*="bld-castle"]') }).first().click();
  await page.locator('.iso-town__act--enter').click();
  await expect(page.locator('.castle-room__back')).toBeVisible({ timeout: 10000 });
  await page.locator('.castle-room__back').click();
  await expect(page.locator('.castle-hub__season-pass')).toBeVisible({ timeout: 10000 });
  await page.locator('.castle-hub__season-pass').click();

  await expect(page.locator('.sp-tab')).toBeVisible({ timeout: 10000 });
  await expect(page.locator('.sp-tab__coloverlay--gold')).toBeVisible();
  await expect(page.locator('.sp-tab__coloverlay--diamond')).toBeVisible();
  await page.waitForTimeout(600); // ассеты + автоскролл к текущему дню

  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'horizontal overflow on season pass 380px').toBeLessThanOrEqual(2);

  await page.screenshot({ path: 'e2e/shots/season-pass-380.png' });

  // Прокрутка вниз: оверлеи колонок остаются на месте, скролл не ломается.
  await page.locator('.sp-tab__list').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'e2e/shots/season-pass-380-bottom.png' });

  // CTA оверлея открывает панель покупки.
  await page.locator('.sp-tab__coloverlay--gold .sp-tab__coloverlay-cta').click();
  await expect(page.locator('.sp-tab__buy')).toBeVisible();
  await page.screenshot({ path: 'e2e/shots/season-pass-380-buy.png' });
});
