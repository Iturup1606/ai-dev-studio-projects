const { chromium, devices } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ ...devices['iPhone 13'], viewport: { width: 390, height: 844 } });
  await page.goto('file:///C:/Users/User/Desktop/1111/nordly-brand/index.html', { waitUntil: 'networkidle' });
  await page.evaluate(() => window.scrollTo(0, 5500));
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'C:/Users/User/AppData/Local/Temp/nordly-shots/m-apps.png' });
  // without grain
  await page.evaluate(() => { document.querySelector('.grain').style.display = 'none'; });
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'C:/Users/User/AppData/Local/Temp/nordly-shots/m-apps-nograin.png' });
  await browser.close();
  console.log('ok');
})();
