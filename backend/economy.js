/**
 * Unified game economy — all upgrade / purchase price formulas.
 * Round numbers (500 / 1000 steps) for sensible progressive scaling.
 */

/**
 * Глобальный множитель «мягких» валют (золото/дерево/камень/железо).
 * Масштабирует ОДНОВРЕМЕННО цены, доход, капы, старт и награды — соотношения
 * (время на покупку, часы оффлайн-капа) не меняются, но числа выглядят весомее.
 * Кристаллы/пыль/карты НЕ масштабируются: кристаллы привязаны к $ в магазине.
 */
const ECON_SCALE = 10;

/** Four dedicated production buildings; level 1 totals 12,000 resources/hour. */
// 1.5.8: стартовый пассивный доход поднят до 3000/час на КАЖДЫЙ ресурс
// (gold/wood/stone/iron), итого 12 000/час на 1 уровне. Доли ресурсов теперь
// равные (по 25%). База НЕ масштабируется — вместо этого прокачка зданий добычи
// ощутимо поднимает доход (см. RESOURCE_BUILDING_GROWTH ниже).
const RESOURCE_PRODUCTION = {
  gold:  { building: 'gold_mine', basePerHour: 3000 },
  wood:  { building: 'sawmill', basePerHour: 3000 },
  stone: { building: 'quarry', basePerHour: 3000 },
  iron:  { building: 'iron_mine', basePerHour: 3000 },
};
/**
 * Прирост добычи за уровень здания — ЗАТУХАЮЩИЙ (1.9.38, по итогам аудита
 * экономики, docs/economy-audit-2026-08.md).
 *
 * Было: постоянные +45% на каждом уровне. С 1-го по 15-й это давало рост в 182
 * раза, и к третьей неделе сезона игрок получал больше, чем успевал тратить.
 * В Clash of Clans та же шахта растёт всего в 32 раза, причём множитель падает
 * с уровнем: ×1.50 на ранних, ×1.23 в середине, ×1.18 на поздних
 * (coc.guide/resource/gold-mine). Повторяем эту форму: ранние уровни
 * по-прежнему ощутимо ускоряют, поздние перестают взрывать экономику.
 *
 * Итог на 15-м уровне: рост ×36 вместо ×182.
 */
const RESOURCE_GROWTH_BANDS = [
  { upTo: 5, rate: 1.45 },   // 1→5: старт бодрый, как и был
  { upTo: 12, rate: 1.30 },  // 6→12: середина сезона
  { upTo: Infinity, rate: 1.18 }, // 13+: хвост, где раньше был взрыв
];

/** Множитель добычи для здания уровня level (произведение по полосам). */
function resourceGrowthMultiplier(level) {
  let mult = 1;
  let prev = 1;
  for (const band of RESOURCE_GROWTH_BANDS) {
    const top = Math.min(level, band.upTo);
    if (top <= prev) continue;
    mult *= Math.pow(band.rate, top - prev);
    prev = top;
    if (prev >= level) break;
  }
  return mult;
}

function resourceProductionPerHour(buildings, resource) {
  const cfg = RESOURCE_PRODUCTION[resource];
  if (!cfg) return 0;
  const level = Math.max(1, Math.floor(buildings?.[cfg.building]?.level || 1));
  return cfg.basePerHour * resourceGrowthMultiplier(level);
}

function resourceProductionIncome(buildings) {
  return Object.fromEntries(
    Object.keys(RESOURCE_PRODUCTION).map((resource) => [resource, resourceProductionPerHour(buildings, resource) / 3600]),
  );
}

/** Round to nearest step (default 500). */
function roundNice(value, step = 500) {
  return Math.round(value / step) * step;
}

// ── Institute (research tiers) ───────────────────────────────
// Tier N cost = 50 000 × 3^N  →  50k, 150k, 450k, 1.35M, 4.05M, 12.15M (6 тиров)
// 1.5.8: +50% (было 5000) — исследования института не должны прокачиваться за сезон.
const RESEARCH_BASE = 7500 * ECON_SCALE;
const RESEARCH_GROWTH = 3;

function researchCost(_node, currentTier) {
  return roundNice(RESEARCH_BASE * Math.pow(RESEARCH_GROWTH, currentTier), 500);
}

// ── Legacy-здания вне карты города (kazarma, sokrovischnitsa, laboratoriya) ──
// Эти три здания НЕ входят в карту города (buildings-progression.js), но живы:
// качаются через /api/building/upgrade из CastleTab и дают реальные бонусы —
// казарма: HP/ATK в бою, сокровищница: +3% золота/уровень в calcIncome,
// лаборатория: скидка на прокачку навыков. Их кривые цен поэтому НЕ удалены.
// Здания карты (gold_mine, sawmill, quarry, iron_mine, kuznitsa→forge,
// akademiya→institute, arena, shop, market) ценой отсюда НЕ пользуются —
// в routes/buildings.js их всегда перехватывает ветка buildings-progression.
// 1.4.2: мёртвая кривая производственных зданий (500×1.65^L) удалена —
// все четыре добывающих здания на карте, двойной системы цен больше нет.
// Level L cost = 2500 × 2^L  →  5k, 10k, 20k, 40k …
const BUILDING_UPGRADE_BASE = 2500 * ECON_SCALE;
const BUILDING_UPGRADE_GROWTH = 2;
const LAB_UPGRADE_BASE = 250;
// Было 1.6 → 1.35 → 1.22. Лаборатория качается за алмазы: при 1.35 кумулятив
// уровней 1→19 составлял 287 800💎 — много лет F2P за одно здание. Рост 1.22
// даёт кумулятив 1→19 = 59 250💎 (порядок исторического балансного документа,
// ~75k💎) — здание остаётся дорогим, но достижимым.
const LAB_UPGRADE_GROWTH = 1.22;

