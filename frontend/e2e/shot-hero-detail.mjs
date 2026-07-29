// Разовые скриншоты полноэкранной страницы героя (1.7.0) для визуальной
// проверки: 390×844 и 1440×900. Требует запущенные dev frontend (:5173)
// и backend (:3001). Не часть e2e-suite — ручной аудит.
// Запуск: node e2e/shot-hero-detail.mjs
import { chromium, request as pwRequest } from 'playwright';
import { bootstrapGuest, dismissOverlays } from './helpers/auth.js';

const BASE = 'http://127.0.0.1:5173';

const VIEWPORTS = [
  { name: 'mobile', width: 390, height: 844, isMobile: true, hasTouch: true },
  { name: 'desktop', width: 1440, height: 900, isMobile: false, hasTouch: false },
];

async function shootHeroDetail(browser, vp) {
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    isMobile: vp.isMobile,
    hasTouch: vp.hasTouch,
    deviceScaleFactor: 2,
  });
  const page = await context.newPage();
  const apiReq = await pwRequest.newContext();
  await bootstrapGuest(page, apiReq, { nick: 'Shot Player', seed: `shot_${vp.name}` });

  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.locator('.loading-screen').waitFor({ state: 'hidden', timeout: 30000 }).catch(() => {});
  await dismissOverlays(page);

  // Вкладка героев → первый owned герой → детальная страница.
  await page.getByTestId('nav-heroes').first().click();
  await page.locator('.cdx-card').first().waitFor({ state: 'visible', timeout: 15000 });
  await page.locator('.cdx-card').first().click();
  await page.getByTestId('hero-power-banner').waitFor({ state: 'visible', timeout: 10000 });
  await page.waitForTimeout(1200); // дорисовка фона/фигуры

  await page.screenshot({ path: `e2e/shots/hdp-${vp.name}-1-first.png` });

  // Следующий герой — проверка выравнивания фигуры.
  const next = page.getByTestId('hero-next');
  if (await next.isVisible().catch(() => false)) {
    await next.click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: `e2e/shots/hdp-${vp.name}-2-next.png` });
  }

  // Критерий: нижняя панель вкладок полностью в вьюпорте (без вертикального скролла).
  const fit = await page.evaluate(() => {
    const nav = document.querySelector('.hdp-nav');
    const page = document.querySelector('.hdp');
    const navRect = nav ? nav.getBoundingClientRect() : null;
    const pageRect = page ? page.getBoundingClientRect() : null;
    return {
      navBottom: navRect ? Math.round(navRect.bottom) : null,
      pageBottom: pageRect ? Math.round(pageRect.bottom) : null,
      viewportH: window.innerHeight,
      fits: navRect ? navRect.bottom <= window.innerHeight + 1 : null,
      overflowX: document.documentElement.scrollWidth > window.innerWidth,
    };
  });
  console.log(`[${vp.name}]`, JSON.stringify(fit));

  await context.close();
}

const browser = await chromium.launch();
for (const vp of VIEWPORTS) {
  await shootHeroDetail(browser, vp);
}
await browser.close();
console.log('done');
