// Крафт (кузница: переплавка материалов, рецепты, расходники) — роуты вынесены из server.js.
const { RECIPE_BY_ID, enrichRecipe } = require('../equipment-data');
const { recipeOf, newItemUid } = require('../equipment-items');
const stoneRecipes = require('../stone-recipes');
const gearForging = require('../gear-forging');
const gearReforge = require('../gear-reforge');
const { rollEquipmentItem, formatCombatBonus, normalizeRoll } = require('../equipment-roll');
const { backpackAddItem } = require('../backpack');
const {
  ensureUserMaterials,
  canPayMaterials,
  payMaterials,
  addMaterial,
  insufficientMaterialsError,
  getRecipeById,
} = require('../materials');
const { ensureCraftBuffs, useCraftedItem, publicCraftedItemEffects } = require('../crafted-items');
const {
  reforgeCommonMaterials,
  reforgeRareToEpic,
  sellMaterials,
  dustExchange,
  RESOURCE_MATERIAL_CONVERTERS,
  MATERIAL_SELL_GOLD,
  MATERIAL_SELL_RATIO,
  REFORGE_COMMON_COST,
  REFORGE_EPIC_COST,
  DUST_EXCHANGE_COST,
  DUST_EXCHANGE_REWARD,
} = require('../economy-features');
const { questProgress } = require('../daily-quests');