const BUILDINGS_META = {
  kazarma:         { resource: 'gold' },
  kuznitsa:        { resource: 'wood' },
  akademiya:       { resource: 'gold' },
  sokrovischnitsa: { resource: 'stone' },
  laboratoriya:    { resource: 'crystals' },
  arena:           { resource: 'gold' },
  gold_mine:       { resource: 'wood', production: 'gold' },
  sawmill:         { resource: 'gold', production: 'wood' },
  quarry:          { resource: 'wood', production: 'stone' },
  iron_mine:       { resource: 'stone', production: 'iron' },
  // 1.4.1: здания карты города. Цена берётся из buildings-progression
  // (два ресурса), поле resource оставлено как совместимый фолбэк.
  shop:            { resource: 'wood' },
  market:          { resource: 'wood' },
};

function upgradeCost(building, level) {
  if (building === 'laboratoriya') {
    // Level L cost = round50(250 × 1.22^L) — см. комментарий у LAB_UPGRADE_GROWTH.
    return roundNice(LAB_UPGRADE_BASE * Math.pow(LAB_UPGRADE_GROWTH, level), 50);
  }
  // Для зданий карты города эта ветка недостижима в игре (их цену считает
  // buildings-progression) — достаётся только legacy-зданиям вне карты.
  return roundNice(BUILDING_UPGRADE_BASE * Math.pow(BUILDING_UPGRADE_GROWTH, level), 500);
}

// ── Castle level (gate for other systems) ────────────────────
// Стоимость апгрейда замка считается в buildings-progression.js
// (BP.upgradeCostFor('castle', …)) — здесь отдельной формулы нет.

// ── Forge / equipment craft ──────────────────────────────────
// 1.9.0 (решение владельца): ПЛОСКАЯ цена по редкости.
//   - одна и та же цена для всех предметов редкости (без «тиров» внутри слота);
//   - цена НЕ растёт от того, сколько легендарок уже сковано;
//   - материалы из крафта снаряжения убраны совсем.
// Прежняя схема (база × множитель редкости × тир) давала три разные цены внутри
// одной редкости: вторая легендарка выходила дороже первой — игроки жаловались
// именно на это (плюс клиентский фолбэк-каталог показывал старые 37–49к💎).
//
/**
 * 2.0.23 (решение владельца): МЯГКИХ РЕСУРСОВ В КОВКЕ НЕТ СОВСЕМ.
 *
 * В 2.0.22 из ковки убрали только золото, а дерево/камень/железо и алмазы
 * остались — легендарка стоила 9.6 млн ресурсов и 3000💎 сверх материалов.
 * Постановка: «сделаем без ресурсов, а только материалы». Ресурсы зарабатываются
 * в башне и на карте и идут на здания и прокачку героев; барьер снаряжения —
 * это добыча с боссов (сердце босса, кровавые рубины и именные трофеи).
 *
 * Таблица оставлена пустой, а не удалена: gearCraftCost остаётся в контракте
 * (клиент, /api/equipment/catalog и applyCraftCost ждут объект), и вернуть
 * ресурсы при желании — это правка одной таблицы, а не пересборка ковки.
 */
const GEAR_FLAT_COST = {
  common:    {},
  uncommon:  {},
  rare:      {},
  epic:      {},
  legendary: {},
};

/**
 * Кровавые рубины — в КАЖДОМ рецепте (2.0.23, решение владельца: «у всех сердце
 * боса и кровавый изумруд нужен»).
 *
 * Ставка владельца (2.0.23, после первой прикидки: «кровавый изумруд мал»):
 * легендарка 2000, эпик 1000, ниже — заметно дешевле. Раз мягких ресурсов в
 * ковке больше нет, рубины остались ЕДИНСТВЕННОЙ валютой снаряжения, и цена
 * должна это отражать: легендарка обязана стоить недели, а не одного дня.
 *
 * Порядок величин: потолок начисления с боёв — BLOOD_RUBY_DAILY_CAP = 300 в
 * сутки (account-talents.js), обменник даёт ещё до 200 (два лота по 100 за
 * 1 млн золота), сезонный пропуск и магазин идут мимо потолка. То есть
 * легендарка — это порядка недели накопления, эпик — трёх-четырёх дней.
 * Те же рубины тратятся на таланты аккаунта, поэтому ковка легендарок стала
 * настоящим выбором, а не проходной тратой.
 *
 * Рубины НЕ лежат в user.resources (это поле верхнего уровня, вне ресурсного
 * реестра), поэтому идут отдельным полем рецепта, а не внутри cost —
 * chargeResources о таком ключе не знает.
 */
const GEAR_BLOOD_RUBIES = {
  common: 50, uncommon: 150, rare: 400, epic: 1000, legendary: 2000,
};

/** Цена крафта по редкости. tierIndex оставлен в сигнатуре — он больше не влияет. */
function gearCraftCost(recipe, _tierIndex = 0) {
  const flat = GEAR_FLAT_COST[recipe?.rarity] || GEAR_FLAT_COST.common;
  return { ...flat };
}

