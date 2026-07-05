#!/usr/bin/env node
/**
 * Create Age of Blood SPL token on Solana devnet (or custom RPC).
 *
 * Usage:
 *   SOLANA_NETWORK=devnet node scripts/solana-create-devnet-token.js
 *
 * Outputs mint address and treasury keypair — add to Vercel env / local .env
 * NEVER commit treasury secret to git.
 */
const fs = require('fs');
const path = require('path');
const {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
} = require('@solana/web3.js');
const {
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  TOKEN_PROGRAM_ID,
} = require('@solana/spl-token');
const bs58 = require('bs58');
const { getSolanaConfig, DEFAULT_DEVNET_RPC } = require('../backend/solana-config');

async function main() {
  const cfg = getSolanaConfig();
  const rpc = process.env.SOLANA_RPC_URL || cfg.rpcUrl || DEFAULT_DEVNET_RPC;
  const decimals = cfg.tokenDecimals || 9;
  const symbol = cfg.tokenSymbol || 'BLOOD';
  const name = cfg.tokenName || 'Age of Blood';

  console.log('🪙  Age of Blood — SPL token setup');
  console.log(`    Network RPC: ${rpc}`);
  console.log(`    Decimals: ${decimals}`);
  console.log(`    Symbol: ${symbol}`);

  const connection = new Connection(rpc, 'confirmed');
  const payer = Keypair.generate();
  const treasury = Keypair.generate();

  console.log('\n📡  Requesting devnet airdrop for payer (2 SOL)…');
  const sig = await connection.requestAirdrop(payer.publicKey, 2 * LAMPORTS_PER_SOL);
  await connection.confirmTransaction(sig, 'confirmed');
  console.log('    Airdrop OK');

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

  const treasuryAta = await getOrCreateAssociatedTokenAccount(
    connection,
    payer,
    mint,
    treasury.publicKey,
  );

  const supplyUi = process.env.SOLANA_INITIAL_SUPPLY || '1000000';
  const rawSupply = BigInt(supplyUi) * (BigInt(10) ** BigInt(decimals));
  await mintTo(connection, payer, mint, treasuryAta.address, payer, rawSupply);

  const outDir = path.join(__dirname, '../.solana-devnet');
  fs.mkdirSync(outDir, { recursive: true });

  const envLines = [
    '# Solana devnet — DO NOT COMMIT treasury secret to git',
    `SOLANA_NETWORK=${process.env.SOLANA_NETWORK || 'devnet'}`,
    `SOLANA_RPC_URL=${rpc}`,
    `SOLANA_TOKEN_MINT=${mint.toBase58()}`,
    `SOLANA_TOKEN_DECIMALS=${decimals}`,
    `SOLANA_TOKEN_SYMBOL=${symbol}`,
    `SOLANA_TOKEN_NAME=${name}`,
    `SOLANA_TREASURY_SECRET_KEY=${bs58.encode(treasury.secretKey)}`,
    '',
    '# Payer (mint authority) — fund with devnet SOL if you need more mints',
    `# MINT_AUTHORITY_PUBKEY=${payer.publicKey.toBase58()}`,
    `# MINT_AUTHORITY_SECRET=${bs58.encode(payer.secretKey)}`,
  ];

  const envPath = path.join(outDir, 'token-devnet.env');
  fs.writeFileSync(envPath, envLines.join('\n'), { mode: 0o600 });

  console.log('\n✅  Token created');
  console.log(`    Mint:     ${mint.toBase58()}`);
  console.log(`    Treasury: ${treasury.publicKey.toBase58()}`);
  console.log(`    Supply:   ${supplyUi} ${symbol} (in treasury ATA)`);
  console.log(`\n📝  Env written to: ${envPath}`);
  console.log('    Copy values to Vercel Environment Variables or backend/.env');
  console.log('    Add .solana-devnet/ to .gitignore if not already');
}

main().catch((e) => {
  console.error('❌', e.message);
  process.exit(1);
});
