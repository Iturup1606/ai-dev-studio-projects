/**
 * Player titles (shown under the nick). Unlocked by progression — no new tracking,
 * derived from existing stats + completed achievements. Selected title is stored on
 * user.equippedTitle. Names are localized on the frontend by id.
 */

const { completedAchievementsCount } = require('./achievements');

const TITLES = [
  { id: 'novice', unlock: () => true },
  { id: 'warrior', unlock: (u) => (u.lordLevel || 1) >= 5 },
  { id: 'bloodlord', unlock: (u) => (u.lordLevel || 1) >= 15 },
  { id: 'abyss_warrior', unlock: (u) => (u.pveTier || 0) >= 20 || (u.wins || 0) >= 50 },
  { id: 'executioner', unlock: (u) => (u.towerFloor || 0) >= 15 },
  { id: 'darkbringer', unlock: (u) => (u.lordLevel || 1) >= 30 },
  { id: 'legend', unlock: (u) => completedAchievementsCount(u) >= 3 },
];

const TITLE_BY_ID = new Map(TITLES.map((t) => [t.id, t]));

function isTitleUnlocked(user, title) {
  if (!title) return false;
  try { return !!title.unlock(user); } catch { return false; }
}

function unlockedTitles(user) {
  return TITLES.filter((t) => isTitleUnlocked(user, t)).map((t) => t.id);
}

function equipTitle(user, id) {
  const title = TITLE_BY_ID.get(id);
  if (!title) return { ok: false, error: 'unknown title', code: 'BAD_TITLE' };
  if (!isTitleUnlocked(user, title)) return { ok: false, error: 'Титул ещё не открыт', code: 'LOCKED' };
  user.equippedTitle = id;
  return { ok: true };
}

/** Current title for display (falls back to the default if the stored one is invalid/locked). */
function currentTitle(user) {
  const t = TITLE_BY_ID.get(user?.equippedTitle);
  return t && isTitleUnlocked(user, t) ? t.id : 'novice';
}

module.exports = { TITLES, isTitleUnlocked, unlockedTitles, equipTitle, currentTitle };
