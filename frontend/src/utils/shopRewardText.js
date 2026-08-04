import { fmt } from './gameFormat';
import { LANG_STORAGE_KEY } from '../i18n';
import { getElitePassPerks } from './elitePassPerks';

function currentLocale() {
  try {
    const l = localStorage.getItem(LANG_STORAGE_KEY);
    if (l === 'ru' || l === 'en' || l === 'zh') return l;
  } catch { /* ignore */ }
  return 'en';
}

const BOSS_CHEST_IDS = ['boss_common_chest', 'boss_rare_chest', 'boss_epic_chest'];

/** Localized reward/chest text tables. */
const L = {
  ru: {
    chestLabels: {
      boss_common_chest: 'Обычный сундук босса',
      boss_rare_chest: 'Редкий сундук босса',
      boss_epic_chest: 'Эпический сундук босса',
    },
    cosmeticLabels: { arena_crown: 'Корона арены', founder_frame: 'Рамка Founder' },
    cosmeticDesc: {
      founder_frame: 'Рамка Founder — эксклюзивная рамка аватара',
      arena_crown: 'Корона арены — косметика профиля',
    },
    reward: {
      epicHero: '1 × Эпик герой (случайный)',
      epicEquipment: '1 × Эпик предмет (случайный)',
      summonCards: 'Карты призыва',
      crystals: 'Алмазы',
      gold: 'Золото',
      wood: 'Дерево',
      stone: 'Камень',
      iron: 'Железо',
      heroDust: 'Пыль героев',
      vipCredit: 'VIP-очки',
      battlePassPremium: 'Премиум боевой пропуск сезона',
      battlePassEliteLine: 'Элитный сезонный пропуск — premium + elite награды',
      battlePassEliteShort: 'Элитный сезонный пропуск',
      elitePerkRegen: 'Бои подземелья и башни восстанавливаются на {pct}% быстрее',
      elitePerkPvp: 'Боёв арены в день: {n} вместо {base}',
      elitePerkMap: 'Попыток на этап карты: {n} вместо {base} — на всех трёх картах',
      founderBadge: 'Founder Badge — значок основателя на профиле',
    },
    loot: {
      drops: {
        boss_common_chest: '2–4 материала для кузницы',
        boss_rare_chest: '3–5 материалов для кузницы',
        boss_epic_chest: '4–7 материалов для кузницы',
      },
      odds: {
        boss_common_chest: '85% обыч · 13% ред · 2% эпик',
        boss_rare_chest: '45% обыч · 48% ред · 7% эпик',
        boss_epic_chest: '10% обыч · 55% ред · 35% эпик',
      },
      pools: {
        common: 'руда, древесина, пыль, кожа зверя',
        rare: 'серебро, кров. крист., руна, эссенция',
        epic: 'сердце босса, печать, осколок дракона, реликвия',
      },
      hint: {
        boss_common_chest: 'Открывается в Рюкзак → Сундуки',
        boss_rare_chest: 'Материалы идут на рецепты в Кузница → Материалы',
        boss_epic_chest: 'Лучший шанс на эпические материалы для крафта',
      },
      oddsLabel: 'Шансы:',
      poolLabels: { common: 'Обычные:', rare: 'Редкие:', epic: 'Эпические:' },
    },
  },
  en: {
    chestLabels: {
      boss_common_chest: 'Common boss chest',
      boss_rare_chest: 'Rare boss chest',
      boss_epic_chest: 'Epic boss chest',
    },
    cosmeticLabels: { arena_crown: 'Arena Crown', founder_frame: 'Founder Frame' },
    cosmeticDesc: {
      founder_frame: 'Founder Frame — exclusive avatar frame',
      arena_crown: 'Arena Crown — profile cosmetic',
    },
    reward: {
      epicHero: '1 × Epic hero (random)',
      epicEquipment: '1 × Epic item (random)',
      summonCards: 'Summon cards',
      crystals: 'Crystals',
      gold: 'Gold',
      wood: 'Wood',
      stone: 'Stone',
      iron: 'Iron',
      heroDust: 'Hero dust',
      vipCredit: 'VIP points',
      battlePassPremium: 'Premium season battle pass',
      battlePassEliteLine: 'Elite season pass — premium + elite rewards',
      battlePassEliteShort: 'Elite season pass',
      elitePerkRegen: 'Dungeon and tower battles regenerate {pct}% faster',
      elitePerkPvp: 'Arena battles per day: {n} instead of {base}',
      elitePerkMap: 'Attempts per map stage: {n} instead of {base} — on all three maps',
      founderBadge: 'Founder Badge — founder mark on the profile',
    },
    loot: {
      drops: {
        boss_common_chest: '2–4 forge materials',
        boss_rare_chest: '3–5 forge materials',
        boss_epic_chest: '4–7 forge materials',
      },
      odds: {
        boss_common_chest: '85% com · 13% rare · 2% epic',
        boss_rare_chest: '45% com · 48% rare · 7% epic',
        boss_epic_chest: '10% com · 55% rare · 35% epic',
      },
      pools: {
        common: 'ore, timber, dust, beast hide',
        rare: 'silver, blood crystal, rune, essence',
        epic: 'boss heart, seal, dragon shard, relic',
      },
      hint: {
        boss_common_chest: 'Opened in Backpack → Chests',
        boss_rare_chest: 'Materials go to recipes in Forge → Materials',
        boss_epic_chest: 'Best chance at epic crafting materials',
      },
      oddsLabel: 'Odds:',
      poolLabels: { common: 'Common:', rare: 'Rare:', epic: 'Epic:' },
    },
  },
  zh: {
    chestLabels: {
      boss_common_chest: '普通首领宝箱',
      boss_rare_chest: '稀有首领宝箱',
      boss_epic_chest: '史诗首领宝箱',
    },
    cosmeticLabels: { arena_crown: '竞技场王冠', founder_frame: 'Founder 头像框' },
    cosmeticDesc: {
      founder_frame: 'Founder 头像框——专属头像框',
      arena_crown: '竞技场王冠——个人资料装饰',
    },
    reward: {
      epicHero: '1 × 史诗英雄（随机）',
      epicEquipment: '1 × 史诗物品（随机）',
      summonCards: '召唤卡',
      crystals: '钻石',
      gold: '金币',
      wood: '木材',
      stone: '石材',
      iron: '铁矿',
      heroDust: '英雄尘埃',
      vipCredit: 'VIP点数',
      battlePassPremium: '赛季高级战斗通行证',
      battlePassEliteLine: '精英赛季通行证——高级+精英奖励',
      battlePassEliteShort: '精英赛季通行证',
      elitePerkRegen: '地下城与爬塔战斗恢复速度提升 {pct}%',
      elitePerkPvp: '每日竞技场次数：{n}（原为 {base}）',
      elitePerkMap: '每个地图关卡尝试次数：{n}（原为 {base}）——三张地图均适用',
      founderBadge: 'Founder Badge——个人资料上的创始人标志',
    },
    loot: {
      drops: {
        boss_common_chest: '2–4 个锻造材料',
        boss_rare_chest: '3–5 个锻造材料',
        boss_epic_chest: '4–7 个锻造材料',
      },
      odds: {
        boss_common_chest: '普通85% · 稀有13% · 史诗2%',
        boss_rare_chest: '普通45% · 稀有48% · 史诗7%',
        boss_epic_chest: '普通10% · 稀有55% · 史诗35%',
      },
      pools: {
        common: '矿石、木料、尘埃、兽皮',
        rare: '白银、血晶、符文、精华',
        epic: '首领之心、印记、龙之碎片、遗物',
      },
      hint: {
        boss_common_chest: '在 背包 → 宝箱 中开启',
        boss_rare_chest: '材料用于 铁匠铺 → 材料 中的配方',
        boss_epic_chest: '获得史诗锻造材料的最佳机会',
      },
      oddsLabel: '概率：',
      poolLabels: { common: '普通：', rare: '稀有：', epic: '史诗：' },
    },
  },
};

