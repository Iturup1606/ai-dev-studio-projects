/**
 * Build and send Mainnet payments for Real Shop (USDC / SOL + memo with orderId).
 * Separate from BLOOD devnet wallet flow.
 */
import { connectWallet, detectWalletProviders } from './solanaWallet';
import { api, API_URL } from './api';
import { ensureBufferPolyfill } from './ensureBuffer';

const MEMO_PROGRAM_ID = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';

// RPC для сборки/отправки транзакции из браузера идёт через СЕРВЕРНЫЙ прокси
// (/api/real-shop/rpc): он форвардит в приватный Helius с ключом на сервере.
// Раньше здесь стоял публичный узел api.mainnet-beta.solana.com — он отдавал
// «403 Access forbidden» и любая покупка падала на getLatestBlockhash (ключ
// Helius убрали из payload в аудите 1.5.2, но прокси не сделали — регрессия).
export function rpcProxyUrl() {
  const base = (API_URL && API_URL.trim())
    || (typeof window !== 'undefined' ? window.location.origin : '');
  return `${String(base).replace(/\/$/, '')}/api/real-shop/rpc`;
}

/** Ошибка оплаты с кодом — UI по коду показывает рабочую альтернативу. */
function paymentError(code, message, alternative = null) {
  const err = new Error(message);
  err.code = code;
  if (alternative) err.alternative = alternative;
  return err;
}

// Browser-safe base64 for a byte array — no Node Buffer / no CDN polyfill.
function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000; // avoid call-stack limits on large inputs
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function findActiveWalletProvider() {
  for (const p of detectWalletProviders()) {
    if (getConnectedProvider(p.id)) return p.id;
  }
  return detectWalletProviders()[0]?.id || 'phantom';
}

function getConnectedProvider(providerId) {
  if (typeof window === 'undefined') return null;
  if (providerId === 'phantom') {
    if (window.phantom?.solana?.isPhantom && window.phantom.solana.publicKey) return window.phantom.solana;
    if (window.solana?.isPhantom && window.solana.publicKey) return window.solana;
    return null;
  }
  if (providerId === 'backpack' && window.backpack?.publicKey) return window.backpack;
  if (providerId === 'solflare' && window.solflare?.isSolflare && window.solflare.publicKey) return window.solflare;
  return null;
}

async function ensureProvider(providerId) {
  let provider = getConnectedProvider(providerId);
  if (!provider) {
    const connected = await connectWallet(providerId || findActiveWalletProvider());
    provider = connected.provider;
  }
  const fromAddress = provider.publicKey?.toString?.();
  if (!fromAddress) throw new Error('Кошелёk не подключён. Переключите Phantom на Solana Mainnet.');
  return { provider, fromAddress };
}

