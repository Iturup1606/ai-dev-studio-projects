/**
 * Where a purchased reward lands in the game — drives the success notification's
 * "куда начислено" line and the destination button. Single source of truth so
 * backend records and the frontend modal agree.
 *
 * area is a stable key the frontend maps to a tab/modal:
 *   altar | backpack | heroes | battlepass | balance | collection
 */
function purchaseDestination(reward = {}) {
  const r = reward || {};
  // Priority: the most "notable" reward decides the destination + button.
  if (r.epicHero) {
    return {
      area: 'heroes',
      location: 'Герой находится в разделе Герои',
      buttonLabel: 'Открыть героев',
    };
  }
  if (r.battlePassPremium || r.battlePassElite) {
    return {
      area: 'battlepass',
      location: 'Награды доступны в разделе Battle Pass',
      buttonLabel: 'Открыть Battle Pass',
    };
  }
  if (r.chests && Object.keys(r.chests).length > 0) {
    return {
      area: 'backpack',
      location: 'Сундук находится в Рюкзаке',
      buttonLabel: 'Открыть Рюкзак',
    };
  }
  if (r.epicEquipment) {
    return {
      area: 'backpack',
      location: 'Предмет находится в Рюкзаке',
      buttonLabel: 'Открыть Рюкзак',
    };
  }
  if (r.summonCards) {
    return {
      area: 'altar',
      location: 'Набор находится в Алтаре',
      buttonLabel: 'Перейти в Алтарь',
    };
  }
  if (r.cosmeticId) {
    return {
      area: 'collection',
      location: 'Косметика добавлена в коллекцию',
      buttonLabel: 'Открыть профиль',
    };
  }
  if (r.crystals) {
    return {
      area: 'balance',
      location: 'Алмазы добавлены на ваш баланс',
      buttonLabel: 'Продолжить',
    };
  }
  // gold/wood/stone/iron/heroDust are credited to user.resources — the top balance
  // bar, NOT the backpack. Sending the player to the backpack (as before) pointed
  // them at a screen where these never appear.
  if (r.gold || r.wood || r.stone || r.iron || r.heroDust) {
    return {
      area: 'balance',
      location: 'Ресурсы добавлены на ваш баланс',
      buttonLabel: 'Продолжить',
    };
  }
  if (r.vipCredit) {
    return {
      area: 'balance',
      location: 'VIP-прогресс обновлён',
      buttonLabel: 'Продолжить',
    };
  }
  return {
    area: 'balance',
    location: 'Награда добавлена на ваш аккаунт',
    buttonLabel: 'Продолжить',
  };
}

/** Short human summary of what was granted, for the notice + history. */
function describeGranted(granted = {}, reward = {}) {
  const g = granted && Object.keys(granted).length ? granted : reward || {};
  const parts = [];
  if (g.summonCards) parts.push(`${g.summonCards} карт призыва`);
  if (g.crystals) parts.push(`${g.crystals} алмазов`);
  if (g.chests) {
    for (const [id, n] of Object.entries(g.chests)) parts.push(`${chestName(id)} ×${n}`);
  }
  if (g.epicHero) parts.push('эпический герой');
  if (g.epicEquipment) parts.push('эпический предмет');
  if (g.battlePassElite) parts.push('элитный боевой пропуск');
  else if (g.battlePassPremium) parts.push('премиум боевой пропуск');
  ['gold', 'wood', 'stone', 'iron'].forEach((k) => {
    if (g[k]) parts.push(`${g[k]} ${RES_LABEL[k]}`);
  });
  if (g.cosmeticId) parts.push('косметика');
  if (g.vipCredit) parts.push('VIP-прогресс');
  return parts.join(', ');
}

const RES_LABEL = { gold: 'золота', wood: 'дерева', stone: 'камня', iron: 'железа' };
const CHEST_NAME = {
  boss_common_chest: 'Обычный сундук',
  boss_rare_chest: 'Редкий сундук',
  boss_epic_chest: 'Эпический сундук',
};
function chestName(id) {
  return CHEST_NAME[id] || 'Сундук';
}

module.exports = { purchaseDestination, describeGranted };
