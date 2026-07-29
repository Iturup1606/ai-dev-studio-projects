/**
 * Beta reward structure — leaderboard rank prizes + special (non-rank) rewards.
 *
 * Design goal: the top-5 feel genuinely exclusive (only they get hero cards),
 * while top-50/100 still walk away with something worthwhile. Hero cards are
 * intentionally limited to top-5 so they keep their value; top-10 get a
 * skin/frame/badge, everyone else diamonds + chests + materials.
 *
 * `applies` lists which leaderboards these rank prizes are awarded on.
 */

const RANK_REWARD_TIERS = [
  {
    id: 'rank_1',
    minRank: 1,
    maxRank: 1,
    label: 'Топ‑1',
    accent: '#ffd54a',
    rewards: [
      { type: 'heroCard', icon: '🃏', text: 'Эксклюзивная карта героя', exclusive: true },
      { type: 'crystals', icon: '💎', amount: 5000, text: '5000 алмазов' },
      { type: 'chest', icon: '🎁', tier: 'rare', amount: 1, text: 'Редкий сундук' },
      { type: 'frame', icon: '🖼️', id: 'beta_winner_frame', text: 'Рамка «Победитель беты»' },
      { type: 'crown', icon: '👑', id: 'beta_winner_crown', text: 'Корона «Победитель беты»' },
      { type: 'role', icon: '👑', id: 'beta_winner', text: 'Роль «Победитель беты»' },
    ],
  },
  {
    id: 'rank_2_3',
    minRank: 2,
    maxRank: 3,
    label: 'Топ‑2–3',
    accent: '#d8dde6',
    rewards: [
      { type: 'heroCard', icon: '🃏', text: 'Эксклюзивная карта героя', exclusive: true },
      { type: 'crystals', icon: '💎', amount: 3000, text: '3000 алмазов' },
      { type: 'chest', icon: '🎁', tier: 'rare', amount: 1, text: 'Редкий сундук' },
      { type: 'frame', icon: '🖼️', id: 'season_elite_frame', text: 'Элитная сезонная рамка' },
    ],
  },
  {
    id: 'rank_4_5',
    minRank: 4,
    maxRank: 5,
    label: 'Топ‑4–5',
    accent: '#e0a463',
    rewards: [
      { type: 'heroSkin', icon: '✨', text: 'Эксклюзивная карта или особый скин героя', exclusive: true },
      { type: 'crystals', icon: '💎', amount: 2000, text: '2000 алмазов' },
      { type: 'chest', icon: '🎁', tier: 'high', amount: 1, text: 'Сундук высокого ранга' },
    ],
  },
  {
    id: 'rank_6_10',
    minRank: 6,
    maxRank: 10,
    label: 'Топ‑6–10',
    accent: '#c98b5e',
    rewards: [
      { type: 'crystals', icon: '💎', amount: 1500, text: '1500 алмазов' },
      { type: 'chest', icon: '🎁', tier: 'rare', amount: 3, text: '3 редких сундука' },
      { type: 'materials', icon: '🧪', text: 'Материалы для прокачки' },
      { type: 'badge', icon: '🎖️', id: 'beta_tester', text: 'Памятный значок бета‑тестера' },
    ],
  },
  {
    id: 'rank_11_25',
    minRank: 11,
    maxRank: 25,
    label: 'Топ‑11–25',
    accent: '#9c7bd0',
    rewards: [
      { type: 'crystals', icon: '💎', amount: 1000, text: '1000 алмазов' },
      { type: 'chest', icon: '🎁', tier: 'rare', amount: 2, text: '2 редких сундука' },
      { type: 'resources', icon: '📦', text: 'Набор ресурсов' },
    ],
  },
  {
    id: 'rank_26_50',
    minRank: 26,
    maxRank: 50,
    label: 'Топ‑26–50',
    accent: '#6f9bd1',
    rewards: [
      { type: 'crystals', icon: '💎', amount: 600, text: '600 алмазов' },
      { type: 'chest', icon: '🎁', tier: 'rare', amount: 1, text: '1 редкий сундук' },
      { type: 'materials', icon: '🧪', text: 'Материалы и ресурсы' },
    ],
  },
  {
    id: 'rank_51_100',
    minRank: 51,
    maxRank: 100,
    label: 'Топ‑51–100',
    accent: '#7d8794',
    rewards: [
      { type: 'crystals', icon: '💎', amount: 300, text: '300 алмазов' },
      { type: 'chest', icon: '🎁', tier: 'common', amount: 1, text: 'Обычный сундук' },
      { type: 'resources', icon: '📦', text: 'Небольшой набор ресурсов' },
    ],
  },
];

