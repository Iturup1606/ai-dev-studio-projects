// ============================================================
//  Email + password ACCOUNT system.
//  Email is the unique login identity — ONE ACCOUNT PER EMAIL
//  (anti-bot-farm measure). The player's DISPLAY name is the lord
//  nick set in the intro, not the login.
//  Passwords are hashed with Node's built-in crypto.scrypt (async).
//  Stored format: "scrypt$<saltHex>$<keyHex>". Never plaintext.
//  No external dependencies.
// ============================================================
const crypto = require('crypto');
const { promisify } = require('util');
const { sendResendEmail } = require('../preregister');

const { sessionVersionOf } = require('./session');

const scryptAsync = promisify(crypto.scrypt);

const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_MAX_LEN = 254;
const AVATAR_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,/;
const AVATAR_MAX_CHARS = 60000; // ≈45KB
const KEY_LEN = 64;

// Email verification (anti-bot-farm): a fresh account is inactive until the
// user confirms a 6-digit code emailed to them.
const CODE_TTL_MS = 15 * 60 * 1000;      // codes expire 15 minutes after issue
const CODE_MAX_ATTEMPTS = 5;             // wrong-code attempts before lockout
const RESEND_COOLDOWN_MS = 60 * 1000;    // min gap between resend requests

// Well-known disposable / throwaway mail domains — blocked at registration so
// bot farms can't spin up endless single-use inboxes. Matches the domain or any
// subdomain of these.
const DISPOSABLE_EMAIL_DOMAINS = new Set([
  'mailinator.com',
  'guerrillamail.com',
  'guerrillamail.info',
  'guerrillamail.net',
  'guerrillamail.biz',
  'sharklasers.com',
  '10minutemail.com',
  '10minutemail.net',
  'tempmail.com',
  'temp-mail.org',
  'temp-mail.io',
  'tempmail.net',
  'tempmailo.com',
  'yopmail.com',
  'yopmail.net',
  'trashmail.com',
  'trashmail.net',
  'getnada.com',
  'nada.email',
  'dispostable.com',
  'mailnesia.com',
  'throwawaymail.com',
  'throwaway.email',
  'fakeinbox.com',
  'fakemail.net',
  'maildrop.cc',
  'mohmal.com',
  'mintemail.com',
  'emailondeck.com',
  'spam4.me',
  'grr.la',
]);

function isValidPassword(pw) {
  return typeof pw === 'string' && pw.length >= 6 && pw.length <= 100;
}

/** Normalize a raw email input into a lowercased, trimmed string (may be invalid). */
function normalizeEmail(raw) {
  return String(raw || '').trim().toLowerCase();
}

function isValidEmail(email) {
  return typeof email === 'string' && email.length > 0 && email.length <= EMAIL_MAX_LEN && EMAIL_RE.test(email);
}

/** True when the email's domain (or a parent domain) is a known throwaway provider. */
function isDisposableEmail(email) {
  const at = email.lastIndexOf('@');
  if (at < 0) return false;
  const domain = email.slice(at + 1);
  if (DISPOSABLE_EMAIL_DOMAINS.has(domain)) return true;
  // Match subdomains (e.g. foo.mailinator.com) against the blocked apex domains.
  const parts = domain.split('.');
  for (let i = 1; i < parts.length - 1; i += 1) {
    if (DISPOSABLE_EMAIL_DOMAINS.has(parts.slice(i).join('.'))) return true;
  }
  return false;
}

/** True when live email delivery is unavailable — used only for server-side console logging. */
function isEmailDevMode() {
  return !String(process.env.RESEND_API_KEY || '').trim() || process.env.NODE_ENV !== 'production';
}

/**
 * Whether the verification code may be returned in the HTTP response.
 * MUST be strictly non-production: if a prod deploy forgets RESEND_API_KEY we must
 * NOT leak codes in the API body (that would collapse the anti-bot-farm email gate).
 */
function isDevCodeExposable() {
  return process.env.NODE_ENV !== 'production';
}

function generateCode() {
  // 6-digit numeric code, zero-padded (000000..999999).
  return String(crypto.randomInt(0, 1000000)).padStart(6, '0');
}

