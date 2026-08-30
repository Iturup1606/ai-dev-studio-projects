/**
 * Mainnet payment verification for real shop — USDC + SOL.
 * Uses REAL_SHOP_RPC_URL (mainnet), never devnet BLOOD RPC.
 */
const { Connection, PublicKey } = require('@solana/web3.js');
const { getAssociatedTokenAddress, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID } = require('@solana/spl-token');
const { getRealShopConfig } = require('./shop-config');
const { isValidSolanaAddress } = require('./solana-service');
const { parseMemoOrderId } = require('./shop-orders');
const { assertTreasuryMatchesOrder } = require('./shop-treasury');
const crypto = require('crypto');

const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');

let mainnetConnection = null;

function getMainnetConnection() {
  const cfg = getRealShopConfig();
  if (!cfg.rpcUrl) throw new Error('REAL_SHOP_RPC_URL не задан');
  if (!mainnetConnection || mainnetConnection.rpcEndpoint !== cfg.rpcUrl) {
    mainnetConnection = new Connection(cfg.rpcUrl, 'confirmed');
  }
  return mainnetConnection;
}

/**
 * Decode raw instruction data. The JSON RPC encodes it as base58 — never guess
 * base64 on failure: that yields mojibake that silently pollutes the memo list
 * and hides the real decode error.
 * @returns {{ ok: true, text: string } | { ok: false, code: 'MEMO_CORRUPT'|'MEMO_UNKNOWN_FORMAT' }}
 */
function decodeInstructionData(data) {
  if (data == null) return { ok: false, code: 'MEMO_UNKNOWN_FORMAT' };
  if (typeof data !== 'string') {
    try { return { ok: true, text: Buffer.from(data).toString('utf8') }; }
    catch { return { ok: false, code: 'MEMO_CORRUPT' }; }
  }
  let decode;
  try {
    const mod = require('bs58');
    decode = mod.decode || mod.default?.decode;
  } catch { /* handled below */ }
  if (typeof decode !== 'function') return { ok: false, code: 'MEMO_UNKNOWN_FORMAT' };
  try { return { ok: true, text: Buffer.from(decode(data)).toString('utf8') }; }
  catch { return { ok: false, code: 'MEMO_CORRUPT' }; }
}

/**
 * Read every SPL-Memo carried by a transaction, distinguishing: a readable memo,
 * no memo instruction at all, a corrupt one, and an unknown encoding.
 * @returns {{ memos: string[], issues: string[] }}
 */
function extractMemoDetails(tx) {
  const memos = [];
  const issues = [];
  const allIxs = [
    ...(tx?.transaction?.message?.instructions || []),
    ...(tx?.meta?.innerInstructions || []).flatMap((inner) => inner.instructions || []),
  ];
  let sawMemoIx = false;
  for (const ix of allIxs) {
    const programId = ix.programId?.toString?.() || ix.program;
    if (programId !== MEMO_PROGRAM_ID.toBase58() && programId !== 'spl-memo') continue;
    sawMemoIx = true;
    // getParsedTransaction returns the SPL-Memo instruction as
    // { program: 'spl-memo', parsed: '<memo text>' } — `parsed` is a STRING here,
    // not { info: { memo } }. Missing this shape made every memo unreadable, so
    // confirm always failed with "Memo не содержит orderId заказа".
    if (typeof ix.parsed === 'string') {
      memos.push(ix.parsed);
    } else if (typeof ix.parsed?.info?.memo === 'string') {
      memos.push(ix.parsed.info.memo);
    } else if (typeof ix.parsed?.info === 'string') {
      memos.push(ix.parsed.info);
    } else if (ix.data != null) {
      const decoded = decodeInstructionData(ix.data);
      if (decoded.ok) memos.push(decoded.text.replace(/\0/g, '').trim());
      else issues.push(decoded.code);
    } else {
      issues.push('MEMO_UNKNOWN_FORMAT');
    }
  }
  const clean = memos.filter(Boolean);
  if (!sawMemoIx) issues.push('MEMO_MISSING');
  else if (!clean.length && !issues.length) issues.push('MEMO_CORRUPT');
  return { memos: clean, issues };
}

