/**
 * Shared helpers for Solana devnet token setup scripts.
 */
const backendRequire = require('./solana-devnet-bootstrap');
const fs = require('fs');
const path = require('path');
const { Keypair, LAMPORTS_PER_SOL } = backendRequire('@solana/web3.js');
const bs58 = backendRequire('bs58');

const OUT_DIR = path.join(__dirname, '../.solana-devnet');
const PAYER_KEYPAIR_PATH = path.join(OUT_DIR, 'payer-keypair.json');
const TREASURY_KEYPAIR_PATH = path.join(OUT_DIR, 'treasury-keypair.json');
const ENV_PATH = path.join(OUT_DIR, 'token-devnet.env');

const DEFAULT_MIN_PAYER_SOL = 0.05;

function getMinPayerSol() {
  const n = parseFloat(process.env.SOLANA_MIN_PAYER_SOL || String(DEFAULT_MIN_PAYER_SOL));
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_MIN_PAYER_SOL;
}

function ensureOutDir() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
}

function loadKeypair(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (Array.isArray(raw.secretKey)) {
      return Keypair.fromSecretKey(Uint8Array.from(raw.secretKey));
    }
    if (typeof raw.secretKeyBase58 === 'string') {
      return Keypair.fromSecretKey(bs58.decode(raw.secretKeyBase58));
    }
  } catch (e) {
    throw new Error(`Invalid keypair file ${filePath}: ${e.message}`);
  }
  return null;
}

function saveKeypair(filePath, keypair) {
  ensureOutDir();
  const payload = {
    publicKey: keypair.publicKey.toBase58(),
    secretKey: Array.from(keypair.secretKey),
    secretKeyBase58: bs58.encode(keypair.secretKey),
    savedAt: new Date().toISOString(),
  };
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, { mode: 0o600 });
}

function loadOrCreateKeypair(filePath, label) {
  let kp = loadKeypair(filePath);
  if (kp) {
    console.log(`    ♻️  Reusing ${label}: ${kp.publicKey.toBase58()}`);
    return kp;
  }
  kp = Keypair.generate();
  saveKeypair(filePath, kp);
  console.log(`    🆕 Created ${label}: ${kp.publicKey.toBase58()}`);
  return kp;
}

function parseEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return {};
  const out = {};
  for (const line of fs.readFileSync(envPath, 'utf8').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i === -1) continue;
    out[t.slice(0, i).trim()] = t.slice(i + 1).trim();
  }
  return out;
}

function readExistingTokenEnv() {
  const parsed = parseEnvFile(ENV_PATH);
  if (parsed.SOLANA_TOKEN_MINT && parsed.SOLANA_TREASURY_SECRET_KEY) {
    return parsed;
  }
  return null;
}

async function getBalanceSol(connection, publicKey) {
  const lamports = await connection.getBalance(publicKey);
  return lamports / LAMPORTS_PER_SOL;
}

function printFundInstructions(publicKey, { minSol, balance } = {}) {
  const addr = publicKey.toBase58();
  console.log('\n💧  Недостаточно devnet SOL на payer-кошельке.');
  if (balance != null) {
    console.log(`    Текущий баланс: ${balance.toFixed(6)} SOL`);
  }
  if (minSol != null) {
    console.log(`    Нужно минимум:  ${minSol} SOL (для mint + ATA + mintTo)`);
  }
  console.log(`\n    Payer public address:\n    ${addr}\n`);
  console.log('    Пополните через faucet (devnet):');
  console.log('    • https://faucet.solana.com/');
  console.log('    • https://faucet.quicknode.com/solana/devnet');
  console.log(`    • CLI: solana airdrop 1 ${addr} --url devnet`);
  console.log('\n    Keypair сохранён в .solana-devnet/payer-keypair.json');
  console.log('    После пополнения запустите снова:');
  console.log('      node scripts/solana-create-devnet-token.js --skip-airdrop');
  console.log('    или проверьте баланс:');
  console.log('      npm run solana:payer-balance');
}