// Which leaderboards award the rank prizes above. prosperity — главный зачёт
// 30-дневного сезона (рейтинг застройки), обязательно входит в раздачу.
// 1.5: призовые ТОЛЬКО у застройки и арены — прочие рейтинги без наград,
// чтобы игроки не думали, что каждый зачёт оплачивается.
const REWARDED_LEADERBOARDS = ['prosperity', 'pvp'];

// Non-rank beta rewards (granted manually by admins during the beta).
const SPECIAL_REWARDS = [
  { id: 'bug_bounty', icon: '🐛', title: 'За найденные серьёзные баги', text: 'Алмазы + значок «Охотник за багами»' },
  { id: 'best_idea', icon: '💡', title: 'За лучший отзыв или идею', text: 'Алмазы + рамка «Голос беты»' },
  { id: 'daily_active', icon: '🔥', title: 'За активность каждый день', text: 'Ежедневные бонусы + значок активности' },
  { id: 'helper', icon: '🤝', title: 'За помощь другим игрокам', text: 'Алмазы + значок «Наставник»' },
  { id: 'beta_finisher', icon: '🏁', title: 'За прохождение всех этапов беты', text: 'Эксклюзивный сундук + значок «Первопроходец»' },
];

// i18n (1.8.2): labelKey — ключ перевода подписи тира (rating.prizes.tier.<id>);
// label — русский фолбэк. Тексты наград фронт собирает из type/tier/amount.
for (const tier of RANK_REWARD_TIERS) {
  tier.labelKey = `rating.prizes.tier.${tier.id}`;
}

function rewardTierForRank(rank) {
  return RANK_REWARD_TIERS.find((t) => rank >= t.minRank && rank <= t.maxRank) || null;
}

// Тиры призовых сундуков → инвентарные id рюкзака (как дроп в боях и магазин).
const CHEST_TIER_TO_ID = { common: 'wood', rare: 'iron', high: 'gold' };

// Фиксированные наборы для типов materials/resources: в тирах задан только
// текст («Материалы для прокачки», «Набор ресурсов»), конкретного состава нет.
// Награда одного типа одинакова для всех тиров, где она указана.
const BETA_MATERIALS_BUNDLE = {
  iron_ore: 5, wood_mat: 5, stone_dust: 5, beast_leather: 5,
  silver_shard: 2, blood_crystal: 2, rune_shard: 2, magic_essence: 2,
};
const BETA_RESOURCES_BUNDLE = { gold: 5000, wood: 2500, stone: 2000, iron: 1000 };

function pushUnique(arr, value) {
  if (!arr.includes(value)) arr.push(value);
}

/**
 * Apply a rank tier's rewards to a user. Additive and idempotent per
 * (seasonId, leaderboardId, tierId): игрок в топе нескольких рейтингов
 * получает приз за каждый, а повторная раздача того же рейтинга — no-op.
 *
 * Автовыдача (всё, у чего есть механика):
 *  - crystals            -> applyResourceChange({ crystals })
 *  - chest               -> сундук в рюкзак (backpackAddItem 'chest', tier→wood/iron/gold)
 *  - summonCards         -> applyResourceChange({ summonCards })
 *  - materials           -> набор BETA_MATERIALS_BUNDLE в user.materials
 *  - resources           -> набор BETA_RESOURCES_BUNDLE через applyResourceChange
 *  - frame               -> user.profileFrame + user.unlockedFrames[]
 *  - crown / heroSkin(id)-> user.ownedCosmetics[] (косметика, как рамки)
 *  - heroCard(id)        -> карта героя в рюкзак (backpackAddItem 'card')
 *  - badge               -> user.betaBadges[]
 *  - role                -> user.roles[]
 *
 * Ручная выдача (user.pendingRewards): heroCard/heroSkin без конкретного id
 * (в тирах задан только текст — механики выбора карты/скина нет) и сундук,
 * если рюкзак полон.
 *
 * `applyResourceChange` is a single-arg closure `(deltas) => …` supplied by the
 * caller (bound to the user + audit context). `opts` may carry `seasonId`,
 * `leaderboardId` and, optionally, `assertNotClaimed`/`recordClaim` from the
 * anti-cheat layer for an extra double-grant guard on top of the local
 * claim-key tracking.
 *
 * @returns {{ granted: object|null, alreadyGranted?: boolean, claimKey: string }}
 */
