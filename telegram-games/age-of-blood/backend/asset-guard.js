/**
 * Startup checks — heroes catalog assets + scene backgrounds must exist on disk.
 * Prevents silent UI breakage after deploys that drop files from public/images.
 */
const fs = require('fs');
const path = require('path');

const PUBLIC_IMAGES = path.join(__dirname, '..', 'frontend', 'public', 'images');

const REQUIRED_BACKGROUNDS = [
  'backgrounds/home-hub-bg.webp',
  'backgrounds/altar-summoning-bg.webp',
  'backgrounds/arena-lobby-bg.webp',
  'backgrounds/forge-room-bg-v2.webp',
  'backgrounds/backpack-interior-v2.webp',
  'backgrounds/profile-lord-chamber-bg.webp',
  'battle-bg/blood-arena.webp',
];

function publicPath(relPath) {
  const clean = String(relPath || '').replace(/^\//, '').replace(/^images\//, '');
  return path.join(PUBLIC_IMAGES, clean);
}

function fileExists(relPath) {
  const full = publicPath(relPath);
  if (fs.existsSync(full)) return true;
  const alt = full.replace(/\.webp$/i, '.png').replace(/\.png$/i, '.webp');
  return fs.existsSync(alt);
}

function auditHeroAssets(heroesConfig) {
  const heroes = heroesConfig?.heroes || [];
  const missing = [];
  for (const hero of heroes) {
    const id = hero.heroId;
    if (!id) continue;
    const portrait = hero.portrait || `/images/heroes/${id}.webp`;
    const battleSide = hero.battleSide || `/images/heroes/battle-stance/${id}.webp`;
    if (!fileExists(portrait)) {
      missing.push(`${id}:portrait`);
    }
    if (!fileExists(battleSide)) {
      missing.push(`${id}:battleSide`);
    }
  }
  return { total: heroes.length, missing };
}

function auditBackgroundAssets() {
  const missing = REQUIRED_BACKGROUNDS.filter((rel) => !fileExists(rel));
  return { total: REQUIRED_BACKGROUNDS.length, missing };
}

function runAssetGuard(heroesConfig) {
  const heroAudit = auditHeroAssets(heroesConfig);
  const bgAudit = auditBackgroundAssets();
  const ok = heroAudit.missing.length === 0 && bgAudit.missing.length === 0;

  if (!ok) {
    console.error('⚠️  Asset guard: missing files detected');
    if (heroAudit.missing.length) {
      console.error(`   Heroes (${heroAudit.missing.length}/${heroAudit.total}): ${heroAudit.missing.slice(0, 8).join(', ')}${heroAudit.missing.length > 8 ? '…' : ''}`);
    }
    if (bgAudit.missing.length) {
      console.error(`   Backgrounds: ${bgAudit.missing.join(', ')}`);
    }
    console.error('   Run: node scripts/sync-heroes-folder.mjs && node scripts/audit-hero-assets.mjs');
  } else {
    console.log(`✅ Asset guard: ${heroAudit.total} heroes + ${bgAudit.total} backgrounds OK`);
  }

  return { ok, heroAudit, bgAudit };
}

module.exports = {
  runAssetGuard,
  auditHeroAssets,
  auditBackgroundAssets,
  REQUIRED_BACKGROUNDS,
};
