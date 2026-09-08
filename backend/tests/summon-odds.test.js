const { describe, it } = require('node:test');
const assert = require('node:assert');
const { SUMMON_ODDS, RARITY_ORDER, SUMMON_PITY_MAX, rollRarity, summonOddsConfig } = require('../summon-odds');

describe('summon odds', () => {
  it('sum to exactly 100%', () => {
    const total = SUMMON_ODDS.reduce((s, o) => s + o.chance, 0);
    // Float-safe: round to 6 places before comparing.
    assert.equal(Math.round(total * 1e6) / 1e6, 100, `odds sum to ${total}, must be 100`);
  });

  it('match the agreed table exactly', () => {
    const table = Object.fromEntries(SUMMON_ODDS.map((o) => [o.rarity, o.chance]));
    assert.deepEqual(table, {
      // 2.0.26: uncommon убран из призыва (необычных героев в ростере нет; пустой
      // пул выдавал легендарку — жалоба «много легендарных»). Легенда 2.6, эпик
      // 10, остальное — rare/common. Мифик остаётся 0 (награда за сезон). Сумма 100.
      mythic: 0, legendary: 2.6, epic: 10, rare: 30, common: 57.4,
    });
    // sanity: rarer tiers must have lower odds (common > rare > epic > legendary)
    assert.ok(table.epic > table.legendary, 'эпик обязан выпадать чаще легендарки');
    assert.ok(table.rare > table.epic && table.common > table.rare, 'лестница common>rare>epic');
    assert.equal(table.mythic, 0, 'мифик из призыва убран — он награда за место в сезоне');
    assert.equal(table.uncommon, undefined, 'uncommon убран из таблицы призыва');
  });

  it('every rarity is a known one, ordered best-first', () => {
    for (const o of SUMMON_ODDS) assert.ok(RARITY_ORDER.includes(o.rarity), `unknown rarity ${o.rarity}`);
    const idx = SUMMON_ODDS.map((o) => RARITY_ORDER.indexOf(o.rarity));
    assert.deepEqual(idx, [...idx].sort((a, b) => b - a), 'table should read best→worst');
  });

  it('pity is pinned at 50 pulls (guaranteed legendary)', () => {
    // Пин 1.6.0: изменение pity ломает экономику призыва — правится только
    // осознанно, вместе с этим тестом.
    //
    // 1.9.40 (решение владельца: «30 — слишком дёшево»): 30 → 100. Дело не
    // только в щедрости. Пити поднимает ФАКТИЧЕСКУЮ долю легендарок над
    // заявленной: на гарантии в 30 реальная доля была 4.76% против
    // объявленных 2.6% — почти вдвое, и статистика призывов в админ-панели
    // расходилась с таблицей шансов. На сотне фактическая доля ≈2.8%.
    assert.equal(SUMMON_PITY_MAX, 50);
  });

  it('exposes a coherent public config', () => {
    const cfg = summonOddsConfig();
    assert.equal(cfg.odds.length, SUMMON_ODDS.length);
    assert.equal(cfg.pity.max, SUMMON_PITY_MAX);
    assert.equal(cfg.pity.guarantees, 'legendary');
    assert.deepEqual(cfg.pity.resetsOn, ['legendary']);
  });

  it('empirical distribution over 2,000,000 rolls tracks the config', () => {
    // Deterministic PRNG (mulberry32) so the test never flakes.
    let s = 0x9e3779b9 >>> 0;
    const rng = () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };

    const N = 2_000_000;
    const counts = Object.fromEntries(RARITY_ORDER.map((r) => [r, 0]));
    for (let i = 0; i < N; i += 1) counts[rollRarity(rng)] += 1;

    for (const { rarity, chance } of SUMMON_ODDS) {
      const observed = (counts[rarity] / N) * 100;
      // Tolerance scales with rarity — rare events need a wider absolute band.
      const tol = Math.max(0.06, chance * 0.05);
      assert.ok(
        Math.abs(observed - chance) <= tol,
        `${rarity}: observed ${observed.toFixed(3)}% vs configured ${chance}% (tol ±${tol.toFixed(3)})`
      );
    }

    // Every roll must land on a real rarity — nothing falls through.
    const summed = RARITY_ORDER.reduce((a, r) => a + counts[r], 0);
    assert.equal(summed, N);
  });

  it('a boundary roll of ~100 never escapes the table', () => {
    assert.ok(RARITY_ORDER.includes(rollRarity(() => 0.9999999)));
    assert.ok(RARITY_ORDER.includes(rollRarity(() => 0)));
  });
});

/**
 * Убранная редкость не возвращается админской ручкой (2.0.25).
 *
 * Жалоба владельца: «баг в призыве появляются мифические, мы их убрали».
 * Мифики выключены в базовой таблице ещё в 2.0.21 (chance: 0), но ручка
 * summon.mythicChance живёт в KV и переживает деплой: значение, выставленное
 * ДО отключения, продолжало подставляться поверх нуля — и мифики выпадали.
 *
 * Решение владельца в коде обязано быть сильнее числа, забытого в хранилище.
 */
describe('выключенную редкость ручка не воскрешает', () => {
  const { SUMMON_ODDS, resolveSummonOdds, rollRarity } = require('../summon-odds');

  it('мифик выключен в базовой таблице', () => {
    assert.equal(SUMMON_ODDS.find((o) => o.rarity === 'mythic').chance, 0);
  });

  it('протухшая ручка из KV не возвращает мификов', () => {
    for (const stale of [0.4, 5, 50, 100]) {
      const odds = resolveSummonOdds({ mythicChance: stale });
      assert.equal(odds.find((o) => o.rarity === 'mythic').chance, 0, `ручка ${stale}%`);
      assert.equal(odds.reduce((s, o) => s + o.chance, 0), 100, 'сумма обязана остаться 100');
    }
  });

  it('ручка легендарки при этом продолжает работать', () => {
    // Отключаем мы мификов, а не всю настройку призыва.
    const odds = resolveSummonOdds({ legendaryChance: 1 });
    assert.equal(odds.find((o) => o.rarity === 'legendary').chance, 1);
    assert.equal(odds.reduce((s, o) => s + o.chance, 0), 100);
  });

  it('ролл не выдаёт мифика даже на краевом значении rng', () => {
    // rollRarity накапливает шансы и сравнивает `roll <= acc`: при нулевой
    // строке ровный ноль от rng не должен проваливаться в мифика.
    const odds = resolveSummonOdds({ mythicChance: 90 });
    for (const rng of [() => 0, () => 1e-12, () => 0.5, () => 0.999999]) {
      assert.notEqual(rollRarity(rng, odds), 'mythic');
    }
  });
});