function grantTierRewards(user, tier, applyResourceChange, opts = {}) {
  if (!user || !tier) return { granted: null, claimKey: '' };

  const { backpackAddItem } = require('./backpack');
  const { addMaterial } = require('./materials');

  const seasonId = opts.seasonId || 'beta';
  const leaderboardId = opts.leaderboardId || 'default';
  const claimKey = `${seasonId}:${leaderboardId}:${tier.id}`;

  if (!Array.isArray(user.betaRankRewards)) user.betaRankRewards = [];
  if (user.betaRankRewards.includes(claimKey)) {
    return { granted: null, alreadyGranted: true, claimKey };
  }
  // Optional anti-cheat guard (belt-and-suspenders).
  if (typeof opts.assertNotClaimed === 'function') {
    const dup = opts.assertNotClaimed(user, 'beta_rank_reward', claimKey);
    if (dup && dup.ok === false) {
      pushUnique(user.betaRankRewards, claimKey);
      return { granted: null, alreadyGranted: true, claimKey };
    }
  }

  if (!Array.isArray(user.betaBadges)) user.betaBadges = [];
  if (!Array.isArray(user.roles)) user.roles = [];
  if (!Array.isArray(user.unlockedFrames)) user.unlockedFrames = [];
  if (!Array.isArray(user.ownedCosmetics)) user.ownedCosmetics = [];
  if (!Array.isArray(user.pendingRewards)) user.pendingRewards = [];

  const granted = {
    tierId: tier.id,
    crystals: 0,
    summonCards: 0,
    chests: [],
    frames: [],
    crowns: [],
    badges: [],
    roles: [],
    heroCards: [],
    skins: [],
    materials: {},
    resources: {},
    pending: [],
  };

  // Запись о ручной выдаче для наград без механики автовыдачи.
  const pushPending = (r) => {
    const entry = {
      type: r.type, source: 'beta_rank', tierId: tier.id, seasonId,
      leaderboardId, text: r.text || null, at: Date.now(),
    };
    if (r.id) entry.id = r.id;
    if (r.tier) entry.tier = r.tier;
    if (r.amount) entry.amount = r.amount;
    user.pendingRewards.push(entry);
    granted.pending.push({ type: r.type, id: r.id || null });
  };

  for (const r of tier.rewards || []) {
    if (!r || !r.type) continue;
    switch (r.type) {
      case 'crystals': {
        const amount = Math.max(0, Math.floor(Number(r.amount) || 0));
        if (amount > 0 && typeof applyResourceChange === 'function') {
          applyResourceChange({ crystals: amount });
          granted.crystals += amount;
        }
        break;
      }
      case 'summonCards': {
        const amount = Math.max(0, Math.floor(Number(r.amount) || 0));
        if (amount > 0 && typeof applyResourceChange === 'function') {
          applyResourceChange({ summonCards: amount });
          granted.summonCards += amount;
        }
        break;
      }
      case 'chest': {
        const amount = Math.max(1, Math.floor(Number(r.amount) || 1));
        const chestTier = r.tier || 'common';
        const chestId = CHEST_TIER_TO_ID[chestTier] || 'wood';
        const add = backpackAddItem(user, 'chest', chestId, amount);
        if (add.ok) {
          granted.chests.push({ tier: chestTier, chestId, amount });
        } else {
          // Рюкзак полон — сундук уходит в ручную выдачу, чтобы не потерялся.
          pushPending({ ...r, type: 'chest', tier: chestTier, amount });
        }
        break;
      }
      case 'materials': {
        const bundle = (r.bundle && typeof r.bundle === 'object') ? r.bundle : BETA_MATERIALS_BUNDLE;
        for (const [materialId, count] of Object.entries(bundle)) {
          if (addMaterial(user, materialId, count)) {
            granted.materials[materialId] = (granted.materials[materialId] || 0) + count;
          }
        }
        break;
      }
      case 'resources': {
        const bundle = (r.bundle && typeof r.bundle === 'object') ? r.bundle : BETA_RESOURCES_BUNDLE;
        if (typeof applyResourceChange === 'function') {
          applyResourceChange({ ...bundle });
          for (const [key, count] of Object.entries(bundle)) {
            granted.resources[key] = (granted.resources[key] || 0) + count;
          }
        }
        break;
      }
      case 'heroCard': {
        // Конкретная карта (r.id) — в рюкзак; «эксклюзивная карта» без id —
        // механики выбора нет, остаётся ручной выдачей.
        if (r.id && backpackAddItem(user, 'card', r.id, 1).ok) {
          granted.heroCards.push(r.id);
        } else {
          pushPending(r);
        }
        break;
      }
      case 'heroSkin': {
        // Скин с конкретным id — через систему косметики (как рамки/короны).
        if (r.id) {
          pushUnique(user.ownedCosmetics, r.id);
          granted.skins.push(r.id);
        } else {
          pushPending(r);
        }
        break;
      }
      case 'frame': {
        if (r.id) {
          user.profileFrame = r.id;
          user.equippedFrame = r.id;
          pushUnique(user.unlockedFrames, r.id);
          pushUnique(user.ownedCosmetics, r.id);
          granted.frames.push(r.id);
        }
        break;
      }
      case 'crown': {
        if (r.id) {
          user.equippedCrown = r.id;
          pushUnique(user.ownedCosmetics, r.id);
          granted.crowns.push(r.id);
        }
        break;
      }
      case 'badge': {
        if (r.id) {
          pushUnique(user.betaBadges, r.id);
          granted.badges.push(r.id);
        }
        break;
      }
      case 'role': {
        if (r.id) {
          pushUnique(user.roles, r.id);
          granted.roles.push(r.id);
        }
        break;
      }
      default: {
        // Неизвестный тип — не теряем: запись о ручной выдаче.
        pushPending(r);
        break;
      }
    }
  }

  pushUnique(user.betaRankRewards, claimKey);
  if (typeof opts.recordClaim === 'function') {
    opts.recordClaim(user, 'beta_rank_reward', claimKey, opts.claimMeta || {});
  }

  return { granted, claimKey };
}

