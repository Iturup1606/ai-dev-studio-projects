/** Каталог кузницы — один источник правды для сервера и клиента (через /api/equipment/catalog) */

const SPECIAL_LABELS = {
  critDamage: 'Крит. урон',
  attackSpeed: 'Скорость атаки',
  finalDamage: 'Финальный урон',
  damageAbsorb: 'Поглощение урона',
};

const CRAFT_RECIPES = [
  // ── Оружие ──
  { id: 'iron_sword', slot: 'weapon', name: 'Железный Меч', rarity: 'common', reqLevel: 1, cost: { wood: 650, stone: 340 }, bonus: { str: 20, acc: 8 } },
  { id: 'rusty_axe', slot: 'weapon', name: 'Ржавый Топор', rarity: 'common', reqLevel: 5, cost: { wood: 820, stone: 420 }, bonus: { str: 26, acc: 10 } },
  { id: 'hunter_bow', slot: 'weapon', name: 'Лук Охотника', rarity: 'common', reqLevel: 8, cost: { wood: 900, stone: 380, gold: 400 }, bonus: { str: 18, acc: 14 } },
  { id: 'steel_blade', slot: 'weapon', name: 'Стальной Клинок', rarity: 'rare', reqLevel: 15, cost: { wood: 1400, stone: 950, gold: 2400 }, bonus: { str: 45, acc: 18 } },
  { id: 'silver_saber', slot: 'weapon', name: 'Серебряная Сабля', rarity: 'rare', reqLevel: 18, cost: { wood: 1650, stone: 1100, gold: 2800 }, bonus: { str: 52, acc: 22 } },
  { id: 'frost_halberd', slot: 'weapon', name: 'Морозная Алебарда', rarity: 'rare', reqLevel: 22, cost: { stone: 1800, gold: 3200, crystals: 40 }, bonus: { str: 58, int: 12, acc: 20 } },
  { id: 'chaos_axe', slot: 'weapon', name: 'Секира Хаоса', rarity: 'epic', reqLevel: 25, cost: { stone: 2400, crystals: 175 }, bonus: { str: 80, acc: 30 } },
  { id: 'dragon_fang', slot: 'weapon', name: 'Клык Дракона', rarity: 'epic', reqLevel: 28, cost: { stone: 2750, crystals: 200 }, bonus: { str: 90, acc: 34 } },
  { id: 'soul_reaper', slot: 'weapon', name: 'Жнец Душ', rarity: 'epic', reqLevel: 32, cost: { stone: 3100, crystals: 240, gold: 5000 }, bonus: { str: 98, int: 18, acc: 36 } },
  { id: 'doom_blade', slot: 'weapon', name: 'Клинок Рока', rarity: 'legendary', reqLevel: 38, cost: { stone: 4750, crystals: 450, gold: 9500 }, bonus: { str: 130, acc: 50 }, special: { type: 'critDamage', value: 0.35 } },
  { id: 'godslayer', slot: 'weapon', name: 'Губитель Богов', rarity: 'legendary', reqLevel: 42, cost: { stone: 5500, crystals: 520, gold: 11000 }, bonus: { str: 148, acc: 58 }, special: { type: 'finalDamage', value: 0.22 } },
  { id: 'blood_reaver', slot: 'weapon', name: 'Кровавый Разрушитель', rarity: 'legendary', reqLevel: 45, cost: { stone: 6200, crystals: 580, gold: 12500 }, bonus: { str: 155, acc: 62 }, special: { type: 'attackSpeed', value: 0.28 } },

  // ── Броня ──
  { id: 'leather_armor', slot: 'armor', name: 'Кожаная Броня', rarity: 'common', reqLevel: 1, cost: { wood: 600, stone: 250 }, bonus: { sta: 22, str: 5 } },
  { id: 'iron_cuirass', slot: 'armor', name: 'Железная Кираса', rarity: 'common', reqLevel: 5, cost: { wood: 750, stone: 320 }, bonus: { sta: 28, str: 7 } },
  { id: 'padded_vest', slot: 'armor', name: 'Стёганка Разведчика', rarity: 'common', reqLevel: 8, cost: { wood: 680, gold: 350 }, bonus: { sta: 24, agi: 8 } },
  { id: 'chain_mail', slot: 'armor', name: 'Кольчуга', rarity: 'rare', reqLevel: 15, cost: { stone: 1200, gold: 1800 }, bonus: { sta: 50, str: 12 } },
  { id: 'scale_armor', slot: 'armor', name: 'Чешуйчатый Доспех', rarity: 'rare', reqLevel: 18, cost: { stone: 1400, gold: 2100 }, bonus: { sta: 58, str: 15 } },
  { id: 'knight_plate', slot: 'armor', name: 'Рыцарские Латы', rarity: 'rare', reqLevel: 22, cost: { stone: 1650, gold: 2800, crystals: 35 }, bonus: { sta: 65, str: 18 } },
  { id: 'plate_armor', slot: 'armor', name: 'Латный Доспех', rarity: 'epic', reqLevel: 25, cost: { stone: 2600, crystals: 140 }, bonus: { sta: 85, str: 20 } },
  { id: 'demon_plate', slot: 'armor', name: 'Демонический Панцирь', rarity: 'epic', reqLevel: 28, cost: { stone: 3000, crystals: 160 }, bonus: { sta: 95, str: 24 } },
  { id: 'dragon_scale', slot: 'armor', name: 'Чешуя Дракона', rarity: 'epic', reqLevel: 32, cost: { stone: 3400, crystals: 220, gold: 4800 }, bonus: { sta: 105, str: 28 } },
  { id: 'void_armor', slot: 'armor', name: 'Доспех Бездны', rarity: 'legendary', reqLevel: 38, cost: { stone: 5000, crystals: 500, gold: 10500 }, bonus: { sta: 140, str: 35 }, special: { type: 'damageAbsorb', value: 0.18 } },
  { id: 'titan_plate', slot: 'armor', name: 'Титановая Броня', rarity: 'legendary', reqLevel: 42, cost: { stone: 5800, crystals: 580, gold: 12000 }, bonus: { sta: 160, str: 40 }, special: { type: 'damageAbsorb', value: 0.25 } },
  { id: 'phoenix_mail', slot: 'armor', name: 'Кольчуга Феникса', rarity: 'legendary', reqLevel: 45, cost: { stone: 6400, crystals: 620, gold: 13000 }, bonus: { sta: 168, str: 42 }, special: { type: 'finalDamage', value: 0.15 } },

  // ── Шлем ──
  { id: 'iron_helm', slot: 'helm', name: 'Железный Шлем', rarity: 'common', reqLevel: 1, cost: { wood: 480, stone: 300 }, bonus: { sta: 15, int: 5 } },
  { id: 'bone_helm', slot: 'helm', name: 'Костяной Шлем', rarity: 'common', reqLevel: 5, cost: { wood: 600, stone: 380 }, bonus: { sta: 19, int: 7 } },
  { id: 'scout_hood', slot: 'helm', name: 'Капюшон Разведчика', rarity: 'common', reqLevel: 8, cost: { wood: 520, gold: 280 }, bonus: { sta: 14, acc: 10 } },
  { id: 'battle_helm', slot: 'helm', name: 'Боевой Шлем', rarity: 'rare', reqLevel: 15, cost: { stone: 1050, gold: 1450 }, bonus: { sta: 35, int: 12 } },
  { id: 'horned_helm', slot: 'helm', name: 'Рогатый Шлем', rarity: 'rare', reqLevel: 18, cost: { stone: 1250, gold: 1700 }, bonus: { sta: 41, int: 15 } },
  { id: 'mage_circlet', slot: 'helm', name: 'Диadema Мага', rarity: 'rare', reqLevel: 22, cost: { stone: 1100, gold: 2200, crystals: 30 }, bonus: { sta: 32, int: 28 } },
  { id: 'crown_shadows', slot: 'helm', name: 'Корона Теней', rarity: 'epic', reqLevel: 25, cost: { stone: 2100, crystals: 120 }, bonus: { sta: 60, int: 25 } },
  { id: 'skull_crown', slot: 'helm', name: 'Венец Черепа', rarity: 'epic', reqLevel: 28, cost: { stone: 2400, crystals: 138 }, bonus: { sta: 68, int: 29 } },
  { id: 'arcane_visage', slot: 'helm', name: 'Маска Арканы', rarity: 'epic', reqLevel: 32, cost: { stone: 2600, crystals: 190, gold: 4200 }, bonus: { sta: 72, int: 38 } },
  { id: 'divine_crown', slot: 'helm', name: 'Венец Богов', rarity: 'legendary', reqLevel: 38, cost: { stone: 4500, crystals: 440, gold: 8750 }, bonus: { sta: 100, int: 45 }, special: { type: 'finalDamage', value: 0.16 } },
  { id: 'crown_eternity', slot: 'helm', name: 'Венец Вечности', rarity: 'legendary', reqLevel: 42, cost: { stone: 5200, crystals: 505, gold: 10000 }, bonus: { sta: 115, int: 52 }, special: { type: 'critDamage', value: 0.32 } },
  { id: 'mind_guard', slot: 'helm', name: 'Страж Разума', rarity: 'legendary', reqLevel: 45, cost: { stone: 5600, crystals: 540, gold: 10800 }, bonus: { sta: 118, int: 58 }, special: { type: 'damageAbsorb', value: 0.14 } },

  // ── Сапоги ──
  { id: 'leather_boots', slot: 'boots', name: 'Кожаные Сапоги', rarity: 'common', reqLevel: 1, cost: { wood: 430, stone: 175 }, bonus: { agi: 18, acc: 6 } },
  { id: 'runner_boots', slot: 'boots', name: 'Сапоги Бегуна', rarity: 'common', reqLevel: 5, cost: { wood: 540, stone: 220 }, bonus: { agi: 23, acc: 8 } },
  { id: 'traveler_boots', slot: 'boots', name: 'Сапоги Странника', rarity: 'common', reqLevel: 8, cost: { wood: 500, gold: 260 }, bonus: { agi: 20, sta: 8 } },
  { id: 'swift_boots', slot: 'boots', name: 'Сапоги Ветра', rarity: 'rare', reqLevel: 15, cost: { wood: 950, gold: 1200 }, bonus: { agi: 40, acc: 14 } },
  { id: 'hunter_boots', slot: 'boots', name: 'Сапоги Охотника', rarity: 'rare', reqLevel: 18, cost: { wood: 1100, gold: 1400 }, bonus: { agi: 47, acc: 17 } },
  { id: 'wind_treads', slot: 'boots', name: 'Наступники Бури', rarity: 'rare', reqLevel: 22, cost: { wood: 1250, gold: 1900, crystals: 28 }, bonus: { agi: 52, acc: 20 } },
  { id: 'shadow_boots', slot: 'boots', name: 'Сапоги Тени', rarity: 'epic', reqLevel: 25, cost: { wood: 1750, crystals: 100 }, bonus: { agi: 70, acc: 25 } },
  { id: 'phantom_boots', slot: 'boots', name: 'Сапоги Фантома', rarity: 'epic', reqLevel: 28, cost: { wood: 2000, crystals: 115 }, bonus: { agi: 79, acc: 29 } },
  { id: 'thunder_steps', slot: 'boots', name: 'Шаги Грома', rarity: 'epic', reqLevel: 32, cost: { wood: 2200, crystals: 175, gold: 3800 }, bonus: { agi: 86, acc: 32 } },
  { id: 'storm_boots', slot: 'boots', name: 'Сапоги Бури', rarity: 'legendary', reqLevel: 38, cost: { wood: 3500, crystals: 410, gold: 8250 }, bonus: { agi: 115, acc: 42 }, special: { type: 'attackSpeed', value: 0.25 } },
  { id: 'boots_of_god', slot: 'boots', name: 'Сапоги Бога Скорости', rarity: 'legendary', reqLevel: 42, cost: { wood: 4000, crystals: 470, gold: 9500 }, bonus: { agi: 130, acc: 48 }, special: { type: 'attackSpeed', value: 0.32 } },
  { id: 'void_treads', slot: 'boots', name: 'Следы Бездны', rarity: 'legendary', reqLevel: 45, cost: { wood: 4300, crystals: 510, gold: 10200 }, bonus: { agi: 138, acc: 50 }, special: { type: 'critDamage', value: 0.28 } },

  // ── Кольцо ──
  { id: 'copper_ring', slot: 'ring', name: 'Медное Кольцо', rarity: 'common', reqLevel: 1, cost: { gold: 950, stone: 250 }, bonus: { int: 20, acc: 5 } },
  { id: 'silver_ring', slot: 'ring', name: 'Серебряное Кольцо', rarity: 'common', reqLevel: 5, cost: { gold: 1200, stone: 320 }, bonus: { int: 25, acc: 7 } },
  { id: 'signet_ring', slot: 'ring', name: 'Печатка Лорда', rarity: 'common', reqLevel: 8, cost: { gold: 1400, wood: 200 }, bonus: { int: 22, str: 8 } },
  { id: 'mystic_ring', slot: 'ring', name: 'Мистическое Кольцо', rarity: 'rare', reqLevel: 15, cost: { gold: 2350, crystals: 70 }, bonus: { int: 44, acc: 12 } },
  { id: 'sage_ring', slot: 'ring', name: 'Кольцо Мудреца', rarity: 'rare', reqLevel: 18, cost: { gold: 2700, crystals: 82 }, bonus: { int: 51, acc: 15 } },
  { id: 'ember_ring', slot: 'ring', name: 'Кольцо Углей', rarity: 'rare', reqLevel: 22, cost: { gold: 3100, crystals: 95 }, bonus: { int: 56, str: 14 } },
  { id: 'arcane_ring', slot: 'ring', name: 'Кольцо Арканы', rarity: 'epic', reqLevel: 25, cost: { gold: 4600, crystals: 170 }, bonus: { int: 78, acc: 22 } },
  { id: 'ring_of_souls', slot: 'ring', name: 'Кольцо Душ', rarity: 'epic', reqLevel: 28, cost: { gold: 5300, crystals: 195 }, bonus: { int: 88, acc: 26 } },
  { id: 'star_ring', slot: 'ring', name: 'Кольцо Звёзд', rarity: 'epic', reqLevel: 32, cost: { gold: 5800, crystals: 230 }, bonus: { int: 95, acc: 30 } },
  { id: 'ring_of_power', slot: 'ring', name: 'Кольцо Мощи', rarity: 'legendary', reqLevel: 38, cost: { gold: 10500, crystals: 475 }, bonus: { int: 125, acc: 38 }, special: { type: 'finalDamage', value: 0.20 } },
  { id: 'ring_infinity', slot: 'ring', name: 'Кольцо Бесконечности', rarity: 'legendary', reqLevel: 42, cost: { gold: 12000, crystals: 545 }, bonus: { int: 140, acc: 44 }, special: { type: 'critDamage', value: 0.38 } },
  { id: 'aegis_ring', slot: 'ring', name: 'Кольцо Эгиды', rarity: 'legendary', reqLevel: 45, cost: { gold: 12800, crystals: 560 }, bonus: { int: 132, sta: 35 }, special: { type: 'damageAbsorb', value: 0.16 } },
];

