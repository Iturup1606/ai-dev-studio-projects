// Цены крафта снаряжения (1.9.0, решение владельца).
//
// Было: база × множитель редкости × «тир внутри слота» + материалы боссовых
// сундуков. Из-за тира три легендарки одной линии стоили по-разному, и вторая
// выходила дороже первой — игроки жаловались именно на это. Плюс клиентский
// фолбэк-каталог хранил ещё дореформенные 37–49 тыс.💎 и показывал их в UI.
//
// Стало: ПЛОСКАЯ цена по редкости, одинаковая для всех предметов редкости и
// не зависящая от того, сколько уже сковано. Материалы из крафта убраны.
// Цену считает только сервер (economy.js → equipment-data.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { CRAFT_RECIPES, RECIPE_BY_ID } = require('../equipment-data');
const { GEAR_FLAT_COST, GEAR_BLOOD_RUBIES, gearCraftCost } = require('../economy');

test('в ковке нет НИ ОДНОГО мягкого ресурса и алмазов (2.0.23)', () => {
  // Постановка владельца: «сделаем без ресурсов, а только материалы».
  // 2.0.22 убрала только золото — дерево/камень/железо и 3000💎 оставались,
  // и легендарка стоила 9.6 млн ресурсов сверх материалов.
  for (const r of CRAFT_RECIPES) {
    assert.deepEqual(r.cost, {}, `${r.id}: ресурсов в цене быть не должно`);
  }
  for (const rarity of Object.keys(GEAR_FLAT_COST)) {
    assert.deepEqual(GEAR_FLAT_COST[rarity], {}, `${rarity}: таблица ресурсов должна быть пустой`);
  }
});

test('кровавые рубины нужны КАЖДОМУ рецепту и растут с редкостью', () => {
  // «У всех сердце боса и кровавый изумруд нужен» — рубины стали общей платой
  // за ковку вместо мягких ресурсов.
  for (const r of CRAFT_RECIPES) {
    assert.equal(r.bloodRubies, GEAR_BLOOD_RUBIES[r.rarity], `${r.id}: рубины по редкости`);
    assert.ok(r.bloodRubies > 0, `${r.id}: рубины обязательны`);
  }
  const order = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
  for (let i = 1; i < order.length; i += 1) {
    assert.ok(
      GEAR_BLOOD_RUBIES[order[i]] > GEAR_BLOOD_RUBIES[order[i - 1]],
      `${order[i]} должен быть дороже ${order[i - 1]}`,
    );
  }
  // Ставка владельца: легендарка 2000, эпик 1000. Раз ресурсов в ковке нет,
  // рубины — единственная валюта снаряжения, и легендарка обязана стоить
  // НЕДЕЛИ накопления, а не одного дня. Числа закреплены явно: тихо съехать
  // они не должны — это цена всего снаряжения в игре.
  assert.equal(GEAR_BLOOD_RUBIES.legendary, 2000);
  assert.equal(GEAR_BLOOD_RUBIES.epic, 1000);

  // Проверка порядка величин, а не потолка: с боёв капает не больше
  // BLOOD_RUBY_DAILY_CAP в сутки, и легендарка должна ощущаться как долгая
  // цель — от нескольких дней. Если однажды кап поднимут, тест напомнит
  // пересчитать и цену ковки.
  const { BLOOD_RUBY_DAILY_CAP } = require('../account-talents');
  const daysForLegendary = GEAR_BLOOD_RUBIES.legendary / BLOOD_RUBY_DAILY_CAP;
  assert.ok(
    daysForLegendary >= 3,
    `легендарка копится ${daysForLegendary.toFixed(1)} дн. — это снова «дёшево»`,
  );
});

test('внутри редкости цена одна на всех — «тиров» больше нет', () => {
  for (const rarity of ['common', 'rare', 'epic', 'legendary']) {
    const costs = new Set(
      CRAFT_RECIPES.filter((r) => r.rarity === rarity)
        .map((r) => JSON.stringify({ cost: r.cost, rubies: r.bloodRubies })),
    );
    assert.equal(costs.size, 1, `${rarity}: должна быть ровно одна цена, найдено ${costs.size}`);
  }
});

test('позиция предмета в линии слота на цену не влияет', () => {
  const leg = CRAFT_RECIPES.find((r) => r.rarity === 'legendary');
  assert.deepEqual(gearCraftCost(leg, 0), gearCraftCost(leg, 2), 'tierIndex не должен менять цену');
});