function lootMeta(id, loc) {
  if (!BOSS_CHEST_IDS.includes(id)) return null;
  const t = L[loc] || L.en;
  return {
    label: t.chestLabels[id],
    drops: t.loot.drops[id],
    odds: t.loot.odds[id],
    pools: t.loot.pools,
    hint: t.loot.hint[id],
  };
}

/** Back-compat: Russian loot table (structure matches backend/craft-config.js). */
export const BOSS_CHEST_LOOT = BOSS_CHEST_IDS.reduce((acc, id) => {
  acc[id] = lootMeta(id, 'ru');
  return acc;
}, {});

function chestLootDetailLines(chestId, count, loc) {
  const t = L[loc] || L.en;
  const meta = lootMeta(chestId, loc);
  if (!meta) return [`${count} × ${t.chestLabels[chestId] || chestId}`];
  const prefix = count > 1 ? `${count} × ` : '';
  return [
    `${prefix}${meta.label}`,
    `└ ${meta.drops}`,
    `└ ${t.loot.oddsLabel} ${meta.odds}`,
    `└ ${t.loot.poolLabels.common} ${meta.pools.common}`,
    `└ ${t.loot.poolLabels.rare} ${meta.pools.rare}`,
    `└ ${t.loot.poolLabels.epic} ${meta.pools.epic}`,
    meta.hint,
  ];
}

