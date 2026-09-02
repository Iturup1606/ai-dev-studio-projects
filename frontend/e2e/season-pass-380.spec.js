import { test, expect } from '@playwright/test';
import { bootstrapGuest, dismissOverlays } from './helpers/auth.js';

// Визуальная проверка светлого экрана сезонного пропуска на ширине Telegram
// Mini App (380px): нет горизонтального скролла, замочки в углах приглушённых
// ячеек, кнопки покупки колонок под списком, полные числа (fmtFull) в ячейках,
// компактные (fmt) в панели ресурсов.
// Скриншоты: e2e/shots/season-pass-380*.png
test.use({ viewport: { width: 380, height: 800 } });

const cell = (reward, extra = {}) => ({ reward, claimed: false, claimable: false, ...extra });
const LEVELS = Array.from({ length: 30 }, (_, i) => ({
  level: i + 1,
  unlocked: i + 1 <= 8,
  // Дни 1–3 забраны (галочка), текущий день 8 — доступен к выдаче (пульс).
  free: cell({ crystals: 50 }, i < 3 ? { claimed: true } : (i === 7 ? { claimable: true } : {})),
  gold: cell({ gold: 1250000 }),
  diamond: cell({ bloodRubies: 87500, heroDust: 4200 }),
}));
const SEASON_PASS = {
  seasonPassId: 'sp_shot', currentDay: 8, totalDays: 30,
  msRemaining: 22 * 86400000, tier: 'free', goldOwned: false, diamondOwned: false,
  unclaimedCount: 0, maxLevel: 30, levels: LEVELS,
};

test('season pass на 380px: вёрстка, замочки ячеек, кнопки колонок, скриншоты', async ({ page, request }) => {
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
  // Блок дня по макету: большой круг с подписью «DAY» + номер, капсула таймера.
  await expect(page.locator('.sp-tab__daycircle-label')).toHaveText('DAY');
  await expect(page.locator('.sp-tab__daycircle b')).toHaveText('8');
  // Декоративный золотой скроллбар у правого края списка.
  await expect(page.locator('.sp-tab__scrollbar')).toHaveCount(1);
  // Нижние кнопки: «Забрать всё» — PNG 39, апгрейд — CSS-кнопка (PNG 40 нет).
  await expect(page.locator('.sp-tab__claimall img[src*="39_claim_all_button"]')).toBeVisible();
  await expect(page.locator('.sp-tab__upgrade')).toBeVisible();
  await expect(page.locator('.sp-tab__upgrade img')).toHaveCount(0);
  // Оверлея колонки нет — замочки маленькие в углах приглушённых ячеек.
  await expect(page.locator('.sp-tab__coloverlay')).toHaveCount(0);
  await expect(page.locator('.sp-tab__cell.is-track-locked .sp-tab__cell-lock').first()).toBeVisible();
  // Кнопки покупки колонок под списком.
  await expect(page.locator('.sp-tab__colcta-btn--gold')).toBeVisible();
  await expect(page.locator('.sp-tab__colcta-btn--diamond')).toBeVisible();
  await page.waitForTimeout(600); // ассеты + автоскролл к текущему дню

  const overflow = await page.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, 'horizontal overflow on season pass 380px').toBeLessThanOrEqual(2);

  await page.screenshot({ path: 'e2e/shots/season-pass-380.png' });

  // Верх списка: галочки забранных дней 1–3 и пульс доступного дня 8.
  await page.locator('.sp-tab__list').evaluate((el) => { el.scrollTop = 0; });
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'e2e/shots/season-pass-380-top.png' });

  // Прокрутка вниз: вертикальный скролл работает, награды видны сквозь приглушение.
  await page.locator('.sp-tab__list').evaluate((el) => { el.scrollTop = el.scrollHeight; });
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'e2e/shots/season-pass-380-bottom.png' });

  // Тап по приглушённой ячейке открывает панель покупки.
  await page.locator('.sp-tab__cell.is-track-locked').first().click();
  await expect(page.locator('.sp-tab__buy')).toBeVisible();
  await page.screenshot({ path: 'e2e/shots/season-pass-380-buy.png' });
  await page.locator('.sp-tab__buy-close').click();
  await expect(page.locator('.sp-tab__buy')).toHaveCount(0);

  // Кнопка колонки под списком тоже открывает панель покупки.
  await page.locator('.sp-tab__colcta-btn--gold').click();
  await expect(page.locator('.sp-tab__buy')).toBeVisible();
});