test('легендарка платится только материалами и рубинами (2.0.23)', () => {
  const leg = RECIPE_BY_ID.doom_blade;
  assert.deepEqual(leg.cost, {}, 'ресурсов быть не должно');
  assert.equal(leg.bloodRubies, GEAR_BLOOD_RUBIES.legendary);
  assert.equal(leg.materials.boss_heart, 8);
  // Именные трофеи — по 9 штук, три штуки разных; больше ничего (4 вида всего).
  const EPIC_TROPHIES = ['dark_relic', 'dragon_shard', 'ancient_seal', 'crimson_lot'];
  const named = Object.entries(leg.materials).filter(([m]) => EPIC_TROPHIES.includes(m));
  assert.equal(named.length, 3);
  for (const [, qty] of named) assert.equal(qty, 9);
  assert.equal(Object.keys(leg.materials).length, 4, 'у легендарки ровно 4 вида материалов (02.09)');
});

test('лесенка по видам материалов: эпик 3, легендарка 4 (02.09)', () => {
  // Решение владельца: эпик — сердце + базовый ярус (3 вида), легендарка —
  // сердце + три именных трофея (4 вида). Монотонность по всем осям:
  // виды 3 < 4, штуки 31 < 35, сердца 5 < 8, рубины 1000 < 2000.
  const total = (mats) => Object.values(mats).reduce((s, v) => s + v, 0);
  const epicSample = CRAFT_RECIPES.find((r) => r.rarity === 'epic').materials;
  const legSample = CRAFT_RECIPES.find((r) => r.rarity === 'legendary').materials;
  assert.equal(Object.keys(epicSample).length, 3, 'у эпика ровно 3 вида материалов');
  assert.equal(Object.keys(legSample).length, 4, 'у легендарки ровно 4 вида материалов');
  assert.ok(total(legSample) > total(epicSample), `штуки: ${total(legSample)} > ${total(epicSample)}`);
  assert.ok(legSample.boss_heart > epicSample.boss_heart, 'сердец больше');
});

test('сердце босса — от редкой вещи и выше: 3/5/8, осколков босса нет (2.0.24)', () => {
  // Сердце босса — единственный общий материал; осколки мирового босса из
  // рецептов убраны (решение владельца). С 2.0.24 обычные и необычные вещи
  // сердце НЕ требуют: оно падает только с мирового босса и запирало стартовую
  // прогрессию новичка.
  const need = { rare: 3, epic: 5, legendary: 8 };
  for (const r of CRAFT_RECIPES) {
    assert.ok(Object.keys(r.materials || {}).length > 0, `${r.id}: рецепт без материалов`);
    assert.equal(r.materials.world_boss_shard, undefined, `${r.id}: осколок босса должен быть убран`);
    if (r.rarity === 'common' || r.rarity === 'uncommon') {
      assert.equal(r.materials.boss_heart, undefined, `${r.id}: у ${r.rarity} сердца быть не должно`);
    } else {
      assert.equal(r.materials.boss_heart, need[r.rarity], `${r.id}: сердец должно быть ${need[r.rarity]}`);
    }
  }
});

test('именные эпические трофеи — только легендарному ярусу (02.09)', () => {
  // Ранее требовались и эпику (решение 2.0.23) — отменено: эпик упрощён
  // до базового яруса, «3 именных разных» осталось только легендарке.
  const EPIC = ['dark_relic', 'dragon_shard', 'ancient_seal', 'crimson_lot'];
  for (const r of CRAFT_RECIPES.filter((x) => x.rarity === 'legendary')) {
    const named = Object.keys(r.materials).filter((m) => EPIC.includes(m));
    assert.equal(named.length, 3, `${r.id}: должно быть 3 именных материала, а не ${named.length}`);
    assert.equal(new Set(named).size, 3, `${r.id}: материалы должны быть разными`);
    for (const m of named) {
      assert.equal(r.materials[m], 9, `${r.id}/${m}: по 9 штук`);
    }
  }
  for (const r of CRAFT_RECIPES.filter((x) => x.rarity === 'epic')) {
    const named = Object.keys(r.materials).filter((m) => EPIC.includes(m));
    assert.equal(named.length, 0, `${r.id}: у эпика именных трофеев больше нет`);
  }
});