/** Кровавые рубины за ковку предмета этой редкости. */
function gearRubyCost(recipe) {
  return GEAR_BLOOD_RUBIES[recipe?.rarity] ?? GEAR_BLOOD_RUBIES.common;
}

/**
 * Рубины лежат в user.bloodRubies, а не в user.resources — списываем их
 * отдельно, тем же способом, что и таланты аккаунта (account-talents.js).
 */
function rubyBalance(user) {
  return Math.max(0, Math.floor(Number(user?.bloodRubies) || 0));
}

function canPayRubies(user, amount) {
  return rubyBalance(user) >= Math.max(0, Math.floor(amount || 0));
}

function payRubies(user, amount) {
  const need = Math.max(0, Math.floor(amount || 0));
  if (need <= 0) return true;
  if (!canPayRubies(user, need)) return false;
  user.bloodRubies = rubyBalance(user) - need;
  return true;
}

/**
 * Материалы за ковку снаряжения (2.0.22, решение владельца).
 *
 * До этого снаряжение стоило только мягкие ресурсы, а материалы из боссовых
 * сундуков не расходовались НИГДЕ — копились мёртвым грузом. Теперь каждая
 * редкость тратит свои, по нарастающей, и осколки мирового босса
 * (world_boss_shard) входят в эпик и легендарку: у босса появляется смысл
 * помимо рейтинга.
 */
/**
 * Базовые материалы редкости — то, что тратит ЛЮБОЙ предмет этого уровня.
 * До эпического уровня редкий материал нужен в штуках (1–2), у эпических и
 * легендарных счёт идёт на десятки: разрыв между «поковырялся» и «собирал».
 */
// Базовые (не именные) материалы редкости. Осколки мирового босса убраны
// совсем (2.0.22, решение владельца) — их роль забрало сердце босса
// (см. GEAR_BOSS_HEART; с 2.0.24 — только от редкой вещи и выше).
const GEAR_MATERIAL_BASE = {
  common:    { iron_ore: 12, wood_mat: 8 },
  uncommon:  { iron_ore: 20, wood_mat: 14, beast_leather: 10 },
  rare:      { iron_ore: 30, stone_dust: 20, silver_shard: 6 },
  // 02.09 (решение владельца): эпик — ТРИ вида материалов (сердце + базовый
  // ярус), легендарка — ЧЕТЫРЕ (сердце + три именных трофея, см. GEAR_SIGNATURE).
  // Базовый ярус остаётся только эпику: лесенка по видам 3 < 4, по штукам
  // 31 < 35, по рубинам 1000 < 2000.
  epic:      { blood_crystal: 14, magic_essence: 12 },
  legendary: {},
};

/**
 * Сердце босса — фиксированно по редкости (2.0.22, решение владельца):
 * редкие 3, эпические 5, легендарные 8. Единственный материал, общий для всей
 * экипировки; именные трофеи у каждого предмета свои.
 *
 * 2.0.24 (решение владельца): из обычных и необычных рецептов сердце УБРАНО.
 * Сердца падают только с мирового босса (3+2 попытки в день), и требование
 * «1–2 сердца за стартовую вещь» запирало прогресс новичка событием, которое
 * он ещё не тянет. Редкие и выше сердце используют по-прежнему.
 */
const GEAR_BOSS_HEART = { rare: 3, epic: 5, legendary: 8 };

/**
 * ИМЕННОЙ материал предмета (2.0.22, решение владельца): «одному нужно сердце
 * босса, другому тёмная реликвия». Иначе вся редкость собиралась одним и тем же
 * набором, и добыча делилась на «нужную» и «мусор» — а мусор копился горой.
 *
 * Кому что достанется, решает хеш id рецепта: распределение стабильное (у меча
 * всегда один и тот же материал, а не новый после каждого перезапуска) и при
 * этом ровное по всему каталогу.
 */
/**
 * СЛУЖЕБНЫЕ материалы — в рецепты снаряжения не входят никогда (2.0.23,
 * правило владельца: «в шмотки не включай материал для ковки и материал для
 * перековки статов»).
 *
 * У каждого своя работа, и смешивать их с ценой предмета нельзя:
 *   temper_core       — заточка уже скованного (gear-forging.js);
 *   reforge_rune      — перековка характеристик (gear-reforge.js);
 *   steady_hand_stone — необязательный камень на шанс ковки.
 *
 * Попади любой из них в именной пул — игрок оказался бы перед выбором «выковать
 * предмет ИЛИ прокачать уже имеющийся», причём за один и тот же материал.
 * Правило стережёт тест gear-craft-prices.test.js.
 */
/** «Камень верной руки» — необязательный камень на шанс УДАЧНОЙ КОВКИ. */
const LUCK_STONE_ID = 'steady_hand_stone';

const SERVICE_MATERIALS = (() => {
  const { TEMPER_MATERIAL, FORGE_STONE_IDS } = require('./gear-forging');
  const { REFORGE_MATERIAL } = require('./gear-reforge');
  // Собираем ИЗ САМИХ СИСТЕМ, а не списком руками: «Багровый жребий» попал в
  // рецепты именно потому, что выглядел обычным эпическим трофеем, а на деле
  // был камнем заточки (+10% к шансу) — как и «Печать зарока». Теперь любой
  // новый камень попадёт сюда сам, без правки этого файла.
  return [...new Set([TEMPER_MATERIAL, REFORGE_MATERIAL, LUCK_STONE_ID, ...FORGE_STONE_IDS])];
})();

