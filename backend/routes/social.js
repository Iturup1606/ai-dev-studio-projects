/**
 * Social API routes вЂ” world chat, friends, friend requests, direct messages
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

const { loadPlayerCards } = require('../player-cards');

function registerSocialRoutes(app, deps) {
  const { users, publicState, saveDataToDisk, storage, heroPower } = deps;

  // Full player map across serverless instances (KV index + fresh in-memory).
  async function allUsers() {
    try {
      const all = storage ? await storage.loadAllUsers() : null;
      if (all) return { ...all, ...users };
    } catch (e) {
      console.error('вљ пёЏ  loadAllUsers social:', e.message);
    }
    return users;
  }

  // РЎРїРёСЃРєСѓ РґСЂСѓР·РµР№ Рё РїРѕРёСЃРєСѓ РЅСѓР¶РЅС‹ С‚РѕР»СЊРєРѕ id/РЅРёРє/Р°РІР°С‚Р°СЂ/РјРѕС‰СЊ вЂ” СЌС‚Рѕ РєР°СЂС‚РѕС‡РєР°
  // (~350 Р‘ РїСЂРѕС‚РёРІ ~85 РљР‘ РїСЂРѕС„РёР»СЏ). РџСЂРё РѕС‚СЃСѓС‚СЃС‚РІРёРё РёРЅРґРµРєСЃР° РєР°СЂС‚РѕС‡РµРє РїР°РґР°РµРј РЅР°
  // РїРѕР»РЅС‹Рµ РїСЂРѕС„РёР»Рё: РєР°СЂС‚РѕС‡РєР° РїСЂРѕРёР·РІРѕРґРЅР°СЏ, РїРѕС‚РµСЂСЏС‚СЊ РёРіСЂРѕРєР° РѕРЅР° РЅРµ РјРѕР¶РµС‚.
  // РЎРІРµР¶РёРµ in-memory РїСЂРѕС„РёР»Рё РЅР°РєСЂС‹РІР°РµРј СЃРІРµСЂС…Сѓ вЂ” РёС… РґР°РЅРЅС‹Рµ РЅРѕРІРµРµ РєР°СЂС‚РѕС‡РєРё.
  async function playerDirectory() {
    const cards = await loadPlayerCards(storage);
    if (!cards) return allUsers();
    return { ...cards, ...users };
  }

  // Load a target that may not be in this instance's memory (KV), and cache it
  // into `users` so saveDataToDisk(...) persists the mutation.
  // 1.5.8 (Р±Р°Рі В«РЅРµ РґРѕР±Р°РІР»СЏСЋС‚СЃСЏ РґСЂСѓР·СЊСЏВ»): Р’РЎР•Р“Р”Рђ РїРµСЂРµР·Р°РіСЂСѓР¶Р°РµРј С†РµР»СЊ РёР· KV, Р° РЅРµ
  // РѕС‚РґР°С‘Рј Р·Р°РєСЌС€РёСЂРѕРІР°РЅРЅС‹Р№ users[id] СЃРѕ СѓСЃС‚Р°СЂРµРІС€РµР№ РІРµСЂСЃРёРµР№ вЂ” РёРЅР°С‡Рµ CAS-СЃРѕС…СЂР°РЅРµРЅРёРµ
  // С†РµР»Рё (saveUser РїРѕ _storageVersion) РєРѕРЅС„Р»РёРєС‚СѓРµС‚ Рё Р·Р°РїСЂРѕСЃ РґСЂСѓР¶Р±С‹ РїР°РґР°РµС‚.
  async function loadTarget(id) {
    if (!id) return null;
    if (storage && storage.loadUser) {
      try {
        const u = await storage.loadUser(id);
        if (u) { users[id] = u; return u; }
      } catch (e) {
        console.error('вљ пёЏ  loadTarget social:', e.message);
      }
    }
    return users[id] || null;
  }

  // РљР°СЂС‚РѕС‡РєР° (РєРѕРјРїР°РєС‚РЅС‹Р№ РёРЅРґРµРєСЃ) РёР»Рё РїРѕР»РЅС‹Р№ РїСЂРѕС„РёР»СЊ вЂ” РѕР±Р° РІР°СЂРёР°РЅС‚Р° РїРѕРїР°РґР°СЋС‚ РІ
  // publicPlayer/РїРѕРёСЃРє, РїРѕСЌС‚РѕРјСѓ С‡РёС‚Р°РµРј РїРѕР»СЏ С‡РµСЂРµР· СЌС‚Рё Р°РґР°РїС‚РµСЂС‹.
  const isCard = (u) => !!u && u.heroesCount !== undefined && u.name !== undefined;
  const powerOf = (u) => {
    if (isCard(u)) return Number(u.power || 0);
    try { return heroPower(u); } catch { return 0; }
  };
  const nameOf = (u) => (isCard(u) ? u.name : displayLordName(u));
  const avatarOf = (u) => (isCard(u) ? (u.avatar || null) : effectiveLordAvatarId(u));
  const heroCountOf = (u) => (isCard(u) ? Number(u.heroesCount || 0) : (u.heroes || []).length);
  const metaOf = (u) => ({ name: displayLordName(u), avatar: effectiveLordAvatarId(u) });

  function publicPlayer(u) {
    return {
      id: u.id,
      firstName: nameOf(u),
      lordAvatarTemplateId: avatarOf(u),
      power: powerOf(u),
    };
  }

  function friendsPayload(user, all) {
    const toPub = (id) => {
      const u = all[id] || users[id];
      return u ? publicPlayer(u) : { id, firstName: 'Р›РѕСЂРґ', lordAvatarTemplateId: null, power: 0 };
    };
    const s = social.ensureSocial(user);
    return {
      friends: s.friends.map(toPub),
      reqIn: s.reqIn.map(toPub),
      reqOut: s.reqOut.map(toPub),
    };
  }

  const caller = (req) => req.gameUser || users[req.body?.userId] || users[req.params?.userId] || null;

  // в”Ђв”Ђ World chat в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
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
    if (tooFast('world', user.id)) return res.status(429).json({ error: 'РЎР»РёС€РєРѕРј С‡Р°СЃС‚Рѕ вЂ” РїРѕРґРѕР¶РґРёС‚Рµ РїР°СЂСѓ СЃРµРєСѓРЅРґ' });
    const text = social.cleanChatText(req.body?.text);
    if (!text) return res.status(400).json({ error: 'РџСѓСЃС‚РѕРµ СЃРѕРѕР±С‰РµРЅРёРµ' });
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

  /**
   * Публичный профиль игрока: кто это, насколько силён и КЕМ воюет (1.9.40).
   *
   * Запрос игрока: из чата можно было только написать или пожаловаться —
   * посмотреть, кто перед тобой, было нельзя. Отдаём ровно то, что и так видно
   * в бою и рейтинге: имя, уровень, мощь, альянс и состав отряда. Ничего
   * приватного: ни почты, ни ресурсов, ни покупок.
   */
  app.get('/api/players/profile/:targetId', async (req, res) => {
    const targetId = String(req.params.targetId || '');
    if (!targetId) return res.status(400).json({ error: 'targetId required' });
    const target = users[targetId] || await loadTarget(targetId);
    if (!target) return res.status(404).json({ error: 'not found', code: 'PLAYER_NOT_FOUND' });

    const { displayLordName } = require('../lord-name');
    const uids = Array.isArray(target.battleTeam) ? target.battleTeam : [];
    const byUid = new Map((target.heroes || []).map((h) => [h.uid, h]));
    // Порядок — как в строю: первый слот стоит передним (см. formation.js).
    const squad = uids.map((uid) => byUid.get(uid)).filter(Boolean).map((h) => ({
      uid: h.uid,
      templateId: h.templateId,
      name: h.name,
      level: h.level || 1,
      stars: h.stars || 1,
      rarity: h.rarity || null,
    }));

    let power = 0;
    try { power = Math.round(Number(heroPower(target)) || 0); } catch { power = 0; }

    res.json({
      userId: target.id,
      name: displayLordName(target),
      lordLevel: target.lordLevel || 1,
      power,
      wins: target.wins || 0,
      losses: target.losses || 0,
      guildId: target.guildId || null,
      avatar: effectiveLordAvatarId(target),
      heroesCount: (target.heroes || []).length,
      squad,
    });
  });

  // в”Ђв”Ђ Player search в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  app.get('/api/players/search', async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase().slice(0, 40);
    const selfId = String(req.query.userId || '');
    if (q.length < 2) return res.json({ players: [] });
    const all = await playerDirectory();
    // РЎРІРѕС‘ СЃРѕС†-СЃРѕСЃС‚РѕСЏРЅРёРµ Р±РµСЂС‘Рј РёР· РџР РћР¤РР›РЇ (РІ РєР°СЂС‚РѕС‡РєРµ РµРіРѕ РЅРµС‚).
    const self = users[selfId] || (await loadTarget(selfId));
    const s = self ? social.ensureSocial(self) : { friends: [], reqIn: [], reqOut: [] };
    const rel = (id) => {
      if (s.friends.includes(id)) return 'friend';
      if (s.reqOut.includes(id)) return 'reqOut';
      if (s.reqIn.includes(id)) return 'reqIn';
      return 'none';
    };
    const rows = Object.values(all)
      .filter((u) => u && u.id && u.id !== selfId && !isTestAccount(u.id) && heroCountOf(u) > 0)
      .filter((u) => {
        const name = String(nameOf(u) || '').toLowerCase();
        return name.includes(q) || u.id.toLowerCase() === q;
      })
      .sort((a, b) => powerOf(b) - powerOf(a))
      .slice(0, 20)
      .map((u) => ({ ...publicPlayer(u), rel: rel(u.id) }));
    res.json({ players: rows });
  });

  // в”Ђв”Ђ Friends в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  app.get('/api/friends/:userId', async (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
    res.json(friendsPayload(user, await playerDirectory()));
  });

  app.post('/api/friends/request', async (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
    const target = await loadTarget(req.body?.targetId);
    if (!target || isTestAccount(target.id)) return res.status(404).json({ error: 'РРіСЂРѕРє РЅРµ РЅР°Р№РґРµРЅ' });
    const r = social.sendFriendRequest(user, target);
    if (!r.ok) return res.status(400).json({ error: r.error });
    saveDataToDisk(user.id, target.id);
    res.json({ status: r.status, ...friendsPayload(user, await playerDirectory()) });
  });

  app.post('/api/friends/accept', async (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
    const target = await loadTarget(req.body?.targetId);
    const r = social.acceptFriendRequest(user, req.body?.targetId, target);
    if (!r.ok) return res.status(400).json({ error: r.error });
    saveDataToDisk(user.id, ...(target ? [target.id] : []));
    res.json(friendsPayload(user, await playerDirectory()));
  });

  app.post('/api/friends/decline', async (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
    const target = await loadTarget(req.body?.targetId);
    social.declineFriendRequest(user, req.body?.targetId, target);
    saveDataToDisk(user.id, ...(target ? [target.id] : []));
    res.json(friendsPayload(user, await playerDirectory()));
  });

  app.post('/api/friends/remove', async (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
    const target = await loadTarget(req.body?.targetId);
    social.removeFriend(user, req.body?.targetId, target);
    saveDataToDisk(user.id, ...(target ? [target.id] : []));
    res.json(friendsPayload(user, await playerDirectory()));
  });

  // в”Ђв”Ђ Direct messages в”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђв”Ђ
  app.get('/api/dm/:userId', async (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
    const all = await playerDirectory();
    const meta = (id) => {
      const u = all[id] || users[id];
      return u ? { name: nameOf(u), avatar: avatarOf(u) } : {};
    };
    res.json({ threads: social.publicDmThreads(user, meta) });
  });

  app.get('/api/dm/thread/:userId/:otherId', async (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
    const otherId = req.params.otherId;
    social.markDmRead(user, otherId);
    saveDataToDisk(user.id);
    const all = await playerDirectory();
    const ou = all[otherId] || users[otherId];
    res.json({
      messages: social.publicDmMessages(user, otherId),
      other: ou ? publicPlayer(ou) : { id: otherId, firstName: 'Р›РѕСЂРґ', lordAvatarTemplateId: null, power: 0 },
    });
  });

  app.post('/api/dm/send', async (req, res) => {
    const user = caller(req);
    if (!user) return res.status(404).json({ error: 'not found' });
    if (tooFast('dm', user.id)) return res.status(429).json({ error: 'РЎР»РёС€РєРѕРј С‡Р°СЃС‚Рѕ вЂ” РїРѕРґРѕР¶РґРёС‚Рµ' });
    const target = await loadTarget(req.body?.targetId);
    if (!target || isTestAccount(target.id)) return res.status(404).json({ error: 'РРіСЂРѕРє РЅРµ РЅР°Р№РґРµРЅ' });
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
