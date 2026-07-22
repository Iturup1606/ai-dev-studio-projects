// Скриншоты главного экрана (изо-карта) для визуальной проверки.
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:5173/';
const OUT = 'outputs/iso-town';

const run = async () => {
  const browser = await chromium.launch();
  const shots = [
    { name: 'hub-desktop', viewport: { width: 1440, height: 900 } },
    { name: 'hub-iphone', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  ];
  for (const s of shots) {
    const ctx = await browser.newContext({ viewport: s.viewport, isMobile: !!s.isMobile, hasTouch: !!s.hasTouch, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    await page.goto(BASE, { waitUntil: 'networkidle', timeout: 60000 });
    // Гостевой вход, если показан AuthGate
    const guest = page.getByRole('button', { name: /play as guest/i });
    if (await guest.count()) {
      await guest.first().click();
    }
    // Онбординг: имя Лорда → «Войти в Эрадон»
    const nameInput = page.locator('input[placeholder*="Лорд" i]');
    const hasIntro = await nameInput.waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
    if (hasIntro) {
      await nameInput.fill('Тестер');
      await page.waitForTimeout(300);
      const enter = page.getByRole('button', { name: /Войти в Эрадон/i });
      if (await enter.count()) await enter.first().click();
    }
    // ждём инициализацию игры и карту
    await page.waitForSelector('[data-testid="iso-town-map"]', { timeout: 60000 }).catch(() => null);
    // Закрываем модалки: ежедневный вход, онбординг
    const claim = page.getByRole('button', { name: /Забрать награду/i });
    if (await claim.count()) { await claim.first().click().catch(() => {}); await page.waitForTimeout(400); }
    const skip = page.getByRole('button', { name: /Пропустить/i });
    if (await skip.count()) { await skip.first().click().catch(() => {}); await page.waitForTimeout(400); }
    await page.waitForTimeout(2500);
    await page.screenshot({ path: `${OUT}/shot-${s.name}.png` });
    // попап здания (Замок)
    const bld = page.locator('.iso-town__bld').first();
    if (await bld.count()) {
      await bld.click({ force: true });
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${OUT}/shot-${s.name}-popup.png` });
    }
    await ctx.close();
    console.log('done', s.name);
  }
  await browser.close();
};
run().catch((e) => { console.error(e); process.exit(1); });
