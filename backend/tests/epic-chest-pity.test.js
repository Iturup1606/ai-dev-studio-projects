// Pity-таймер эпик-редкости (вариант A, N=12): гарантия эпика после 11
// сундуков без эпика, счётчик user.epicMatPity переживает сезон.
// Run: node --test tests/epic-chest-pity.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  rollBossChestLoot,
  rollPlainChestMaterial,
  rollRarityWithPity,
  ensureEpicMatPity,
  EPIC_PITY_MAX,
} = require('../materials');
const { MATERIALS_BY_RARITY, BOSS_CHEST_TYPES } = require('../craft-config');
const { rolloverUserSeason } = require('../game-season');

const EPIC_POOL = MATERIALS_BY_RARITY.epic;

function withRng(fn, body) {
  const saved = Math.random;
  Math.random = fn;
  try { return body(); } finally { Math.random = saved; }
}

// rng=0 → всегда первый (самый частый) бакет редкости = не-эпик для всех сундуков.
const neverEpic = () => 0;

test('1. инкремент при не-эпике, сброс при эпике', () => {
  const user = {};
  withRng(neverEpic, () => {
    rollBossChestLoot('boss_epic_chest', user); // common
    assert.equal(user.epicMatPity.sinceEpic, 1);
    rollBossChestLoot('boss_epic_chest', user);
    assert.equal(user.epicMatPity.sinceEpic, 2);
  });
  // rng=0.999 → последний бакет = epic → сброс
  withRng(() => 0.999, () => {
    const [drop] = rollBossChestLoot('boss_common_chest', user);
    assert.ok(EPIC_POOL.includes(drop.materialId), 'выпал эпик-пул');
    assert.equal(user.epicMatPity.sinceEpic, 0, 'счётчик сброшен на эпике');
  });
});

test('2. гарантия: N-1 не-эпиков → следующий сундук forced epic (rng «всегда мимо»)', () => {
  const user = { epicMatPity: { sinceEpic: EPIC_PITY_MAX - 1 } }; // 11
  withRng(neverEpic, () => {
    const [drop] = rollBossChestLoot('boss_common_chest', user);
    assert.ok(drop, 'дроп есть');
    assert.ok(EPIC_POOL.includes(drop.materialId), `pity принудил эпик, пришёл ${drop.materialId}`);
    assert.equal(user.epicMatPity.sinceEpic, 0, 'сброс после forced-хита');
  });
});

test('3. forced-хит: материал из эпик-пула, объём по dropCount; gold — строго 1', () => {
  const user = { epicMatPity: { sinceEpic: EPIC_PITY_MAX - 1 } };
  withRng(neverEpic, () => {
    const [drop] = rollBossChestLoot('boss_rare_chest', user);
    assert.ok(EPIC_POOL.includes(drop.materialId));
    const { min, max } = BOSS_CHEST_TYPES.boss_rare_chest.dropCount;
    assert.ok(drop.count >= min && drop.count <= max, `count ${drop.count} в [${min},${max}]`);
  });
  const user2 = { epicMatPity: { sinceEpic: EPIC_PITY_MAX - 1 } };
  const drop = rollPlainChestMaterial('gold', neverEpic, user2);
  assert.ok(drop, 'gold с pity не пустой');
  assert.ok(EPIC_POOL.includes(drop.materialId), 'gold forced-хит — эпик-пул');
  assert.equal(drop.count, 1, 'gold эпик — строго 1 штука');
});

test('4. wood/iron обычные сундуки счётчик не трогают', () => {
  const user = { epicMatPity: { sinceEpic: 5 } };
  const d1 = rollPlainChestMaterial('wood', neverEpic, user);
  assert.ok(d1, 'wood дал материал');
  assert.equal(user.epicMatPity.sinceEpic, 5, 'wood не инкрементирует');
  const d2 = rollPlainChestMaterial('iron', neverEpic, user);
  assert.ok(d2, 'iron дал материал');
  assert.equal(user.epicMatPity.sinceEpic, 5, 'iron не инкрементирует');
  // …и не сбрасывает накопленный pity даже будучи «на грани»:
  const u2 = { epicMatPity: { sinceEpic: EPIC_PITY_MAX - 1 } };
  rollPlainChestMaterial('wood', neverEpic, u2);
  assert.equal(u2.epicMatPity.sinceEpic, EPIC_PITY_MAX - 1, 'wood не сбросил pity');
  withRng(neverEpic, () => {
    const [drop] = rollBossChestLoot('boss_common_chest', u2);
    assert.ok(EPIC_POOL.includes(drop.materialId), 'pity сохранился и сработал на боссе');
  });
});

