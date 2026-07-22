/**
 * Social system — friends, friend requests, direct messages (DMs) and the
 * world-chat message shape. Pure logic (no Express, no storage) so it can be
 * unit-tested; the route layer in routes/social.js wires it to the app.
 *
 * Friends + DMs live on the user object (`user.social`) and persist through the
 * existing per-player save (saveUser CAS / local file). World chat is a shared
 * stream handled in storage.js (Redis list), not here.
 */

const MAX_FRIENDS = 100;
const MAX_REQUESTS = 100;
const MAX_DM_THREADS = 60;
const MAX_DM_MESSAGES = 60;
const MAX_TEXT = 280;

// Minimal profanity guard (ru + en). Not exhaustive — a light courtesy filter,
// not a security control. Case-insensitive substring match.
const PROFANITY = [
  'сука', 'блядь', 'бляд', 'хуй', 'хуя', 'пизда', 'пизд', 'ебать', 'еба', 'ебан',
  'мудак', 'гандон', 'долбоёб', 'долбоеб', 'нахуй', 'уебок', 'уёбок',
  'fuck', 'shit', 'bitch', 'asshole', 'cunt', 'faggot', 'nigger',
];
const PROFANITY_RE = new RegExp(
  `(${PROFANITY.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`,
  'giu',
);

function censor(text) {
  return text.replace(PROFANITY_RE, (m) => '*'.repeat(m.length));
}

/** Sanitize a chat/DM message: strip control chars, collapse space, cap, censor. */
function cleanChatText(value, maxLength = MAX_TEXT) {
  const stripped = String(value == null ? '' : value)
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
  return censor(stripped);
}

function ensureSocial(user) {
  if (!user.social || typeof user.social !== 'object') user.social = {};
  const s = user.social;
  if (!Array.isArray(s.friends)) s.friends = [];
  if (!Array.isArray(s.reqIn)) s.reqIn = [];
  if (!Array.isArray(s.reqOut)) s.reqOut = [];
  if (!s.dms || typeof s.dms !== 'object') s.dms = {};
  return s;
}

const without = (arr, id) => arr.filter((x) => x !== id);
const uniqPush = (arr, id) => (arr.includes(id) ? arr : [...arr, id]);

function areFriends(user, otherId) {
  return ensureSocial(user).friends.includes(otherId);
}

/**
 * Send (or auto-accept) a friend request from `from` → `to`.
 * Mutates both user objects. Returns { ok, status, error }.
 * status: 'requested' | 'accepted' (mutual).
 */
function sendFriendRequest(from, to) {
  if (!from || !to) return { ok: false, error: 'not found' };
  if (from.id === to.id) return { ok: false, error: 'Нельзя добавить себя' };
  const a = ensureSocial(from);
  const b = ensureSocial(to);
  if (a.friends.includes(to.id)) return { ok: false, error: 'Уже в друзьях' };
  if (a.friends.length >= MAX_FRIENDS) return { ok: false, error: 'Список друзей заполнен' };
  if (b.friends.length >= MAX_FRIENDS) return { ok: false, error: 'У игрока список друзей заполнен' };

  // Mutual → they already requested you: auto-accept.
  if (a.reqIn.includes(to.id) || b.reqOut.includes(from.id)) {
    a.reqIn = without(a.reqIn, to.id);
    a.reqOut = without(a.reqOut, to.id);
    b.reqIn = without(b.reqIn, from.id);
    b.reqOut = without(b.reqOut, from.id);
    a.friends = uniqPush(a.friends, to.id);
    b.friends = uniqPush(b.friends, from.id);
    return { ok: true, status: 'accepted' };
  }

  if (a.reqOut.includes(to.id)) return { ok: false, error: 'Запрос уже отправлен' };
  if (a.reqOut.length >= MAX_REQUESTS || b.reqIn.length >= MAX_REQUESTS) {
    return { ok: false, error: 'Слишком много запросов' };
  }
  a.reqOut = uniqPush(a.reqOut, to.id);
  b.reqIn = uniqPush(b.reqIn, from.id);
  return { ok: true, status: 'requested' };
}

/** Accept an incoming request on `user` from `otherId`. Mutates both. */
function acceptFriendRequest(user, otherId, other) {
  const a = ensureSocial(user);
  if (!a.reqIn.includes(otherId)) return { ok: false, error: 'Нет такого запроса' };
  if (a.friends.length >= MAX_FRIENDS) return { ok: false, error: 'Список друзей заполнен' };
  a.reqIn = without(a.reqIn, otherId);
  a.reqOut = without(a.reqOut, otherId);
  a.friends = uniqPush(a.friends, otherId);
  if (other) {
    const b = ensureSocial(other);
    b.reqOut = without(b.reqOut, user.id);
    b.reqIn = without(b.reqIn, user.id);
    b.friends = uniqPush(b.friends, user.id);
  }
  return { ok: true };
}

