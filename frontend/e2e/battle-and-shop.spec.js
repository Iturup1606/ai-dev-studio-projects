import { test, expect } from '@playwright/test';
import { bootstrapGuest, dismissOverlays, collectProblems } from './helpers/auth.js';

// @battle-and-shop — два сквозных сценария гостя:
// 1) полный PvE-бой: Арена → этаж 1 → бой → результат (победа/поражение) → награды;
// 2) вкладка «Магазин»: открывается и показывает ТОЛЬКО Real Shop (каталог
//    реальных товаров); золотого магазина (пакеты за золото/алмазы) на странице нет.
// Никаких реальных платежей: крипто-кнопки не нажимаем, кошелёк не подключаем.

async function loadHome(page, request, seed) {
  await bootstrapGuest(page, request, { seed });
  await page.goto('/');
  await page.locator('.loading-screen').waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
  const card = page.getByTestId('iso-town-map');
  for (let i = 0; i < 25; i++) {
    await dismissOverlays(page).catch(() => {});
    if (await card.isVisible().catch(() => false)) break;
    await page.waitForTimeout(1000);
  }
  await expect(card).toBeVisible({ timeout: 15000 });
  await dismissOverlays(page).catch(() => {});
}

// Здание на изо-карте → попап → «Войти» (паттерн как у магазина в shop-dry-run).
async function enterBuilding(page, cssSelector) {
  const bld = page.locator(cssSelector).first();
  await expect(bld).toBeVisible({ timeout: 10000 });
  // Клик по координатам (даже force) получает верхний элемент под точкой:
  // здания у левого края карты перекрывает хаб-панель с кошельком, и тест
  // «уезжал» на страницу Solana Wallet. dispatchEvent доставляет клик самому
  // зданию (та же техника, что у кнопки «пропустить анимацию» ниже).
  await bld.dispatchEvent('click');
  // Кнопка входа — по классу, а не по имени: подпись зависит от локали.
  const enterBtn = page.locator('.iso-town__actions .iso-town__act--enter');
  await expect(enterBtn).toBeVisible({ timeout: 5000 });
  await enterBtn.click();
}

test.describe('@battle-and-shop', () => {
  test('full pve battle: floor 1 ends with a result and rewards on win', async ({ page, request }, info) => {
    test.setTimeout(120000); // анимация боя + прогрев vite на холодном кэше
    await loadHome(page, request, `battle_${info.project.name}`);

    await enterBuilding(page, '.iso-town__bld[aria-label*="рена" i], .iso-town__bld[aria-label*="arena" i]');
    await expect(page.locator('.battle-mode-tabs')).toBeVisible({ timeout: 10000 });

    // PvE («Монстры») — режим по умолчанию; свежему гостю доступен этаж 1.
    const floor1 = page.locator('button.monsters-floor-row[data-floor="1"]');
    await expect(floor1).toBeVisible({ timeout: 10000 });
    await floor1.click();

    // Док боя: ждём превью (battleId) — кнопка активируется после /api/battle/pve-preview.
    const fightBtn = page.getByTestId('pve-fight');
    await expect(fightBtn).toBeVisible({ timeout: 10000 });
    await expect(fightBtn).toBeEnabled({ timeout: 15000 });
    await fightBtn.click();

    // Бой идёт в портале BattleScene; ускоряем конец кнопкой «Пропустить анимацию».
    // Сцена постоянно перерисовывается, поверх кнопки проскакивают FX-оверлеи —
    // обычный click флейкает, поэтому dispatchEvent (событие гарантированно дойдёт
    // до React-обработчика) в цикле с контролем появления баннера.
    const scene = page.locator('.battle-scene');
    await expect(scene).toBeVisible({ timeout: 15000 });
    const banner = page.locator('.battle-banner');
    for (let i = 0; i < 8; i++) {
      if (await banner.isVisible().catch(() => false)) break;
      const skip = page.getByLabel(/пропустить анимацию|skip.*anim/i);
      if (await skip.isVisible().catch(() => false)) {
        await skip.dispatchEvent('click').catch(() => {});
      }
      await page.waitForTimeout(1000);
    }

    await expect(banner).toBeVisible({ timeout: 60000 });
    const bannerClass = (await banner.getAttribute('class')) || '';
    const isWin = bannerClass.includes('win-text');
    const isLoss = bannerClass.includes('lose-text');
    expect(isWin || isLoss, `unexpected battle banner: ${bannerClass}`).toBeTruthy();

    if (isWin) {
      // Награды победы отображаются списком в панели исхода.
      const rewards = page.locator('.battle-reward-list .battle-reward-row');
      await expect(rewards.first()).toBeVisible({ timeout: 5000 });
      expect(await rewards.count()).toBeGreaterThan(0);
    }

    // Назад в Арену: после победы этаж 1 помечается пройденным (профиль обновился).
    await page.locator('.battle-result-actions__back').click();
    await expect(page.locator('.monsters-floor-panel')).toBeVisible({ timeout: 10000 });
    if (isWin) {
      await expect(page.locator('button.monsters-floor-row[data-floor="1"].tower-floor-done'))
        .toBeVisible({ timeout: 10000 });
    }
  });

  test('shop tab: only Real Shop is shown, gold shop is gone', async ({ page, request }, info) => {
    await loadHome(page, request, `shop_${info.project.name}`);

    await enterBuilding(page, '.iso-town__bld[aria-label*="агазин" i], .iso-town__bld[aria-label*="shop" i]');

    // Вкладка магазина открылась, Real Shop отрендерил каталог реальных товаров.
    await expect(page.locator('.shop-tab')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('.real-shop')).toBeVisible({ timeout: 15000 });
    const productRows = page.locator('.real-shop .shop-row');
    await expect(productRows.first()).toBeVisible({ timeout: 15000 });
    expect(await productRows.count()).toBeGreaterThan(0);

    // Золотого магазина больше нет: ни секции, ни карточек пакетов, ни их названий.
    await expect(page.locator('.gold-shop')).toHaveCount(0);
    await expect(page.locator('.shop-card')).toHaveCount(0);
    await expect(page.getByText(/мешок дерева|bag of wood/i)).toHaveCount(0);
  });
});