/**
 * Именные трофеи — только «чистые» эпические материалы, у которых нет своей
 * механики. После выноса камней заточки их осталось ровно три, поэтому набор
 * из трёх штук у эпика и легендарки теперь ОДИН на всех: чередовать нечего.
 * Вернуть разнообразие можно только новыми эпическими трофеями.
 */
const EPIC_SIGNATURE_POOL = ['dark_relic', 'dragon_shard', 'ancient_seal']
  .filter((id) => !SERVICE_MATERIALS.includes(id));
const RARE_SIGNATURE_POOL = ['rune_shard', 'blood_crystal', 'magic_essence', 'silver_shard']
  .filter((id) => !SERVICE_MATERIALS.includes(id));
/**
 * 2.0.23 (решение владельца): «начиная с эпических — 3 эпических материала,
 * для каждого шмота разные, количество зависит от редкости».
 *
 * Эпик поднят с 2 материалов до 3, легендарка уже брала 3. Количество растёт
 * с редкостью: 5 штук у эпика (было 6 — игроки: «слишком много», 02.09),
 * 9 у легендарки. Лесенка монотонна: редкое 4 < эпическое 5 < легендарное 9.
 *
 * Эпических трофеев в игре ровно четыре (boss_heart идёт отдельным обязательным
 * материалом, temper_core и reforge_rune заняты заточкой и перековкой), поэтому
 * «3 из 4» даёт четыре разных набора — предмету достаётся свой стабильно, по
 * хешу id. Больше вариантов появится, когда добавим новые эпические материалы.
 */
const GEAR_SIGNATURE = {
  rare:      { pool: RARE_SIGNATURE_POOL, pick: 1, qty: 4 },
  // Именные трофеи — только легендарному ярусу (02.09, решение владельца):
  // эпик упрощён до трёх видов материалов, легендарка — четыре (сердце + 3×9).
  legendary: { pool: EPIC_SIGNATURE_POOL, pick: 3, qty: 9 },
};

function hashInt(str) {
  let hash = 0;
  const str2 = String(str || '');
  for (let i = 0; i < str2.length; i += 1) hash = (hash * 31 + str2.charCodeAt(i)) % 1000000007;
  return hash;
}

/** Выбрать `pick` РАЗНЫХ элементов пула детерминированно по id рецепта. */
function pickSignature(recipeId, pool, pick) {
  const out = [];
  const avail = [...pool];
  let seed = hashInt(recipeId) + 1;
  for (let i = 0; i < pick && avail.length; i += 1) {
    const idx = seed % avail.length;
    out.push(avail.splice(idx, 1)[0]);
    seed = Math.floor(seed / avail.length) + hashInt(recipeId + ':' + i) + 1;
  }
  return out;
}

const GEAR_MATERIAL_COST = GEAR_MATERIAL_BASE; // совместимость с прежним именем

/**
 * Шанс успешной ковки по редкости (решение владельца). Неудача забирает
 * ресурсы и материалы, но не предмет — предмета ещё нет.
 */
const GEAR_CRAFT_CHANCE = {
  common: 0.95,
  uncommon: 0.95,
  rare: 0.82,
  epic: 0.72,
  legendary: 0.65,
};

/** Прибавка к шансу от одного «Камня верной руки». */
const LUCK_STONE_BONUS = 0.10;

/**
 * Бонус кузницы к шансу ковки (предложение игрока, 2.1.x). Скидка кузницы на
 * верхних уровнях почти не ощущается (+1.3% за уровень: 19→20 экономит ~26
 * рубинов на легендарке), и достраивать её было незачем. С 16 уровня каждый
 * уровень добавляет +3% к шансу: на 20-м +15% — легендарка 80%, с камнем 90%.
 * Скидка остаётся: уже вложившиеся игроки ничего не теряют.
 */
const FORGE_CHANCE_FROM_LEVEL = 16;
const FORGE_CHANCE_PER_LEVEL = 0.03;
const FORGE_CHANCE_MAX_LEVEL = 20;

function forgeCraftChanceBonus(forgeLevel) {
  const lvl = Math.min(FORGE_CHANCE_MAX_LEVEL, Math.floor(Number(forgeLevel) || 0));
  if (lvl < FORGE_CHANCE_FROM_LEVEL) return 0;
  return (lvl - FORGE_CHANCE_FROM_LEVEL + 1) * FORGE_CHANCE_PER_LEVEL;
}

function gearCraftChance(recipe, { luckStones = 0, forgeLevel = 0 } = {}) {
  const base = GEAR_CRAFT_CHANCE[recipe?.rarity] ?? GEAR_CRAFT_CHANCE.common;
  // Камень кладётся один за ковку: две штуки не складываются в 20%, иначе
  // шанс легко доводится до гарантии и редкость перестаёт что-то значить.
  const bonus = luckStones > 0 ? LUCK_STONE_BONUS : 0;
  // Округление до сотых: 0.65 + 0.15 даёт 0.8000000000000002, а шанс
  // показывается игроку и сравнивается в тестах.
  return Math.min(0.99, Math.round((base + bonus + forgeCraftChanceBonus(forgeLevel)) * 100) / 100);
}

/**
 * Шансы ковки игрока по редкостям — ГОТОВЫМИ числами для витрины
 * (publicState.craftChances). Клиент держал свою копию таблицы, и бонус
 * кузницы в ней не появился бы: витрина показывала бы одно, а бросок шёл по
 * другому.
 */
