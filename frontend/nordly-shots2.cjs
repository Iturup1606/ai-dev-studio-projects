const { chromium, devices } = require('playwright');
const OUT = 'C:/Users/User/AppData/Local/Temp/nordly-shots';
async function shoot(page, prefix) {
  await page.goto('file:///C:/Users/User/Desktop/1111/nordly-brand/index.html', { waitUntil: 'networkidle' });
  await page.evaluate(async () => {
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
  await page.waitForTimeout(1000);
  await page.evaluate(() => { window.scrollTo(0,0); document.querySelector('.grain').style.display='none'; });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/${prefix}-full2.png`, fullPage: true });
}
(async () => {
  const browser = await chromium.launch();
  const d = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await shoot(d, 'desktop'); await d.close();
  const m = await browser.newPage({ ...devices['iPhone 13'], viewport: { width: 390, height: 844 } });
  await shoot(m, 'mobile'); await m.close();
  await browser.close();
  console.log('done');
})();
