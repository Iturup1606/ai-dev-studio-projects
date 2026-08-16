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

  // Списку друзей Рё поиску нужны только id/ник/аватар/мощь — это карточка
  // (~350 Р‘ против ~85 КБ профиля). При отсутствии индекса карточек падаем на
  // полные профили: карточка производная, потерять игрока она не может.
  // Свежие in-memory профили накрываем сверху — их данные новее карточки.
  async function playerDirectory() {
    const cards = await loadPlayerCards(storage);
    if (!cards) return allUsers();
    return { ...cards, ...users };
  }

  // Load a target that may not be in this instance's memory (KV), and cache it
  // into `users` so saveDataToDisk(...) persists the mutation.
  // 1.5.8 (баг «не добавляются друзья»): ВСЕГДА перезагружаем цель из KV, Р° не
  // отдаём закэшированный users[id] со устаревшей версией — иначе CAS-сохранение
  // цели (saveUser по _storageVersion) конфликтует Рё запрос дружбы падает.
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

  // Карточка (компактный индекс) или полный профиль — оба варианта попадают РІ
  // publicPlayer/поиск, поэтому читаем поля через эти адаптеры.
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
    // Своё соц-состояние берём из ПРОФИ?ЛЯ (РІ карточке его нет).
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
    if (!target || isTestAccount(target.id)) return res.status(404).json({ error: 'Игрок не найден' });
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
