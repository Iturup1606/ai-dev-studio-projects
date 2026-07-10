const crypto = require('crypto');
const preregister = require('./preregister');
const {
  createInvite,
  reserveInvite,
  consumeInvite,
  claimWallet,
  publicBetaStatus,
} = require('./beta-access');
const {
  verifyWalletSignature,
  fetchTokenBalance,
  isValidSolanaAddress,
} = require('./solana-service');
const { getSolanaConfig } = require('./solana-config');
const { ensureSolanaUser, publicSolanaState } = require('./token-economy');

const CHALLENGE_TTL_MS = 10 * 60 * 1000;

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function buildChallenge({ userId, inviteCodeId, walletAddress, nonce, issuedAt }) {
  return [
    'Age of Blood closed pre-beta wallet verification',
    'This request does not transfer SOL or BLOOD.',
    `userId: ${userId}`,
    `inviteCodeId: ${inviteCodeId}`,
    `walletAddress: ${walletAddress}`,
    'network: devnet',
    `nonce: ${nonce}`,
    `issuedAt: ${issuedAt}`,
  ].join('\n');
}

async function sendInviteEmail(entry, code, inviteUrl) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.PREREG_FROM_EMAIL;
  if (!entry?.email || !apiKey || !from) return { ok: false, skipped: true };
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from,
      to: [entry.email],
      subject: 'Age of Blood: доступ к закрытой пред-бете',
      text: [
        'Ваша заявка одобрена.',
        '',
        `Одноразовый код: ${code}`,
        `Персональная ссылка: ${inviteUrl}`,
        '',
        'Подключайте Phantom только в Solana Devnet. Никому не передавайте seed phrase или private key.',
      ].join('\n'),
    }),
  });
  return { ok: response.ok, skipped: false };
}