function registerCraftRoutes(app, deps) {
  const {
    ac,
    publicState,
    saveDataToDisk,
    respondPersistError,
    withConflictRetry,
    withIdempotentResult,
    applyPassiveIncome,
    normalizeEquipment,
    enrichedCraftConfig,
  } = deps;

  app.get('/api/craft/config', (_req, res) => {
    res.json({
      ...enrichedCraftConfig(),
      converters: RESOURCE_MATERIAL_CONVERTERS,
      sellPrices: MATERIAL_SELL_GOLD,
      sellRatio: MATERIAL_SELL_RATIO,
      reforgeCost: REFORGE_COMMON_COST,
      epicReforgeCost: REFORGE_EPIC_COST,
      // Перековка снаряжения (1.9.71). Экран не считает ничего сам: цены,
      // редкости и шанс дополнительного слота приходят отсюда — иначе
      // интерфейс начнёт врать после первой же правки баланса.
      gearReforge: {
        material: gearReforge.REFORGE_MATERIAL,
        costByLocks: gearReforge.REFORGE_COST_BY_LOCKS,
        maxLocks: gearReforge.MAX_LOCKS,
        rarities: gearReforge.REFORGE_RARITIES,
        bonusSlotChance: gearReforge.BONUS_SLOT_CHANCE,
        bonusSlotKeys: gearReforge.BONUS_SLOT_KEYS,
        salvageRunes: gearReforge.SALVAGE_RUNES_BY_RARITY,
      },
      dustExchangeCost: DUST_EXCHANGE_COST,
      dustExchangeReward: DUST_EXCHANGE_REWARD,
      craftedItemEffects: publicCraftedItemEffects(),
    });
  });

  // Обмен ресурсов замка на материалы кузницы отключён: он делал материалы
  // бесконечными (золото/дерево есть всегда), обесценивая и сундуки боссов, и
  // покупку материалов. Материалы теперь добываются боями или покупаются.
  app.post('/api/craft/convert-resource', (_req, res) => {
    res.status(410).json({
      error: 'Обмен ресурсов на материалы отключён. Материалы выпадают из сундуков боссов.',
      code: 'RESOURCE_CONVERT_DISABLED',
    });
  });

  /**
   * Ковка предмета (1.9.38): +1 к уровню закалки при удаче.
   *
   * Провал сжигает материалы и попытку, но НЕ откатывает уровень — полный
   * откат, как в Summoners War, для нашей аудитории слишком жесток. Первые три
   * уровня гарантированы, дальше шанс падает с 85% до 30%.
   */
  app.post('/api/craft/forge', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
        if (!user) return { status: 404, body: { error: 'not found' } };
        const itemId = String(req.body.itemId || '');
        normalizeEquipment(user);
        // 1.9.71: itemId — ключ ЭКЗЕМПЛЯРА, рецепт достаём из ролла.
        const recipe = recipeOf(user, itemId);
        if (!recipe) return { status: 400, body: { error: 'Предмет не найден', code: 'ITEM_UNKNOWN' } };
        if (!(user.equipmentInventory || []).includes(itemId)) {
          return { status: 400, body: { error: 'Этого предмета у тебя нет', code: 'ITEM_NOT_OWNED' } };
        }
        ensureUserMaterials(user);
        user.forgeLevels = user.forgeLevels || {};
        const level = Math.max(0, Math.floor(user.forgeLevels[itemId] || 0));
        if (level >= gearForging.MAX_FORGE_LEVEL) {
          return { status: 400, body: { error: 'Предмет уже выкован до максимума', code: 'FORGE_MAXED' } };
        }

        // Камень попытки (2.0.16): не обязателен, но если указан — должен быть
        // в наличии и тратится при любом исходе.
        const stoneId = req.body.stoneId ? String(req.body.stoneId) : null;
        const stone = stoneId ? gearForging.forgeStone(stoneId) : null;
        if (stoneId && !stone) {
          return { status: 400, body: { error: 'Неизвестный камень', code: 'STONE_UNKNOWN' } };
        }
        if (stone && (user.materials?.[stone.id] || 0) < 1) {
          return { status: 400, body: { error: 'Камня нет в запасе', code: 'STONE_MISSING' } };
        }

        const cost = gearForging.forgeCost(level, recipe.rarity);
        if (!canPayMaterials(user, cost.materials)) {
          return { status: 400, body: { error: insufficientMaterialsError(user, cost.materials), code: 'NO_TEMPER_CORES' } };
        }
        // 2.0.17: заточка стоит только закалочные ядра — ресурсы замка из неё
        // убраны, барьером остаётся редкий материал.
        payMaterials(user, cost.materials);
        // Камень сгорает всегда — и при успехе, и при провале.
        if (stone) payMaterials(user, { [stone.id]: 1 });

        // Редкость вещи влияет на первый шаг: у легендарных и мифических он
        // тяжелее (88% против 92%).
        const roll = gearForging.attemptForge(level, Math.random, recipe?.rarity, stone?.id || null);
        // Записываем ЛЮБОЙ исход: успех поднимает уровень, провал сбрасывает
        // заточку в ноль (2.0.16, ТЗ владельца) — начинать приходится заново.
        user.forgeLevels[itemId] = roll.newLevel;

        const result = {
          status: 200,
          body: {
            success: roll.success,
            chance: roll.chance,
            level: roll.newLevel,
            lostLevels: roll.lostLevels || 0,
            stone: roll.stone || null,
            user: publicState(user),
          },
        };
        markResult(result);
        await saveDataToDisk(user.id);
        return result;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  /**
   * Перековка предмета (1.9.71): перекат характеристик за руны перековки.
   *
   * Не путать с /api/craft/reforge — там переплавка МАТЕРИАЛОВ, механика
   * старше и к снаряжению отношения не имеет.
   *
   * Первая характеристика не трогается никогда. До двух остальных можно
   * закрепить: 20 рун без замков, 50 с одним, 100 с двумя. С шансом 5% у
   * предмета появляется дополнительный слот.
   */
  app.post('/api/gear/reforge', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
        if (!user) return { status: 404, body: { error: 'not found' } };
        const itemId = String(req.body.itemId || '');
        normalizeEquipment(user);
        const recipe = recipeOf(user, itemId);
        if (!recipe) return { status: 400, body: { error: 'Предмет не найден', code: 'ITEM_UNKNOWN' } };
        if (!(user.equipmentInventory || []).includes(itemId)) {
          return { status: 400, body: { error: 'Этого предмета у тебя нет', code: 'ITEM_NOT_OWNED' } };
        }
        ensureUserMaterials(user);

        const enriched = enrichRecipe(recipe);
        // Старый ролл сначала переезжает в актуальный формат — перековывать
        // плоские характеристики (v≤2) нечем, у них нет диапазонов.
        const roll = normalizeRoll(user.equipmentRolls?.[itemId], enriched);
        const check = gearReforge.validateReforgeRequest(roll, enriched, req.body.locks);
        if (!check.ok) return { status: 400, body: { error: check.error, code: check.code } };

        const cost = { [gearReforge.REFORGE_MATERIAL]: check.cost };
        if (!canPayMaterials(user, cost)) {
          return {
            status: 400,
            body: { error: insufficientMaterialsError(user, cost), code: 'NO_REFORGE_RUNES' },
          };
        }
        payMaterials(user, cost);

        const before = roll.props.map((p) => ({ ...p }));
        const outcome = gearReforge.reforgeItemRoll(roll, enriched, { locks: check.locks });
        user.equipmentRolls[itemId] = outcome.roll;

        const result = {
          status: 200,
          body: {
            itemId,
            locks: check.locks,
            costPaid: cost,
            before,
            roll: outcome.roll,
            bonusSlotAdded: outcome.bonusSlotAdded,
            user: publicState(user),
          },
        };
        markResult(result);
        await saveDataToDisk(user.id);
        return result;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  app.post('/api/craft/reforge', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
        const { materialId, times } = req.body;
        if (!user) return { status: 404, body: { error: 'not found' } };
        ensureUserMaterials(user);
        const forged = reforgeCommonMaterials(user, materialId, times);
        if (!forged.ok) return { status: 400, body: { error: forged.error } };
        const result = { status: 200, body: { results: forged.results, user: publicState(user) } };
        markResult(result);
        await saveDataToDisk(user.id);
        return result;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  app.post('/api/craft/reforge-epic', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
        const { materialId, targetMaterialId, times } = req.body;
        if (!user) return { status: 404, body: { error: 'not found' } };
        ensureUserMaterials(user);
        const forged = reforgeRareToEpic(user, materialId, targetMaterialId, times);
        if (!forged.ok) return { status: 400, body: { error: forged.error } };
        const result = { status: 200, body: { ...forged, user: publicState(user) } };
        markResult(result);
        await saveDataToDisk(user.id);
        return result;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  app.post('/api/craft/sell-material', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
        const { materialId, amount } = req.body;
        if (!user) return { status: 404, body: { error: 'not found' } };
        ensureUserMaterials(user);
        const sold = sellMaterials(user, materialId, amount);
        if (!sold.ok) return { status: 400, body: { error: sold.error } };
        // Выдача — через леджер (2.0.21, аудит): раньше золото за материалы
        // писалось прямо в профиль и в журнал экономики не попадало.
        ac.applyResourceChange(user, sold.grant, {
          actionType: 'sell_materials',
          requestId: req.securityContext?.requestId,
          meta: { materialId, amount: Number(amount) || 0 },
        });
        const result = { status: 200, body: { gold: sold.gold, user: publicState(user) } };
        markResult(result);
        await saveDataToDisk(user.id);
        return result;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  /**
   * Крафт камня заточки из материалов (2.0.16). Узкий роут вместо общего
   * «крафта по рецепту»: камни — единственное, что сейчас собирают, и правила
   * у них свои.
   */
  app.post('/api/craft/stone', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
        if (!user) return { status: 404, body: { error: 'not found' } };
        const recipe = stoneRecipes.stoneRecipe(req.body.stoneId);
        if (!recipe) return { status: 400, body: { error: 'Неизвестный камень', code: 'STONE_UNKNOWN' } };

        const lock = ac.assertActionAllowed(user, 'rewards');
        if (!lock.ok) return { status: 403, body: lock };

        ensureUserMaterials(user);
        if (!stoneRecipes.canCraftStone(user, recipe)) {
          const missing = stoneRecipes.missingForStone(user, recipe);
          return {
            status: 400,
            body: {
              error: insufficientMaterialsError(user, recipe.cost),
              code: 'STONE_NEED_MATERIALS',
              missing,
            },
          };
        }

        payMaterials(user, recipe.cost);
        // 2.0.19 (баг: «скрафтил жребий, а его количество 0 и в ковке пусто»).
        // Камень клали через applyResourceChange — а он пишет только в
        // user.resources и только по TRACKED_KEYS. Ключа crimson_lot там нет,
        // цикл молча пропускал его: материалы за крафт списывались, камень не
        // появлялся нигде. Кладём туда, где камень и живёт, — в инвентарь
        // материалов, тем же addMaterial, что и любой другой дроп.
        addMaterial(user, recipe.output, recipe.count);
        // Запись в журнал экономики оставляем — анти-чит по ней видит источник
        // камня. Начисления она не делает (ключ не из TRACKED_KEYS), и это
        // теперь осознанно, а не по недосмотру.
        ac.applyResourceChange(user, { [recipe.output]: recipe.count }, {
          actionType: 'craft_stone',
          requestId: req.securityContext?.requestId,
          // 2.0.21: намерение теперь заявлено флагом, а не подразумевается.
          // Без него леджер считает ключ материала потерянной выдачей и кричит
          // об этом — ровно та проверка, которой не хватало, когда камень
          // пропадал молча.
          logOnly: true,
          meta: { stoneId: recipe.id },
        });

        const result = {
          status: 200,
          body: { stoneId: recipe.id, count: recipe.count, user: publicState(user) },
        };
        markResult(result);
        await saveDataToDisk(user.id);
        return result;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  app.post('/api/dust/exchange', async (req, res) => {
    try {
      const { status, body } = await withConflictRetry(req.body.userId, async (user) => {
        if (!user) return { status: 404, body: { error: 'not found' } };
        const result = dustExchange(user);
        if (!result.ok) return { status: 400, body: { error: result.error } };
        ac.applyResourceChange(user, result.grant, {
          actionType: 'dust_exchange',
          requestId: req.securityContext?.requestId,
        });
        await saveDataToDisk(user.id);
        return { status: 200, body: { reward: result.reward, user: publicState(user) } };
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  function executeMaterialCraft(user, recipeId) {
    ensureUserMaterials(user);
    normalizeEquipment(user);

    const recipe = getRecipeById(recipeId);
    if (!recipe) return { ok: false, status: 400, error: 'Неизвестный рецепт' };

    if (!canPayMaterials(user, recipe.cost)) {
      return { ok: false, status: 400, error: insufficientMaterialsError(user, recipe.cost) };
    }

    if (recipe.outputType === 'equip') {
      const equipRecipe = RECIPE_BY_ID[recipe.outputId];
      if (!equipRecipe) return { ok: false, status: 400, error: 'Снаряжение не найдено' };
      // 1.9.71: повторный крафт разрешён — каждый предмет получает свой itemUid.
      const roll = rollEquipmentItem(enrichRecipe(equipRecipe));
      const itemUid = roll.itemUid || newItemUid();
      roll.itemUid = itemUid;
      roll.recipeId = equipRecipe.id;
      const add = backpackAddItem(user, 'equip', itemUid, 1);
      if (!add.ok) return { ok: false, status: 400, error: 'Рюкзак полон — освободите место' };
      payMaterials(user, recipe.cost);
      user.equipmentRolls[itemUid] = roll;
      user.equipmentInventory.push(itemUid);
      questProgress(user, 'crafts');
      return {
        ok: true,
        recipeId,
        itemName: recipe.name,
        outputType: recipe.outputType,
        outputId: recipe.outputId,
        itemUid,
        item: {
          ...enrichRecipe(equipRecipe),
          itemUid,
          roll,
          bonus: roll.bonus,
          bonusText: formatCombatBonus(roll.bonus),
          power: roll.power,
          rolled: true,
        },
        costPaid: recipe.cost,
      };
    } else if (recipe.outputType === 'crafted') {
      const add = backpackAddItem(user, 'crafted', recipe.outputId, 1);
      if (!add.ok) return { ok: false, status: 400, error: 'Рюкзак полон — освободите место' };
      payMaterials(user, recipe.cost);
    } else {
      return { ok: false, status: 400, error: 'Неизвестный тип результата' };
    }

    questProgress(user, 'crafts');
    return {
      ok: true,
      recipeId,
      itemName: recipe.name,
      outputType: recipe.outputType,
      outputId: recipe.outputId,
      costPaid: recipe.cost,
    };
  }

  /**
   * Крафт расходников по рецептам отключён (2.0.15, решение владельца:
   * «рецепты больше не нужны»). Роут оставлен и отвечает понятной ошибкой, а не
   * молчаливым 404: у части игроков в кэше может висеть старый интерфейс, и
   * они получат объяснение вместо непонятного сбоя. Уже скрафченные расходники
   * лежат в рюкзаке и работают как прежде — отбирать купленное нельзя.
   */
  app.post('/api/craft/create', async (req, res) => {
    res.status(410).json({
      error: 'Крафт по рецептам больше не доступен',
      code: 'RECIPES_REMOVED',
    });
  });


  app.post('/api/craft/material', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
        const { recipeId } = req.body;
        if (!user) return { status: 404, body: { error: 'not found' } };

        const lock = ac.assertActionAllowed(user, 'rewards');
        if (!lock.ok) return { status: 403, body: lock };

        applyPassiveIncome(user);
        const crafted = executeMaterialCraft(user, recipeId);
        if (!crafted.ok) return { status: crafted.status || 400, body: { error: crafted.error } };

        const result = { status: 200, body: { ...crafted, user: publicState(user) } };
        markResult(result);
        await saveDataToDisk(user.id);
        return result;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });

  app.post('/api/crafted/use', async (req, res) => {
    try {
      const { status, body } = await withIdempotentResult(req.body.userId, req.securityContext?.requestId, async (user, markResult) => {
        const { itemId } = req.body;
        if (!user) return { status: 404, body: { error: 'not found' } };

        const lock = ac.assertActionAllowed(user, 'rewards');
        if (!lock.ok) return { status: 403, body: lock };

        applyPassiveIncome(user);
        ensureCraftBuffs(user);
        const used = useCraftedItem(user, itemId);
        if (!used.ok) return { status: 400, body: { error: used.error } };

        const result = { status: 200, body: { ...used, user: publicState(user) } };
        markResult(result);
        await saveDataToDisk(user.id);
        return result;
      });
      res.status(status).json(body);
    } catch (e) {
      respondPersistError(res, e);
    }
  });
}

module.exports = { registerCraftRoutes };