export async function sendRealShopPayment(payment, { providerId, userId, orderId } = {}) {
  const {
    recipientAddress,
    amountRaw,
    currency,
    memo,
    rpcUrl,
    usdcMint,
  } = payment;

  if (!recipientAddress || !amountRaw || !memo) {
    throw new Error('Неполные данные оплаты');
  }
  // rpcUrl из payload заказа — опциональный legacy (сейчас не приходит):
  // по умолчанию ходим через серверный RPC-прокси, а не в блокчейн напрямую.
  const effectiveRpcUrl = rpcUrl || rpcProxyUrl();

  const { provider, fromAddress } = await ensureProvider(providerId);
  // web3.js ждёт глобальный Buffer — полифилл грузим лениво перед импортом.
  await ensureBufferPolyfill();
  const { Connection, PublicKey, SystemProgram, Transaction, TransactionInstruction } = await import('@solana/web3.js');

  const connection = new Connection(effectiveRpcUrl, 'confirmed');
  const fromPubkey = new PublicKey(fromAddress);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');

  const transaction = new Transaction({
    feePayer: fromPubkey,
    blockhash,
    lastValidBlockHeight,
  });

  const rawAmount = BigInt(amountRaw);

  if (currency === 'SOL') {
    transaction.add(
      SystemProgram.transfer({
        fromPubkey,
        toPubkey: new PublicKey(recipientAddress),
        lamports: rawAmount,
      }),
    );
  } else if (currency === 'USDC') {
    const {
      getAssociatedTokenAddress,
      createAssociatedTokenAccountInstruction,
      createTransferCheckedInstruction,
      TOKEN_PROGRAM_ID,
      ASSOCIATED_TOKEN_PROGRAM_ID,
    } = await import('@solana/spl-token');

    const mint = new PublicKey(usdcMint);
    const treasuryOwner = new PublicKey(recipientAddress);
    const sourceAta = await getAssociatedTokenAddress(mint, fromPubkey, false, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID);
    const destAta = await getAssociatedTokenAddress(mint, treasuryOwner, false, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID);

    // Источник перевода проверяем ЯВНО: getAssociatedTokenAddress выше — чистый
    // детерминированный вывод адреса, он успешен и для несуществующего аккаунта.
    // Без этой проверки транзакция собиралась «валидно» и падала в симуляции с
    // InvalidAccountData — самая частая причина сорванных покупок. Создавать ATA
    // покупателю бесполезно: он был бы пустым и перевод всё равно не прошёл бы.
    const sourceInfo = await connection.getAccountInfo(sourceAta);
    if (!sourceInfo) {
      throw paymentError(
        'BUYER_USDC_ATA_MISSING',
        'На кошельке нет USDC-аккаунта. Пополните кошелёк USDC или оплатите в SOL.',
        'SOL',
      );
    }

    const destInfo = await connection.getAccountInfo(destAta);
    if (!destInfo) {
      transaction.add(
        createAssociatedTokenAccountInstruction(
          fromPubkey,
          destAta,
          treasuryOwner,
          mint,
          TOKEN_PROGRAM_ID,
          ASSOCIATED_TOKEN_PROGRAM_ID,
        ),
      );
    }

    transaction.add(
      createTransferCheckedInstruction(
        sourceAta,
        mint,
        destAta,
        fromPubkey,
        rawAmount,
        6,
        [],
        TOKEN_PROGRAM_ID,
      ),
    );
  } else {
    throw new Error(`Валюта ${currency} не поддерживается`);
  }

  transaction.add(
    new TransactionInstruction({
      keys: [],
      programId: new PublicKey(MEMO_PROGRAM_ID),
      data: new TextEncoder().encode(memo),
    }),
  );

  // Pre-flight backend/RPC simulation (sigVerify:false) BEFORE opening the wallet.
  // If the transaction would fail on-chain we surface a normal message and never
  // open Phantom/Backpack/Solflare — a failing tx is what trips wallet scanners.
  try {
    const unsignedBytes = transaction.serialize({ requireAllSignatures: false, verifySignatures: false });
    const unsignedB64 = bytesToBase64(unsignedBytes);
    const sim = await api('/api/real-shop/simulate', {
      userId,
      orderId,
      transaction: unsignedB64,
    });
    if (!sim || sim.ok !== true) {
      throw paymentError(
        sim?.code || 'SIMULATION_FAILED',
        sim?.error || 'Платёж временно недоступен. Попробуйте позже.',
        sim?.alternative || null,
      );
    }
  } catch (e) {
    // Backend already logged the technical reason; show the player a clean message.
    // Код и альтернативную валюту ПРОНОСИМ наружу: по ним магазин предлагает
    // «Оплатить в SOL» вместо тупикового текста об ошибке.
    throw paymentError(
      e?.code || 'SIMULATION_FAILED',
      e?.message || 'Не удалось подготовить платёж. Попробуйте позже.',
      e?.alternative || e?.meta?.alternative || null,
    );
  }

  let signature;
  if (typeof provider.signAndSendTransaction === 'function') {
    const result = await provider.signAndSendTransaction(transaction);
    signature = result?.signature?.toString?.() || String(result?.signature || result);
  } else if (typeof provider.sendTransaction === 'function') {
    signature = await provider.sendTransaction(transaction, connection);
  } else if (typeof provider.signTransaction === 'function') {
    const signed = await provider.signTransaction(transaction);
    signature = await connection.sendRawTransaction(signed.serialize());
  } else {
    throw new Error('Кошелёk не поддерживает отправку транзакций');
  }

  // Подтверждение — best-effort: транзакция уже отправлена (signature получен),
  // а авторитетную верификацию on-chain делает сервер (/confirm, /reconcile).
  // Прокси не обслуживает websocket-подписки, поэтому возможный сбой ws-пути
  // confirmTransaction не должен рушить уже успешную покупку.
  try {
    await connection.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, 'confirmed');
  } catch (e) {
    console.warn('[solanaPay] confirmTransaction fallback (server verifies):', e?.message);
  }
  return { signature, fromAddress };
}

export function formatShopPrice(amount, currency) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return '—';
  if (currency === 'USDC') return `$${n.toFixed(n >= 1 ? 2 : 2)} USDC`;
  if (currency === 'SOL') return `${n >= 0.1 ? n.toFixed(3) : n.toFixed(4)} SOL`;
  return String(amount);
}

export function explorerMainnetTxUrl(signature) {
  return `https://explorer.solana.com/tx/${signature}`;
}