/** Hash a verification code as "sha256$<saltHex>$<hashHex>" (fast; codes are short-lived). */
function hashCode(code) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.createHash('sha256').update(salt).update(String(code)).digest();
  return `sha256$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyCode(code, stored) {
  if (typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'sha256') return false;
  let salt;
  let expected;
  try {
    salt = Buffer.from(parts[1], 'hex');
    expected = Buffer.from(parts[2], 'hex');
  } catch {
    return false;
  }
  if (!salt.length || !expected.length) return false;
  const actual = crypto.createHash('sha256').update(salt).update(String(code)).digest();
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

/** Issue a fresh code on the user object and email it. Returns the plaintext code (for dev-degrade). */
async function issueVerificationCode(user) {
  const code = generateCode();
  user.emailCodeHash = hashCode(code);
  user.emailCodeExpires = Date.now() + CODE_TTL_MS;
  user.emailCodeAttempts = 0;
  user.emailCodeLastSentAt = Date.now();

  // В production сам код в логи НЕ пишем — только факт отправки/сбоя (код в
  // логе = обход email-верификации для любого, кто читает логи). В dev код
  // логируем с пометкой [auth-dev] — иначе локально регистрацию не пройти.
  const isProd = process.env.NODE_ENV === 'production';
  const subject = 'Age of Blood — verification code';
  const text = `Welcome, commander.\n\nYour Age of Blood verification code is: ${code}\n\nIt expires in 15 minutes. If you did not request this, you can ignore this email.`;
  try {
    const result = await sendResendEmail({ to: user.email, subject, text });
    if (!result?.sent) {
      const reason = result?.reason || result?.errorMessage || 'unknown';
      if (isProd) {
        console.log(`✉️  [auth] verification code for ${user.email} NOT sent (delivery skipped: ${reason})`);
      } else {
        console.log(`✉️  [auth-dev] email code for ${user.email}: ${code} (delivery skipped: ${reason})`);
      }
    }
  } catch (e) {
    if (isProd) {
      console.log(`✉️  [auth] verification code for ${user.email} NOT sent (send error: ${e.message})`);
    } else {
      console.log(`✉️  [auth-dev] email code for ${user.email}: ${code} (send error: ${e.message})`);
    }
  }
  if (!isProd && isEmailDevMode()) {
    console.log(`✉️  [auth-dev] verification code for ${user.email}: ${code}`);
  }
  return code;
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scryptAsync(password, salt, KEY_LEN);
  return `scrypt$${salt.toString('hex')}$${key.toString('hex')}`;
}

async function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  let salt;
  let expected;
  try {
    salt = Buffer.from(parts[1], 'hex');
    expected = Buffer.from(parts[2], 'hex');
  } catch {
    return false;
  }
  if (!salt.length || !expected.length) return false;
  const key = await scryptAsync(password, salt, expected.length);
  if (key.length !== expected.length) return false;
  return crypto.timingSafeEqual(key, expected);
}

/** Resolve a userId from a lowercase username via the KV index, falling back to an in-memory scan (local mode). */
async function findUserIdByUsername(deps, lower) {
  const { users, storage } = deps;
  if (storage && storage.useKv && typeof storage.getUserIdByUsername === 'function') {
    try {
      const id = await storage.getUserIdByUsername(lower);
      if (id) return id;
    } catch {
      /* fall through to scan */
    }
  }
  for (const [id, u] of Object.entries(users)) {
    if (u && u.usernameLower === lower) return id;
  }
  return null;
}

/** Resolve a userId from a lowercase email via the KV index, falling back to an in-memory scan (local mode). */
async function findUserIdByEmail(deps, lower) {
  const { users, storage } = deps;
  if (storage && storage.useKv && typeof storage.getUserIdByEmail === 'function') {
    try {
      const id = await storage.getUserIdByEmail(lower);
      if (id) return id;
    } catch {
      /* fall through to scan */
    }
  }
  for (const [id, u] of Object.entries(users)) {
    if (u && u.emailLower === lower) return id;
  }
  return null;
}

function registerAccountRoutes(app, deps) {
  const {
    users,
    ensureUser,
    ensureStarterHeroes,
    publicState,
    signSession,
    saveDataToDisk,
    storage,
  } = deps;

  // ── POST /api/auth/register (public) ──
  // Email is the unique login identity: ONE ACCOUNT PER EMAIL.
  app.post('/api/auth/register', async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      const password = req.body?.password;
      if (!isValidEmail(email)) {
        return res.status(400).json({ error: 'Please enter a valid email address' });
      }
      if (isDisposableEmail(email)) {
        return res.status(400).json({ error: 'Disposable email addresses are not allowed' });
      }
      if (!isValidPassword(password)) {
        return res.status(400).json({ error: 'Password must be 6-100 characters' });
      }

      const existingId = await findUserIdByEmail(deps, email);
      if (existingId) {
        return res.status(409).json({ error: 'Email already registered' });
      }

      const id = await storage.mintPlayerId(Object.keys(users).length);
      const user = ensureUser(id, {});
      ensureStarterHeroes(user);

      user.email = email;
      user.emailLower = email;
      user.passwordHash = await hashPassword(password);
      user.registered = true;
      user.emailVerified = false;
      user.createdAt = user.createdAt || Date.now();

      // Реферал: email-аккаунт создаётся здесь (не в /api/init), поэтому ref ловим тут.
      // Награда рефереру начисляется позже (qualifyReferral при достижении уровня).
      // 1.9.4: существование реферера проверяем и в KV, не только в памяти
      // инстанса — иначе регистрация по реф-ссылке на холодном инстансе молча
      // теряла связь (награда рефереру не начислялась бы никогда).
      const refBy = String(req.body?.ref || '').trim().slice(0, 80);
      if (refBy && refBy !== id) {
        let refExists = !!users[refBy];
        if (!refExists && storage && typeof storage.loadUser === 'function') {
          try { refExists = !!(await storage.loadUser(refBy)); } catch { /* при сбое KV связь не привязываем */ }
        }
        if (refExists) {
          user.referredBy = refBy;
          user.referralPending = true;
        }
      }

      // Send the verification code BEFORE persisting so the code fields are saved.
      const devCode = await issueVerificationCode(user);

      if (storage && typeof storage.setEmailIndex === 'function') {
        try {
          await storage.setEmailIndex(email, id);
        } catch (e) {
          console.error('⚠️  setEmailIndex:', e.message);
        }
      }
      saveDataToDisk(id);

      // No session token yet — the account is inactive until the email is verified.
      const payload = { pendingVerification: true, email };
      if (isDevCodeExposable()) payload.devCode = devCode;
      return res.json(payload);
    } catch (e) {
      console.error('⚠️  /api/auth/register:', e.message);
      return res.status(500).json({ error: 'Registration failed' });
    }
  });

  // ── POST /api/auth/verify (public) ──
  // Confirm a 6-digit code to activate a freshly-registered account.
  app.post('/api/auth/verify', async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      const code = String(req.body?.code || '').trim();
      if (!isValidEmail(email) || !/^\d{6}$/.test(code)) {
        return res.status(400).json({ error: 'Enter the 6-digit code from your email' });
      }

      const id = await findUserIdByEmail(deps, email);
      let user = id ? users[id] : null;
      if (!user && id && storage && storage.useKv && typeof storage.loadUser === 'function') {
        user = await storage.loadUser(id);
        if (user) users[id] = user;
      }
      if (!user) {
        return res.status(400).json({ error: 'Invalid or expired code' });
      }
      if (user.emailVerified) {
        return res.status(400).json({ error: 'Email is already verified' });
      }
      if (!user.emailCodeHash || !user.emailCodeExpires) {
        return res.status(400).json({ error: 'No verification code — please request a new one' });
      }
      if (Date.now() > user.emailCodeExpires) {
        return res.status(410).json({ error: 'Code expired — please request a new one', code: 'CODE_EXPIRED' });
      }
      if ((user.emailCodeAttempts || 0) >= CODE_MAX_ATTEMPTS) {
        return res.status(429).json({ error: 'Too many attempts — please request a new code', code: 'TOO_MANY_ATTEMPTS' });
      }

      if (!verifyCode(code, user.emailCodeHash)) {
        user.emailCodeAttempts = (user.emailCodeAttempts || 0) + 1;
        saveDataToDisk(user.id);
        const remaining = Math.max(0, CODE_MAX_ATTEMPTS - user.emailCodeAttempts);
        if (remaining <= 0) {
          return res.status(429).json({ error: 'Too many attempts — please request a new code', code: 'TOO_MANY_ATTEMPTS' });
        }
        return res.status(400).json({ error: 'Incorrect code', attemptsRemaining: remaining });
      }

      user.emailVerified = true;
      delete user.emailCodeHash;
      delete user.emailCodeExpires;
      delete user.emailCodeAttempts;
      delete user.emailCodeLastSentAt;
      saveDataToDisk(user.id);

      const sessionToken = signSession(user.id, sessionVersionOf(user));
      return res.json({ user: publicState(user), sessionToken, userId: user.id });
    } catch (e) {
      console.error('⚠️  /api/auth/verify:', e.message);
      return res.status(500).json({ error: 'Verification failed' });
    }
  });

  // ── POST /api/auth/resend-code (public) ──
  app.post('/api/auth/resend-code', async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      if (!isValidEmail(email)) {
        return res.status(400).json({ error: 'Please enter a valid email address' });
      }
      const id = await findUserIdByEmail(deps, email);
      let user = id ? users[id] : null;
      if (!user && id && storage && storage.useKv && typeof storage.loadUser === 'function') {
        user = await storage.loadUser(id);
        if (user) users[id] = user;
      }
      // Do not reveal whether the email exists; respond ok either way.
      if (!user || user.emailVerified) {
        return res.json({ ok: true });
      }
      const since = Date.now() - (user.emailCodeLastSentAt || 0);
      if (since < RESEND_COOLDOWN_MS) {
        const retryAfter = Math.ceil((RESEND_COOLDOWN_MS - since) / 1000);
        return res.status(429).json({ error: 'Please wait before requesting another code', retryAfter });
      }

      const devCode = await issueVerificationCode(user);
      saveDataToDisk(user.id);

      const payload = { ok: true };
      if (isDevCodeExposable()) payload.devCode = devCode;
      return res.json(payload);
    } catch (e) {
      console.error('⚠️  /api/auth/resend-code:', e.message);
      return res.status(500).json({ error: 'Could not resend code' });
    }
  });

  // ── POST /api/auth/login (public) ──
  app.post('/api/auth/login', async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      const password = req.body?.password;
      if (!email || typeof password !== 'string') {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      const id = await findUserIdByEmail(deps, email);
      if (!id) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      let user = users[id];
      if (!user && storage && storage.useKv && typeof storage.loadUser === 'function') {
        user = await storage.loadUser(id);
        if (user) users[id] = user;
      }
      if (!user || !(await verifyPassword(password, user.passwordHash))) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }
      if (user.emailVerified === false) {
        return res.status(403).json({ error: 'Please verify your email first', code: 'EMAIL_NOT_VERIFIED' });
      }

      const sessionToken = signSession(id, sessionVersionOf(user));
      return res.json({ user: publicState(user), sessionToken, userId: id });
    } catch (e) {
      console.error('⚠️  /api/auth/login:', e.message);
      return res.status(500).json({ error: 'Login failed' });
    }
  });

  // ── POST /api/auth/set-email (authenticated) ──
  // Email is the unique login — changing it re-checks uniqueness and updates
  // BOTH user.email/emailLower AND the KV email index (delete old key, set new).
  app.post('/api/auth/set-email', async (req, res) => {
    const user = req.gameUser || users[req.authenticatedUserId];
    if (!user) return res.status(401).json({ error: 'Требуется авторизация', code: 'AUTH_REQUIRED' });
    const email = normalizeEmail(req.body?.email);
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address' });
    }

    const previousLower = user.emailLower || null;
    if (email !== previousLower) {
      const existingId = await findUserIdByEmail(deps, email);
      if (existingId && existingId !== user.id) {
        return res.status(409).json({ error: 'Email already registered' });
      }
    }

    user.email = email;
    user.emailLower = email;

    if (storage) {
      try {
        if (typeof storage.setEmailIndex === 'function') {
          await storage.setEmailIndex(email, user.id);
        }
        // Drop the stale index key so the old address frees up (KV mode; no-op locally).
        if (previousLower && previousLower !== email && typeof storage.deleteEmailIndex === 'function') {
          await storage.deleteEmailIndex(previousLower);
        }
      } catch (e) {
        console.error('⚠️  set-email index:', e.message);
      }
    }

    saveDataToDisk(user.id);
    return res.json({ ok: true, user: publicState(user) });
  });

  // ── POST /api/auth/change-password (authenticated) ──
  app.post('/api/auth/change-password', async (req, res) => {
    const user = req.gameUser || users[req.authenticatedUserId];
    if (!user) return res.status(401).json({ error: 'Требуется авторизация', code: 'AUTH_REQUIRED' });
    const oldPassword = req.body?.oldPassword;
    const newPassword = req.body?.newPassword;
    if (typeof oldPassword !== 'string' || !(await verifyPassword(oldPassword, user.passwordHash))) {
      return res.status(401).json({ error: 'Old password is incorrect' });
    }
    if (!isValidPassword(newPassword)) {
      return res.status(400).json({ error: 'Password must be 6-100 characters' });
    }
    user.passwordHash = await hashPassword(newPassword);
    // Changing the password revokes every other outstanding token; re-issue a
    // fresh one so the device that just changed it stays logged in.
    user.sessionVersion = sessionVersionOf(user) + 1;
    saveDataToDisk(user.id);
    const sessionToken = signSession(user.id, sessionVersionOf(user));
    return res.json({ ok: true, sessionToken, userId: user.id });
  });

  // ── POST /api/auth/request-reset (public) — forgot password: email a reset code ──
  app.post('/api/auth/request-reset', async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      if (!isValidEmail(email)) {
        return res.status(400).json({ error: 'Please enter a valid email address' });
      }
      const id = await findUserIdByEmail(deps, email);
      let user = id ? users[id] : null;
      if (!user && id && storage && storage.useKv && typeof storage.loadUser === 'function') {
        user = await storage.loadUser(id);
        if (user) users[id] = user;
      }
      // Never reveal whether the email exists — always respond ok.
      if (!user || !user.registered) {
        return res.json({ ok: true });
      }
      const since = Date.now() - (user.emailCodeLastSentAt || 0);
      if (since < RESEND_COOLDOWN_MS) {
        const retryAfter = Math.ceil((RESEND_COOLDOWN_MS - since) / 1000);
        return res.status(429).json({ error: 'Please wait before requesting another code', retryAfter });
      }
      const devCode = await issueVerificationCode(user);
      saveDataToDisk(user.id);
      const payload = { ok: true };
      if (isDevCodeExposable()) payload.devCode = devCode;
      return res.json(payload);
    } catch (e) {
      console.error('⚠️  /api/auth/request-reset:', e.message);
      return res.status(500).json({ error: 'Could not start password reset' });
    }
  });

  // ── POST /api/auth/reset-password (public) — set a new password with the code ──
  app.post('/api/auth/reset-password', async (req, res) => {
    try {
      const email = normalizeEmail(req.body?.email);
      const code = String(req.body?.code || '').trim();
      const newPassword = req.body?.newPassword;
      if (!isValidEmail(email) || !/^\d{6}$/.test(code)) {
        return res.status(400).json({ error: 'Enter the 6-digit code from your email' });
      }
      if (!isValidPassword(newPassword)) {
        return res.status(400).json({ error: 'Password must be 6-100 characters' });
      }
      const id = await findUserIdByEmail(deps, email);
      let user = id ? users[id] : null;
      if (!user && id && storage && storage.useKv && typeof storage.loadUser === 'function') {
        user = await storage.loadUser(id);
        if (user) users[id] = user;
      }
      if (!user || !user.registered || !user.emailCodeHash || !user.emailCodeExpires) {
        return res.status(400).json({ error: 'Invalid or expired code' });
      }
      if (Date.now() > user.emailCodeExpires) {
        return res.status(410).json({ error: 'Code expired — please request a new one', code: 'CODE_EXPIRED' });
      }
      if ((user.emailCodeAttempts || 0) >= CODE_MAX_ATTEMPTS) {
        return res.status(429).json({ error: 'Too many attempts — please request a new code', code: 'TOO_MANY_ATTEMPTS' });
      }
      if (!verifyCode(code, user.emailCodeHash)) {
        user.emailCodeAttempts = (user.emailCodeAttempts || 0) + 1;
        saveDataToDisk(user.id);
        const remaining = Math.max(0, CODE_MAX_ATTEMPTS - user.emailCodeAttempts);
        if (remaining <= 0) {
          return res.status(429).json({ error: 'Too many attempts — please request a new code', code: 'TOO_MANY_ATTEMPTS' });
        }
        return res.status(400).json({ error: 'Incorrect code', attemptsRemaining: remaining });
      }
      user.passwordHash = await hashPassword(newPassword);
      user.emailVerified = true; // proving the code proves email ownership
      delete user.emailCodeHash;
      delete user.emailCodeExpires;
      delete user.emailCodeAttempts;
      delete user.emailCodeLastSentAt;
      user.sessionVersion = sessionVersionOf(user) + 1; // revoke every old token
      saveDataToDisk(user.id);
      const sessionToken = signSession(user.id, sessionVersionOf(user));
      return res.json({ user: publicState(user), sessionToken, userId: user.id });
    } catch (e) {
      console.error('⚠️  /api/auth/reset-password:', e.message);
      return res.status(500).json({ error: 'Could not reset password' });
    }
  });

  // ── POST /api/auth/logout (authenticated) ──
  // Ends the server session by bumping sessionVersion — the current token (and any
  // other device's) stops verifying. Progress and purchases are untouched.
  app.post('/api/auth/logout', (req, res) => {
    const user = req.gameUser || users[req.authenticatedUserId];
    if (!user) return res.status(401).json({ error: 'Требуется авторизация', code: 'AUTH_REQUIRED' });
    user.sessionVersion = sessionVersionOf(user) + 1;
    saveDataToDisk(user.id);
    return res.json({ ok: true });
  });

  // ── POST /api/auth/attach-credentials (authenticated) — migrate guest → email/pw ──
  // A guest secures its account by adding an email + password. SAME account, SAME id,
  // SAME progress — nothing is merged, transferred, or matched by wallet.
  app.post('/api/auth/attach-credentials', async (req, res) => {
    try {
      const user = req.gameUser || users[req.authenticatedUserId];
      if (!user) return res.status(401).json({ error: 'Требуется авторизация', code: 'AUTH_REQUIRED' });
      if (user.registered) {
        return res.status(409).json({ error: 'Account already has a login', code: 'ALREADY_REGISTERED' });
      }
      const email = normalizeEmail(req.body?.email);
      const password = req.body?.password;
      if (!isValidEmail(email)) return res.status(400).json({ error: 'Please enter a valid email address' });
      if (isDisposableEmail(email)) return res.status(400).json({ error: 'Disposable email addresses are not allowed' });
      if (!isValidPassword(password)) return res.status(400).json({ error: 'Password must be 6-100 characters' });
      const existingId = await findUserIdByEmail(deps, email);
      if (existingId && existingId !== user.id) {
        return res.status(409).json({ error: 'Email already registered' });
      }
      user.email = email;
      user.emailLower = email;
      user.passwordHash = await hashPassword(password);
      user.registered = true;
      user.emailVerified = false;
      user.createdAt = user.createdAt || Date.now();
      const devCode = await issueVerificationCode(user);
      if (storage && typeof storage.setEmailIndex === 'function') {
        try { await storage.setEmailIndex(email, user.id); } catch (e) { console.error('⚠️  setEmailIndex:', e.message); }
      }
      saveDataToDisk(user.id);
      const payload = { pendingVerification: true, email };
      if (isDevCodeExposable()) payload.devCode = devCode;
      return res.json(payload);
    } catch (e) {
      console.error('⚠️  /api/auth/attach-credentials:', e.message);
      return res.status(500).json({ error: 'Could not attach credentials' });
    }
  });

  // NB: POST /api/profile/avatar lives in server.js — it handles BOTH a custom
  // data-URL image and a hero-portrait templateId. A duplicate here used to
  // register first and shadow it, breaking hero-portrait selection. Removed.
}

module.exports = {
  registerAccountRoutes,
  hashPassword,
  verifyPassword,
  issueVerificationCode,
  USERNAME_RE,
  EMAIL_RE,
};
