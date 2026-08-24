const { chromium, devices } = require('playwright');
const path = require('path');

const TARGET = 'file:///C:/Users/User/Desktop/1111/nordly-brand/index.html';
const OUT = 'C:/Users/User/AppData/Local/Temp/nordly-shots';

async function shoot(page, prefix) {
  await page.goto(TARGET, { waitUntil: 'networkidle' });
  await page.evaluate(async () => {
    // force all images eager + scroll to bottom to trigger reveals
    document.querySelectorAll('img').forEach(i => i.loading = 'eager');
    await new Promise(res => {
      let y = 0;
      const t = setInterval(() => {
        y += window.innerHeight * 0.8;
        window.scrollTo(0, y);
        if (y >= document.body.scrollHeight) { clearInterval(t); res(); }
      }, 120);
    });
  });
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/${prefix}-hero.png` });
  await page.screenshot({ path: `${OUT}/${prefix}-full.png`, fullPage: true });
}

(async () => {
  const fs = require('fs');
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const desktop = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await shoot(desktop, 'desktop');
  await desktop.close();
  const mobile = await browser.newPage({ ...devices['iPhone 13'], viewport: { width: 390, height: 844 } });
  await shoot(mobile, 'mobile');
  await mobile.close();
  await browser.close();
  console.log('done');
})();
