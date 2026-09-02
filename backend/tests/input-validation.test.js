// NaN-инъекции (аудит безопасности): Math.floor(client) без Number.isFinite
// пропускал NaN/Infinity в игровую логику — порча профиля и статистики
// альянса одним запросом. Все точки переведены на parseBoundedInt:
// мусор → ошибка БЕЗ мутации, валидное → успех, отсутствие → дефолт 1.
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseBoundedInt } = require('../validation');
const {
  reforgeCommonMaterials, reforgeRareToEpic, sellMaterials, convertResourceToMaterial,
} = require('../economy-features');
const alliance = require('../alliance');

const GARBAGE = ['abc', NaN, Infinity, -Infinity, -5, 2.7, '2.7', '1e18', [], {}, null];
// Для «отсутствует → дефолт 1» undefined проверяется отдельно.

test('parseBoundedInt: мусор → null, валидное → целое', () => {
  for (const bad of [...GARBAGE, undefined, '', 0, 10001]) {
    assert.equal(parseBoundedInt(bad, { min: 1, max: 10000 }), null, `${String(bad)} должен отклоняться`);
  }
  assert.equal(parseBoundedInt(5), 5);
  assert.equal(parseBoundedInt('5'), 5, 'числовая строка от легитимного клиента');
  assert.equal(parseBoundedInt(1, { min: 1 }), 1);
  assert.equal(parseBoundedInt(10000, { max: 10000 }), 10000);
});

function materialsUser() {
  return {
    id: 'u1',
    resources: { gold: 0 },
    materials: { iron_ore: 100, ember_shard: 100 },
  };
}

test('reforgeCommonMaterials: мусорный times → ok:false, материалы целы', () => {
  for (const bad of GARBAGE) {
    const user = materialsUser();
    const r = reforgeCommonMaterials(user, 'iron_ore', bad);
    assert.equal(r.ok, false, `times=${String(bad)} отклонён`);
    assert.equal(user.materials.iron_ore, 100, 'материал не испорчен');
  }
  const ok = reforgeCommonMaterials(materialsUser(), 'iron_ore', 2);
  assert.equal(ok.ok, true);
  // Дефолт: times не передан — 1 перековка (как раньше).
  const def = reforgeCommonMaterials(materialsUser(), 'iron_ore');
  assert.equal(def.ok, true);
  assert.equal(def.results.length, 1);
});

test('reforgeRareToEpic: мусорный times → ok:false, оба материала целы', () => {
  // ember_shard должен быть rare, целевой — epic: берём реальные rarity-пулы.
  const { MATERIALS_BY_RARITY } = require('../craft-config');
  const rare = MATERIALS_BY_RARITY.rare[0];
  const epic = MATERIALS_BY_RARITY.epic[0];
  for (const bad of GARBAGE) {
    const user = materialsUser();
    user.materials = { [rare]: 100, [epic]: 0 };
    const r = reforgeRareToEpic(user, rare, epic, bad);
    assert.equal(r.ok, false, `times=${String(bad)} отклонён`);
    assert.equal(user.materials[rare], 100, 'исходный материал цел');
    assert.equal(user.materials[epic], 0, 'целевой материал цел');
  }
  const user = materialsUser();
  user.materials = { [rare]: 100, [epic]: 0 };
  const ok = reforgeRareToEpic(user, rare, epic, 1);
  assert.equal(ok.ok, true);
});

// Регрессия: Сердце босса убрали из пула дропа сундуков (MATERIALS_BY_RARITY.epic,
// 2.0.22), а reforgeRareToEpic использовал тот же массив как whitelist целей —
// обмен «редкие осколки → Сердце босса» отбивался «Выберите эпический материал
// назначения», хотя экран обмена предлагает Сердце целью. Цели переплавки живут
// отдельным списком EPIC_REFORGE_TARGETS.
test('reforgeRareToEpic: Сердце босса — валидная цель переплавки', () => {
  const { MATERIALS_BY_RARITY, EPIC_REFORGE_TARGETS } = require('../craft-config');
  assert.ok(EPIC_REFORGE_TARGETS.includes('boss_heart'), 'Сердце босса в списке целей');
  const rare = MATERIALS_BY_RARITY.rare[0]; // silver_shard
  const user = materialsUser();
  user.materials = { [rare]: 59, boss_heart: 0 };
  const r = reforgeRareToEpic(user, rare, 'boss_heart', 1);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.materialId, 'boss_heart');
  assert.equal(user.materials[rare], 59 - 8, 'списано REFORGE_EPIC_COST');
  assert.equal(user.materials.boss_heart, 1, 'Сердце начислено');
  // Валютные эпики целями не становятся.
  const cur = materialsUser();
  cur.materials = { [rare]: 100 };
  assert.equal(reforgeRareToEpic(cur, rare, 'temper_core', 1).ok, false);
  assert.equal(reforgeRareToEpic(cur, rare, 'reforge_rune', 1).ok, false);
});

