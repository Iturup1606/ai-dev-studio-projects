const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const routes = fs.readFileSync(path.join(__dirname, '..', 'solana-routes.js'), 'utf8');
const loader = fs.readFileSync(path.join(__dirname, '..', 'solana-loader.js'), 'utf8');
const shop = fs.readFileSync(path.join(__dirname, '..', 'shop-routes.js'), 'utf8');

const healthOf = (src) => {
  const i = src.indexOf("app.get('/api/solana/health'");
  if (i === -1) return '';
  // Cut at the start of the NEXT route so neighbouring handlers (which may 503)
  // don't bleed into the slice.
  const rest = src.slice(i + 30);
  const next = rest.search(/app\.(get|post|use)\(/);
  return src.slice(i, i + 30 + (next === -1 ? 1600 : next));
};
const realHealth = healthOf(routes);
const fallbackHealth = healthOf(loader);

/**
 * /api/solana/health must distinguish an intentionally-disabled feature (200,
 * no console error, no Error Rate) from a real outage of an enabled service
 * (503) — without ever leaking an RPC URL or secret. It is the BLOOD/devnet
 * feature, entirely separate from the real SOL/USDC Mainnet shop.
 */
describe('solana/health — FEATURE_DISABLED vs real outage', () => {
  it('disabled feature returns 200 with reason FEATURE_DISABLED (real handler)', () => {
    assert.match(realHealth, /if \(!cfg\.enabled\)/);
    assert.match(realHealth, /res\.status\(200\)[\s\S]*?reason: 'FEATURE_DISABLED'/);
  });

  it('an enabled service that actually fails returns 503 (real handler)', () => {
    assert.match(realHealth, /catch[\s\S]*?res\.status\(503\)[\s\S]*?reason: 'SERVICE_UNAVAILABLE'/);
    assert.match(realHealth, /errorCode: 'SOLANA_RUNTIME_ERROR'/);
  });

  it('the not-loaded fallback also reports 200 FEATURE_DISABLED, not 503', () => {
    assert.match(fallbackHealth, /res\.status\(200\)/);
    assert.match(fallbackHealth, /reason: 'FEATURE_DISABLED'/);
    assert.ok(!/res\.status\(503\)/.test(fallbackHealth), 'fallback must not 503 a disabled feature');
  });

  it('no RPC URL or secret VALUE is ever put in a health response', () => {
    // Mentioning an env-var NAME in a hint is fine; exposing the VALUE is not.
    for (const h of [realHealth, fallbackHealth]) {
      assert.ok(!/\bcfg\.rpcUrl\b/.test(h), 'must not put cfg.rpcUrl in the body');
      assert.ok(!/\bcfg\.treasurySecret\b/.test(h), 'must not put the treasury secret in the body');
      assert.ok(!/process\.env\.[A-Z_]*(SECRET|KEY|RPC)/.test(h), 'must not echo secret/rpc env values');
    }
  });

  it('public health carries no treasury AMOUNTS — flags only (WAVE 2-2 / 2-10)', () => {
    // Запасы казны в публичном ответе — разведка перед атакой; достаточно
    // флага treasuryReady. Точные балансы остаются в admin-контуре за adminAuth.
    assert.match(realHealth, /treasuryReady/);
    assert.ok(!/treasuryBalance/.test(realHealth), 'treasuryBalance не должен попадать в публичный health');
    assert.ok(!/solBalance/.test(realHealth), 'solBalance не должен попадать в публичный health');
  });

  it('the real Mainnet shop is a different subsystem (separate RPC/treasury)', () => {
    // Sanity: touching solana/health cannot affect real-shop payments.
    assert.match(shop, /REAL_SHOP_RPC_URL/);
    assert.ok(!/\/api\/solana\/health/.test(shop), 'real shop does not depend on solana/health');
  });
});