test('5. ленивая инициализация: профиль без поля → 0, без throw (§17)', () => {
  const user = {};
  assert.doesNotThrow(() => withRng(neverEpic, () => rollBossChestLoot('boss_common_chest', user)));
  assert.deepEqual(user.epicMatPity, { sinceEpic: 1 });
  // Битое значение санируется
  const u2 = { epicMatPity: { sinceEpic: -3.7 } };
  ensureEpicMatPity(u2);
  assert.equal(u2.epicMatPity.sinceEpic, 0);
});

test('6. back-compat: rollBossChestLoot без user — прежнее распределение', () => {
  const N = 100000;
  const counts = { epic: 0, rare: 0, common: 0 };
  const mats = {};
  for (let i = 0; i < N; i++) {
    const [drop] = rollBossChestLoot('boss_epic_chest'); // БЕЗ user
    // редкость определяем по материалу
    for (const [rarity, pool] of Object.entries(MATERIALS_BY_RARITY)) {
      if (pool.includes(drop.materialId)) { counts[rarity] += 1; mats[drop.materialId] = (mats[drop.materialId] || 0) + 1; break; }
    }
  }
  const epicPct = (counts.epic / N) * 100;
  assert.ok(Math.abs(epicPct - 35) < 1, `epic ${epicPct.toFixed(2)}% ≈ 35% (как в аудите)`);
  for (const id of EPIC_POOL) {
    const pct = (mats[id] / N) * 100;
    assert.ok(Math.abs(pct - 11.67) < 0.6, `${id} ${pct.toFixed(2)}% ≈ 11.67%`);
  }
});

test('7. Монте-Карло 100k с pity: max-засуха ≤ N, средний разрыв ≈ расчётному', () => {
  const user = {};
  const N = 100000;
  let maxGap = 0, gap = 0, hits = 0;
  let totalGap = 0;
  for (let i = 0; i < N; i++) {
    const [drop] = rollBossChestLoot('boss_common_chest', user); // p(epic)=0.02 — pity работает в полную силу
    gap += 1;
    if (EPIC_POOL.includes(drop.materialId)) {
      hits += 1;
      totalGap += gap;
      if (gap > maxGap) maxGap = gap;
      gap = 0;
    }
  }
  assert.ok(maxGap <= EPIC_PITY_MAX, `max-засуха ${maxGap} ≤ ${EPIC_PITY_MAX}`);
  // Теория: E[разрыв] = (1-(1-p)^N)/p при p=0.02, N=12 ≈ 10.76
  const mean = totalGap / hits;
  assert.ok(Math.abs(mean - 10.76) < 0.75, `средний разрыв ${mean.toFixed(2)} ≈ 10.76 (без pity было бы 50)`);
});

test('8. сезон: счётчик переживает rolloverUserSeason', () => {
  const user = {
    id: 'pity_season_user',
    gameSeasonId: 'gs_previous_test',
    seasonArchives: [],
    resources: { gold: 999999, wood: 1, stone: 1, iron: 1, crystals: 100 },
    buildings: { kazarma: { level: 5 } },
    castleLevel: 8,
    heroes: [],
    mailbox: [],
    epicMatPity: { sinceEpic: 7 },
    materials: { ancient_seal: 3 },
  };
  rolloverUserSeason(user);
  assert.equal(user.epicMatPity.sinceEpic, 7, 'pity-счётчик пережил смену сезона');
  assert.equal(user.materials.ancient_seal, 3, 'материалы тоже на месте (preserved)');
  assert.equal(user.castleLevel, 1, 'сезонный сброс замка при этом сработал');
});