test('sellMaterials: мусорный amount → ok:false, материал и золото целы', () => {
  const { MATERIAL_SELL_GOLD } = require('../economy-features');
  const sellable = Object.keys(MATERIAL_SELL_GOLD)[0];
  for (const bad of GARBAGE) {
    const user = materialsUser();
    user.materials = { [sellable]: 50 };
    const r = sellMaterials(user, sellable, bad);
    assert.equal(r.ok, false, `amount=${String(bad)} отклонён`);
    assert.equal(user.materials[sellable], 50, 'материал не испорчен');
    assert.equal(user.resources.gold, 0, 'золото не испорчено');
  }
  const user = materialsUser();
  user.materials = { [sellable]: 50 };
  const ok = sellMaterials(user, sellable, 10);
  assert.equal(ok.ok, true);
  assert.ok(ok.gold > 0);
});

test('convertResourceToMaterial: мусорные batches → ok:false', () => {
  const { RESOURCE_MATERIAL_CONVERTERS } = require('../economy-features');
  const resType = Object.keys(RESOURCE_MATERIAL_CONVERTERS)[0];
  for (const bad of GARBAGE) {
    const r = convertResourceToMaterial(materialsUser(), resType, bad);
    assert.equal(r.ok, false, `batches=${String(bad)} отклонён`);
  }
  assert.equal(convertResourceToMaterial(materialsUser(), resType, 2).ok, true);
  assert.equal(convertResourceToMaterial(materialsUser(), resType).ok, true, 'дефолт 1');
});

test('donateTreasury: мусорные суммы игнорируются, казна и XP целы', () => {
  // 1.9.32: пожертвование славой убрано — вклад идёт ресурсами в казну, и
  // проверка мусора переехала сюда.
  for (const bad of GARBAGE) {
    const user = { id: 'u1', resources: { gold: 100, wood: 0, stone: 0, iron: 0, crystals: 0 } };
    const guild = alliance.ensureAllianceGuild({ id: 'g1', name: 'T', icon: '🛡️', members: ['u1'] });
    const xpBefore = guild.gloryXp;
    const donated = alliance.donateTreasury(user, guild, { gold: bad });
    assert.deepEqual(donated, {}, `gold=${String(bad)} отклонён`);
    assert.equal(user.resources.gold, 100, 'ресурсы игрока не испорчены');
    assert.equal(guild.gloryXp, xpBefore, 'XP гильдии не испорчен');
  }
  const user = { id: 'u1', resources: { gold: 100, wood: 0, stone: 0, iron: 0, crystals: 0 } };
  const guild = alliance.ensureAllianceGuild({ id: 'g1', name: 'T', icon: '🛡️', members: ['u1'] });
  const ok = alliance.donateTreasury(user, guild, { gold: 40 });
  assert.equal(ok.gold, 40);
  assert.equal(guild.treasury.gold, 40);
  // Больше, чем есть у игрока — вносится весь остаток (поведение сохранено).
  const user2 = { id: 'u2', resources: { gold: 50, wood: 0, stone: 0, iron: 0, crystals: 0 } };
  const guild2 = alliance.ensureAllianceGuild({ id: 'g2', name: 'T2', icon: '🛡️', members: ['u2'] });
  const all = alliance.donateTreasury(user2, guild2, { gold: 999999 });
  assert.equal(all.gold, 50);
});

// ── Контракт по исходнику: роуты используют parseBoundedInt и 400 ──

test('контракт: backpack/destroy и chest/open валидируют количество через parseBoundedInt', () => {
  const src = require('node:fs').readFileSync(require.resolve('../server.js'), 'utf8');
  for (const route of ['/api/backpack/destroy', '/api/chest/open']) {
    const start = src.indexOf(`app.post('${route}'`);
    assert.ok(start >= 0, `${route} не найден`);
    const chunk = src.slice(start, start + 6000);
    assert.ok(chunk.includes('parseBoundedInt'), `${route} должен валидировать через parseBoundedInt`);
    assert.ok(chunk.includes('INVALID_AMOUNT'), `${route} должен отвечать 400 INVALID_AMOUNT`);
  }
});
