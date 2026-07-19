import { test, expect } from '@playwright/test';
import { bootstrapGuest, dismissOverlays } from './helpers/auth.js';

// @my-orders — вкладка «Мои заказы» в магазине: секция видна любому игроку,
// у нового гостя — заглушка пустого списка. Путь: хаб → «Замок» → комната
// «Магазин» (или здание «Рынок» на карте, action 'shop'). Все 4 проекта.

test.describe('@my-orders', () => {
  test('shop shows my-orders section with empty state', async ({ page, request }, info) => {
    await bootstrapGuest(page, request, { seed: `orders_${info.project.name}` });
    await page.goto('/');
    await page.locator('.loading-screen').waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
    const castleNav = page.getByRole('button', { name: /^замок$|castle|城堡/i }).first();
    for (let i = 0; i < 12; i++) {
      await dismissOverlays(page).catch(() => {});
      if (await castleNav.isVisible().catch(() => false)) break;
      await page.waitForTimeout(1000);
    }
    await castleNav.click();
    await dismissOverlays(page).catch(() => {});

    const shopEntry = page.getByRole('button', { name: /магазин|рынок|shop|market/i }).first();
    await expect(shopEntry).toBeVisible({ timeout: 10000 });
    await shopEntry.click();

    await expect(
      page.getByRole('heading', { name: /мои заказы|my orders|我的订单/i }),
    ).toBeVisible({ timeout: 15000 });
    await expect(
      page.getByText(/здесь появятся ваши покупки|your purchases will appear here|您的购买将显示在这里/i),
    ).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: /в каталог|browse catalog|前往目录/i })).toBeVisible();
  });
});