function pushSimpleRewardLines(reward, t, lines) {
  if (reward.epicHero) lines.push(t.reward.epicHero);
  if (reward.epicEquipment) lines.push(t.reward.epicEquipment);
  if (reward.summonCards) lines.push(`${reward.summonCards} × ${t.reward.summonCards}`);
  if (reward.crystals) lines.push(`${fmt(reward.crystals)} × ${t.reward.crystals}`);
  if (reward.gold) lines.push(`${fmt(reward.gold)} × ${t.reward.gold}`);
  if (reward.wood) lines.push(`${fmt(reward.wood)} × ${t.reward.wood}`);
  if (reward.stone) lines.push(`${fmt(reward.stone)} × ${t.reward.stone}`);
  if (reward.iron) lines.push(`${fmt(reward.iron)} × ${t.reward.iron}`);
  if (reward.heroDust) lines.push(`${fmt(reward.heroDust)} × ${t.reward.heroDust}`);
}

function cosmeticLine(reward, t) {
  return t.cosmeticDesc[reward.cosmeticId] || t.cosmeticLabels[reward.cosmeticId] || reward.cosmeticId;
}

/** Human-readable reward lines for shop tooltips. */
export function buildShopRewardLines(reward) {
  if (!reward) return [];
  const loc = currentLocale();
  const t = L[loc] || L.en;
  const lines = [];

  pushSimpleRewardLines(reward, t, lines);

  if (reward.chests) {
    Object.entries(reward.chests).forEach(([id, n]) => {
      if (BOSS_CHEST_IDS.includes(id)) {
        lines.push(...chestLootDetailLines(id, n, loc));
      } else {
        lines.push(`${n} × ${t.chestLabels[id] || id.replace(/_/g, ' ')}`);
      }
      if (Object.keys(reward.chests).length > 1) lines.push('');
    });
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
  }

  if (reward.vipCredit) lines.push(`${fmt(reward.vipCredit)} × ${t.reward.vipCredit}`);
  if (reward.battlePassPremium) lines.push(t.reward.battlePassPremium);
  if (reward.battlePassElite) {
    lines.push(t.reward.battlePassEliteLine);
    // Сами плюшки — числами с сервера. Раньше игрок покупал пропуск, не видя,
    // что именно в нём: строка была одна и без единой цифры.
    const p = getElitePassPerks();
    if (p) {
      lines.push(t.reward.elitePerkRegen.replace('{pct}', p.regenFasterPct));
      lines.push(t.reward.elitePerkPvp.replace('{n}', p.pvpBattlesPerDay).replace('{base}', p.pvpBattlesBase));
      lines.push(t.reward.elitePerkMap.replace('{n}', p.mapAttempts).replace('{base}', p.mapAttemptsBase));
    }
  }
  if (reward.cosmeticId) lines.push(cosmeticLine(reward, t));
  if (reward.founderBadge) lines.push(t.reward.founderBadge);

  return lines;
}

/** Structured sections for rich shop popover (chest loot tables). */
export function buildShopRewardSections(reward) {
  const loc = currentLocale();
  const t = L[loc] || L.en;
  const lines = buildShopRewardLines(reward);
  const chestSections = [];
  const chestIds = new Set(Object.keys(reward?.chests || {}));

  if (reward?.chests) {
    Object.entries(reward.chests).forEach(([id, n]) => {
      const meta = lootMeta(id, loc);
      if (!meta) return;
      chestSections.push({
        id,
        title: n > 1 ? `${n} × ${meta.label}` : meta.label,
        drops: meta.drops,
        odds: meta.odds,
        pools: meta.pools,
        hint: meta.hint,
      });
    });
  }

  const nonChestLines = [];
  if (reward) {
    pushSimpleRewardLines(reward, t, nonChestLines);
    if (reward.vipCredit) nonChestLines.push(`${fmt(reward.vipCredit)} × ${t.reward.vipCredit}`);
    if (reward.battlePassPremium) nonChestLines.push(t.reward.battlePassPremium);
    if (reward.battlePassElite) nonChestLines.push(t.reward.battlePassEliteShort);
    if (reward.cosmeticId) nonChestLines.push(cosmeticLine(reward, t));
    if (reward.founderBadge) nonChestLines.push(t.reward.founderBadge);
    Object.entries(reward.chests || {}).forEach(([id, n]) => {
      if (!BOSS_CHEST_IDS.includes(id)) {
        nonChestLines.push(`${n} × ${t.chestLabels[id] || id.replace(/_/g, ' ')}`);
      }
    });
  }

  return {
    lines: nonChestLines.length ? nonChestLines : lines.filter((line) => line && !chestIds.has(line)),
    chestSections,
  };
}
