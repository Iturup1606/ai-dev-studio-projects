import { fmt } from './gameFormat';

const CHEST_LABELS = {
  boss_common_chest: 'Обычный сундук босса',
  boss_rare_chest: 'Редкий сундук босса',
  boss_epic_chest: 'Эпический сундук босса',
};

const COSMETIC_LABELS = {
  arena_crown: 'Корона арены',
  founder_frame: 'Рамка Founder',
};

/** Loot table summary for boss chests (matches backend/craft-config.js). */
export const BOSS_CHEST_LOOT = {
  boss_common_chest: {
    label: 'Обычный сундук босса',
    drops: '2–4 материала для кузницы',
    odds: '85% обыч · 13% ред · 2% эпик',
    pools: {
      common: 'руда, древесина, пыль, кожа зверя',
      rare: 'серебро, кров. крист., руна, эссенция',
      epic: 'сердце босса, печать, осколок дракона, реликвия',
    },
    hint: 'Открывается в Рюкзак → Сундуки',
  },
  boss_rare_chest: {
    label: 'Редкий сундук босса',
    drops: '3–5 материалов для кузницы',
    odds: '45% обыч · 48% ред · 7% эпик',
    pools: {
      common: 'руда, древесина, пыль, кожа зверя',
      rare: 'серебро, кров. крист., руна, эссенция',
      epic: 'сердце босса, печать, осколок дракона, реликвия',
    },
    hint: 'Материалы идут на рецепты в Кузница → Материалы',
  },
  boss_epic_chest: {
    label: 'Эпический сундук босса',
    drops: '4–7 материалов для кузницы',
    odds: '10% обыч · 55% ред · 35% эпик',
    pools: {
      common: 'руда, древесина, пыль, кожа зверя',
      rare: 'серебро, кров. крист., руна, эссенция',
      epic: 'сердце босса, печать, осколок дракона, реликвия',
    },
    hint: 'Лучший шанс на эпические материалы для крафта',
  },
};

function chestLootDetailLines(chestId, count = 1) {
  const meta = BOSS_CHEST_LOOT[chestId];
  if (!meta) return [`${count} × ${CHEST_LABELS[chestId] || chestId}`];
  const prefix = count > 1 ? `${count} × ` : '';
  return [
    `${prefix}${meta.label}`,
    `└ ${meta.drops}`,
    `└ Шансы: ${meta.odds}`,
    `└ Обычные: ${meta.pools.common}`,
    `└ Редкие: ${meta.pools.rare}`,
    `└ Эпические: ${meta.pools.epic}`,
    meta.hint,
  ];
}

/** Human-readable reward lines for shop tooltips. */
export function buildShopRewardLines(reward) {
  if (!reward) return [];
  const lines = [];

  if (reward.epicHero) lines.push('1 × Эпик герой (случайный)');
  if (reward.epicEquipment) lines.push('1 × Эпик предмет (случайный)');
  if (reward.summonCards) lines.push(`${reward.summonCards} × Карты призыва`);
  if (reward.crystals) lines.push(`${fmt(reward.crystals)} × Алмазы`);
  if (reward.gold) lines.push(`${fmt(reward.gold)} × Золото`);
  if (reward.wood) lines.push(`${fmt(reward.wood)} × Дерево`);
  if (reward.stone) lines.push(`${fmt(reward.stone)} × Камень`);
  if (reward.iron) lines.push(`${fmt(reward.iron)} × Железо`);
  if (reward.heroDust) lines.push(`${fmt(reward.heroDust)} × Пыль героев`);

  if (reward.chests) {
    Object.entries(reward.chests).forEach(([id, n]) => {
      if (BOSS_CHEST_LOOT[id]) {
        lines.push(...chestLootDetailLines(id, n));
      } else {
        lines.push(`${n} × ${CHEST_LABELS[id] || id.replace(/_/g, ' ')}`);
      }
      if (Object.keys(reward.chests).length > 1) lines.push('');
    });
    while (lines.length && lines[lines.length - 1] === '') lines.pop();
  }

  if (reward.vipCredit) lines.push(`${fmt(reward.vipCredit)} × VIP-очки`);
  if (reward.battlePassPremium) lines.push('Премиум боевой пропуск сезона');
  if (reward.battlePassElite) lines.push('Элитный сезонный пропуск — premium + elite награды');
  if (reward.cosmeticId) {
    const cosmeticDesc = {
      founder_frame: 'Рамка Founder — эксклюзивная рамка аватара',
      arena_crown: 'Корона арены — косметика профиля',
    };
    lines.push(cosmeticDesc[reward.cosmeticId] || COSMETIC_LABELS[reward.cosmeticId] || reward.cosmeticId);
  }
  if (reward.founderBadge) lines.push('Founder Badge — значок основателя на профиле');

  return lines;
}

/** Structured sections for rich shop popover (chest loot tables). */
export function buildShopRewardSections(reward) {
  const lines = buildShopRewardLines(reward);
  const chestSections = [];
  const chestIds = new Set(Object.keys(reward?.chests || {}));

  if (reward?.chests) {
    Object.entries(reward.chests).forEach(([id, n]) => {
      const meta = BOSS_CHEST_LOOT[id];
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
    if (reward.epicHero) nonChestLines.push('1 × Эпик герой (случайный)');
    if (reward.epicEquipment) nonChestLines.push('1 × Эпик предмет (случайный)');
    if (reward.summonCards) nonChestLines.push(`${reward.summonCards} × Карты призыва`);
    if (reward.crystals) nonChestLines.push(`${fmt(reward.crystals)} × Алмазы`);
    if (reward.gold) nonChestLines.push(`${fmt(reward.gold)} × Золото`);
    if (reward.wood) nonChestLines.push(`${fmt(reward.wood)} × Дерево`);
    if (reward.stone) nonChestLines.push(`${fmt(reward.stone)} × Камень`);
    if (reward.iron) nonChestLines.push(`${fmt(reward.iron)} × Железо`);
    if (reward.heroDust) nonChestLines.push(`${fmt(reward.heroDust)} × Пыль героев`);
    if (reward.vipCredit) nonChestLines.push(`${fmt(reward.vipCredit)} × VIP-очки`);
    if (reward.battlePassPremium) nonChestLines.push('Премиум боевой пропуск сезона');
    if (reward.battlePassElite) nonChestLines.push('Элитный сезонный пропуск');
    if (reward.cosmeticId) {
      const cosmeticDesc = {
        founder_frame: 'Рамка Founder — эксклюзивная рамка аватара',
        arena_crown: 'Корона арены — косметика профиля',
      };
      nonChestLines.push(cosmeticDesc[reward.cosmeticId] || COSMETIC_LABELS[reward.cosmeticId] || reward.cosmeticId);
    }
    if (reward.founderBadge) nonChestLines.push('Founder Badge — значок основателя на профиле');
    Object.entries(reward.chests || {}).forEach(([id, n]) => {
      if (!BOSS_CHEST_LOOT[id]) {
        nonChestLines.push(`${n} × ${CHEST_LABELS[id] || id.replace(/_/g, ' ')}`);
      }
    });
  }

  return {
    lines: nonChestLines.length ? nonChestLines : lines.filter((line) => line && !chestIds.has(line)),
    chestSections,
  };
}
