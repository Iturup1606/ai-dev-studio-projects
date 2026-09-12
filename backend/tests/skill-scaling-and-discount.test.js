// 1.9.13 — жалобы владельца по прокачке:
//   1) «улучшил навык до 3, а там нет процентов — ничего не поменялось»
//   2) «за алмазы улучшаются, а процентов добавляется мало»
//   3) «скидка кузницы слишком высокая — сделай максимум 25%»
//
// Здесь фиксируем ровно эти три вещи + защиту баланса PvE: шаг игрока не должен
// попутно раздувать силу монстров, у которых «уровень навыка» производный от
// этажа и доходит до 40.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const {
  skillLevelScale, SKILL_MAX_LEVEL, SKILL_STEP_HERO, SKILL_STEP_SOFT, SKILL_STEP_DEEP,
} = require('../combat-engine');

const OLD_STEP = 0.03; // как считалось до 1.9.13

describe('шаг уровня навыка', () => {
  it('уровень игрока даёт заметный прирост, а не 3%', () => {
    assert.equal(skillLevelScale({ level: 0 }), 1);
    assert.ok(skillLevelScale({ level: 1 }) >= 1.08, 'первый уровень — минимум +8%');
    // 2.0.19 (ТЗ владельца «навыки должны быть на первом месте»): полная
    // прокачка даёт +120% силы вместо прежних +40%.
    // 2.1.x: ступеней стало шесть (1/2/4/6/8/10) — полная прокачка даёт +240%.
    assert.equal(Math.round(skillLevelScale({ level: SKILL_MAX_LEVEL }) * 100) / 100, 3.4);
    assert.equal(SKILL_STEP_HERO, 0.40);
  });

  it('каждый уровень двигает число: силовые — ступенью, нечётные 3/5/7/9 — пол-ступенью', () => {
    // 2026-09-12 (решение владельца: «навыки каждый уровень должен повышаться»):
    // нечётные уровни, платившие только перком, дают ещё и пол-ступени урона —
    // середину между соседними силовыми уровнями. Перки остаются (ниже).
    // 2.0.19: сила растёт на 1, 2 и 4 уровнях. Третий укорачивает перезарядку,
    // пятый добавляет вторую цель и пробивает сопротивление — числом здесь их
    // не видно, поэтому проверяем раскладку, а не «каждый уровень».
    // 2.1.x (решение владельца по жалобе «навыки после 5 ур не добавляют
    // процент»): силовые ступени продлены до потолка — 6/8/10. Уровни 3, 5, 7 и
    // 9 по-прежнему платят не числом (см. todo-тест ниже про 7 и 9).
    const { SKILL_DAMAGE_LEVELS, skillCooldownRounds, SKILL_SPLASH_LEVEL } = require('../combat-engine');
    assert.deepEqual(SKILL_DAMAGE_LEVELS, [1, 2, 4, 6, 8, 10]);
    for (let lv = 0; lv < SKILL_MAX_LEVEL; lv += 1) {
      const gain = skillLevelScale({ level: lv + 1 }) - skillLevelScale({ level: lv });
      const powerStep = SKILL_DAMAGE_LEVELS.includes(lv + 1);
      if (powerStep) assert.ok(gain >= 0.15, `силовой уровень ${lv + 1} даёт всего ${gain}`);
      else assert.ok(Math.abs(gain - SKILL_STEP_HERO / 2) < 1e-9, `нечётный уровень ${lv + 1} даёт пол-ступени, а не ${gain}`);
      assert.ok(gain > 0, `уровень ${lv + 1} обязан добавлять силу`);
    }
    // Третий уровень: перезарядка короче на ход у героя и НЕ короче у монстра.
    const hero = {};
    const monster = { unitType: 'monster' };
    assert.equal(skillCooldownRounds({ level: 3, cooldown: 4 }, 0, hero), 3);
    assert.equal(skillCooldownRounds({ level: 2, cooldown: 4 }, 0, hero), 4);
    assert.equal(skillCooldownRounds({ level: 3, cooldown: 4 }, 0, monster), 4);
    // WIP 04.09: потолок поднят 5 → 10, а сплэш-перк остался на 5 уровне —
    // переносить его на 10-й или нет, решает автор WIP; пиним ТЕКУЩИЙ код.
    assert.equal(SKILL_SPLASH_LEVEL, 5);
  });

  it('верхняя половина прокачки боевого навыка даёт процент', () => {
    // Была жалоба владельца «навыки после 5 ур не добавляют процент»: потолок
    // подняли 5 → 10, экономика брала кристаллы по кривой 1.35^lv, а силовых
    // ступеней выше 4-го не было — уровни 6–10 покупались впустую. Теперь
    // ступени 6/8/10 закрывают это.
    // 2026-09-12: нечётный уровень перед ними уже взял пол-ступени, поэтому
    // прирост силового уровня над соседом — вторая половина ступени (0.2).
    for (const lv of [6, 8, 10]) {
      const gain = skillLevelScale({ level: lv }) - skillLevelScale({ level: lv - 1 });
      assert.ok(gain >= 0.15, `силовой уровень ${lv} даёт всего ${gain}`);
      const overPrevPower = skillLevelScale({ level: lv }) - skillLevelScale({ level: lv - 2 });
      assert.ok(overPrevPower >= 0.35, `ступень ${lv - 2} → ${lv} даёт всего ${overPrevPower}`);
    }
  });

  it('уровни 7 и 9 тоже платят игроку чем-то — перками, как 3 и 5', () => {
    // ОСТАТОК той же жалобы: 7 и 9 брали кристаллы просто за счётчик. Теперь
    // они повторяют перки нижних нечётных уровней: 7 — перезарядка короче ещё
    // на ход, 9 — рикошет задевает третью цель. Процентом не платят (урон
    // растёт на 6/8/10), поэтому проверяем поведение, а не множитель.
    const { skillCooldownRounds, SKILL_COOLDOWN2_LEVEL, SKILL_SPLASH2_LEVEL, simulateBattle } = require('../combat-engine');
    assert.equal(SKILL_COOLDOWN2_LEVEL, 7);
    assert.equal(SKILL_SPLASH2_LEVEL, 9);
    const hero = {};
    assert.equal(skillCooldownRounds({ level: 6, cooldown: 5 }, 0, hero), 4, 'до 7-го — только −1');
    assert.equal(skillCooldownRounds({ level: 7, cooldown: 5 }, 0, hero), 3, '7-й — ещё −1');
    assert.equal(skillCooldownRounds({ level: 7, cooldown: 3 }, 0, hero), 2, 'пол в два раунда не пробивается');
    assert.equal(skillCooldownRounds({ level: 7, cooldown: 5 }, 0, { unitType: 'monster' }), 5, 'монстрам перк не положен');

    // Девятый уровень: одиночный удар навыка задевает третью цель.
    const mk = (name, extra = {}) => ({
      name, templateId: name, level: 30, element: 'neutral',
      stats: { str: 900, int: 100, sta: 400, agi: 300, acc: 200 }, maxHp: 400000, ...extra,
    });
    const strike = (lvl) => ({ slot: 1, name: 'Strike', damagePct: 200, cooldown: 2, unlockLevel: 1, level: lvl, behavior: {} });
    const targetsHitBySkill = (lvl) => {
      const r = simulateBattle([mk('Hero', { skills: [strike(lvl)] })], [mk('E1'), mk('E2'), mk('E3')], null, { seed: 's9', maxRounds: 3 });
      const hits = (r.log || []).filter((e) => e.attacker === 'Hero' && e.damage > 0 && e.skillName === 'Strike');
      return new Set(hits.map((e) => e.target)).size;
    };
    assert.ok(targetsHitBySkill(9) > targetsHitBySkill(8), `9-й уровень должен задевать больше целей: ${targetsHitBySkill(9)} против ${targetsHitBySkill(8)}`);
  });

  it('перк, которому некуда сработать, платит +10% урона', () => {
    // 2.1.x (аудит боя): «−1 ход» у навыка с КД 2 упирается в пол, «+цель» у
    // площадного не добавляет целей — такие уровни раньше брали кристаллы впустую.
    const { deadPerkCount, DEAD_PERK_DAMAGE_BONUS } = require('../combat-engine');
    assert.equal(DEAD_PERK_DAMAGE_BONUS, 0.10);
    const strike = { damagePct: 200, cooldown: 2, behavior: {} };
    assert.equal(deadPerkCount({ ...strike, level: 2 }), 0, 'до 3 уровня перков нет');
    assert.equal(deadPerkCount({ ...strike, level: 3 }), 1, 'КД 2: «−1 ход» мёртвый');
    assert.equal(deadPerkCount({ ...strike, level: 10 }), 2, 'КД 2: оба укорочения мёртвые, «+цель» живые');
    const ult = { damagePct: 250, cooldown: 4, behavior: { aoe: true } };
    assert.equal(deadPerkCount({ ...ult, level: 10 }), 2, 'AoE с КД 4: мёртвые обе «+цели», укорочения живые');
    assert.equal(deadPerkCount({ damagePct: 200, cooldown: 3, behavior: {}, level: 7 }), 1, 'КД 3: живое только первое укорочение');
    assert.equal(deadPerkCount({ damagePct: 0, cooldown: 2, behavior: { buffAtk: true }, level: 10 }), 0, 'баффу надбавки урона нет');
  });

  it('мягкая ветка (хил, длительность) растёт медленнее силовой', () => {
    assert.ok(SKILL_STEP_SOFT < SKILL_STEP_HERO);
    assert.ok(skillLevelScale({ level: 5 }, SKILL_STEP_SOFT) < skillLevelScale({ level: 5 }, SKILL_STEP_HERO));
  });

  it('БАЛАНС PvE: «уровни» монстров выше пятого считаются по прежней кривой', () => {
    // У монстров level = floor/2 (до 40). Если бы шаг игрока применялся ко всей
    // шкале, статусы монстров на глубине выросли бы в разы.
    for (const lv of [14, 20, 30, 40]) {
      assert.equal(
        skillLevelScale({ level: lv }),
        Math.min(2.5, 1 + OLD_STEP * lv),
        `на уровне ${lv} монстры должны считаться как раньше`,
      );
    }
    assert.equal(SKILL_STEP_DEEP, OLD_STEP);
  });

  it('у геройской и монстровой шкалы РАЗНЫЕ потолки', () => {
    // Геройский потолок подняли 2.5 → 3.4 под новые ступени 6/8/10. Монстры
    // считаются по глубокой кривой, и её потолок должен был остаться 2.5:
    // подъём задумывался для прокачки игрока, а не для сложности PvE.
    const { SKILL_DAMAGE_CAP_MULT, SKILL_DEEP_CAP_MULT } = require('../combat-engine');
    assert.equal(SKILL_DAMAGE_CAP_MULT, 3.4);
    assert.equal(SKILL_DEEP_CAP_MULT, 2.5);
    assert.equal(skillLevelScale({ level: SKILL_MAX_LEVEL }), 3.4, 'герой на потолке');
    assert.equal(skillLevelScale({ level: 999 }), 2.5, 'глубокая кривая не поехала за геройской');
  });
});