function registerBetaRoutes(app, deps) {
  const { users, saveDataToDisk, publicState } = deps;

  function userFromRequest(req, res) {
    const userId = String(req.authenticatedUserId || '').trim();
    const user = req.gameUser || users[userId];
    if (!userId || !user) {
      res.status(404).json({ error: 'Игровой профиль не найден', code: 'USER_NOT_FOUND' });
      return null;
    }
    return user;
  }

  app.post('/api/admin/beta/approve', async (req, res) => {
    const adminSecret = process.env.BETA_ADMIN_SECRET || process.env.ADMIN_API_KEY || '';
    if (!adminSecret) return res.status(503).json({ error: 'Beta admin API disabled', code: 'BETA_ADMIN_DISABLED' });
    if (!safeEqual(req.headers['x-admin-key'], adminSecret)) {
      return res.status(401).json({ error: 'Admin authorization required', code: 'ADMIN_AUTH_REQUIRED' });
    }

    const { preregId, email, telegram, approvedBy } = req.body || {};
    const entry = preregId
      ? await preregister.getEntryById(preregId)
      : await preregister.findExisting(
        email ? preregister.normalizeEmail(email)?.value : null,
        telegram ? preregister.normalizeTelegram(telegram)?.value : null,
      );
    if (!entry) return res.status(404).json({ error: 'Заявка не найдена', code: 'PREREG_NOT_FOUND' });
    if (entry.status === 'approved' && entry.inviteCodeId) {
      return res.status(409).json({ error: 'Заявка уже одобрена', code: 'ALREADY_APPROVED' });
    }

    const { code, record } = await createInvite({
      applicationId: entry.id,
      approvedBy: approvedBy || 'admin',
    });
    entry.status = 'approved';
    entry.inviteCodeId = record.id;
    entry.approvedAt = record.approvedAt;
    entry.approvedBy = record.approvedBy;
    await preregister.saveEntry(entry);

    const configuredOrigin = process.env.PUBLIC_GAME_URL
      || (process.env.NODE_ENV === 'production' ? 'https://age-of-blood.vercel.app' : req.headers.origin);
    const origin = String(configuredOrigin || 'http://localhost:5173').replace(/\/$/, '');
    const inviteUrl = `${origin}/?invite=${encodeURIComponent(code)}`;
    let notification = { ok: false, skipped: true };
    try { notification = await sendInviteEmail(entry, code, inviteUrl); } catch (error) {
      console.warn('[beta] invite email failed:', error.message);
    }
    return res.json({
      ok: true,
      preregId: entry.id,
      inviteCodeId: record.id,
      inviteCode: code,
      inviteUrl,
      notification,
    });
  });

  app.post('/api/beta/verify-invite', async (req, res) => {
    const user = userFromRequest(req, res);
    if (!user) return undefined;
    if (user.betaAccess && user.walletVerified) {
      return res.json({ ok: true, ...publicBetaStatus(user), user: publicState(user) });
    }
    const result = await reserveInvite(req.body?.inviteCode, user.id);
    if (!result.ok) {
      return res.status(400).json({
        error: 'Код доступа недействителен или уже использован',
        code: 'INVITE_INVALID',
      });
    }
    user.betaAccess = false;
    user.inviteCodeId = result.record.id;
    user._pendingInviteCodeHash = result.record.codeHash;
    user.walletVerified = false;
    user.walletNetwork = 'devnet';
    user.approvedAt = result.record.approvedAt;
    user.approvedBy = result.record.approvedBy;
    await saveDataToDisk(user.id);
    return res.json({
      ok: true,
      inviteVerified: true,
      message: 'Код подтверждён. Подключите Phantom в сети Solana Devnet.',
      ...publicBetaStatus(user),
      user: publicState(user),
    });
  });

  app.get('/api/beta/status', (req, res) => {
    const user = userFromRequest(req, res);
    if (!user) return undefined;
    return res.json({ ok: true, ...publicBetaStatus(user) });
  });

  app.post('/api/solana/wallet/challenge', async (req, res) => {
    const user = userFromRequest(req, res);
    if (!user) return undefined;
    const cfg = getSolanaConfig();
    if (cfg.network !== 'devnet' || cfg.isMainnet) {
      return res.status(503).json({ error: 'Доступна только сеть Solana Devnet', code: 'DEVNET_REQUIRED' });
    }
    if (!user.inviteCodeId || !user._pendingInviteCodeHash) {
      return res.status(403).json({ error: 'Сначала подтвердите invite code', code: 'INVITE_REQUIRED' });
    }
    const walletAddress = String(req.body?.walletAddress || '').trim();
    if (!isValidSolanaAddress(walletAddress)) {
      return res.status(400).json({ error: 'Некорректный адрес Phantom', code: 'INVALID_WALLET' });
    }
    if (user.walletVerified && user.walletAddress && user.walletAddress !== walletAddress) {
      return res.status(409).json({
        error: 'Аккаунт уже привязан к другому кошельку. Смена требует подтверждения администратора.',
        code: 'WALLET_CHANGE_REQUIRES_CONFIRMATION',
      });
    }
    const nonce = crypto.randomBytes(24).toString('hex');
    const issuedAt = new Date().toISOString();
    const expiresAt = Date.now() + CHALLENGE_TTL_MS;
    const message = buildChallenge({ userId: user.id, inviteCodeId: user.inviteCodeId, walletAddress, nonce, issuedAt });
    user.betaWalletChallenge = { message, walletAddress, nonce, issuedAt, expiresAt, network: 'devnet' };
    await saveDataToDisk(user.id);
    return res.json({ ok: true, message, expiresAt, network: 'devnet' });
  });

  app.post('/api/solana/wallet/verify', async (req, res) => {
    const user = userFromRequest(req, res);
    if (!user) return undefined;
    const cfg = getSolanaConfig();
    if (cfg.network !== 'devnet' || cfg.isMainnet) {
      return res.status(503).json({ error: 'Переключите Phantom на Solana Devnet', code: 'DEVNET_REQUIRED' });
    }
    const walletAddress = String(req.body?.walletAddress || '').trim();
    const signature = String(req.body?.signature || '').trim();
    const message = String(req.body?.message || '');
    const challenge = user.betaWalletChallenge;
    if (!challenge || challenge.message !== message || challenge.walletAddress !== walletAddress) {
      return res.status(400).json({ error: 'Запросите новое сообщение для подписи', code: 'CHALLENGE_REQUIRED' });
    }
    if (Date.now() > challenge.expiresAt) {
      user.betaWalletChallenge = null;
      await saveDataToDisk(user.id);
      return res.status(400).json({ error: 'Срок сообщения истёк. Повторите подключение.', code: 'CHALLENGE_EXPIRED' });
    }
    if (!verifyWalletSignature(message, signature, walletAddress)) {
      return res.status(401).json({ error: 'Подпись Phantom не подтверждена', code: 'INVALID_SIGNATURE' });
    }
    const walletClaim = await claimWallet(walletAddress, user.id);
    if (!walletClaim.ok) {
      return res.status(409).json({ error: 'Этот кошелёк уже привязан к другому аккаунту', code: walletClaim.code });
    }
    const inviteConsumed = await consumeInvite(user._pendingInviteCodeHash, user.id);
    if (!inviteConsumed) {
      return res.status(409).json({ error: 'Код доступа недействителен или уже использован', code: 'INVITE_INVALID' });
    }

    const linkedAt = new Date().toISOString();
    const sol = ensureSolanaUser(user);
    sol.walletAddress = walletAddress;
    sol.walletVerifiedAt = Date.now();
    sol.pendingAuth = null;
    const balance = await fetchTokenBalance(walletAddress);
    if (balance.ok) {
      sol.tokenBalanceCached = balance.balance;
      sol.lastTokenSyncAt = Date.now();
    }
    user.betaAccess = true;
    user.walletAddress = walletAddress;
    user.walletVerified = true;
    user.walletNetwork = 'devnet';
    user.linkedAt = linkedAt;
    user.walletVerificationSignature = signature;
    user.walletVerificationMessageHash = crypto.createHash('sha256').update(message).digest('hex');
    user.betaWalletChallenge = null;
    delete user._pendingInviteCodeHash;
    await saveDataToDisk(user.id);
    return res.json({
      ok: true,
      betaAccess: true,
      walletVerified: true,
      network: 'devnet',
      linkedAt,
      walletAddress,
      solana: publicSolanaState(user),
      user: publicState(user),
    });
  });
}

module.exports = { registerBetaRoutes, buildChallenge };
