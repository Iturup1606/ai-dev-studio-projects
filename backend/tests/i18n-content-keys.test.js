/**
 * i18n-контракт (1.8.2): весь пользовательский контент backend-конфигов
 * отдаёт ключи переводов (*Key) рядом с русским фолбэком (name/desc/label).
 * Фронт рендерит t(key) || fallback — без ключей EN-игрок видит кириллицу.
 *
 * Покрытие ключей в словарях ru/en/zh проверяет парный тест на фронте:
 * frontend/src/i18n/locales/content-keys.test.js.
 */
const test = require('node:test');
const assert = require('node:assert/strict');

const craft = require('../craft-config');
const equip = require('../equipment-data');
const allianceCfg = require('../alliance-config');
const pveBosses = require('../pve-bosses');
const pveMonsters = require('../pve-monsters');
const buildingsProgression = require('../buildings-progression');
const dailyQuests = require('../daily-quests');
const dailyBoss = require('../daily-boss');
const betaRewards = require('../beta-rewards');
const territory = require('../territory');

function assertKey(value, pattern, what) {
  assert.equal(typeof value, 'string', `${what}: ключ должен быть строкой`);
  assert.match(value, pattern, `${what}: ключ «${value}» не совпадает с ${pattern}`);
}

test('craft-config: материалы, сундуки боссов, рецепты и расходники имеют *Key', () => {
  for (const [id, m] of Object.entries(craft.MATERIALS)) {
    assertKey(m.nameKey, new RegExp(`^material\\.name\\.${id}$`), `material ${id} nameKey`);
    assertKey(m.descriptionKey, new RegExp(`^material\\.desc\\.${id}$`), `material ${id} descriptionKey`);
  }
  for (const [id, chest] of Object.entries(craft.BOSS_CHEST_TYPES)) {
    assertKey(chest.nameKey, new RegExp(`^chest\\.name\\.${id}$`), `boss chest ${id} nameKey`);
  }
  for (const r of craft.MATERIAL_CRAFT_RECIPES) {
    assertKey(r.nameKey, new RegExp(`^recipe\\.name\\.${r.id}$`), `recipe ${r.id} nameKey`);
    assertKey(r.descriptionKey, new RegExp(`^recipe\\.desc\\.${r.id}$`), `recipe ${r.id} descriptionKey`);
  }
  for (const [id, item] of Object.entries(craft.CRAFTED_ITEMS)) {
    assertKey(item.nameKey, new RegExp(`^crafted\\.name\\.${id}$`), `crafted ${id} nameKey`);
    assertKey(item.descriptionKey, new RegExp(`^crafted\\.desc\\.${id}$`), `crafted ${id} descriptionKey`);
  }
  // Публичный конфиг (GET /api/craft/config) проносит ключи наружу.
  const pub = craft.publicCraftConfig();
  assert.ok(pub.materials.iron_ore.nameKey, 'publicCraftConfig materials nameKey');
  assert.ok(pub.recipes[0].nameKey, 'publicCraftConfig recipes nameKey');
  assert.ok(pub.craftedItems.leather_armor.descriptionKey, 'publicCraftConfig crafted descriptionKey');
});

test('equipment-data: у всех рецептов кузницы есть nameKey equip.name.<id>', () => {
  assert.ok(equip.CRAFT_RECIPES.length >= 60, 'каталог экипировки не должен пустеть');
  for (const r of equip.CRAFT_RECIPES) {
    assertKey(r.nameKey, new RegExp(`^equip\\.name\\.${r.id}$`), `equip ${r.id} nameKey`);
  }
  assert.ok(equip.enrichRecipe(equip.CRAFT_RECIPES[0]).nameKey, 'enrichRecipe проносит nameKey');
});

test('alliance-config: здания/технологии/крепости имеют nameKey/descKey', () => {
  for (const [id, b] of Object.entries(allianceCfg.BUILDINGS)) {
    assertKey(b.nameKey, /^alliance\.buildings\.\w+$/, `building ${id} nameKey`);
    assertKey(b.descKey, /^alliance\.buildingDesc\.\w+$/, `building ${id} descKey`);
  }
  for (const t of allianceCfg.TECH_TREE) {
    assertKey(t.nameKey, new RegExp(`^alliance\\.techNames\\.${t.id}$`), `tech ${t.id} nameKey`);
    assertKey(t.descKey, new RegExp(`^alliance\\.techDesc\\.${t.id}$`), `tech ${t.id} descKey`);
  }
  for (const f of allianceCfg.FORTRESS_TEMPLATES) {
    assertKey(f.nameKey, new RegExp(`^alliance\\.fortNames\\.${f.id}$`), `fort ${f.id} nameKey`);
    assertKey(f.territoryKey, new RegExp(`^alliance\\.fortTerritory\\.${f.id}$`), `fort ${f.id} territoryKey`);
    assertKey(f.biomeKey, new RegExp(`^alliance\\.fortBiome\\.${f.id}$`), `fort ${f.id} biomeKey`);
  }
});