function extractMemos(tx) {
  return extractMemoDetails(tx).memos;
}

function collectParsedInstructions(tx) {
  const out = [...(tx.transaction?.message?.instructions || [])];
  for (const inner of tx.meta?.innerInstructions || []) {
    out.push(...(inner.instructions || []));
  }
  return out;
}

async function resolveTreasuryUsdcAta(treasuryAddress, usdcMint) {
  const mint = new PublicKey(usdcMint);
  const owner = new PublicKey(treasuryAddress);
  return getAssociatedTokenAddress(mint, owner, false, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID);
}

/**
 * DRY RUN — simulate successful payment without on-chain transfer.
 * Only when REAL_SHOP_DRY_RUN=1 on server.
 */
function verifyDryRunPayment(order, { walletAddress } = {}) {
  const cfg = getRealShopConfig();
  if (!cfg.dryRun) {
    return { ok: false, error: 'Dry run отключён на сервере' };
  }
  if (!order || order.status !== 'pending') {
    return { ok: false, error: 'Заказ недоступен для dry run' };
  }
  if (Date.now() > order.expiresAt) {
    return { ok: false, error: 'Срок заказа истёк' };
  }
  const treasuryOk = assertTreasuryMatchesOrder(order, cfg);
  if (!treasuryOk.ok) return treasuryOk;
  if (order.network !== cfg.network) {
    return { ok: false, error: 'Неверная сеть заказа' };
  }

  const txSignature = `dryrun_${order.orderId}_${crypto.randomBytes(8).toString('hex')}`;
  return {
    ok: true,
    dryRun: true,
    payerAddress: walletAddress || 'dryrun_wallet',
    txSignature,
    currency: order.currency,
    amountRaw: order.amountRaw,
    receivedRaw: order.amountRaw,
  };
}

/**
 * Verify mainnet payment for a pending order.
 */
