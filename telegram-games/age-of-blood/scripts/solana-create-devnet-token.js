#!/usr/bin/env node
/**
 * Create Age of Blood SPL token on Solana devnet (or custom RPC).
 *
 * Usage:
 *   node scripts/solana-create-devnet-token.js
 *   node scripts/solana-create-devnet-token.js --skip-airdrop
 *
 * Persists payer/treasury in .solana-devnet/ and reuses them on reruns.
 * If devnet faucet returns 429, fund payer manually and rerun with --skip-airdrop.
 *
 * Outputs mint address and treasury keypair — add to Vercel env / local .env
 * NEVER commit treasury secret to git.
 */
const backendRequire = require('./solana-devnet-bootstrap');
const {
  Connection,
  TOKEN_PROGRAM_ID,
} = backendRequire('@solana/web3.js');
const {
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} = backendRequire('@solana/spl-token');
const { getSolanaConfig } = require('../backend/solana-config');
// Devnet RPC lives here in the devnet-only tooling, not in production config.
const DEFAULT_DEVNET_RPC = 'https://api.devnet.solana.com';
const {
  PAYER_KEYPAIR_PATH,
  TREASURY_KEYPAIR_PATH,
  ENV_PATH,
  loadOrCreateKeypair,
  readExistingTokenEnv,
  ensurePayerSol,
  writeTokenEnv,
} = require('./solana-devnet-lib');

function parseArgs(argv) {
  return {
    skipAirdrop: argv.includes('--skip-airdrop'),
    help: argv.includes('--help') || argv.includes('-h'),
  };
}

function printHelp() {
  console.log(`
Age of Blood — create BLOOD SPL token on devnet

Usage:
  node scripts/solana-create-devnet-token.js [--skip-airdrop]

Options:
  --skip-airdrop   Never call requestAirdrop; fail with payer address if SOL is low
  --help, -h       Show this help

Files (.solana-devnet/, gitignored):
  payer-keypair.json      Reused payer / mint authority
  treasury-keypair.json   Reused treasury wallet
  token-devnet.env        Mint + treasury secrets for backend env

Check payer balance:
  npm run solana:payer-balance
`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const existing = readExistingTokenEnv();
  if (existing) {
    console.log('✅  Token already created (token-devnet.env exists)');
    console.log(`    Mint:     ${existing.SOLANA_TOKEN_MINT}`);
    console.log(`    Treasury: (secret in ${ENV_PATH})`);
    console.log('\n    To create a new token, remove token-devnet.env and rerun.');
    return;
  }

  const cfg = getSolanaConfig();
  const rpc = process.env.SOLANA_RPC_URL || cfg.rpcUrl || DEFAULT_DEVNET_RPC;
  const decimals = cfg.tokenDecimals || 9;
  const symbol = cfg.tokenSymbol || 'BLOOD';
  const name = cfg.tokenName || 'Age of Blood';

  console.log('🪙  Age of Blood — SPL token setup');
  console.log(`    Network RPC: ${rpc}`);
  console.log(`    Decimals: ${decimals}`);
  console.log(`    Symbol: ${symbol}`);
  if (args.skipAirdrop) console.log('    Mode: --skip-airdrop (no automatic airdrop)');

  const connection = new Connection(rpc, 'confirmed');

  console.log('\n🔑  Keypairs (.solana-devnet/)');
  const payer = loadOrCreateKeypair(PAYER_KEYPAIR_PATH, 'payer');
  const treasury = loadOrCreateKeypair(TREASURY_KEYPAIR_PATH, 'treasury');

  await ensurePayerSol(connection, payer, { skipAirdrop: args.skipAirdrop });

  console.log('\n🏭  Creating mint…');
  const mint = await createMint(
    connection,
    payer,
    payer.publicKey,
    payer.publicKey,
    decimals,
    undefined,
    undefined,
    TOKEN_PROGRAM_ID,
  );

  console.log('    Minting supply to treasury ATA…');
  const treasuryAta = await getOrCreateAssociatedTokenAccount(
    connection,
    payer,
    mint,
    treasury.publicKey,
  );

  const supplyUi = process.env.SOLANA_INITIAL_SUPPLY || '1000000';
  const rawSupply = BigInt(supplyUi) * (BigInt(10) ** BigInt(decimals));
  await mintTo(connection, payer, mint, treasuryAta.address, payer, rawSupply);

  const envPath = writeTokenEnv({
    rpc,
    mint: mint.toBase58(),
    decimals,
    symbol,
    name,
    treasury,
    payer,
    supplyUi,
  });

  console.log('\n✅  Token created');
  console.log(`    Mint:     ${mint.toBase58()}`);
  console.log(`    Treasury: ${treasury.publicKey.toBase58()}`);
  console.log(`    Payer:    ${payer.publicKey.toBase58()}`);
  console.log(`    Supply:   ${supplyUi} ${symbol} (in treasury ATA)`);
  console.log(`\n📝  Env written to: ${envPath}`);
  console.log('    Copy values to Vercel Environment Variables or backend/.env');
}

main().catch((e) => {
  if (e.code === 'INSUFFICIENT_PAYER_SOL' || e.code === 'AIRDROP_FAILED') {
    process.exit(1);
  }
  console.error('❌', e.message);
  process.exit(1);
});
