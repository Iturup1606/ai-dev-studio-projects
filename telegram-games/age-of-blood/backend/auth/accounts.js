// ============================================================
//  Username + password ACCOUNT system.
//  Passwords are hashed with Node's built-in crypto.scrypt (async).
//  Stored format: "scrypt$<saltHex>$<keyHex>". Never plaintext.
//  No external dependencies.
// ============================================================
const crypto = require('crypto');
const { promisify } = require('util');

const scryptAsync = promisify(crypto.scrypt);

const USERNAME_RE = /^[a-zA-Z0-9_]{3,20}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const AVATAR_DATA_URL_RE = /^data:image\/(png|jpeg|webp);base64,/;
const AVATAR_MAX_CHARS = 60000; // ≈45KB
const KEY_LEN = 64;

function isValidPassword(pw) {
  return typeof pw === 'string' && pw.length >= 6 && pw.length <= 100;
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
  app.post('/api/auth/register', async (req, res) => {
    try {
      const username = String(req.body?.username || '');
      const password = req.body?.password;
      if (!USERNAME_RE.test(username)) {
        return res.status(400).json({ error: 'Username must be 3-20 chars: letters, digits, underscore' });
      }
      if (!isValidPassword(password)) {
        return res.status(400).json({ error: 'Password must be 6-100 characters' });
      }
      const lower = username.toLowerCase();

      const existingId = await findUserIdByUsername(deps, lower);
      if (existingId) {
        return res.status(409).json({ error: 'Username already taken' });
      }

      const id = await storage.mintPlayerId(Object.keys(users).length);
      const user = ensureUser(id, { first_name: username });
      ensureStarterHeroes(user);

      user.username = username;
      user.usernameLower = lower;
      user.passwordHash = await hashPassword(password);
      user.registered = true;
      user.createdAt = user.createdAt || Date.now();

      if (storage && typeof storage.setUsernameIndex === 'function') {
        try {
          await storage.setUsernameIndex(lower, id);
        } catch (e) {
          console.error('⚠️  setUsernameIndex:', e.message);
        }
      }
      saveDataToDisk(id);

      const sessionToken = signSession(id);
      return res.json({ user: publicState(user), sessionToken, userId: id });
    } catch (e) {
      console.error('⚠️  /api/auth/register:', e.message);
      return res.status(500).json({ error: 'Registration failed' });
    }
  });

  // ── POST /api/auth/login (public) ──
  app.post('/api/auth/login', async (req, res) => {
    try {
      const username = String(req.body?.username || '');
      const password = req.body?.password;
      if (!username || typeof password !== 'string') {
        return res.status(401).json({ error: 'Invalid username or password' });
      }
      const lower = username.toLowerCase();

      const id = await findUserIdByUsername(deps, lower);
      if (!id) {
        return res.status(401).json({ error: 'Invalid username or password' });
      }

      let user = users[id];
      if (!user && storage && storage.useKv && typeof storage.loadUser === 'function') {
        user = await storage.loadUser(id);
        if (user) users[id] = user;
      }
      if (!user || !(await verifyPassword(password, user.passwordHash))) {
        return res.status(401).json({ error: 'Invalid username or password' });
      }

      const sessionToken = signSession(id);
      return res.json({ user: publicState(user), sessionToken, userId: id });
    } catch (e) {
      console.error('⚠️  /api/auth/login:', e.message);
      return res.status(500).json({ error: 'Login failed' });
    }
  });

  // ── POST /api/auth/set-email (authenticated) ──
  app.post('/api/auth/set-email', async (req, res) => {
    const user = req.gameUser || users[req.authenticatedUserId];
    if (!user) return res.status(401).json({ error: 'Требуется авторизация', code: 'AUTH_REQUIRED' });
    const email = String(req.body?.email || '');
    if (!EMAIL_RE.test(email) || email.length > 254) {
      return res.status(400).json({ error: 'Invalid email address' });
    }
    user.email = email;
    saveDataToDisk(user.id);
    return res.json({ ok: true });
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
    saveDataToDisk(user.id);
    return res.json({ ok: true });
  });

  // ── POST /api/profile/avatar (authenticated) ──
  app.post('/api/profile/avatar', (req, res) => {
    const user = req.gameUser || users[req.authenticatedUserId];
    if (!user) return res.status(401).json({ error: 'Требуется авторизация', code: 'AUTH_REQUIRED' });
    const image = req.body?.image;
    if (typeof image !== 'string' || !AVATAR_DATA_URL_RE.test(image) || image.length > AVATAR_MAX_CHARS) {
      return res.status(400).json({ error: 'Avatar must be a data URL (png/jpeg/webp) under 45KB' });
    }
    user.avatarImage = image;
    saveDataToDisk(user.id);
    return res.json({ ok: true });
  });
}

module.exports = {
  registerAccountRoutes,
  hashPassword,
  verifyPassword,
  USERNAME_RE,
  EMAIL_RE,
};