test('шанс ковки: 95/82/72/65 и +10% от камня верной руки', () => {
  const { gearCraftChance, LUCK_STONE_BONUS } = require('../economy');
  assert.equal(gearCraftChance({ rarity: 'common' }), 0.95);
  assert.equal(gearCraftChance({ rarity: 'rare' }), 0.82);
  assert.equal(gearCraftChance({ rarity: 'epic' }), 0.72);
  assert.equal(gearCraftChance({ rarity: 'legendary' }), 0.65);
  assert.equal(LUCK_STONE_BONUS, 0.10);
  // Камень кладётся ОДИН за попытку: два не складываются в 20%, иначе
  // легендарка доводится до гарантии и редкость перестаёт что-то значить.
  assert.equal(gearCraftChance({ rarity: 'legendary' }, { luckStones: 1 }), 0.75);
  assert.equal(gearCraftChance({ rarity: 'legendary' }, { luckStones: 5 }), 0.75);
  // Потолок 99%: даже обычная ковка остаётся риском.
  assert.equal(gearCraftChance({ rarity: 'common' }, { luckStones: 1 }), 0.99);
});

test('кузница с 16 уровня добавляет +3% шанса за уровень: на 20-м легендарка 80%, с камнем 90%', () => {
  const { gearCraftChance, forgeCraftChanceBonus, craftChanceTable } = require('../economy');
  // До 15 уровня бонуса нет — кузница там работает скидкой.
  for (const lvl of [1, 10, 15]) assert.equal(forgeCraftChanceBonus(lvl), 0, `ур.${lvl}`);
  assert.deepEqual([16, 17, 18, 19, 20].map((l) => Math.round(forgeCraftChanceBonus(l) * 100)), [3, 6, 9, 12, 15]);
  // Выше максимума здания бонус не растёт.
  assert.equal(forgeCraftChanceBonus(25), forgeCraftChanceBonus(20));
  assert.equal(gearCraftChance({ rarity: 'legendary' }, { forgeLevel: 20 }), 0.80);
  assert.equal(gearCraftChance({ rarity: 'legendary' }, { forgeLevel: 20, luckStones: 1 }), 0.90);
  assert.equal(gearCraftChance({ rarity: 'legendary' }, { forgeLevel: 15 }), 0.65);
  // Потолок 99% держится и с бонусом кузницы.
  assert.equal(gearCraftChance({ rarity: 'common' }, { forgeLevel: 20, luckStones: 1 }), 0.99);
  // Витрина получает те же числа, что бросок.
  const table = craftChanceTable(20);
  assert.equal(table.legendary.base, 0.80);
  assert.equal(table.legendary.withStone, 0.90);
  assert.equal(table.epic.base, gearCraftChance({ rarity: 'epic' }, { forgeLevel: 20 }));
});

test('клиентский фолбэк-каталог совпадает с серверными ценами и цветами', () => {
  // Именно рассинхрон этого файла показывал игрокам 37–49 тыс.💎 за легендарку.
  const local = JSON.parse(fs.readFileSync(
    path.join(__dirname, '..', '..', 'frontend', 'src', 'data', 'equipment.json'), 'utf8',
  ));
  assert.equal(local.length, CRAFT_RECIPES.length);
  for (const item of local) {
    const server = RECIPE_BY_ID[item.id];
    assert.ok(server, `${item.id}: есть на сервере`);
    assert.deepEqual(item.cost, server.cost, `${item.id}: цена клиента разошлась с сервером`);
    assert.equal(item.bloodRubies, server.bloodRubies, `${item.id}: рубины клиента разошлись с сервером`);
    assert.deepEqual(item.materials, server.materials, `${item.id}: материалы клиента разошлись с сервером`);
    assert.equal(item.color, server.color, `${item.id}: цвет клиента разошёлся с сервером`);
  }
});

test('списание рубинов: не уводит в минус и не платит частично', () => {
  // Рубины лежат в user.bloodRubies, вне ресурсного реестра, поэтому у них
  // собственная пара «проверить / списать». Частичная оплата была бы дырой:
  // материалы сгорели бы, а рубинов не хватило.
  const { canPayRubies, payRubies } = require('../economy');

  assert.equal(canPayRubies({ bloodRubies: 60 }, 60), true, 'ровно хватает');
  assert.equal(canPayRubies({ bloodRubies: 59 }, 60), false);
  assert.equal(canPayRubies({}, 1), false, 'профиль без поля — это ноль, а не NaN');
  assert.equal(canPayRubies({ bloodRubies: 0 }, 0), true, 'бесплатный рецепт проходит');

  const rich = { bloodRubies: 100 };
  assert.equal(payRubies(rich, 60), true);
  assert.equal(rich.bloodRubies, 40);

  const poor = { bloodRubies: 10 };
  assert.equal(payRubies(poor, 60), false, 'нехватка должна отбиваться');
  assert.equal(poor.bloodRubies, 10, 'при отказе баланс не трогаем');

  // Дробный/отрицательный баланс не должен превращаться в бесплатную ковку.
  assert.equal(canPayRubies({ bloodRubies: -5 }, 1), false);
  assert.equal(canPayRubies({ bloodRubies: 60.9 }, 60), true);
});

