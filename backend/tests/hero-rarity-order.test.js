// Порядок редкостей (1.9.39).
//
// Жалоба игроков: «некоторые легендарные слабее эпических» — и она была верной.
// Причин оказалось две.
//
// 1. Прирост за редкость был мизерным: эпик и легендарка делят tier 5, и вся
//    разница сводилась к boost 1.5 против 1.6 — плюс 6.7%.
// 2. Главное: sta НЕ умножается на редкость (это осознанно — редкость даёт урон,
//    а не живучесть), а легендарки — это в основном танки с огромной sta и
//    скромными боевыми статами. Легендарный страж имел 32 очка атакующих статов
//    против 65 у эпического ассасина. По мощи слабейшая легендарка обгоняла
//    сильнейший эпик всего на 5.7% — в бою это ничто.
//
// Лечится и то и другое: множители подняты, а базы редкостей rare+ разведены
// по полосам мощи, чтобы полосы не пересекались вовсе.
//
// Эти тесты держат главный инвариант: ЛЮБОЙ герой высокой редкости сильнее
// ЛЮБОГО героя низкой — на равных уровне и звёздах.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const cfg = require('../../shared/heroes-config.json');
const { weightedStatsPower } = require('../hero-power');

const RARITY_ORDER = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'];
const RANK = Object.fromEntries(RARITY_ORDER.map((r, i) => [r, i]));

// Те же множители, что в server.js (RARITY_STAT_BOOST / tierCombatMult).
const RARITY_STAT_BOOST = { legendary: 1.95, mythic: 2.26 };
const RARITY_STAT_BOOST_DEFAULT = 1.5;
const tierMult = (tier) => 1 + Math.max(0, (tier ?? 2) - 2) * 0.10;

/**
 * Мощь героя на 1 уровне и 1 звезде — той же формулой, что видит игрок:
 * статы из baseStatsAtLevel (str/int/agi/acc с множителем редкости, sta без
 * него), взвешенные weightedStatsPower. Сравнивать сырую сумму статов нельзя:
 * она недооценивала бы разницу ролей и пропустила бы ровно ту инверсию, на
 * которую жаловались игроки.
 */
function heroPowerAtBase(hero) {
  const b = hero.base || {};
  const boost = RARITY_STAT_BOOST[hero.rarity] || RARITY_STAT_BOOST_DEFAULT;
  const m = tierMult(hero.tier);
  return weightedStatsPower({
    str: (Number(b.str) || 0) * m * boost,
    int: (Number(b.int) || 0) * m * boost,
    sta: (Number(b.sta) || 0) * m,
    agi: (Number(b.agi) || 0) * m * boost,
    acc: (Number(b.acc) || 0) * m * boost,
  });
}
const effectiveStats = heroPowerAtBase;

const byRarity = {};
for (const h of cfg.heroes) (byRarity[h.rarity] = byRarity[h.rarity] || []).push(h);

describe('редкость всегда сильнее предыдущей', () => {
  it('ни один герой низкой редкости не обгоняет героя высокой', () => {
    const inversions = [];
    for (const a of cfg.heroes) {
      for (const b of cfg.heroes) {
        if (RANK[a.rarity] >= RANK[b.rarity]) continue;
        if (effectiveStats(a) > effectiveStats(b)) {
          inversions.push(`${a.rarity} ${a.name} (${Math.round(effectiveStats(a))}) > ${b.rarity} ${b.name} (${Math.round(effectiveStats(b))})`);
        }
      }
    }
    assert.deepEqual(inversions, [], 'редкость должна означать силу');
  });

  it('слабейший герой редкости сильнее сильнейшего предыдущей', () => {
    let prevMax = 0;
    let prevName = '';
    for (const rarity of RARITY_ORDER) {
      const list = byRarity[rarity] || [];
      if (!list.length) continue;
      const values = list.map(effectiveStats).sort((x, y) => x - y);
      if (prevMax) {
        assert.ok(
          values[0] > prevMax,
          `слабейший ${rarity} (${Math.round(values[0])}) должен быть выше сильнейшего ${prevName} (${Math.round(prevMax)})`,
        );
      }
      prevMax = values[values.length - 1];
      prevName = rarity;
    }
  });

  it('легендарка ощутимо выше эпика — не 5.7%, как было', () => {
    const epicMax = Math.max(...byRarity.epic.map(effectiveStats));
    const legMin = Math.min(...byRarity.legendary.map(effectiveStats));
    const gap = (legMin / epicMax - 1) * 100;
    assert.ok(gap >= 25, `разрыв всего ${gap.toFixed(1)}% — легендарка должна читаться сильнее любого эпика`);
  });

  it('мифик выше легендарки, но разрыв НЕБОЛЬШОЙ', () => {
    // 1.9.47. Раньше здесь требовался разрыв не меньше 20%, и он был — вместе
    // с ним мифики выигрывали у сильнейших легендарок 100 раз из 100 (замер
    // движком, см. коммит про ослабление). Даже замена ОДНОЙ легендарки на
    // мифика давала 100%: разрыв в характеристиках превращался в автопобеду.
    //
    // Поэтому порог перевёрнут: мифик обязан быть выше, но НЕ намного. Его
    // преимущество должно жить в наборе способностей (пятая черта, больше
    // эффектов, урон по площади), а не в раздутых числах. После ослабления
    // мифики выигрывают ~63% — сильнейшие в игре, но победимые.
    const legMax = Math.max(...byRarity.legendary.map(effectiveStats));
    const mythMin = Math.min(...byRarity.mythic.map(effectiveStats));
    const gap = (mythMin / legMax - 1) * 100;
    assert.ok(gap > 0, `мифик обязан оставаться выше легендарки: ${gap.toFixed(1)}%`);
    assert.ok(gap <= 25, `разрыв ${gap.toFixed(1)}% снова делает мифика автопобедой — так уже было`);
  });
});

describe('множители редкости зафиксированы балансом', () => {
  it('server.js использует те же значения, что и этот тест', () => {
    const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'server.js'), 'utf8');
    assert.ok(
      src.includes('const RARITY_STAT_BOOST = { legendary: 1.95, mythic: 2.26 };'),
      'значения разошлись с тестом — обнови оба места разом',
    );
  });
});