const RECIPE_BY_ID = Object.fromEntries(CRAFT_RECIPES.map(r => [r.id, r]));

function recipeImage(id) {
  return `/images/equipment/${id}.png`;
}

function enrichRecipe(recipe) {
  return { ...recipe, image: recipeImage(recipe.id) };
}

function calcEquipStatBonus(equippedMap = {}) {
  const total = { str: 0, int: 0, sta: 0, agi: 0, acc: 0 };
  Object.values(equippedMap || {}).forEach(item => {
    if (!item?.bonus) return;
    Object.entries(item.bonus).forEach(([k, v]) => {
      if (total[k] !== undefined) total[k] += v;
    });
  });
  return total;
}

/** Суммирует особые бонусы легендарок (по одному типу на предмет, стакаются между слотами) */
function aggregateEquipSpecials(equippedMap = {}) {
  const out = { critDamage: 0, attackSpeed: 0, finalDamage: 0, damageAbsorb: 0 };
  Object.values(equippedMap || {}).forEach(item => {
    if (!item?.special?.type) return;
    const t = item.special.type;
    if (out[t] !== undefined) out[t] += item.special.value || 0;
  });
  return out;
}

function formatSpecial(special) {
  if (!special) return null;
  const label = SPECIAL_LABELS[special.type] || special.type;
  const pct = Math.round((special.value || 0) * 100);
  return { label, text: `+${pct}% ${label}` };
}

module.exports = {
  CRAFT_RECIPES,
  RECIPE_BY_ID,
  SPECIAL_LABELS,
  enrichRecipe,
  calcEquipStatBonus,
  aggregateEquipSpecials,
  formatSpecial,
  recipeImage,
};