test('служебные материалы не попадают в рецепты снаряжения', () => {
  // Правило владельца (2.0.23): «в шмотки не включай материал для ковки и
  // материал для перековки статов». Заточка (temper_core), перековка
  // (reforge_rune) и камень верной руки (steady_hand_stone) обслуживают уже
  // СКОВАННЫЙ предмет. Попади любой в цену ковки — игрок платил бы одним и тем
  // же материалом за две разные вещи, и «копить на перековку» стало бы значить
  // «не ковать вообще».
  const {
    SERVICE_MATERIALS, EPIC_SIGNATURE_POOL, RARE_SIGNATURE_POOL, LUCK_STONE_ID,
  } = require('../economy');
  const { REFORGE_MATERIAL } = require('../gear-reforge');
  const { TEMPER_MATERIAL } = require('../gear-forging');

  // Список синхронен с настоящими материалами систем: переименуют один —
  // тест упадёт здесь, а не молча пропустит его в рецепты.
  for (const id of [TEMPER_MATERIAL, REFORGE_MATERIAL, LUCK_STONE_ID]) {
    assert.ok(SERVICE_MATERIALS.includes(id), `${id} должен считаться служебным`);
  }

  for (const id of SERVICE_MATERIALS) {
    assert.ok(!EPIC_SIGNATURE_POOL.includes(id), `${id} не место в эпическом пуле`);
    assert.ok(!RARE_SIGNATURE_POOL.includes(id), `${id} не место в редком пуле`);
    for (const r of CRAFT_RECIPES) {
      assert.equal(r.materials?.[id], undefined, `${r.id}: ${id} не должен входить в цену ковки`);
    }
  }
});

test('именные материалы — только «чистые» трофеи, без своей механики', () => {
  /**
   * 2.0.24 (правило владельца): «Багровый жребий, Закалочное ядро, Руна
   * перековки — убери их из состава экипировки».
   *
   * «Багровый жребий» выглядел обычным эпическим трофеем, но это КАМЕНЬ
   * ЗАТОЧКИ (+10% к шансу, gear-forging.js) — как и «Печать зарока». Требовать
   * их за ковку значило заставлять выбирать: выковать новое ИЛИ заточить
   * имеющееся, причём за один и тот же материал.
   *
   * После выноса камней чистых эпических трофеев осталось РОВНО ТРИ, а набор
   * предмета — три штуки. Значит набор теперь один на всех, и чередовать
   * нечего: это прямое следствие, а не регресс. Разнообразие вернётся только
   * с новыми эпическими трофеями — тогда сюда вернётся и проверка на разные
   * наборы.
   */
  const { EPIC_SIGNATURE_POOL, SERVICE_MATERIALS, gearMaterialCost } = require('../economy');

  assert.ok(!EPIC_SIGNATURE_POOL.includes('crimson_lot'), 'Багровый жребий — камень заточки');
  assert.ok(!EPIC_SIGNATURE_POOL.includes('oath_seal'), 'Печать зарока — камень заточки');
  for (const id of SERVICE_MATERIALS) {
    assert.ok(!EPIC_SIGNATURE_POOL.includes(id), `${id} не должен быть именным трофеем`);
  }

  // Каждый трофей востребован — иначе добыча делится на нужную и мусор.
  // С 02.09 именные трофеи требует только легендарный ярус (эпик упрощён
  // до базового набора), поэтому и проверка востребованности — по нему.
  for (const rarity of ['legendary']) {
    const items = CRAFT_RECIPES.filter((r) => r.rarity === rarity);
    const used = new Set(items.flatMap((r) => Object.keys(r.materials)
      .filter((m) => EPIC_SIGNATURE_POOL.includes(m))));
    assert.equal(used.size, EPIC_SIGNATURE_POOL.length, `${rarity}: не все трофеи востребованы`);
  }

  // Набор предмета стабилен: у меча всегда один и тот же, а не новый после
  // каждого перезапуска (он считается по хешу id рецепта).
  const sample = CRAFT_RECIPES.find((r) => r.rarity === 'legendary');
  assert.deepEqual(gearMaterialCost(sample), gearMaterialCost(sample));
});