describe('скидка зданий', () => {
  const SRC = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  // 1.9.43: формула переехала из server.js в building-bonuses.js — единый
  // источник правды по бонусам зданий. Проверяем саму функцию, а не текст
  // исходника: так тест переживёт следующий переезд.
  const { buildingDiscount, MAX_BUILDING_LEVEL, BUILDING_MAX_DISCOUNT } = require('../building-bonuses');
  const MAX_LEVEL = MAX_BUILDING_LEVEL;
  const MAX_DISCOUNT = BUILDING_MAX_DISCOUNT;
  const discount = buildingDiscount;

  it('потолок ровно 25%, а не 60%', () => {
    assert.equal(BUILDING_MAX_DISCOUNT, 0.25);
    assert.equal(discount(MAX_LEVEL), MAX_DISCOUNT);
    assert.ok(discount(MAX_LEVEL + 5) === MAX_DISCOUNT, 'выше максимума скидка не растёт');
  });

  it('первый уровень не даёт скидки, промежуточные — пропорционально', () => {
    assert.equal(discount(1), 0);
    assert.ok(discount(10) > 0.11 && discount(10) < 0.13, `10 уровень: ${discount(10)}`);
    for (let lv = 2; lv <= MAX_LEVEL; lv += 1) {
      assert.ok(discount(lv) > discount(lv - 1), `скидка должна расти: ${lv}`);
      assert.ok(discount(lv) <= MAX_DISCOUNT, `скидка не должна превышать 25%: ${lv}`);
    }
  });

  it('лаборатория считается по той же формуле — 60% скидки на алмазы больше нет', () => {
    assert.match(SRC, /const labDiscount = buildingDiscount\(labLevel\);/);
    assert.ok(!/Math\.min\(0\.6, labLevel \* 0\.04\)/.test(SRC));
    // 1.9.43: та же формула должна стоять и на ПОКАЗЕ цены навыка. Своя копия
    // в hero-progression.js обещала игроку −40% при списании −11.8%.
    const PROG = fs.readFileSync(path.join(__dirname, '..', 'hero-progression.js'), 'utf8');
    assert.match(PROG, /const labDiscount = buildingDiscount\(labLevel\);/);
    assert.ok(!/Math\.min\(0\.6, labLevel \* 0\.04\)/.test(PROG), 'старая формула показа удалена');
  });

  it('витрина кузницы считает скидку так же, как сервер', () => {
    // 1.9.15: формула была скопирована в ДВУХ экранах кузницы, и после снижения
    // потолка 60% → 25% витрина случайного крафта осталась со старой — игрок
    // видел «недостаточно камня» при полном кошельке. Теперь копия одна,
    // и тест следит, чтобы старая формула не вернулась ни в один экран.
    const base = path.join(__dirname, '..', '..', 'frontend', 'src');
    const helper = fs.readFileSync(path.join(base, 'utils', 'forgeDiscount.js'), 'utf8');
    assert.match(helper, /BUILDING_MAX_DISCOUNT = 0\.25/);
    assert.match(helper, /BUILDING_MAX_LEVEL = 20/);

    for (const file of [
      path.join(base, 'tabs', 'ForgeTab.jsx'),
      path.join(base, 'components', 'ForgeAltar.jsx'),
    ]) {
      const src = fs.readFileSync(file, 'utf8');
      assert.match(src, /forgeDiscount/, `${file}: скидка должна идти из общего помощника`);
      assert.ok(!/Math\.min\(0\.6,/.test(src), `${file}: старая формула с потолком 60% вернулась`);
      assert.ok(!/\* 0\.04/.test(src), `${file}: старый шаг 4% за уровень вернулся`);
    }
  });
});

describe('зеркало шкалы во фронтенде', () => {
  const UI = fs.readFileSync(
    path.join(__dirname, '..', '..', 'frontend', 'src', 'utils', 'skillStats.js'), 'utf8',
  );

  it('константы совпадают с боевыми — иначе карточка врёт про бой', () => {
    assert.match(UI, new RegExp(`SKILL_MAX_LEVEL = ${SKILL_MAX_LEVEL}`));
    assert.match(UI, new RegExp(`SKILL_STEP_HERO = ${SKILL_STEP_HERO}`));
    assert.match(UI, new RegExp(`SKILL_STEP_SOFT = ${SKILL_STEP_SOFT}`));
    assert.match(UI, new RegExp(`SKILL_STEP_DEEP = ${SKILL_STEP_DEEP}`));
  });

  it('константы роста контроля (1.9.60) тоже зеркалятся', () => {
    const { CC_STEP_DURATION, CC_DURATION_CAP } = require('../combat-engine');
    assert.match(UI, new RegExp(`CC_STEP_DURATION = ${CC_STEP_DURATION}`));
    assert.match(UI, new RegExp(`CC_DURATION_CAP = ${CC_DURATION_CAP}`));
    // 2.0.19: потолка урона навыка больше нет ни в бою, ни на карточке —
    // сторожим, чтобы он не вернулся молча в одном из двух мест.
    assert.match(UI, /SKILL_DAMAGE_CAP_PCT = Infinity/);
    assert.equal(require('../combat-engine').skillDamageMultiplier({ damagePct: 1030 }), 10.3,
      'бой снова режет крупный процент навыка');
    assert.match(UI, /ccDurationTurns/);
  });

  it('навык без урона и хила получает чип с процентом эффекта', () => {
    assert.match(UI, /key: 'effect'/);
    assert.match(UI, /skillEffectBonusPct/);
  });
});
