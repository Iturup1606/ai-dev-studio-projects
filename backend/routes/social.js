/**
 * Social API routes — world chat, friends, friend requests, direct messages
 * and player search. Domain logic lives in ../social.js; world chat lives in
 * the storage layer (shared Redis list). All reads are the caller's own user
 * object (no cross-instance fan-out) except player search + name resolution,
 * which use the KV-merged all-users map like the leaderboard.
 */
const social = require('../social');
const { displayLordName } = require('../lord-name');
const { effectiveLordAvatarId } = require('../leaderboards');
const { isTestAccount } = require('../guest-auth');

// Best-effort per-instance send cooldowns (ms). Cheap spam guard; the real cap
// is message-length + trimming. Not authoritative across serverless instances.
const COOLDOWN = { world: 1500, dm: 700 };
const lastSendAt = new Map(); // `${kind}:${userId}` -> timestamp

function tooFast(kind, userId) {
  const key = `${kind}:${userId}`;
  const now = Date.now();
  const prev = lastSendAt.get(key) || 0;
  if (now - prev < COOLDOWN[kind]) return true;
  lastSendAt.set(key, now);
  return false;
}

function registerSocialRoutes(app, deps) {
  const { users, publicState, saveDataToDisk, storage, heroPower } = deps;

  // Full player map across serverless instances (KV index + fresh in-memory).
  async function allUsers() {
    try {
      const all = storage ? await storage.loadAllUsers() : null;
      if (all) return { ...all, ...users };
    } catch (e) {
      console.error('⚠️  loadAllUsers social:', e.message);
    }
    return users;
  }

  // Load a target that may not be in this instance's memory (KV), and cache it
  // into `users` so saveDataToDisk(...) persists the mutation.
  // 1.5.8 (баг «не добавляются друзья»): ВСЕГДА перезагружаем цель из KV, а не
  // отдаём закэшированный users[id] со устаревшей версией — иначе CAS-сохранение
  // цели (saveUser по _storageVersion) конфликтует и запрос дружбы падает.
  async function loadTarget(id) {
    if (!id) return null;
    if (storage && storage.loadUser) {
      try {
        const u = await storage.loadUser(id);
        if (u) { users[id] = u; return u; }
      } catch (e) {
        console.error('⚠️  loadTarget social:', e.message);
      }
    }
    return users[id] || null;
  }

  const powerOf = (u) => { try { return heroPower(u); } catch { return 0; } };
  const metaOf = (u) => ({ name: displayLordName(u), avatar: effectiveLordAvatarId(u) });

  function publicPlayer(u) {
    return {
      id: u.id,
      firstName: displayLordName(u),
      lordAvatarTemplateId: effectiveLordAvatarId(u),
      power: powerOf(u),
    };
  }

  function friendsPayload(user, all) {
    const toPub = (id) => {
      const u = all[id] || users[id];
      return u ? publicPlayer(u) : { id, firstName: 'Лорд', lordAvatarTemplateId: null, power: 0 };
    };
    const s = social.ensureSocial(user);
    return {
      friends: s.friends.map(toPub),
      reqIn: s.reqIn.map(toPub),
      reqOut: s.reqOut.map(toPub),
    };
  }

  const caller = (req) => req.gameUser || users[req.body?.userId] || users[req.params?.userId] || null;

  // ── World chat ──────────────────────────────────────────────────────────
  app.get('/api/world-chat', async (_req, res) => {
    try {
      const messages = await storage.loadWorldChatMessages(50);
      res.json({ messages });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  app.post('/api/world-chat/send', async (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
    if (tooFast('world', user.id)) return res.status(429).json({ error: 'Слишком часто — подождите пару секунд' });
    const text = social.cleanChatText(req.body?.text);
    if (!text) return res.status(400).json({ error: 'Пустое сообщение' });
    const msg = {
      id: `w_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      userId: user.id,
      userName: displayLordName(user),
      avatar: effectiveLordAvatarId(user),
      text,
      at: Date.now(),
    };
    try {
      await storage.pushWorldChatMessage(msg);
      const messages = await storage.loadWorldChatMessages(50);
      res.json({ message: msg, messages });
    } catch (e) {
      res.status(500).json({ error: e.message });
    }
  });

  // ── Player search ───────────────────────────────────────────────────────
  app.get('/api/players/search', async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase().slice(0, 40);
    const selfId = String(req.query.userId || '');
    if (q.length < 2) return res.json({ players: [] });
    const all = await allUsers();
    const self = users[selfId] || all[selfId] || null;
    const s = self ? social.ensureSocial(self) : { friends: [], reqIn: [], reqOut: [] };
    const rel = (id) => {
      if (s.friends.includes(id)) return 'friend';
      if (s.reqOut.includes(id)) return 'reqOut';
      if (s.reqIn.includes(id)) return 'reqIn';
      return 'none';
    };
    const rows = Object.values(all)
      .filter((u) => u && u.id && u.id !== selfId && !isTestAccount(u.id) && (u.heroes || []).length > 0)
      .filter((u) => {
        const name = displayLordName(u).toLowerCase();
        return name.includes(q) || u.id.toLowerCase() === q;
      })
      .sort((a, b) => powerOf(b) - powerOf(a))
      .slice(0, 20)
      .map((u) => ({ ...publicPlayer(u), rel: rel(u.id) }));
    res.json({ players: rows });
  });

  // ── Friends ─────────────────────────────────────────────────────────────
  app.get('/api/friends/:userId', async (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
    res.json(friendsPayload(user, await allUsers()));
  });

  app.post('/api/friends/request', async (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
    const target = await loadTarget(req.body?.targetId);
    if (!target || isTestAccount(target.id)) return res.status(404).json({ error: 'Игрок не найден' });
    const r = social.sendFriendRequest(user, target);
    if (!r.ok) return res.status(400).json({ error: r.error });
    saveDataToDisk(user.id, target.id);
    res.json({ status: r.status, ...friendsPayload(user, await allUsers()) });
  });

  app.post('/api/friends/accept', async (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
    const target = await loadTarget(req.body?.targetId);
    const r = social.acceptFriendRequest(user, req.body?.targetId, target);
    if (!r.ok) return res.status(400).json({ error: r.error });
    saveDataToDisk(user.id, ...(target ? [target.id] : []));
    res.json(friendsPayload(user, await allUsers()));
  });

  app.post('/api/friends/decline', async (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
    const target = await loadTarget(req.body?.targetId);
    social.declineFriendRequest(user, req.body?.targetId, target);
    saveDataToDisk(user.id, ...(target ? [target.id] : []));
    res.json(friendsPayload(user, await allUsers()));
  });

  app.post('/api/friends/remove', async (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
    const target = await loadTarget(req.body?.targetId);
    social.removeFriend(user, req.body?.targetId, target);
    saveDataToDisk(user.id, ...(target ? [target.id] : []));
    res.json(friendsPayload(user, await allUsers()));
  });

  // ── Direct messages ───────────────────────────────────────────────────────
  app.get('/api/dm/:userId', async (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
    const all = await allUsers();
    const meta = (id) => {
      const u = all[id] || users[id];
      return u ? { name: displayLordName(u), avatar: effectiveLordAvatarId(u) } : {};
    };
    res.json({ threads: social.publicDmThreads(user, meta) });
  });

  app.get('/api/dm/thread/:userId/:otherId', async (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
    const otherId = req.params.otherId;
    social.markDmRead(user, otherId);
    saveDataToDisk(user.id);
    const all = await allUsers();
    const ou = all[otherId] || users[otherId];
    res.json({
      messages: social.publicDmMessages(user, otherId),
      other: ou ? publicPlayer(ou) : { id: otherId, firstName: 'Лорд', lordAvatarTemplateId: null, power: 0 },
    });
  });

  app.post('/api/dm/send', async (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
    if (tooFast('dm', user.id)) return res.status(429).json({ error: 'Слишком часто — подождите' });
    const target = await loadTarget(req.body?.targetId);
    if (!target || isTestAccount(target.id)) return res.status(404).json({ error: 'Игрок не найден' });
    const r = social.appendDm(user, target, req.body?.text, {
      fromMeta: metaOf(user),
      toMeta: metaOf(target),
    });
    if (!r.ok) return res.status(400).json({ error: r.error });
    saveDataToDisk(user.id, target.id);
    res.json({
      message: r.message,
      messages: social.publicDmMessages(user, target.id),
      other: publicPlayer(target),
    });
  });
}

module.exports = { registerSocialRoutes };