test('pve-bosses: боссы, их скилы и еженедельные модификаторы имеют ключи', () => {
  for (const def of Object.values(pveBosses.SUPER_MONSTER_TEMPLATES)) {
    assertKey(def.nameKey, new RegExp(`^monster\\.name\\.${def.templateId}$`), `boss ${def.templateId} nameKey`);
    for (const s of def.skills) {
      assertKey(s.nameKey, new RegExp(`^monster\\.skill\\.${def.templateId}\\.${s.slot}$`), `boss ${def.templateId} skill ${s.slot} nameKey`);
    }
  }
  for (const mod of pveBosses.WEEKLY_BOSS_MODIFIERS) {
    assertKey(mod.nameKey, new RegExp(`^monster\\.modifier\\.${mod.id}$`), `modifier ${mod.id} nameKey`);
  }
  const team = pveBosses.buildSuperMonsterTeam(10, 5, 1700000000000);
  assert.ok(team[0].nameKey, 'боевая команда босса несёт nameKey');
  assert.ok(team[0].skills.every((s) => s.nameKey), 'скилы босса в бою несут nameKey');
});

test('pve-monsters: монстры и скилы имеют ключи; боевые юниты их несут', () => {
  for (const [id, def] of Object.entries(pveMonsters.MONSTER_DEFS)) {
    assertKey(def.nameKey, new RegExp(`^monster\\.name\\.${id.replace(/-/g, '\\-')}$`), `monster ${id} nameKey`);
    for (const s of def.skills) {
      assertKey(s.nameKey, new RegExp(`^monster\\.skill\\.`), `monster ${id} skill ${s.slot} nameKey`);
    }
  }
  for (const s of pveMonsters.DEFAULT_MONSTER_SKILLS) {
    assertKey(s.nameKey, new RegExp(`^monster\\.skill\\.default\\.${s.slot}$`), `default skill ${s.slot} nameKey`);
  }
  // 2.1.x: рядовые этажи строятся из героев battle-arena. Имя героя и ключи его
  // навыков (heroSkill.<id>.<slot>.*) приходят из shared/heroes-config.json —
  // тот же контракт, что у врагов Башни; monster.*-ключи несут только юниты
  // монстров (мировые боссы).
  const heroIds = new Set(require('../../shared/heroes-config.json').heroes.map((h) => h.heroId));
  const team = pveMonsters.buildEnemyHeroTeam({ pveTier: 5 }, { type: 'pve', floor: 3 });
  assert.ok(team.length > 0, 'команда врагов собрана');
  for (const u of team) {
    if (u.unitType === 'hero') {
      assert.ok(heroIds.has(u.templateId), `юнит ${u.name} — герой из каталога battle-arena`);
      assert.ok(u.skills.length > 0, `у героя ${u.name} есть навыки`);
      assert.ok(u.skills.every((s) => s.nameKey), `скилы героя ${u.name} несут nameKey`);
    } else {
      assert.ok(u.nameKey, `юнит ${u.name} несёт nameKey`);
      assert.ok(u.skills.every((s) => s.nameKey), `скилы юнита ${u.name} несут nameKey`);
    }
  }
});

test('buildings-progression: labelKey у зданий и в публичной инфе', () => {
  for (const [id, b] of Object.entries(buildingsProgression.BUILDINGS)) {
    assertKey(b.labelKey, new RegExp(`^townBuilding\\.name\\.${id}$`), `town building ${id} labelKey`);
  }
  const info = buildingsProgression.publicBuildingInfo({ castleLevel: 3 }, 'castle');
  assert.equal(info.labelKey, 'townBuilding.name.castle');
});

test('daily-quests: публичные квесты отдают titleKey', () => {
  for (const q of dailyQuests.publicDailyQuests({})) {
    assertKey(q.titleKey, new RegExp(`^quests\\.${q.metric}$`), `quest ${q.id} titleKey`);
  }
});

test('daily-boss: карточка босса и боевая команда несут nameKey', () => {
  const info = dailyBoss.dailyBossInfo(1700000000000);
  assertKey(info.nameKey, /^monster\.name\.boss_/, 'daily boss info nameKey');
  const team = dailyBoss.buildDailyBossTeam(info.bossId, [{ stats: { str: 10, int: 10, sta: 10, agi: 10, acc: 10 }, maxHp: 1000, level: 5 }]);
  assert.ok(team[0].nameKey, 'daily boss unit nameKey');
  assert.ok(team[0].skills.every((s) => s.nameKey), 'daily boss skills nameKey');
});

test('beta-rewards: у призовых тиров есть labelKey', () => {
  for (const tier of betaRewards.RANK_REWARD_TIERS) {
    assertKey(tier.labelKey, new RegExp(`^rating\\.prizes\\.tier\\.${tier.id}$`), `tier ${tier.id} labelKey`);
  }
});

test('territory: число стражей покрыто ключами territory.guard.<idx>', () => {
  assert.equal(territory.TERRITORY_GUARD_NAMES.length, 6, 'стражей по-прежнему 6 — иначе добавь ключи territory.guard.* в локали');
});
