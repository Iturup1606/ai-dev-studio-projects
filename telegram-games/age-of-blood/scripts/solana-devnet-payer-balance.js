#!/usr/bin/env node
/**
 * Check devnet SOL balance for the persisted payer keypair.
 *
 * Usage:
 *   node scripts/solana-devnet-payer-balance.js
 *   npm run solana:payer-balance
 */
const backendRequire = require('./solana-devnet-bootstrap');
const { Connection } = backendRequire('@solana/web3.js');
const { getSolanaConfig } = require('../backend/solana-config');
// Devnet RPC lives here in the devnet-only tooling, not in production config.
const DEFAULT_DEVNET_RPC = 'https://api.devnet.solana.com';
const {
  PAYER_KEYPAIR_PATH,
  loadKeypair,
  getBalanceSol,
  getMinPayerSol,
  printFundInstructions,
  readExistingTokenEnv,
} = require('./solana-devnet-lib');

async function main() {
  const cfg = getSolanaConfig();
  const rpc = process.env.SOLANA_RPC_URL || cfg.rpcUrl || DEFAULT_DEVNET_RPC;
  const minSol = getMinPayerSol();

  const payer = loadKeypair(PAYER_KEYPAIR_PATH);
  if (!payer) {
    console.log('❌  Payer keypair not found.');
    console.log(`    Expected: ${PAYER_KEYPAIR_PATH}`);
    console.log('\n    Run first: node scripts/solana-create-devnet-token.js');
    process.exit(1);
  }

  const connection = new Connection(rpc, 'confirmed');
  const balance = await getBalanceSol(connection, payer.publicKey);
  const existing = readExistingTokenEnv();

  console.log('💰  Solana devnet payer balance');
  console.log(`    RPC:     ${rpc}`);
  console.log(`    Payer:   ${payer.publicKey.toBase58()}`);
  console.log(`    Balance: ${balance.toFixed(6)} SOL`);
  console.log(`    Min for token setup: ${minSol} SOL`);
  if (existing?.SOLANA_TOKEN_MINT) {
    console.log(`    Token mint (created): ${existing.SOLANA_TOKEN_MINT}`);
  }

  if (balance >= minSol) {
    console.log('\n✅  Достаточно SOL для создания/операций с токеном.');
    console.log('    Create token: node scripts/solana-create-devnet-token.js --skip-airdrop');
  } else {
    console.log('\n⚠️  SOL недостаточно.');
    printFundInstructions(payer.publicKey, { minSol, balance });
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('❌', e.message);
  process.exit(1);
});
