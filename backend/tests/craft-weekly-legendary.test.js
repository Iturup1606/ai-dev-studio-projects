// «Мастерская легенд» (02.09): легендарная ковка с кузницы 15, первая
// легендарная ковка недели — гарантированные 100%. Плюс рецепт Камня верной
// руки без сердца босса (жалобы «камней мало»: камень за сердце был строго
// невыгоден — страховка ничего не экономила).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  legendaryWeeklyGuaranteeAvailable,
  markLegendaryWeeklyCraft,
  gearCraftChance,
} = require('../economy');
const { weekKey } = require('../weekly-goals');
const { MATERIAL_CRAFT_RECIPES } = require('../craft-config');

describe('недельная гарантия легендарной ковки', () => {
  it('доступна, пока игрок не ковал легендарную на этой неделе', () => {
    assert.equal(legendaryWeeklyGuaranteeAvailable({}), true);
    assert.equal(legendaryWeeklyGuaranteeAvailable({ legendaryCraftWeek: '2000-01-03' }), true);
    assert.equal(legendaryWeeklyGuaranteeAvailable({ legendaryCraftWeek: weekKey() }), false);
  });

  it('отметка закрывает гарантию до следующей недели', () => {
    const user = {};
    markLegendaryWeeklyCraft(user);
    assert.equal(user.legendaryCraftWeek, weekKey());
    assert.equal(legendaryWeeklyGuaranteeAvailable(user), false, 'вторая ковка той же недели — обычный шанс');
  });

  it('шанс с гарантией — ровно 1, без неё — прежние 65%', () => {
    assert.equal(gearCraftChance({ rarity: 'legendary' }), 0.65, 'база легендарки не тронута');
    const user = {};
    const guaranteed = legendaryWeeklyGuaranteeAvailable(user);
    const chance = guaranteed ? 1 : gearCraftChance({ rarity: 'legendary' });
    assert.equal(chance, 1);
  });
});

describe('гейты кузницы: легендарка с 15 — максимальная редкость (мифического яруса нет)', () => {
  it('backend CRAFT_RARITY_FORGE_LVL', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
    assert.match(src, /CRAFT_RARITY_FORGE_LVL = \{ common: 1, uncommon: 3, rare: 5, epic: 7, legendary: 15 \}/);
  });

  it('frontend FORGE_RARITY_LEVEL — то же самое (паритет)', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', '..', 'frontend', 'src', 'components', 'ForgeAltar.jsx'), 'utf8');
    assert.match(src, /FORGE_RARITY_LEVEL = \{ common: 1, uncommon: 3, rare: 5, epic: 7, legendary: 15 \}/);
  });
});

describe('оба роута крафта применяют гарантию (source-check)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  it('точный крафт и алтарь: weeklyGuaranteed → chance 1 и отметка недели', () => {
    const matches = src.match(/weeklyGuaranteed = [^\n]*legendaryWeeklyGuaranteeAvailable\(user\)/g) || [];
    assert.ok(matches.length >= 2, `ожидаю гарантию в обоих роутах, найдено ${matches.length}`);
    const marks = src.match(/if \(weeklyGuaranteed\) markLegendaryWeeklyCraft\(user\);/g) || [];
    assert.ok(marks.length >= 2, 'отметка использования в обоих роутах');
    const chance = src.match(/craftChance = weeklyGuaranteed \? 1 : gearCraftChance/g) || [];
    assert.ok(chance.length >= 2, 'шанс 100% при гарантии в обоих роутах');
  });
});

describe('Камень верной руки — без сердца босса в цене', () => {
  it('рецепт не конкурирует за самый дефицитный материал', () => {
    const recipe = MATERIAL_CRAFT_RECIPES.find((r) => r.id === 'steady_hand_stone');
    assert.ok(recipe, 'рецепт камня на месте');
    assert.equal(recipe.cost.boss_heart, undefined,
      'сердца босса в цене быть не должно — камень за сердце был невыгоден (8+1 при 75% ≈ 12 сердец против 12.3 при 65%)');
    assert.ok(recipe.cost.rune_shard > 0, 'цену заменяет редкий ярус материалов');
  });
});