function craftChanceTable(forgeLevel) {
  const out = {};
  for (const rarity of Object.keys(GEAR_CRAFT_CHANCE)) {
    out[rarity] = {
      base: gearCraftChance({ rarity }, { forgeLevel }),
      withStone: gearCraftChance({ rarity }, { luckStones: 1, forgeLevel }),
    };
  }
  return out;
}

/**
 * «Мастерская легенд» (02.09, решение владельца): ПЕРВАЯ легендарная ковка
 * каждой недели — гарантированный успех (100%). Легендарный ярус и так
 * заперт ценой (2000 рубинов + 8 сердец + материалы ≈ две недели фарма), а
 * серия фейлов на 65% превращала эти недели в дым без прогресса — жалобы
 * «легендарки не крафтятся». Гарантия даёт предсказуемый темп 1 лега/неделю
 * тем, кто докачал кузницу до 15 (гейт легендарного яруса).
 */
function legendaryWeeklyGuaranteeAvailable(user, now = Date.now()) {
  const { weekKey } = require('./weekly-goals');
  return user?.legendaryCraftWeek !== weekKey(now);
}

/** Отметить использование недельной гарантии (при попытке ковки легендарной). */
function markLegendaryWeeklyCraft(user, now = Date.now()) {
  const { weekKey } = require('./weekly-goals');
  user.legendaryCraftWeek = weekKey(now);
  return user.legendaryCraftWeek;
}

function gearMaterialCost(recipe) {
  const rarity = recipe?.rarity || 'common';
  const base = { ...(GEAR_MATERIAL_BASE[rarity] || GEAR_MATERIAL_BASE.common) };
  const heart = GEAR_BOSS_HEART[rarity];
  if (heart) base.boss_heart = (base.boss_heart || 0) + heart; // сердце босса — всегда
  const sig = GEAR_SIGNATURE[rarity];
  if (sig) {
    for (const mat of pickSignature(recipe?.id, sig.pool, sig.pick)) {
      base[mat] = (base[mat] || 0) + sig.qty;
    }
  }
  return base;
}

function attachGearCosts(recipes) {
  return recipes.map(r => ({
    ...r,
    cost: gearCraftCost(r),
    // Рубины — отдельным полем, а не внутри cost: они лежат в user.bloodRubies,
    // вне ресурсного реестра, и chargeResources такого ключа не знает.
    bloodRubies: gearRubyCost(r),
    materials: gearMaterialCost(r),
    craftChance: gearCraftChance(r),
  }));
}

// ── Hero level (gold) ───────────────────────────────────────
// 1.9.38 (аудит прокачки): рост 1.18 → 1.11. При 1.18 отряд до 50 уровня стоил
// 2.73 млрд золота — 11.7 трёхмесячных дохода, почти три года игры, и потолок
// оставался декорацией. Теперь герой 1→50 стоит ≈33 млн, отряд ≈165 млн, то
// есть около 70% дохода за три месяца — тот горизонт, что и задуман: прокачка
// героев не сбрасывается между сезонами.
// Разгон внутри сезона держит не цена, а ПОТОЛОК = уровень лорда
// (hero-progression.js): без него кривая 1.11 сломала бы сезонный гейт.
const HERO_LEVEL_BASE = 2500 * ECON_SCALE;
const HERO_LEVEL_GROWTH = 1.11;

function heroLevelUpCost(heroLevel) {
  return roundNice(HERO_LEVEL_BASE * Math.pow(HERO_LEVEL_GROWTH, heroLevel), 500);
}

// ── Hero skill (crystals, before lab discount) ───────────────
// Skill level L cost = 500 × 1.35^L
// 1.4.2: рост смягчён 1.5 → 1.35 (навык 0→5 ≈ 3 600💎 ≈ 1–1.5 сезона
// вместо 2–3 — алмазы конкурировали с саммонами и крафтом).
const SKILL_UPGRADE_BASE = 500;
const SKILL_UPGRADE_GROWTH = 1.35;
const SKILL_GOLD_ALT_MAX_LEVEL = 3;
const MAX_SKILL_LEVEL = 10; // навык качается максимум до 10 уровня
// 1.4.2: ×12 → ×120 (ур.0 = 60 000🪙). При экономике ×10 прокачка за 6 000🪙
// была почти бесплатной и обесценивала алмазный путь. Альтернатива для ур.0–2
// СОХРАНЯЕТСЯ (её требуют тесты economy-balance), просто по честной цене.
const SKILL_GOLD_ALT_MULT = 120;

function skillUpgradeCost(skillLevel, currency = 'crystals') {
  const crystalCost = SKILL_UPGRADE_BASE * Math.pow(SKILL_UPGRADE_GROWTH, skillLevel);
  if (currency === 'gold' && skillLevel < SKILL_GOLD_ALT_MAX_LEVEL) {
    return roundNice(crystalCost * SKILL_GOLD_ALT_MULT, 500);
  }
  return roundNice(crystalCost, 50);
}

function skillUpgradeCostOptions(skillLevel) {
  if (skillLevel >= MAX_SKILL_LEVEL) return { maxed: true };
  const crystals = skillUpgradeCost(skillLevel, 'crystals');
  const opts = { crystals };
  if (skillLevel < SKILL_GOLD_ALT_MAX_LEVEL) {
    opts.gold = skillUpgradeCost(skillLevel, 'gold');
  }
  return opts;
}

