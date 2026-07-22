import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const BASE = process.env.APP_URL || 'http://localhost:5175';
const OUT = path.join(process.cwd(), 'scripts', 'audit-screenshots');

async function dismissOverlays(page) {
  for (let i = 0; i < 8; i++) {
    const claim = page.locator('button:has-text("Забрать")').first();
    if (await claim.isVisible({ timeout: 600 }).catch(() => false)) {
      await claim.click();
      await page.waitForTimeout(500);
      continue;
    }
    const close = page.locator('.help-modal-close, button:has-text("✕")').first();
    if (await close.isVisible({ timeout: 400 }).catch(() => false)) {
      await close.click();
      await page.waitForTimeout(300);
      continue;
    }
    break;
  }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 430, height: 932 } });
  const issues = [];
  const checked = [];
  const errors = [];
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.addInitScript(() => {
    localStorage.setItem('eradon_nick', 'TestLord');
    localStorage.setItem('eradon_guest_id', 'guest_gp5zoue');
  });

  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 });

  const skipBtn = page.locator('button:has-text("Пропустить")');
  if (await skipBtn.isVisible({ timeout: 8000 }).catch(() => false)) {
    await skipBtn.click();
    await page.waitForTimeout(1200);
  }

  await page.waitForTimeout(1500);
  await dismissOverlays(page);

  checked.push('home');
  await page.screenshot({ path: path.join(OUT, '01-home.png') });

  // Nav tabs
  for (const tab of ['Карта', 'Герои']) {
    await dismissOverlays(page);
    const btn = page.locator(`.nav-btn:has-text("${tab}")`);
    if (await btn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await btn.click({ force: true });
      await page.waitForTimeout(1200);
      checked.push(tab);
      await page.screenshot({ path: path.join(OUT, `tab-${tab}.png`) });
    }
  }

  await dismissOverlays(page);
  const backBtn = page.locator('.tab-back-btn').first();
  if (await backBtn.isVisible().catch(() => false)) {
    await backBtn.click();
    await page.waitForTimeout(800);
  }

  await dismissOverlays(page);
  const arenaBtn = page.locator('.castle-hub__side-btn:has-text("Арена")');
  if (await arenaBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
    await arenaBtn.click();
    await page.waitForTimeout(1200);
    checked.push('battle-tab');
    await page.screenshot({ path: path.join(OUT, 'battle-tab.png') });

    // Fill squad
    for (let slot = 0; slot < 3; slot++) {
      if (await page.locator('.arena-squad-slot--filled').count() >= 3) break;
      const overlay = page.locator('.sheet-overlay');
      if (await overlay.isVisible().catch(() => false)) {
        await page.locator('.sheet-overlay').click({ position: { x: 10, y: 10 } });
        await page.waitForTimeout(300);
      }
      await page.locator('.arena-squad-slot').nth(slot).click();
      await page.waitForTimeout(500);
      const heroCards = page.locator('.hero-card--picker');
      const count = await heroCards.count();
      if (count > 1) {
        await heroCards.nth(Math.min(slot + 1, count - 1)).click();
        await page.waitForTimeout(400);
      } else {
        await page.locator('.sheet-overlay').click({ position: { x: 10, y: 10 } });
        await page.waitForTimeout(300);
      }
    }

    const fightBtn = page.locator('button:has-text("Бой с монстрами")');
    if (await fightBtn.isEnabled({ timeout: 3000 }).catch(() => false)) {
      await fightBtn.click();
      await page.waitForTimeout(4000);
      checked.push('battle-scene');
      await page.screenshot({ path: path.join(OUT, 'battle-scene.png'), fullPage: true });

      const allies = await page.locator('.battle-side--allies .battle-unit-slot').count();
      const enemies = await page.locator('.battle-side--enemies .battle-unit-slot').count();
      console.log('FORMATION:', { allies, enemies });
      if (allies < 1 || enemies < 1) issues.push(`Heroes not visible: allies=${allies} enemies=${enemies}`);
    } else {
      issues.push('Fight button disabled or missing');
    }
  } else {
    issues.push('Arena button not found');
  }

  // Castle
  await dismissOverlays(page);
  const castleBtn = page.locator('.castle-hub__title-block');
  if (await castleBtn.isVisible().catch(() => false)) {
    await castleBtn.click();
    await page.waitForTimeout(1000);
    checked.push('castle');
    await page.screenshot({ path: path.join(OUT, 'castle.png') });
  }

  console.log(JSON.stringify({ checked, issues, errors: errors.slice(0, 8) }, null, 2));
  await browser.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
