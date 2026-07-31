import { test, expect } from '@playwright/test';
import { bootstrapGuest, dismissOverlays, collectProblems } from './helpers/auth.js';

// @shop-dry-run — open the shop and confirm it renders. NO real payment is ever
// triggered: we never click a crypto buy button, never connect a wallet, never
// submit a transaction. Screenshot only.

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

test.describe('@shop-dry-run', () => {
  test('shop opens without any real payment', async ({ page, request }, info) => {
    const dev = info.project.name;
    const problems = collectProblems(page);
    await loadHome(page, request, `shop_${dev}`);

    // Shop entry 1.4.0: здание «Магазин» на изо-карте → попап → «Войти»
    // (боковая кнопка «Замок» с хаба убрана, здания открываются с карты).
    const shopBld = page.locator('.iso-town__bld[aria-label*="агазин" i], .iso-town__bld[aria-label*="shop" i]').first();
    await expect(shopBld).toBeVisible({ timeout: 10000 });
    // dispatchEvent, а не force-click: клик по координатам достаёт верхний
    // элемент под точкой (хаб-оверлеи перекрывают здания у краёв карты).
    await shopBld.dispatchEvent('click');
    // Кнопка входа — по классу, а не по имени: подпись зависит от локали.
    const enterBtn = page.locator('.iso-town__actions .iso-town__act--enter');
    await expect(enterBtn).toBeVisible({ timeout: 5000 });
    await enterBtn.click();
    await expect(page.locator('.shop-tab, .real-shop, [class*="shop"]').first()).toBeVisible({ timeout: 10000 });
    await page.screenshot({ path: `e2e/shots/${dev}-shop.png`, fullPage: true });

    // No image 404s in the storefront (product art etc.).
    expect(problems.badImages, problems.badImages.join('\n')).toEqual([]);
  });
});
