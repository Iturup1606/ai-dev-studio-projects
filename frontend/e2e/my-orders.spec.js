import { test, expect } from '@playwright/test';
import { bootstrapGuest, dismissOverlays } from './helpers/auth.js';

// @my-orders — вкладка «Мои заказы» в магазине: секция видна любому игроку,
// у нового гостя — заглушка пустого списка. Путь 1.4.0: изо-карта → здание
// «Магазин» → попап «Войти». Все 4 проекта.

test.describe('@my-orders', () => {
  test('shop shows my-orders section with empty state', async ({ page, request }, info) => {
    await bootstrapGuest(page, request, { seed: `orders_${info.project.name}` });
    await page.goto('/');
    await page.locator('.loading-screen').waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
    const hub = page.getByTestId('iso-town-map');
    for (let i = 0; i < 25; i++) {
      await dismissOverlays(page).catch(() => {});
      if (await hub.isVisible().catch(() => false)) break;
      await page.waitForTimeout(1000);
    }
    await expect(hub).toBeVisible({ timeout: 15000 });
    await dismissOverlays(page).catch(() => {});

    const shopBld = page.locator('.iso-town__bld[aria-label*="агазин" i], .iso-town__bld[aria-label*="shop" i]').first();
    await expect(shopBld).toBeVisible({ timeout: 10000 });
    // dispatchEvent, а не force-click: клик по координатам достаёт верхний
    // элемент под точкой (хаб-оверлеи перекрывают здания у краёв карты).
    await shopBld.dispatchEvent('click');
    // Кнопка входа — по классу, а не по имени: подпись зависит от локали.
    const enterBtn = page.locator('.iso-town__actions .iso-town__act--enter');
    await expect(enterBtn).toBeVisible({ timeout: 5000 });
    await enterBtn.click();

    await expect(
      page.getByRole('heading', { name: /мои заказы|my orders|我的订单/i }),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      page.getByText(/здесь появятся ваши покупки|your purchases will appear here|您的购买将显示在这里/i),
    ).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: /в каталог|browse catalog|前往目录/i })).toBeVisible();
  });
});
