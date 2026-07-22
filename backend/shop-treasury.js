/**
 * Real Shop treasury helpers — public address only, never private keys.
 */
const { isValidSolanaAddress } = require('./solana-service');

// No hardcoded treasury address. The only source of truth is the server-side
// env var REAL_SHOP_TREASURY_ADDRESS (see shop-config.js). If it is missing or
// invalid, the shop is treated as not ready and rejects real payments.

function shortenSolanaAddress(address, { head = 4, tail = 4 } = {}) {
  const s = String(address || '').trim();
  if (s.length <= head + tail + 3) return s;
  return `${s.slice(0, head)}...${s.slice(-tail)}`;
}

function validateTreasuryAddress(address) {
  const trimmed = String(address || '').trim();
  if (!trimmed) return { ok: false, error: 'REAL_SHOP_TREASURY_ADDRESS не задан' };
  if (!isValidSolanaAddress(trimmed)) {
    return { ok: false, error: 'REAL_SHOP_TREASURY_ADDRESS — неверный Solana pubkey' };
  }
  return { ok: true, address: trimmed };
}

function assertTreasuryMatchesOrder(order, cfg) {
  if (!order?.recipientAddress || !cfg?.treasuryAddress) {
    return { ok: false, error: 'Treasury address не настроен' };
  }
  if (order.recipientAddress !== cfg.treasuryAddress) {
    return { ok: false, error: 'Получатель заказа не совпадает с treasury' };
  }
  return { ok: true };
}

module.exports = {
  shortenSolanaAddress,
  validateTreasuryAddress,
  assertTreasuryMatchesOrder,
};
