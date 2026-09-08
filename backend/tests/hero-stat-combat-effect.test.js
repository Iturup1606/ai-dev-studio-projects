// «Проверь, работают ли скорость атаки в бою, критический шанс и так далее» —
// прямой вопрос владельца (1.9.16). Раньше числа были только на карточке, и
// доказательства, что они доезжают до боя, не было ни одного.
//
// Тест бьёт по симулятору напрямую: два одинаковых бойца, отличающихся ровно
// одной характеристикой, и смотрим на РЕЗУЛЬТАТ боя, а не на формулу.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  simulateBattle, createSeededRng, ACC_CRIT_COEF, ACC_CRIT_SOFT_CAP, CRIT_CHANCE_CAP, CRIT_MULT_CAP,
} = require('../combat-engine');
const {
  battleExtrasFromStatLevels, getStatBonusValue, applyStatLevelsToStats, defaultStatLevels,
  STAT_RAW_GAIN, STAT_STEP,
} = require('../hero-stats');

const RUNS = 400;

function fighter(name, extras = {}) {
  return {
    name,
    templateId: name,
    level: 20,
    stats: { str: 60, int: 20, sta: 40, agi: 30, acc: 30 },
    maxHp: 4000,
    hp: 4000,
    role: 'attacker',
    skills: [],
    ...extras,
  };
}

// Цель-«мешок HP»: обычный боец умирает раньше конца боя, и урон упирается в
// его максимум — на потолке любая прибавка становится невидимой. С запасом HP
// сравнение честное.
const DUMMY_HP = 400_000;
const dummy = () => fighter('B', { maxHp: DUMMY_HP, hp: DUMMY_HP, stats: { str: 1, int: 1, sta: 40, agi: 1, acc: 1 } });

/**
 * Средний урон стороны A по «мешку HP» за бой.
 * Сид ОДИН И ТОТ ЖЕ для всех замеров: сравнение «до/после» должно идти по
 * одному потоку случайностей, иначе прибавка в пару процентов тонет в шуме.
 */
function averageDamage(attackerExtras) {
  let total = 0;
  for (let i = 0; i < RUNS; i += 1) {
    const res = simulateBattle([fighter('A', attackerExtras)], [dummy()], null, { seed: `stat-cmp-${i}` });
    const foe = (res.teamBResult || [])[0] || {};
    total += Math.max(0, (foe.maxHp || 0) - (foe.hpLeft || 0));
  }
  return total / RUNS;
}

describe('характеристики доезжают до боя', () => {
  const base = averageDamage({});

  it('крит-шанс: больше уровень — больше урона', () => {
    const extras = battleExtrasFromStatLevels({ ...defaultStatLevels(), critChance: 50 });
    const withCrit = averageDamage({ critChanceBonus: extras.critChanceBonus });
    // 1.9.16: шаг крит-шанса снижен 1% → 0.3% за уровень (потолок шанса 55%).
    assert.ok(extras.critChanceBonus >= 0.15, `бонус крита с 50 уровня: ${extras.critChanceBonus}`);
    assert.ok(withCrit > base * 1.02, `крит не влияет: ${base.toFixed(0)} → ${withCrit.toFixed(0)}`);
  });

  it('крит-урон: усиливает именно криты', () => {
    const extras = battleExtrasFromStatLevels({ ...defaultStatLevels(), critDamage: 50 });
    const withCd = averageDamage({ equipSpecials: { critDamage: extras.equipSpecials.critDamage } });
    // 1.9.16: шаг крит-урона снижен 5% → 1% за уровень (множитель крита капается ×4.0).
    assert.ok(extras.equipSpecials.critDamage >= 0.5, `крит-урон 50 уровня: ${extras.equipSpecials.critDamage}`);
    assert.ok(withCd > base * 1.02, `крит-урон не влияет: ${base.toFixed(0)} → ${withCd.toFixed(0)}`);
  });

  it('скорость атаки: даёт дополнительные удары', () => {
    const extras = battleExtrasFromStatLevels({ ...defaultStatLevels(), attackSpeed: 50 });
    const speed = extras.equipSpecials.attackSpeed;
    // 1.9.16: шаг скорости атаки снижен 3% → 0.5% за уровень (шанс доп. удара
    // раньше переваливал за 100% и переставал что-либо значить).
    assert.ok(speed >= 0.25, `шанс доп. удара с 50 уровня: ${speed}`);

    // Считаем сами удары: доп. удар помечается в логе.
    let extraHits = 0;
    for (let i = 0; i < 60; i += 1) {
      const res = simulateBattle(
        [fighter('A', { equipSpecials: { attackSpeed: speed } })], [dummy()], null, { seed: `spd-${i}` },
      );
      extraHits += (res.log || []).filter((e) => e.skillName === 'Доп. удар').length;
    }
    assert.ok(extraHits > 0, 'дополнительных ударов не было ни одного');

    const withSpeed = averageDamage({ equipSpecials: { attackSpeed: speed } });
    assert.ok(withSpeed > base * 1.02, `скорость атаки не влияет: ${base.toFixed(0)} → ${withSpeed.toFixed(0)}`);
  });

  it('защита: снижает входящий урон', () => {
    const extras = battleExtrasFromStatLevels({ ...defaultStatLevels(), defense: 50 });
    const defPct = extras.statBonuses.defensePct;
    // 1.9.16: шаг защиты выровнен по её же потолку 35% (0.7% за уровень).
    assert.ok(defPct >= 0.34, `защита 50 уровня: ${defPct}`);

    let plain = 0;
    let armored = 0;
    for (let i = 0; i < RUNS; i += 1) {
      const r1 = simulateBattle([fighter('A')], [dummy()], null, { seed: `def-${i}` });
      const r2 = simulateBattle(
        [fighter('A')], [{ ...dummy(), statBonuses: { defensePct: defPct } }], null, { seed: `def-${i}` },
      );
      const hp1 = (r1.teamBResult || [])[0] || {};
      const hp2 = (r2.teamBResult || [])[0] || {};
      plain += (hp1.maxHp || 0) - (hp1.hpLeft || 0);
      armored += (hp2.maxHp || 0) - (hp2.hpLeft || 0);
    }
    assert.ok(armored < plain * 0.98, `защита не снижает урон: ${plain} → ${armored}`);
  });

  it('атака и здоровье: уровни доезжают до статов героя', () => {
    // 2.0.27: атака отдаёт в бой ровно то, что обещает витрина, и считается со
    // второго уровня. Раньше было +1 силы — экран обещал «+400 урона», а
    // доезжало полтора.
    //
    // 2.1.x: сырая прибавка 28 → 9. Она ложится в статы ДО scaleHeroStats, и
    // шкала ×3 множила обещание ещё раз: экран говорил «+50 урона», бой давал
    // +151. Теперь 9 × 3 × 1.8 ≈ 49 — ровно подпись.
    const lv = { ...defaultStatLevels(), attack: 20, health: 20 };
    const stats = applyStatLevelsToStats({ str: 10, int: 10, sta: 10, agi: 10, acc: 10 }, lv);
    assert.equal(stats.str, 10 + 19 * STAT_RAW_GAIN.attack.str, 'сила за уровни атаки');
    assert.equal(stats.sta, 30, '+1 sta за уровень здоровья');
    assert.equal(getStatBonusValue('health', 20), 20 * STAT_STEP.health, 'подпись HP считается от уровня');
  });

  it('интеллект и скорость/точность из слитой экспертизы тоже дают сырые статы', () => {
    // Именно это могло потеряться при слиянии: экспертиза давала int/agi/acc,
    // и если бы строка списка их не выдавала, маги просели бы после обновления.
    const lv = { ...defaultStatLevels(), intellect: 15, attackSpeed: 15, critChance: 15 };
    const stats = applyStatLevelsToStats({ str: 10, int: 10, sta: 10, agi: 10, acc: 10 }, lv);
    // Интеллект — вторая строка, чинившаяся в 2.0.27: как и атака, отдаёт
    // обещанное витриной и считается со второго уровня.
    assert.equal(stats.int, 10 + 14 * STAT_RAW_GAIN.intellect.int);
    assert.equal(stats.agi, 25);
    assert.equal(stats.acc, 25);
  });

  it('rng симулятора детерминирован — сравнение «до/после» честное', () => {
    const r1 = createSeededRng('same')();
    const r2 = createSeededRng('same')();
    assert.equal(r1, r2);
  });
});