// 1.4.9: у каждого рейтинга СВОИ призовые. Застройка (prosperity) — главный
// рейтинг с полными наградами; PvP — алмазы ×0.6 (топ‑1: 5000 → 3000) и без
// эксклюзивной короны/роли; гильдии в бете не награждаются (их нет в
// REWARDED_LEADERBOARDS, панель на фронте это уже скрывает).
const PVP_CRYSTAL_SCALE = 0.6;

function scaleTiersForPvp(tiers) {
  return tiers.map((tier) => ({
    ...tier,
    rewards: tier.rewards
      .filter((r) => r.type !== 'crown' && r.type !== 'role')
      .map((r) => (r.type === 'crystals'
        ? { ...r, amount: Math.round(r.amount * PVP_CRYSTAL_SCALE), text: `${Math.round(r.amount * PVP_CRYSTAL_SCALE)} алмазов` }
        : r)),
  }));
}

const RANK_TIERS_BY_MODE = {
  prosperity: RANK_REWARD_TIERS,
  power: RANK_REWARD_TIERS,
  floors: scaleTiersForPvp(RANK_REWARD_TIERS),
  wins: scaleTiersForPvp(RANK_REWARD_TIERS),
  pvp: scaleTiersForPvp(RANK_REWARD_TIERS),
};

function publicBetaRewards() {
  return {
    rankTiers: RANK_REWARD_TIERS,
    rankTiersByMode: RANK_TIERS_BY_MODE,
    rewardedLeaderboards: REWARDED_LEADERBOARDS,
    specialRewards: SPECIAL_REWARDS,
    note: 'Награды беты. Главный зачёт — рейтинг застройки: в нём максимальные призовые. Гильдии в бета‑тесте не награждаются.',
  };
}

module.exports = {
  RANK_REWARD_TIERS,
  RANK_TIERS_BY_MODE,
  REWARDED_LEADERBOARDS,
  SPECIAL_REWARDS,
  rewardTierForRank,
  grantTierRewards,
  publicBetaRewards,
};