// ── Amulets (gold) ───────────────────────────────────────────
// 1.5.8: 1-й уровень = 500K (было 50K — слишком дёшево), дальше ×1.9 по нарастающей.
// Level L cost = 50000 × ECON_SCALE × 1.9^L
const AMULET_BASE = 50000 * ECON_SCALE;
const AMULET_GROWTH = 1.9;

function amuletUpgradeCost(_amulet, currentLevel) {
  return roundNice(AMULET_BASE * Math.pow(AMULET_GROWTH, currentLevel), 500);
}

// ── Territory slot expansion (gold) ──────────────────────────
// Next slot cost = 10000 × 2.5^(currentSlots − 2)
const TERRITORY_EXPAND_BASE = 10000 * ECON_SCALE;
const TERRITORY_EXPAND_GROWTH = 2.5;

function territoryExpandCost(currentSlots) {
  return roundNice(TERRITORY_EXPAND_BASE * Math.pow(TERRITORY_EXPAND_GROWTH, currentSlots - 2), 1000);
}

// ── Backpack expansion (crystals, +10 slots per purchase) ────
// Purchase N cost = 500 × 2^N  (N = (slots − 40) / 10)
const BACKPACK_EXPAND_BASE = 500;
const BACKPACK_EXPAND_GROWTH = 2;

// Потолок расширений: без него цена удваивалась бесконечно (7-я покупка —
// 32 000 алмазов). 100 слотов — практический максимум для инвентаря.
const BACKPACK_MAX_SLOTS = 100;

function backpackExpandCost(currentSlots) {
  if (currentSlots >= BACKPACK_MAX_SLOTS) return null;
  const purchases = Math.max(0, Math.round((currentSlots - 40) / 10));
  return roundNice(BACKPACK_EXPAND_BASE * Math.pow(BACKPACK_EXPAND_GROWTH, purchases), 50);
}

// ── Hero star-up (dust) ──────────────────────────────────────
// 2026-09-13 (решение владельца: «поднятие звезды у всех героев — за пыль
// героя, стоимость сам распредели»). Звезда любой редкости стоит пыль и карты
// героя (starUpCards ниже), без героев на слияние. Цена следующей звезды = ставка редкости ×
// текущие звёзды. Ставка привязана к пыли за карту (heroes-config dustPerCard:
// 5/15/50/150/400): дубликат героя по-прежнему приближает звезду, но пыль общая
// — копится с любых дубликатов, сезонного пропуска и наград.
//   обычный 1→5:   30·(1+2+3+4)   = 300
//   редкий 1→5:    60·10          = 600
//   эпик 1→10:     150·45         = 6 750
//   легенда 1→10:  300·45         = 13 500
//   мифик 1→10:    600·45         = 27 000
// Прежняя цена (200 × звёзды × редкость) была «запасным путём» обычных и
// редких и стоила в 5–7 раз дороже, а эпик+ качались только слиянием.
const STAR_DUST_PER_STAR = Object.freeze({
  common: 30, uncommon: 45, rare: 60, epic: 150, legendary: 300, mythic: 600,
});

function starUpCost(hero) {
  let rarity = String(hero?.rarity || '').toLowerCase();
  if (!STAR_DUST_PER_STAR[rarity]) {
    const tier = hero?.tier || 2;
    rarity = tier >= 6 ? 'mythic' : tier >= 5 ? 'legendary' : tier >= 4 ? 'epic' : tier >= 3 ? 'rare' : 'common';
  }
  return STAR_DUST_PER_STAR[rarity] * Math.max(1, Number(hero?.stars) || 1);
}

// 2026-09-13, поправка владельца: «звезда — карты плюс пыль». Кроме пыли
// звезда берёт карты ЭТОГО героя из рюкзака — столько, сколько звёзд сейчас
// (1★→2★ — 1 карта, 2★→3★ — 2 …), та же лестница, что у прежнего слияния
// (hero-fusion.js sameHeroes). Героев-жертв больше не нужно.
//   обычный/редкий 1→5: 1+2+3+4 = 10 карт; эпик+ 1→10: 45 карт.
function starUpCards(hero) {
  return Math.max(1, Math.floor(Number(hero?.stars) || 1));
}

// И столько же карт ДРУГИХ героев той же редкости (игрок выбирает, какие) —
// вторая половина прежней цены слияния (hero-fusion.js otherHeroes), только
// картами. Проверка выбора — hero-fusion.js checkStarUpOtherCards.
function starUpOtherCards(hero) {
  return starUpCards(hero);
}

// Пыль за слияние эпик+ героев (карты + пыль). Чем выше звезда — тем больше
// пыли. Обычные/редкие (maxStars ≤ 5) слияние пылью не облагается (у них своя
// «пыльная» альтернатива starUpCost).
const FUSION_DUST_BASE = 60;
// Курс докупки пыли за кристаллы: 1💎 = DUST_PER_CRYSTAL пыли.
const FUSION_DUST_PER_CRYSTAL = 20;

function fusionDustCost(hero) {
  if (!hero || (hero.maxStars || 5) <= 5) return 0;
  const rarity = String(hero.rarity || '').toLowerCase();
  let mult = 1.6; // epic
  if (rarity === 'legendary') mult = 2.4;
  else if (rarity === 'mythic') mult = 3.4;
  else if (!rarity) {
    const tier = hero.tier || 4;
    mult = tier >= 6 ? 3.4 : tier >= 5 ? 2.4 : 1.6;
  }
  const nextStar = Math.max(1, (hero.stars || 0) + 1);
  return Math.round(FUSION_DUST_BASE * Math.pow(nextStar, 1.7) * mult);
}

