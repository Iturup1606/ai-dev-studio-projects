import { test, expect } from '@playwright/test';
import { bootstrapGuest, dismissOverlays, collectProblems } from './helpers/auth.js';

// @battle-and-shop — два сквозных сценария гостя:
// 1) полный PvE-бой: Арена → этаж 1 → бой → результат (победа/поражение) → награды;
// 2) покупка в золотом магазине: пакет «Мешок дерева» за 3000 золота → баланс уменьшается.
// Никаких реальных платежей: только внутриигровое золото стартового гостя (12000).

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
  await bld.click({ force: true });
  const enterBtn = page.getByRole('button', { name: /^войти$|^enter$/i }).first();
  await expect(enterBtn).toBeVisible({ timeout: 5000 });
  await enterBtn.click();
}

// fmt() сокращает тысячи: «14.0К» = 14000. Парсим с учётом суффикса.
function parseAmount(text) {
  const m = String(text || '').replace(/[\s ]/g, '').match(/([\d.,]+)\s*([КKкMМ])?/);
  if (!m) return 0;
  const v = parseFloat(m[1].replace(',', '.')) || 0;
  const mult = !m[2] ? 1 : /[КKк]/.test(m[2]) ? 1000 : 1000000;
  return Math.round(v * mult);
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

  test('gold shop: buy wood pack and balance decreases', async ({ page, request }, info) => {
    await loadHome(page, request, `goldshop_${info.project.name}`);

    await enterBuilding(page, '.iso-town__bld[aria-label*="агазин" i], .iso-town__bld[aria-label*="shop" i]');
    await expect(page.locator('.gold-shop')).toBeVisible({ timeout: 10000 });

    // Базовая карточка wood_pack (не «сделка дня»): цена 3000 золота, у гостя 12000.
    const card = page.locator('.shop-card:not(.shop-card--deal)', { hasText: /мешок дерева|bag of wood/i }).first();
    await expect(card).toBeVisible({ timeout: 15000 });

    const goldChip = page.locator('.shop-balance__chip b').first();
    await expect(goldChip).toBeVisible({ timeout: 5000 });
    const goldBefore = parseAmount(await goldChip.textContent());
    expect(goldBefore).toBeGreaterThanOrEqual(3000);

    // Покупка подтверждается нативным window.confirm — принимаем диалог.
    page.once('dialog', (d) => d.accept().catch(() => {}));
    const buyBtn = card.locator('.shop-buy-btn');
    await expect(buyBtn).toBeEnabled({ timeout: 5000 });
    await buyBtn.click();

    // Успех = баланс золота уменьшился на цену пакета (профиль обновился с backend).
    // Точная дельта 3000, но fmt округляет до «x.xК» — допускаем коридор.
    await expect
      .poll(async () => parseAmount(await goldChip.textContent()), { timeout: 15000 })
      .toBeLessThan(goldBefore);
    const goldAfter = parseAmount(await goldChip.textContent());
    expect(goldBefore - goldAfter).toBeGreaterThanOrEqual(2500);
    expect(goldBefore - goldAfter).toBeLessThanOrEqual(3500);
  });
});
