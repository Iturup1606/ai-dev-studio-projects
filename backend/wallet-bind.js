/**
 * Mainnet wallet binding for the shop — always mounted (works even when the heavy
 * Solana runtime / BLOOD feature is off). Signature-verified ownership using only
 * tweetnacl + bs58 (no @solana/web3.js), so it runs in production.
 *
 * Stored on the user (NEVER a seed/private/secret): boundWallet = {
 *   address, providerId, boundAt }. A reverse scan enforces "one wallet → one
 *   game account". Every bind/unbind is written to the admin audit log.
 */
const bs58 = require('bs58');
const nacl = require('tweetnacl');

const MAX_SKEW_MS = 5 * 60 * 1000;

/** The ONLY fields a bind request may carry. The rest is server-derived. */
const ALLOWED_BIND_FIELDS = ['walletAddress', 'providerId', 'signature', 'timestamp'];

function isValidSolanaAddress(addr) {
  try { return bs58.decode(String(addr || '')).length === 32; } catch { return false; }
}

/** Message the wallet signs to prove it controls the address for THIS game id. */
function bindMessage(gameId, timestamp) {
  return ['Age of Blood wallet bind', `game: ${gameId}`, `ts: ${timestamp}`].join('\n');
}

function verifyBindSignature(message, signatureBase58, walletAddress) {
  try {
    const msg = new TextEncoder().encode(message);
    const sig = bs58.decode(String(signatureBase58 || ''));
    const pub = bs58.decode(String(walletAddress || ''));
    if (pub.length !== 32 || sig.length !== 64) return false;
    return nacl.sign.detached.verify(msg, sig, pub);
  } catch { return false; }
}

/** First other account (if any) that already bound this address. */
function walletOwner(users, address, exceptId) {
  for (const u of Object.values(users)) {
    if (u && u.id !== exceptId && u.boundWallet?.address === address) return u.id;
  }
  return null;
}

function registerWalletBindRoutes(app, { users, saveDataToDisk, publicState, logAudit }) {
  const audit = (entry) => { try { logAudit?.(entry); } catch { /* never block on audit */ } };

  // Bind the wallet the user just confirmed. Auth: the SESSION decides who binds
  // (req.gameUser), so a request can never bind someone else's account.
  app.post('/api/wallet/bind', (req, res) => {
    const body = req.body || {};
    // Explicit request schema: the client may ONLY send these. Everything else
    // (playerId, result, boundAt, status…) is derived by the server — reject it
    // clearly instead of silently trusting it.
    const extra = Object.keys(body).filter((k) => !ALLOWED_BIND_FIELDS.includes(k));
    if (extra.length > 0) {
      return res.status(400).json({ error: `Недопустимые поля: ${extra.join(', ')}`, code: 'UNEXPECTED_FIELDS', rejectedFields: extra });
    }
    const { walletAddress, providerId, signature, timestamp } = body;
    // The SESSION decides who binds — never the request body.
    const user = req.gameUser;
    if (!user) return res.status(401).json({ error: 'Требуется авторизация', code: 'AUTH_REQUIRED' });
    if (!isValidSolanaAddress(walletAddress)) {
      return res.status(400).json({ error: 'Некорректный адрес кошелька', code: 'BAD_ADDRESS' });
    }
    const ts = Number(timestamp);
    if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > MAX_SKEW_MS) {
      return res.status(400).json({ error: 'Подпись устарела, повторите', code: 'SIG_EXPIRED' });
    }
    if (!verifyBindSignature(bindMessage(user.id, ts), signature, walletAddress)) {
      audit({ action: 'wallet_bind', gameId: user.id, oldAddress: user.boundWallet?.address || null, newAddress: walletAddress, providerId: providerId || null, at: Date.now(), result: 'bad_signature' });
      return res.status(401).json({ error: 'Неверная подпись кошелька', code: 'BAD_SIGNATURE' });
    }
    const otherOwner = walletOwner(users, walletAddress, user.id);
    if (otherOwner) {
      audit({ action: 'wallet_bind', gameId: user.id, oldAddress: user.boundWallet?.address || null, newAddress: walletAddress, providerId: providerId || null, at: Date.now(), result: 'bound_elsewhere' });
      return res.status(409).json({ error: 'Этот кошелёк привязан к другому игровому аккаунту', code: 'WALLET_BOUND_ELSEWHERE' });
    }
    // Re-confirming the address already bound to THIS account is a safe no-op.
    if (user.boundWallet?.address === walletAddress) {
      return res.json({ ok: true, boundWallet: user.boundWallet, user: publicState(user), noop: true });
    }
    const prevAddress = user.boundWallet?.address || null;
    user.boundWallet = { address: walletAddress, providerId: providerId || null, boundAt: Date.now() };
    audit({ action: 'wallet_bind', gameId: user.id, oldAddress: prevAddress, newAddress: walletAddress, providerId: providerId || null, at: Date.now(), result: 'ok' });
    saveDataToDisk(user.id);
    return res.json({ ok: true, boundWallet: user.boundWallet, user: publicState(user) });
  });

  app.post('/api/wallet/unbind', (req, res) => {
    const user = req.gameUser || users[req.body?.userId];
    if (!user) return res.status(401).json({ error: 'Требуется авторизация', code: 'AUTH_REQUIRED' });
    const prev = user.boundWallet || null;
    user.boundWallet = null;
    if (prev) audit({ action: 'wallet_unbind', gameId: user.id, oldAddress: prev.address, newAddress: null, providerId: prev.providerId || null, at: Date.now(), result: 'ok' });
    saveDataToDisk(user.id);
    return res.json({ ok: true, user: publicState(user) });
  });
}

module.exports = {
  registerWalletBindRoutes,
  ALLOWED_BIND_FIELDS,
  isValidSolanaAddress,
  bindMessage,
  verifyBindSignature,
  walletOwner,
};
