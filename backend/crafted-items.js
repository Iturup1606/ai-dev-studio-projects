/**
 * Crafted consumables — battle buffs from kuznitsa material recipes.
 */
const { CRAFTED_ITEMS } = require('./craft-config');
const { backpackCount, backpackRemoveItem } = require('./backpack');

const CRAFTED_ITEM_EFFECTS = {
  sharpening_stone: {
    battles: 5,
    label: 'Точильный камень',
    description: '+10% к урону на 5 боёв',
    damageMult: 1.10,
  },
  leather_armor: {
    battles: 5,
    label: 'Кожаная броня',
    description: '+8% к защите на 5 боёв',
    statBonuses: { defensePct: 0.08 },
  },
  blood_amulet: {
    battles: 5,
    label: 'Амулет крови',
    description: '+12% к макс. HP на 5 боёв',
    maxHpMult: 1.12,
  },
  rune_elixir: {
    battles: 5,
    label: 'Рунический эликсир',
    description: '+6% крит, +10% скорость атаки на 5 боёв',
    critChanceBonus: 0.06,
    equipSpecials: { attackSpeed: 0.10 },
  },
  hero_seal: {
    battles: 3,
    label: 'Печать героя',
    description: '+10% урон, защита и HP на 3 боя',
    damageMult: 1.10,
    maxHpMult: 1.10,
    statBonuses: { defensePct: 0.10 },
  },
  dragon_bulwark: {
    battles: 3,
    label: 'Драконий оплот',
    description: '+15% защита, +10% поглощение урона на 3 боя',
    statBonuses: { defensePct: 0.15 },
    equipSpecials: { damageAbsorb: 0.10 },
  },
};

function sumEquipSpecials(base = {}, add = {}) {
  return {
    critDamage: (base.critDamage || 0) + (add.critDamage || 0),
    attackSpeed: (base.attackSpeed || 0) + (add.attackSpeed || 0),
    finalDamage: (base.finalDamage || 0) + (add.finalDamage || 0),
    damageAbsorb: (base.damageAbsorb || 0) + (add.damageAbsorb || 0),
  };
}

function ensureCraftBuffs(user) {
  if (!Array.isArray(user.craftBuffs)) user.craftBuffs = [];
  user.craftBuffs = user.craftBuffs.filter((b) => b.battlesLeft > 0);
}

function useCraftedItem(user, itemId) {
  const effect = CRAFTED_ITEM_EFFECTS[itemId];
  if (!effect) return { ok: false, error: 'Предмет нельзя использовать' };
  if (backpackCount(user, 'crafted', itemId) < 1) {
    return { ok: false, error: 'Нет предмета в рюкзаке' };
  }

  ensureCraftBuffs(user);
  const maxStack = effect.battles * 2;
  const existing = user.craftBuffs.find((b) => b.id === itemId);
  if (existing) {
    existing.battlesLeft = Math.min(maxStack, existing.battlesLeft + effect.battles);
  } else {
    user.craftBuffs.push({
      id: itemId,
      battlesLeft: effect.battles,
      activatedAt: Date.now(),
    });
  }

  backpackRemoveItem(user, 'crafted', itemId, 1);
  const active = user.craftBuffs.find((b) => b.id === itemId);
  return {
    ok: true,
    itemId,
    name: effect.label,
    effect: effect.description,
    battlesLeft: active?.battlesLeft || effect.battles,
  };
}

function consumeCraftBuffBattle(user) {
  ensureCraftBuffs(user);
  for (const b of user.craftBuffs) {
    b.battlesLeft = Math.max(0, b.battlesLeft - 1);
  }
  user.craftBuffs = user.craftBuffs.filter((b) => b.battlesLeft > 0);
}

function craftedBattleExtras(user) {
  ensureCraftBuffs(user);
  const out = {
    damageMult: 1,
    maxHpMult: 1,
    critChanceBonus: 0,
    statBonuses: { defensePct: 0 },
    equipSpecials: { critDamage: 0, attackSpeed: 0, finalDamage: 0, damageAbsorb: 0 },
  };

  for (const b of user.craftBuffs) {
    const fx = CRAFTED_ITEM_EFFECTS[b.id];
    if (!fx) continue;
    if (fx.damageMult) out.damageMult *= fx.damageMult;
    if (fx.maxHpMult) out.maxHpMult *= fx.maxHpMult;
    if (fx.critChanceBonus) out.critChanceBonus += fx.critChanceBonus;
    if (fx.statBonuses?.defensePct) {
      out.statBonuses.defensePct += fx.statBonuses.defensePct;
    }
    if (fx.equipSpecials) {
      out.equipSpecials = sumEquipSpecials(out.equipSpecials, fx.equipSpecials);
    }
  }
  return out;
}

function applyCraftedBuffsToTeam(team, user) {
  const extras = craftedBattleExtras(user);
  const hasBuff = extras.damageMult !== 1
    || extras.maxHpMult !== 1
    || extras.critChanceBonus > 0
    || extras.statBonuses.defensePct > 0
    || Object.values(extras.equipSpecials).some((v) => v > 0);
  if (!hasBuff) return team;

  return team.map((f) => {
    const prevMax = f.maxHp || 1;
    const newMaxHp = Math.round(prevMax * extras.maxHpMult);
    const hpRatio = Math.min(1, (f.hp ?? prevMax) / prevMax);
    return {
      ...f,
      maxHp: newMaxHp,
      hp: Math.max(1, Math.round(newMaxHp * hpRatio)),
      damageMult: (f.damageMult || 1) * extras.damageMult,
      critChanceBonus: (f.critChanceBonus || 0) + extras.critChanceBonus,
      statBonuses: {
        ...(f.statBonuses || {}),
        defensePct: (f.statBonuses?.defensePct || 0) + extras.statBonuses.defensePct,
      },
      equipSpecials: sumEquipSpecials(f.equipSpecials || {}, extras.equipSpecials),
    };
  });
}

function publicCraftBuffs(user) {
  ensureCraftBuffs(user);
  return user.craftBuffs.map((b) => {
    const fx = CRAFTED_ITEM_EFFECTS[b.id];
    const meta = CRAFTED_ITEMS[b.id];
    return {
      id: b.id,
      name: fx?.label || meta?.name || b.id,
      description: fx?.description || meta?.description || '',
      battlesLeft: b.battlesLeft,
      icon: meta?.icon || '✨',
    };
  });
}

function publicCraftedItemEffects() {
  const out = {};
  for (const [id, fx] of Object.entries(CRAFTED_ITEM_EFFECTS)) {
    out[id] = {
      battles: fx.battles,
      description: fx.description,
      usable: true,
    };
  }
  return out;
}

function rollBeastLeatherFromBoss(bossTier = 'normal') {
  if (bossTier !== 'normal') return 0;
  if (Math.random() >= 0.22) return 0;
  return 1 + Math.floor(Math.random() * 2);
}

module.exports = {
  CRAFTED_ITEM_EFFECTS,
  ensureCraftBuffs,
  useCraftedItem,
  consumeCraftBuffBattle,
  craftedBattleExtras,
  applyCraftedBuffsToTeam,
  publicCraftBuffs,
  publicCraftedItemEffects,
  rollBeastLeatherFromBoss,
};