// Сколько кристаллов нужно, чтобы покрыть нехватку пыли dustShort.
function fusionDustTopUpCrystals(dustShort) {
  return Math.max(0, Math.ceil(Math.max(0, dustShort) / FUSION_DUST_PER_CRYSTAL));
}

// ── Timers / speedup ─────────────────────────────────────────
/**
 * Мягкий потолок цены ускорения (2.0.9).
 *
 * Жалоба игроков: «алмазы за ускорение слишком высокие». Так и было: голая
 * степенная кривая на верхних уровнях уходила в 15 583💎 за замок 20-го уровня
 * — втрое дороже самой дорогой покупки в игре.
 *
 * Решение владельца: самое дорогое ускорение стоит 5 000💎, предыдущий уровень
 * — около 4 500💎. Линейным потолком min(5000, …) этого не добиться: он делает
 * верхние уровни неразличимыми (всё, что дольше шести суток, стоило бы ровно
 * 5 000). Поэтому кривая не обрезается, а НАСЫЩАЕТСЯ: цена асимптотически
 * подходит к SPEEDUP_SOFT_CAP, но никогда его не достигает.
 *
 * Константа 6100 подобрана под самое долгое улучшение в игре (замок 20 —
 * 386 часов после правки build-time.js): оно даёт ровно 4 999💎, замок 19 —
 * 4 430💎. Короткие ускорения при этом НЕ подорожали: шесть минут 21💎,
 * полтора часа 160💎 (было 163), сутки 1 172💎 (было 1 301).
 *
 * Менять потолок вместе с кривой времени: если верхняя полоса build-time.js
 * снова вырастет, максимум подползёт к 5 500-6 000💎.
 */
const SPEEDUP_SOFT_CAP = 6100;

function speedupCost(secondsRemaining) {
  const hours = Math.max(0, secondsRemaining) / 3600;
  const raw = 120 * Math.pow(hours, 0.75);
  return Math.max(10, Math.round(SPEEDUP_SOFT_CAP * (1 - Math.exp(-raw / SPEEDUP_SOFT_CAP))));
}

// ── Поход героев (Маяк) ─────────────────────────────────────
const EXPEDITION_BASE = {
  gold: 900 * ECON_SCALE,
  iron: 120 * ECON_SCALE,
  heroDust: 10,
  // 1.4.5: доход пыли ×1.5 (было 14–24) — трек звёзд legendary был самым медленным.
  heroDustMin: 21,
  heroDustMax: 36,
  summonCardChance: 0.06,
};

function expeditionRewards(bonusMultiplier = 1) {
  const mult = 1 + (bonusMultiplier || 0);
  const reward = {
    gold: roundNice(EXPEDITION_BASE.gold * mult, 50),
    iron: roundNice(EXPEDITION_BASE.iron * mult, 10),
    heroDust: Math.max(EXPEDITION_BASE.heroDustMin, Math.round((EXPEDITION_BASE.heroDustMin + EXPEDITION_BASE.heroDustMax) / 2 * mult)),
    summonCards: Math.random() < EXPEDITION_BASE.summonCardChance ? 1 : 0,
  };
  return reward;
}

// ── Казна замка: слив излишков дерева/камня ───────────────────
const CASTLE_DONATE_MIN = 500 * ECON_SCALE;
const CASTLE_DONATE_DAILY_CAP = 30000 * ECON_SCALE;
const CASTLE_TREASURY_MILESTONES = [
  { id: 'w100',  points: 100,  reward: { gold: 200 * ECON_SCALE, crystals: 8 } },
  { id: 'w250',  points: 250,  reward: { gold: 500 * ECON_SCALE, crystals: 15, iron: 40 * ECON_SCALE } },
  { id: 'w500',  points: 500,  reward: { gold: 1000 * ECON_SCALE, crystals: 25, iron: 80 * ECON_SCALE } },
  { id: 'w1000', points: 1000, reward: { gold: 2000 * ECON_SCALE, crystals: 40, heroDust: 25 } },
  { id: 'w1800', points: 1800, reward: { gold: 4000 * ECON_SCALE, crystals: 50, heroDust: 50, iron: 120 * ECON_SCALE, summonCards: 1 } },
];

function treasuryWeekKey(now = Date.now()) {
  const d = new Date(now);
  const day = d.getUTCDay();
  const diff = d.getUTCDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), diff));
  return monday.toISOString().slice(0, 10);
}

function donateTreasuryPoints(resType, amount) {
  // Делители масштабированы, чтобы очки казны копились в том же темпе, что и раньше.
  if (resType === 'wood') return Math.floor(amount / (50 * ECON_SCALE));
  if (resType === 'stone') return Math.floor(amount / (40 * ECON_SCALE));
  return 0;
}

function ensureCastleTreasury(user) {
  const weekKey = treasuryWeekKey();
  const dayKey = new Date().toISOString().slice(0, 10);
  if (!user.castleTreasury || user.castleTreasury.weekKey !== weekKey) {
    user.castleTreasury = {
      weekKey,
      points: 0,
      dayKey,
      woodToday: 0,
      stoneToday: 0,
      claimedMilestones: [],
    };
  }
  if (user.castleTreasury.dayKey !== dayKey) {
    user.castleTreasury.dayKey = dayKey;
    user.castleTreasury.woodToday = 0;
    user.castleTreasury.stoneToday = 0;
  }
  return user.castleTreasury;
}