/** Decline an incoming request (or cancel an outgoing one) — symmetric cleanup. */
function declineFriendRequest(user, otherId, other) {
  const a = ensureSocial(user);
  a.reqIn = without(a.reqIn, otherId);
  a.reqOut = without(a.reqOut, otherId);
  if (other) {
    const b = ensureSocial(other);
    b.reqOut = without(b.reqOut, user.id);
    b.reqIn = without(b.reqIn, user.id);
  }
  return { ok: true };
}

/** Remove an existing friendship on both sides. */
function removeFriend(user, otherId, other) {
  const a = ensureSocial(user);
  a.friends = without(a.friends, otherId);
  if (other) {
    const b = ensureSocial(other);
    b.friends = without(b.friends, user.id);
  }
  return { ok: true };
}

function newMessageId() {
  return `dm_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

function ensureThread(social, otherId, meta = {}) {
  let t = social.dms[otherId];
  if (!t || typeof t !== 'object') {
    t = { name: '', avatar: null, messages: [], lastReadAt: 0 };
    social.dms[otherId] = t;
  }
  if (!Array.isArray(t.messages)) t.messages = [];
  if (meta.name) t.name = meta.name;
  if (meta.avatar) t.avatar = meta.avatar;
  return t;
}

function trimThreads(social) {
  const ids = Object.keys(social.dms);
  if (ids.length <= MAX_DM_THREADS) return;
  const lastAt = (id) => {
    const m = social.dms[id].messages;
    return m.length ? m[m.length - 1].at : 0;
  };
  ids.sort((x, y) => lastAt(y) - lastAt(x))
    .slice(MAX_DM_THREADS)
    .forEach((id) => { delete social.dms[id]; });
}

/**
 * Append a DM from `from` → `to`. Writes the message into BOTH mailboxes
 * (denormalized) so each side reads only their own user object. `fromMeta`/
 * `toMeta` supply {name, avatar} for thread labels. Returns { ok, message }.
 */
function appendDm(from, to, text, { fromMeta = {}, toMeta = {} } = {}) {
  const clean = cleanChatText(text);
  if (!clean) return { ok: false, error: 'Пустое сообщение' };
  if (from.id === to.id) return { ok: false, error: 'Нельзя писать себе' };
  const msg = { id: newMessageId(), from: from.id, text: clean, at: Date.now() };

  const a = ensureSocial(from);
  const ta = ensureThread(a, to.id, toMeta);
  ta.messages = [...ta.messages, msg].slice(-MAX_DM_MESSAGES);
  ta.lastReadAt = msg.at; // sender has read their own message
  trimThreads(a);

  const b = ensureSocial(to);
  const tb = ensureThread(b, from.id, fromMeta);
  tb.messages = [...tb.messages, msg].slice(-MAX_DM_MESSAGES);
  trimThreads(b);

  return { ok: true, message: msg };
}

function markDmRead(user, otherId) {
  const s = ensureSocial(user);
  const t = s.dms[otherId];
  if (t) t.lastReadAt = Date.now();
  return { ok: true };
}

function dmUnreadTotal(user) {
  const s = ensureSocial(user);
  return Object.entries(s.dms).reduce((sum, [otherId, t]) => {
    const lastRead = t.lastReadAt || 0;
    const unread = (t.messages || []).filter((m) => m.at > lastRead && m.from === otherId).length;
    return sum + unread;
  }, 0);
}

/** A compact summary for publicState / hub badges. */
function publicSocialSummary(user) {
  const s = ensureSocial(user);
  return {
    friends: s.friends.length,
    requests: s.reqIn.length,
    unreadDm: dmUnreadTotal(user),
  };
}

/** List DM conversations, newest activity first. `meta(id)` resolves live name/avatar. */
function publicDmThreads(user, meta = () => ({})) {
  const s = ensureSocial(user);
  return Object.entries(s.dms)
    .map(([otherId, t]) => {
      const last = t.messages[t.messages.length - 1] || null;
      const live = meta(otherId) || {};
      const lastRead = t.lastReadAt || 0;
      const unread = (t.messages || []).filter((m) => m.at > lastRead && m.from === otherId).length;
      return {
        otherId,
        name: live.name || t.name || 'Лорд',
        avatar: live.avatar || t.avatar || null,
        lastText: last ? last.text : '',
        lastAt: last ? last.at : 0,
        lastFromSelf: last ? last.from === user.id : false,
        unread,
      };
    })
    .sort((a, b) => b.lastAt - a.lastAt);
}

/** The message list for one conversation. */
function publicDmMessages(user, otherId) {
  const s = ensureSocial(user);
  const t = s.dms[otherId];
  return t ? (t.messages || []).map((m) => ({ ...m })) : [];
}

function publicFriendIds(user) {
  return [...ensureSocial(user).friends];
}

module.exports = {
  MAX_FRIENDS,
  MAX_DM_MESSAGES,
  MAX_TEXT,
  cleanChatText,
  censor,
  ensureSocial,
  areFriends,
  sendFriendRequest,
  acceptFriendRequest,
  declineFriendRequest,
  removeFriend,
  appendDm,
  markDmRead,
  dmUnreadTotal,
  publicSocialSummary,
  publicDmThreads,
  publicDmMessages,
  publicFriendIds,
};
