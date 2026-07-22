const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

// Внутриигровой «золотой магазин»: UI читает GET /api/shop/status/:userId,
// покупка идёт через POST /api/shop/buy-pack. Роуты живут inline в server.js,
// поэтому проверяем контракт по исходнику — как в shop-commercial-balance.test.js.
const src = require('node:fs').readFileSync(require.resolve('../server.js'), 'utf8');

describe('gold shop — GET /api/shop/status/:userId contract', () => {
  const route = src.match(/app\.get\('\/api\/shop\/status\/:userId'[\s\S]*?\n\}\);/);

  it('route exists', () => {
    assert.ok(route, 'GET /api/shop/status/:userId must be defined in server.js');
  });

  it('returns the full pack catalog for the UI', () => {
    assert.match(route[0], /res\.json\(\{ deals, packs \}\)/);
    assert.match(route[0], /Object\.entries\(SHOP_CATALOG\)/);
  });

  it('hides disabled crystal purchases from the pack list', () => {
    assert.match(route[0], /filter\(\(\[,\s*pkg\]\)\s*=>\s*!pkg\.isCrystalPurchase\)/);
  });

  it('exposes per-pack cooldown state (hero_shards 1/day, material_starter 1/3 days)', () => {
    assert.match(route[0], /user\.shopPackLastAt\?\.\[id\]/);
    assert.match(route[0], /cooldownUntil/);
    assert.match(route[0], /cooldownDays:\s*pkg\.cooldownDays \|\| 0/);
  });

  it('includes give in deals so the UI can render rewards', () => {
    assert.match(route[0], /give:\s*pkg\?\.give \|\| \{\}/);
  });
});

describe('gold shop — catalog shape', () => {
  it('hero_shards keeps a 1-day cooldown and a 200 000 gold price', () => {
    const m = src.match(/hero_shards:\s*\{\s*price:\s*\{\s*gold:\s*20000\s*\*\s*ECON_SCALE\s*\},\s*give:\s*\{\s*summonCards:\s*1\s*\},\s*cooldownDays:\s*1\s*\}/);
    assert.ok(m, 'hero_shards: 200 000 gold, 1 summon card, cooldownDays: 1');
  });

  it('material_starter keeps a 3-day cooldown', () => {
    const m = src.match(/material_starter:\s*\{[\s\S]*?cooldownDays:\s*3\s*\}/);
    assert.ok(m, 'material_starter must keep cooldownDays: 3');
  });

  // 1.4.5: xp_boost без кулдауна позволял скупать уровни Лорда за золото.
  it('xp_boost has a 1-day cooldown (1.4.5)', () => {
    const m = src.match(/xp_boost:\s*\{\s*price:\s*\{\s*gold:\s*400\s*\*\s*ECON_SCALE\s*\},\s*give:\s*\{\s*lordXp:\s*50\s*\},\s*cooldownDays:\s*1\s*\}/);
    assert.ok(m, 'xp_boost: 50 lordXp за 400 gold, cooldownDays: 1');
  });

  it('buy-pack enforces cooldownDays generically for any pack', () => {
    const route = src.match(/app\.post\('\/api\/shop\/buy-pack'[\s\S]*?\n\}\);/);
    assert.ok(route, 'POST /api/shop/buy-pack must be defined in server.js');
    assert.match(route[0], /if \(pkg\.cooldownDays\) \{[\s\S]*?minGap[\s\S]*?Набор будет доступен позже/);
  });

  it('buy-pack records shopPackLastAt for cooldown packs', () => {
    assert.match(src, /user\.shopPackLastAt\[packId\] = Date\.now\(\)/);
  });
});
