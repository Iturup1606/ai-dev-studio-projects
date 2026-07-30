/**
 * Cosmetics — profile frames & crowns the player can equip.
 *
 * Each cosmetic has an unlock rule:
 *   { type: 'free' }                       — always available
 *   { type: 'level', value: N }            — Lord level >= N
 *   { type: 'owned', value: 'cosmeticId' } — present in user.ownedCosmetics (bought in shop)
 *
 * The visual styling (CSS gradients / crown art) lives on the frontend and is
 * keyed by the same id. This module is the single source of truth for the id
 * list and the unlock rules so the equip endpoint can validate a request.
 */

const FRAMES = [
  { id: 'frame_none', unlock: { type: 'free' } },
  { id: 'frame_bronze', unlock: { type: 'level', value: 5 } },
  { id: 'frame_silver', unlock: { type: 'level', value: 15 } },
  { id: 'frame_gold', unlock: { type: 'level', value: 30 } },
  { id: 'frame_mythic', unlock: { type: 'level', value: 50 } },
  { id: 'founder_frame', unlock: { type: 'owned', value: 'founder_frame' } },
  { id: 'season_elite_frame', unlock: { type: 'owned', value: 'season_elite_frame' } },
  { id: 'beta_winner_frame', unlock: { type: 'owned', value: 'beta_winner_frame' } },
  // 1.9.2: временная рамка чемпиона мирового босса. Выдаётся первому месту
  // суточного рейтинга и снимается при закрытии следующего — поэтому unlock
  // 'owned', а срок жизни хранится отдельно (user.temporaryCosmetics).
  { id: 'world_boss_champion_frame', unlock: { type: 'owned', value: 'world_boss_champion_frame' } },
];

const CROWNS = [
  { id: 'crown_none', unlock: { type: 'free' } },
  { id: 'crown_bronze', unlock: { type: 'level', value: 10 } },
  { id: 'crown_silver', unlock: { type: 'level', value: 20 } },
  { id: 'crown_gold', unlock: { type: 'level', value: 40 } },
  { id: 'arena_crown', unlock: { type: 'owned', value: 'arena_crown' } },
  { id: 'beta_winner_crown', unlock: { type: 'owned', value: 'beta_winner_crown' } },
];

const FRAME_BY_ID = new Map(FRAMES.map((c) => [c.id, c]));
const CROWN_BY_ID = new Map(CROWNS.map((c) => [c.id, c]));

function lordLevelOf(user) {
  return Number(user?.lord?.level || user?.lordLevel || 1) || 1;
}

function isCosmeticUnlocked(user, cosmetic) {
  if (!cosmetic) return false;
  const rule = cosmetic.unlock || { type: 'free' };
  if (rule.type === 'free') return true;
  if (rule.type === 'level') return lordLevelOf(user) >= (rule.value || 1);
  if (rule.type === 'owned') return (user?.ownedCosmetics || []).includes(rule.value);
  return false;
}

/** Validate + apply an equip request. slot: 'frame' | 'crown'. Returns {ok, error?}. */
function equipCosmetic(user, slot, id) {
  const map = slot === 'frame' ? FRAME_BY_ID : slot === 'crown' ? CROWN_BY_ID : null;
  if (!map) return { ok: false, error: 'unknown slot', code: 'BAD_SLOT' };
  const cosmetic = map.get(id);
  if (!cosmetic) return { ok: false, error: 'unknown cosmetic', code: 'BAD_COSMETIC' };
  if (!isCosmeticUnlocked(user, cosmetic)) {
    return { ok: false, error: 'Косметика ещё не разблокирована', code: 'LOCKED' };
  }
  if (slot === 'frame') user.equippedFrame = id;
  else user.equippedCrown = id;
  return { ok: true };
}

/** Ids the player currently has unlocked (for the frontend picker + validation display). */
function unlockedCosmetics(user) {
  return {
    frames: FRAMES.filter((c) => isCosmeticUnlocked(user, c)).map((c) => c.id),
    crowns: CROWNS.filter((c) => isCosmeticUnlocked(user, c)).map((c) => c.id),
  };
}

function normalizeEquippedCosmetics(user) {
  if (!user) return;
  const f = FRAME_BY_ID.get(user.equippedFrame);
  if (!f || !isCosmeticUnlocked(user, f)) user.equippedFrame = 'frame_none';
  const c = CROWN_BY_ID.get(user.equippedCrown);
  if (!c || !isCosmeticUnlocked(user, c)) user.equippedCrown = 'crown_none';
}

module.exports = {
  FRAMES,
  CROWNS,
  isCosmeticUnlocked,
  equipCosmetic,
  unlockedCosmetics,
  normalizeEquippedCosmetics,
};
