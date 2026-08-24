const { chromium, devices } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ ...devices['iPhone 13'], viewport: { width: 390, height: 844 } });
  await page.goto('file:///C:/Users/User/Desktop/1111/nordly-brand/index.html', { waitUntil: 'networkidle' });
  // find what's white: scroll to type/apps boundary
  const info = await page.evaluate(() => {
    const els = document.querySelectorAll('section, header, footer, main, div.apps, .browser, .grain');
    const out = [];
    for (const el of els) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      out.push({ sel: el.tagName + '.' + (el.className && el.className.baseVal === undefined ? String(el.className).split(' ')[0] : el.tagName), top: Math.round(r.top + scrollY), h: Math.round(r.height), bg: cs.backgroundColor });
    }
    return out;
  });
  console.log(JSON.stringify(info, null, 1));
  await browser.close();
})();