describe('боевые потолки', () => {
  // 1.9.16: замер показал, что потолок крита выедала одна лишь точность —
  // у врагов башни с F100 (acc 900+) он был занят целиком, и купленный игроком
  // крит-шанс обрезался в ноль. Теперь у вклада точности свой потолок.
  const critOf = (acc, bonus = 0) => Math.max(0.05, Math.min(
    CRIT_CHANCE_CAP,
    Math.min(ACC_CRIT_SOFT_CAP, acc * ACC_CRIT_COEF) + bonus,
  ));

  it('точность работает как раньше — никто не потерял ни процента', () => {
    // Потолок вклада точности намеренно равен ПРЕЖНЕМУ общему потолку 0.55:
    // герой без покупок и монстр глубины критуют ровно столько же, сколько до
    // правки, а поднятые 10 пунктов сверху достаются только покупкам.
    assert.equal(ACC_CRIT_SOFT_CAP, 0.55);
    // 2.0.19: шкала статов поднята с ×3 до ×10, поэтому та же «средняя
    // точность» теперь выражается втрое большим числом. Коэффициент
    // ACC_CRIT_COEF поделён на ту же величину — крит не сдвинулся.
    assert.ok(Math.abs(critOf(3273) - 0.4) < 0.001, `средняя точность — как было: ${critOf(3273)}`);
    assert.equal(critOf(36000), 0.55, 'предельная точность — как было');
    assert.ok(ACC_CRIT_SOFT_CAP < CRIT_CHANCE_CAP, 'над точностью должно оставаться место для покупок');
  });

  it('купленный крит-шанс добавляется поверх точности и не пропадает', () => {
    const line = battleExtrasFromStatLevels({ ...defaultStatLevels(), critChance: 50 }).critChanceBonus;
    const без = critOf(36000);
    const с = critOf(11010, line);
    assert.ok(с > без, `купленный крит не сработал: ${без} → ${с}`);
    assert.equal(с, CRIT_CHANCE_CAP, 'покупка добирает до нового потолка 0.65');
    // Раньше эта покупка не давала ничего: точность уже занимала весь потолок.
    assert.equal(Math.min(0.55, без + line), 0.55);
  });

  it('сложность PvE не двинулась: у монстров крит только от точности', () => {
    // У врагов нет купленного крит-шанса, поэтому поднятый общий потолок их не
    // касается — они остаются ровно на прежних 55%.
    assert.equal(critOf(10200), 0.55, 'враг башни F100 критует как раньше');
    assert.equal(critOf(36000), 0.55, 'враг башни F200 критует как раньше');
  });

  it('потолок множителя крита оставляет место крит-урону из статов и снаряжения', () => {
    const line = battleExtrasFromStatLevels({ ...defaultStatLevels(), critDamage: 50 }).equipSpecials.critDamage;
    assert.ok(1.8 + line < CRIT_MULT_CAP, 'максимальная прокачка не должна упираться в потолок сама по себе');
    assert.equal(CRIT_MULT_CAP, 4);
  });
});