function publicCastleTreasury(user) {
  const t = ensureCastleTreasury(user);
  const claimed = t.claimedMilestones || [];
  return {
    weekKey: t.weekKey,
    points: t.points,
    woodToday: t.woodToday,
    stoneToday: t.stoneToday,
    dailyCap: CASTLE_DONATE_DAILY_CAP,
    minBatch: CASTLE_DONATE_MIN,
    milestones: CASTLE_TREASURY_MILESTONES.map((m) => ({
      ...m,
      unlocked: t.points >= m.points,
      claimed: claimed.includes(m.id),
      claimable: t.points >= m.points && !claimed.includes(m.id),
    })),
  };
}

/**
 * Целевые ориентиры баланса (F2P, ~1 ч активной игры в день) — СПРАВОЧНАЯ
 * АНАЛИТИКА, а НЕ игровой гейт. Эти числа НЕ читаются ни движком, ни наградами,
 * ни магазином, ни симуляциями, ни сезонными гейтами — они экспортируются только
 * как документированные ожидания и не влияют на прогресс игрока. Менять их можно
 * свободно: см. tests/balance-targets.test.js (доказывает инертность).
 *
 * Пересчитаны под затухающую кривую RESOURCE_GROWTH_BANDS (1.9.38).
 * Цены апгрейдов добывающих зданий с 1.4.2 живут в buildings-progression.js
 * (карта города) и на эти ориентиры не влияют. Доход = 12000×1.45^(level−1)
 * (база 1.5.8 — по 3000/ч на ресурс), доли равные по 25%. Диапазоны, а не числа.
 */
const BALANCE_TARGETS = {
  // day1 — точная база на L1 (обоими коэффициентами не масштабируется).
  day1:  { buildingLevel: '1',     passiveTotalPerHour: [12000, 12000],     passiveGoldPerHour: [3000, 3000],      passiveIronPerHour: [3000, 3000],      freeCrystalsPerDay: 75,  summonsPerDay: 0.75 },
  day7:  { buildingLevel: '5–7',   passiveTotalPerHour: [53000, 89650],     passiveGoldPerHour: [13250, 22412],    passiveIronPerHour: [13250, 22412],    freeCrystalsPerDay: 90,  summonsPerDay: 0.9 },
  day14: { buildingLevel: '8–10',  passiveTotalPerHour: [116500, 197000],   passiveGoldPerHour: [29125, 49250],    passiveIronPerHour: [29125, 49250],    freeCrystalsPerDay: 95,  summonsPerDay: 0.95 },
  day30: { buildingLevel: '12–14', passiveTotalPerHour: [332800, 463500],   passiveGoldPerHour: [83200, 115875],   passiveIronPerHour: [83200, 115875],   freeCrystalsPerDay: 100, summonsPerDay: 1.0 },
};

// ── Процветание (очки замка) ────────────────────────────────
// Живая реализация — buildings-progression.js (calcProsperity): её используют
// лидерборды и publicState. Здесь дубликат удалён, чтобы формулы не расходились.

module.exports = {
  ECON_SCALE,
  RESOURCE_PRODUCTION,
  RESOURCE_GROWTH_BANDS,
  resourceGrowthMultiplier,
  resourceProductionPerHour,
  resourceProductionIncome,
  roundNice,
  RESEARCH_BASE,
  RESEARCH_GROWTH,
  BUILDING_UPGRADE_BASE,
  BUILDING_UPGRADE_GROWTH,
  BUILDINGS_META,
  researchCost,
  upgradeCost,
  gearCraftCost,
  gearRubyCost,
  canPayRubies,
  payRubies,
  GEAR_BLOOD_RUBIES,
  SERVICE_MATERIALS,
  EPIC_SIGNATURE_POOL,
  RARE_SIGNATURE_POOL,
  attachGearCosts,
  gearCraftChance,
  forgeCraftChanceBonus,
  craftChanceTable,
  FORGE_CHANCE_FROM_LEVEL,
  FORGE_CHANCE_PER_LEVEL,
  legendaryWeeklyGuaranteeAvailable,
  markLegendaryWeeklyCraft,
  gearMaterialCost,
  GEAR_BOSS_HEART,
  GEAR_CRAFT_CHANCE,
  GEAR_MATERIAL_COST,
  LUCK_STONE_ID,
  LUCK_STONE_BONUS,
  heroLevelUpCost,
  skillUpgradeCost,
  skillUpgradeCostOptions,
  SKILL_GOLD_ALT_MAX_LEVEL,
  MAX_SKILL_LEVEL,
  amuletUpgradeCost,
  territoryExpandCost,
  backpackExpandCost,
  BACKPACK_MAX_SLOTS,
  starUpCost,
  starUpCards,
  starUpOtherCards,
  fusionDustCost,
  fusionDustTopUpCrystals,
  FUSION_DUST_PER_CRYSTAL,
  speedupCost,
  EXPEDITION_BASE,
  expeditionRewards,
  CASTLE_DONATE_MIN,
  CASTLE_DONATE_DAILY_CAP,
  CASTLE_TREASURY_MILESTONES,
  donateTreasuryPoints,
  ensureCastleTreasury,
  publicCastleTreasury,
  treasuryWeekKey,
  BALANCE_TARGETS,
  GEAR_FLAT_COST,
};
