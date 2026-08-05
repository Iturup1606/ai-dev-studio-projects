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

// 1.9.56: мифик больше НЕ участвует в лестнице характеристик — по ним он равен
// легендарке, а выделяется навыками. Правило и причина — в describe ниже.
const RARITY_ORDER = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
const STAT_LADDER = RARITY_ORDER;
const RANK = Object.fromEntries(RARITY_ORDER.map((r, i) => [r, i]));

// Те же множители, что в server.js (RARITY_STAT_BOOST / tierCombatMult).
const RARITY_STAT_BOOST = { legendary: 1.95, mythic: 2.26 };
const RARITY_STAT_BOOST_DEFAULT = 1.5;
const tierMult = (tier) => 1 + Math.max(0, (tier ?? 2) - 2) * 0.10;

/**
 * Мощь героя на 1 уровне и 1 звезде: статы из baseStatsAtLevel (str/int/agi/acc
 * с множителем редкости, sta без него), взвешенные. Сравнивать сырую сумму
 * статов нельзя: она недооценивала бы разницу ролей и пропустила бы ровно ту
 * инверсию, на которую жаловались игроки.
 *
 * 1.9.66: веса здесь РОЛЬ-НЕЙТРАЛЬНЫЕ и намеренно отличаются от боевых весов
 * weightedStatsPower. Эти тесты держат инвариант БЮДЖЕТА характеристик —
 * «редкость выше значит статы выше», — а бюджет от роли не зависит: маг и танк
 * с одинаковой суммой должны читаться одинаково. Отображаемая мощь с 1.9.66
 * взвешивает основной стат РОЛИ, и если считать лестницу ею же, то смена
 * формулы показа двигала бы лестницу, хотя ни у кого не изменилась ни одна
 * характеристика. Держим их раздельно осознанно.
 */
const LADDER_WEIGHTS = { str: 2.2, int: 1.4, sta: 1.0, agi: 0.9, acc: 1.0 };
function heroPowerAtBase(hero) {
  const b = hero.base || {};
  const boost = RARITY_STAT_BOOST[hero.rarity] || RARITY_STAT_BOOST_DEFAULT;
  const m = tierMult(hero.tier);
  const stats = {
    str: (Number(b.str) || 0) * m * boost,
    int: (Number(b.int) || 0) * m * boost,
    sta: (Number(b.sta) || 0) * m,
    agi: (Number(b.agi) || 0) * m * boost,
    acc: (Number(b.acc) || 0) * m * boost,
  };
  return Object.entries(LADDER_WEIGHTS).reduce((sum, [k, w]) => sum + stats[k] * w, 0);
}
const effectiveStats = heroPowerAtBase;

const byRarity = {};
for (const h of cfg.heroes) (byRarity[h.rarity] = byRarity[h.rarity] || []).push(h);

describe('редкость всегда сильнее предыдущей', () => {
  it('ни один герой низкой редкости не обгоняет героя высокой', () => {
    const inversions = [];
    const ladder = cfg.heroes.filter((h) => STAT_LADDER.includes(h.rarity));
    for (const a of ladder) {
      for (const b of ladder) {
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

  it('мифик по характеристикам РАВЕН сильнейшей легендарке', () => {
    // 1.9.56, смена самого правила.
    //
    // Раньше здесь требовалось, чтобы мифик обгонял любую легендарку по
    // характеристикам. С таким запасом прочности арену нечем было выровнять:
    // если за отведённые раунды никого не добили, побеждает тот, у кого выше
    // процент здоровья, — мифики выигрывали живучестью сами по себе. Замер:
    // штраф на урон вплоть до ×0.60 не двигал их долю побед, она держалась на
    // 100%.
    //
    // Обходной путь 1.9.47 — срезать им урон навыков до ×0.10 — вышел хуже
    // болезни. Множитель навыка в движке ограничен снизу 10%, почти все навыки
    // мификов легли на этот пол: на мировом боссе, где бой длинный и решают
    // навыки, урон у них пропал, а двое из трёх стали слабее той легендарки,
    // которую заменяют (4% и 18% побед при контрольных 43%).
    //
    // Новое правило: по характеристикам мифик равен вершине легендарок, а
    // отличается навыками — это проверяет следующий тест.
    const legMax = Math.max(...byRarity.legendary.map(effectiveStats));
    for (const hero of byRarity.mythic || []) {
      const gap = (effectiveStats(hero) / legMax - 1) * 100;
      assert.ok(
        Math.abs(gap) <= 5,
        `${hero.name}: расхождение с вершиной легендарок ${gap.toFixed(1)}% — `
        + 'мифик должен быть равен ей по характеристикам, а не выше или ниже',
      );
    }
  });

  it('мифик ведёт СВОЮ РОЛЬ по урону навыков — в этом и есть его редкость', () => {
    // Сравнивать роли между собой нельзя: танк и не должен бить как лучник.
    const skillTotal = (h) => (h.skills || []).reduce((sum, s) => sum + (s.damagePct || 0), 0);
    const roleOf = (h) => String(h.combatRole || h.class || '').toLowerCase();
    const legBest = {};
    for (const h of byRarity.legendary) {
      const r = roleOf(h);
      legBest[r] = Math.max(legBest[r] || 0, skillTotal(h));
    }
    for (const hero of byRarity.mythic || []) {
      const lead = legBest[roleOf(hero)] || 0;
      assert.ok(
        skillTotal(hero) >= lead * 1.10,
        `${hero.name}: урон навыков ${skillTotal(hero)}% против ${lead}% у лучшей `
        + 'легендарки этой роли — мифик обязан вести роль навыками',
      );
    }
  });

  it('два мифика в одном отряде ослабляют друг друга', () => {
    // Мификов ровно трое, и собранные вместе они выигрывали почти всегда.
    // Штраф идёт по живучести, а не по урону: по урону он не работал вовсе.
    const { applyMythicRivalry, mythicCount } = require('../combat-engine');
    const myth = (n) => ({ name: n, rarity: 'mythic', maxHp: 10000, hp: 10000, curHp: 10000, mythicTraitKey: 'void_clock' });
    const leg = { name: 'лег', rarity: 'legendary', maxHp: 10000, hp: 10000, curHp: 10000 };

    const alone = applyMythicRivalry([myth('a'), leg, leg]);
    assert.equal(alone[0].maxHp, 10000, 'один мифик в отряде штрафа не получает');
    assert.equal(alone[0].mythicTraitKey, 'void_clock', 'и черту не теряет');

    const pair = applyMythicRivalry([myth('a'), myth('b'), leg]);
    assert.ok(pair[0].maxHp < 10000, 'двое — уже штраф');
    assert.equal(pair[0].mythicTraitKey, null, 'черта гаснет');
    assert.equal(pair[2].maxHp, 10000, 'легендарку в отряде это не задевает');

    const trio = applyMythicRivalry([myth('a'), myth('b'), myth('c')]);
    assert.ok(trio[0].maxHp < pair[0].maxHp, 'трое — штраф больше, чем двое');
    assert.equal(mythicCount(trio), 3);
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