async function verifyMainnetPayment(order, txSignature, { skipAgeCheck = false } = {}) {
  if (!order || !txSignature) {
    return { ok: false, error: 'Invalid verification params' };
  }

  const cfg = getRealShopConfig();
  if (cfg.dryRun) {
    return { ok: false, error: 'Real Shop в режиме DRY RUN — on-chain оплата отключена' };
  }
  if (String(txSignature).startsWith('dryrun_')) {
    return { ok: false, error: 'Dry run signature недопустима вне dry run режима' };
  }

  const treasuryOk = assertTreasuryMatchesOrder(order, cfg);
  if (!treasuryOk.ok) return treasuryOk;
  if (order.network !== cfg.network) {
    return { ok: false, error: 'Неверная сеть заказа' };
  }

  try {
    const connection = getMainnetConnection();
    const tx = await connection.getParsedTransaction(txSignature, {
      maxSupportedTransactionVersion: 0,
      // Платёж подтверждаем только по finalized: confirmed-блок ещё может быть
      // откачен сетью, а выдача товара по откаченной tx — прямой убыток казны.
      commitment: 'finalized',
    });

    if (!tx) return { ok: false, error: 'Транзакция не найдена — дождитесь подтверждения Mainnet' };
    if (tx.meta?.err) return { ok: false, error: 'Транзакция отклонена сетью' };

    // Age guard prevents replaying an ancient unrelated tx during normal confirm.
    // Recovery (skipAgeCheck) intentionally bypasses it: we are re-verifying a
    // genuine payment for THIS order (matched by memo + exact amount + recipient)
    // that was made earlier but never fulfilled.
    if (!skipAgeCheck) {
      // Tx без blockTime отклоняем, а не подставляем Date.now(): подстановка
      // считала «свежей» любую tx, для которой сеть время блока не вернула,
      // — то есть неподтверждённую по времени транзакцию.
      if (!tx.blockTime) {
        return { ok: false, error: 'Транзакция без blockTime — не подтверждена сетью' };
      }
      const maxAgeMs = cfg.orderTtlMs + 5 * 60 * 1000;
      const blockTime = tx.blockTime * 1000;
      if (Date.now() - blockTime > maxAgeMs) {
        return { ok: false, error: 'Транзакция слишком старая' };
      }
    }

    const { memos, issues } = extractMemoDetails(tx);
    const memoOrderId = memos.map(parseMemoOrderId).find(Boolean);
    if (memoOrderId !== order.orderId) {
      // Surface what was actually on-chain so the caller can log where the
      // orderId was lost: no memo, an unreadable one, or a memo for another order.
      const code = memos.length ? 'MEMO_ORDER_MISMATCH' : (issues[0] || 'MEMO_MISSING');
      return {
        ok: false,
        error: 'Memo не содержит orderId заказа',
        code,
        memosFound: memos.slice(0, 3),
        memoIssues: issues,
        memoOrderIdFound: memoOrderId || null,
        expectedOrderId: order.orderId,
      };
    }

    const instructions = collectParsedInstructions(tx);
    const expectedRaw = BigInt(order.amountRaw);
    let payerAddress = null;
    let receivedRaw = 0n;

    if (order.currency === 'SOL') {
      const toKey = new PublicKey(order.recipientAddress).toBase58();
      let matched = 0n;
      for (const ix of instructions) {
        if (ix.program !== 'system' || ix.parsed?.type !== 'transfer') continue;
        const info = ix.parsed?.info;
        if (!info || info.destination !== toKey) continue;
        matched += BigInt(info.lamports || 0);
        payerAddress = payerAddress || info.source;
      }
      receivedRaw = matched;
      if (matched < expectedRaw) {
        return { ok: false, error: 'Сумма SOL меньше суммы заказа' };
      }
      if (matched > expectedRaw) {
        // Переплата принимается: деньги уже в казне, отказ лишь потерял бы их.
        // Недоплата по-прежнему отклоняется (выше).
        console.log('[shop-verify] overpayment', JSON.stringify({
          orderId: order.orderId, currency: 'SOL',
          expected: expectedRaw.toString(), received: matched.toString(),
        }));
      }
    } else if (order.currency === 'USDC') {
      if (!order.usdcMint || !isValidSolanaAddress(order.usdcMint)) {
        return { ok: false, error: 'USDC mint не настроен' };
      }
      const treasuryAta = (await resolveTreasuryUsdcAta(order.recipientAddress, order.usdcMint)).toBase58();
      const mintKey = new PublicKey(order.usdcMint).toBase58();
      let matched = 0n;

      for (const ix of instructions) {
        if (ix.program !== 'spl-token') continue;
        const type = ix.parsed?.type;
        if (type !== 'transfer' && type !== 'transferChecked') continue;
        const info = ix.parsed?.info;
        if (!info) continue;
        if (info.destination !== treasuryAta) continue;
        if (type === 'transferChecked' && info.mint && info.mint !== mintKey) continue;

        const amt = BigInt(info.amount || info.tokenAmount?.amount || 0);
        matched += amt;
        payerAddress = payerAddress || info.authority || info.source;
      }

      receivedRaw = matched;
      if (matched < expectedRaw) {
        return { ok: false, error: 'Сумма USDC меньше суммы заказа' };
      }
      if (matched > expectedRaw) {
        // Переплата принимается: деньги уже в казне, отказ лишь потерял бы их.
        // Недоплата по-прежнему отклоняется (выше).
        console.log('[shop-verify] overpayment', JSON.stringify({
          orderId: order.orderId, currency: 'USDC',
          expected: expectedRaw.toString(), received: matched.toString(),
        }));
      }
    } else {
      return { ok: false, error: 'Неподдерживаемая валюта' };
    }

    if (!payerAddress) {
      return { ok: false, error: 'Не удалось определить отправителя' };
    }

    return {
      ok: true,
      payerAddress,
      txSignature,
      currency: order.currency,
      amountRaw: order.amountRaw,
      receivedRaw: receivedRaw.toString(),
    };
  } catch (e) {
    return { ok: false, error: e.message || 'Не удалось проверить транзакцию' };
  }
}

module.exports = {
  verifyMainnetPayment,
  verifyDryRunPayment,
  getMainnetConnection,
  resolveTreasuryUsdcAta,
  extractMemos,
  extractMemoDetails,
  decodeInstructionData,
};