async function ensurePayerSol(connection, payer, { skipAirdrop = false, minSol = getMinPayerSol() } = {}) {
  let balance = await getBalanceSol(connection, payer.publicKey);
  console.log(`\n💰  Payer balance: ${balance.toFixed(6)} SOL (min ${minSol} SOL)`);

  if (balance >= minSol) {
    console.log('    ✅ Достаточно SOL — airdrop не нужен');
    return balance;
  }

  if (skipAirdrop) {
    printFundInstructions(payer.publicKey, { minSol, balance });
    const err = new Error('INSUFFICIENT_PAYER_SOL');
    err.code = 'INSUFFICIENT_PAYER_SOL';
    throw err;
  }

  const targetSol = Math.max(minSol, balance + 0.5);
  const requestLamports = Math.ceil((targetSol - balance) * LAMPORTS_PER_SOL);
  console.log(`\n📡  Requesting devnet airdrop (~${(requestLamports / LAMPORTS_PER_SOL).toFixed(2)} SOL)…`);

  try {
    const sig = await connection.requestAirdrop(payer.publicKey, requestLamports);
    await connection.confirmTransaction(sig, 'confirmed');
    balance = await getBalanceSol(connection, payer.publicKey);
    console.log(`    Airdrop OK — balance: ${balance.toFixed(6)} SOL`);
    if (balance < minSol) {
      printFundInstructions(payer.publicKey, { minSol, balance });
      const err = new Error('INSUFFICIENT_PAYER_SOL_AFTER_AIRDROP');
      err.code = 'INSUFFICIENT_PAYER_SOL';
      throw err;
    }
    return balance;
  } catch (e) {
    if (e.code === 'INSUFFICIENT_PAYER_SOL') throw e;
    console.error(`\n❌  Airdrop failed: ${e.message}`);
    printFundInstructions(payer.publicKey, { minSol, balance });
    const err = new Error('AIRDROP_FAILED');
    err.code = 'AIRDROP_FAILED';
    err.cause = e;
    throw err;
  }
}

function writeTokenEnv({
  rpc,
  mint,
  decimals,
  symbol,
  name,
  treasury,
  payer,
  supplyUi,
}) {
  ensureOutDir();
  const envLines = [
    '# Solana devnet — DO NOT COMMIT to git (.solana-devnet/ is gitignored)',
    `SOLANA_NETWORK=${process.env.SOLANA_NETWORK || 'devnet'}`,
    `SOLANA_RPC_URL=${rpc}`,
    `SOLANA_TOKEN_MINT=${mint}`,
    `SOLANA_TOKEN_DECIMALS=${decimals}`,
    `SOLANA_TOKEN_SYMBOL=${symbol}`,
    `SOLANA_TOKEN_NAME=${name}`,
    `SOLANA_TREASURY_SECRET_KEY=${bs58.encode(treasury.secretKey)}`,
    '',
    '# Payer / mint authority (local dev only)',
    `SOLANA_PAYER_PUBLIC_KEY=${payer.publicKey.toBase58()}`,
    `# SOLANA_PAYER_SECRET_KEY=${bs58.encode(payer.secretKey)}`,
    `# Full keypair: .solana-devnet/payer-keypair.json`,
    '',
    `# Created: ${new Date().toISOString()}`,
    `# Initial supply: ${supplyUi} ${symbol}`,
  ];
  fs.writeFileSync(ENV_PATH, `${envLines.join('\n')}\n`, { mode: 0o600 });
  return ENV_PATH;
}

module.exports = {
  OUT_DIR,
  PAYER_KEYPAIR_PATH,
  TREASURY_KEYPAIR_PATH,
  ENV_PATH,
  DEFAULT_MIN_PAYER_SOL,
  getMinPayerSol,
  loadKeypair,
  saveKeypair,
  loadOrCreateKeypair,
  readExistingTokenEnv,
  getBalanceSol,
  printFundInstructions,
  ensurePayerSol,
  writeTokenEnv,
};
