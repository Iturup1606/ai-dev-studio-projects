#!/usr/bin/env node
/**
 * Проверка Solana / SPL конфигурации перед production deploy.
 * Usage: node scripts/verify-solana.mjs [API_BASE_URL]
 */
const API_BASE = process.argv[2] || process.env.API_BASE || 'http://localhost:3001';

async function fetchJson(path) {
  const res = await fetch(`${API_BASE}${path}`);
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function ok(msg) { console.log(`  ✓ ${msg}`); }
function warn(msg) { console.log(`  ⚠ ${msg}`); }
function fail(msg) { console.log(`  ✗ ${msg}`); }

async function main() {
  console.log(`\n⛓️  Solana verify — ${API_BASE}\n`);

  const configRes = await fetchJson('/api/solana/config');
  if (configRes.status !== 200) {
    fail(`/api/solana/config → ${configRes.status}`);
    process.exit(1);
  }

  const cfg = configRes.data.config || {};
  if (!cfg.enabled) {
    warn('SOLANA_TOKEN_MINT не задан — Web3 отключён');
    process.exit(0);
  }

  ok(`Token: ${cfg.tokenSymbol} (${cfg.network})`);
  ok(`Mint: ${cfg.tokenMint?.slice(0, 8)}…`);
  ok(`Payouts: ${cfg.payoutsEnabled ? 'enabled' : 'DISABLED'}`);

  if (cfg.isMainnet) {
    if (cfg.productionReady) ok('Mainnet production checks passed');
    else {
      fail('Mainnet not production-ready');
      console.log('    checks:', cfg.productionChecks);
    }
  }

  const healthRes = await fetchJson('/api/solana/health');
  const h = healthRes.data;
  if (healthRes.status === 200 && h.treasury?.ok) {
    ok(`Treasury token: ${h.treasury.tokenBalance} ${cfg.tokenSymbol}`);
    ok(`Treasury SOL: ${h.treasury.solBalance}`);
    if (h.treasury.solLow) warn('Treasury SOL низкий — пополните для комиссий');
    if (h.treasury.tokenLow) warn('Treasury token низкий — пополните для выплат');
  } else {
    warn(`Treasury health: ${h.treasury?.error || healthRes.status}`);
  }

  const apiHealth = await fetchJson('/api/health');
  if (apiHealth.data?.solana) {
    ok(`API health solana block: productionReady=${apiHealth.data.solana.productionReady}`);
  }

  console.log('\nDone.\n');
  process.exit(cfg.productionReady === false && cfg.isMainnet ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
