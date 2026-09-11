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
//
// 2.1.x (статы по ролям): «основной» атакующий стат — тот, от которого роль
// бьёт в бою (powerUsesInt: маг и поддержка бьют интеллектом). До раскладки по
// ролям у магов было много силы, и роль-слепые веса (сила 2.2, интеллект 1.4)
// ничего не искажали. После неё бюджет мага переехал в интеллект, и те же веса
// оценили его на треть дешевле воина с той же суммой — мифики-маги «сравнялись»
// с легендарками (0.6%), хотя ни один стат у них не упал. Вес по-прежнему не
// зависит от ФОРМУЛЫ ПОКАЗА: основной стат 2.2 и вторичный 1.4 одинаковы для
// всех, меняется только то, какой из них основной — ровно как в baseDamage.
const LADDER_WEIGHTS = { str: 2.2, int: 1.4, sta: 1.0, agi: 0.9, acc: 1.0 };
const INT_PRIMARY_ROLES = new Set(['mage', 'support']);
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
  const intPrimary = INT_PRIMARY_ROLES.has(String(hero.role || '').toLowerCase());
  const weights = intPrimary
    ? { ...LADDER_WEIGHTS, str: LADDER_WEIGHTS.int, int: LADDER_WEIGHTS.str }
    : LADDER_WEIGHTS;
  return Object.entries(weights).reduce((sum, [k, w]) => sum + stats[k] * w, 0);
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

  it('мифик по характеристикам ВЫШЕ сильнейшей легендарки — умеренно', () => {
    // 2.1.x, возврат правила «мифик — вершина» (решение владельца: «эпические
    // легендарные мифические… мифик должен быть выше»).
    //
    // Прежнее правило 1.9.56 держало мифика РАВНЫМ вершине легендарок, потому
    // что при исходе боя по %HP (никого не добили за лимит) мифики выигрывали
    // живучестью сами по себе, и штраф урона их не ронял. Первопричину сняли не
    // здесь, а в движке: sudden death опущен 34 → 24 (combat-engine), и патовые
    // затяжки теперь ДОБИВАЮТСЯ, а не решаются по проценту здоровья (замер длины:
    // PvP-зеркало было 44 раунда/0% добиваний → стало ~добивание). Значит
    // статовое превосходство мифика больше не превращается в неуязвимость на
    // арене, и его можно вернуть.
    //
    // Отрыв УМЕРЕННЫЙ (10–30%): решающее превосходство мифика идёт навыками
    // (RARITY_SKILL_MULT ×1.40 в движке), а не запасом статов — ровно как учил
    // старый разбор. Слишком большой статовый отрыв снова дал бы сустейн-мету.
    const legMax = Math.max(...byRarity.legendary.map(effectiveStats));
    for (const hero of byRarity.mythic || []) {
      const gap = (effectiveStats(hero) / legMax - 1) * 100;
      assert.ok(
        gap >= 10 && gap <= 30,
        `${hero.name}: отрыв от вершины легендарок ${gap.toFixed(1)}% — `
        + 'мифик должен быть выше на 10–30% (умеренно: превосходство ведут навыки, не статы)',
      );
    }
  });

  it('мифик ведёт СВОЮ РОЛЬ — офенсив уроном навыков, саппорт китом', () => {
    // Сравнивать роли между собой нельзя: танк и не должен бить как лучник.
    const skillTotal = (h) => (h.skills || []).reduce((sum, s) => sum + (s.damagePct || 0), 0);
    const roleOf = (h) => String(h.combatRole || h.class || '').toLowerCase();
    const legBest = {};
    for (const h of byRarity.legendary) {
      const r = roleOf(h);
      legBest[r] = Math.max(legBest[r] || 0, skillTotal(h));
    }
    // Саппорт-мифики (phoenix, gaia — хилы донора) damagePct-инвариантом не
    // меряются: их урон низок BY DESIGN, и требование «бей как лучшая
    // легендарная саппортка» (140% у aeon) всё равно ничего не сказало бы о
    // редкости — их ценность в устойчивости отряда. Поэтому для роли support
    // инвариант другой: мифик обязан ПРЕВОСХОДИТЬ КАЖДОГО легендарного
    // саппорта хотя бы в одном измерении кита (revive / щиты / хил) — это и
    // есть «вести роль» для лекаря. Замер 05.09: phoenix ведёт по revive
    // (0.45 против 0.40 у soulbinder), gaia — по щитам (2 слота против 1).
    const supportDims = (h) => ({
      heal: (h.skills || []).reduce((sum, s) => sum + (s.healPct || 0), 0),
      revive: (h.skills || []).reduce((max, s) => Math.max(max, s.behavior?.revive || 0), 0),
      shields: (h.skills || []).filter((s) => s.behavior?.shield).length,
    });
    const legSupports = byRarity.legendary.filter((h) => roleOf(h) === 'support').map(supportDims);
    for (const hero of byRarity.mythic || []) {
      if (roleOf(hero) === 'support') {
        const dims = supportDims(hero);
        const leads = legSupports.length === 0 || ['heal', 'revive', 'shields'].some(
          (k) => legSupports.every((leg) => dims[k] > leg[k]),
        );
        assert.ok(
          leads,
          `${hero.name}: кит ${JSON.stringify(dims)} не лидирует ни в одном измерении `
          + 'против легендарных саппортов — саппорт-мифик ведёт роль китом, а не уроном',
        );
        continue;
      }
      const lead = legBest[roleOf(hero)] || 0;
      assert.ok(
        skillTotal(hero) >= lead * 1.10,
        `${hero.name}: урон навыков ${skillTotal(hero)}% против ${lead}% у лучшей `
        + 'легендарки этой роли — мифик обязан вести роль навыками',
      );
    }
  });

  it('соперничество мификов отменено — два мифика не мешают друг другу', () => {
    // 1.9.70 (решение владельца: «убери правило, что мифики не подходят друг
    // другу»). Раньше двое резали друг другу здоровье на 26% за каждого сверх
    // первого и гасили уникальные черты: игрок собирал двух мификов и получал
    // отряд слабее, чем с одним, не понимая почему.
    const { applyMythicRivalry, mythicCount } = require('../combat-engine');
    const myth = (n) => ({ name: n, rarity: 'mythic', maxHp: 10000, hp: 10000, curHp: 10000, mythicTraitKey: 'void_clock' });
    const leg = { name: 'лег', rarity: 'legendary', maxHp: 10000, hp: 10000, curHp: 10000 };

    const trio = applyMythicRivalry([myth('a'), myth('b'), myth('c')]);
    for (const h of trio) {
      assert.equal(h.maxHp, 10000, 'здоровье мифика не режется');
      assert.equal(h.mythicTraitKey, 'void_clock', 'уникальная черта остаётся');
    }
    const mixed = applyMythicRivalry([myth('a'), myth('b'), leg]);
    assert.equal(mixed[2].maxHp, 10000, 'легендарку это тоже не задевает');
    assert.equal(mythicCount(trio), 3, 'счётчик мификов по-прежнему считает');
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
