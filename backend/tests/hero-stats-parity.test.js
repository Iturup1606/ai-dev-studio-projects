/**
 * Витрина характеристик и бой обязаны говорить одно и то же (2.0.27).
 *
 * Жалоба игрока PIGOTOX: «поднимаю очки, а урон и защита у героя не меняются».
 * Причина — две несвязанные таблицы:
 *
 *   STAT_STEP     — что НАПИСАНО на экране («+400 урона» на 8-м уровне);
 *   STAT_RAW_GAIN — что реально уходит в бой (было +1 силы за уровень).
 *
 * У здоровья боевой путь есть (healthBonusFromLevels), у защиты, скорости и
 * крита тоже (battleExtrasFromStatLevels). У атаки и интеллекта не было НИЧЕГО:
 * в 2.0.21 витринный шаг подняли 5→50 и 1→50, а боевой канал не тронули.
 *
 * Эти тесты стерегут связь между обещанием и выдачей: разойдутся снова —
 * упадут здесь, а не в отзывах игроков.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  STAT_RAW_GAIN, STAT_STEP, getStatBonusValue,
  applyStatLevelsToStats, battleExtrasFromStatLevels, defaultStatLevels, DEF_LADDER_CAP,
} = require('../hero-stats');
const { HERO_STAT_SCALE } = require('../combat-scale');

/**
 * ATK так считают и карточка (mapHeroForPublic), и движок — по статам ПОСЛЕ
 * общей шкалы боевых чисел.
 *
 * 2.1.x: раньше здесь сравнивали сырые статы, до scaleHeroStats. Из-за этого
 * тест не замечал, что строка «Атака» отдаёт втрое больше обещанного: сырая
 * прибавка попадает в статы ДО шкалы и множится ею ещё раз. Владелец задавал
 * «2500 на максимуме», а игрок получал 7143 — и вкладываться во что-либо,
 * кроме атаки, стало бессмысленно (жалоба «бой длится 2-3 раунда»).
 */
const atkOf = (s) => Math.round(((s.str || 0) * 1.8 + (s.int || 0) * 1.1) * HERO_STAT_SCALE);
const levels = (over) => ({ ...defaultStatLevels(), ...over });

describe('атака: обещание экрана доходит до боя', () => {
  const base = { str: 100, int: 50, sta: 100, agi: 50, acc: 50 };

  it('прибавка ATK совпадает с подписью «+N урона» (допуск 10%)', () => {
    const at1 = atkOf(applyStatLevelsToStats(base, levels({ attack: 1 })));
    for (const lvl of [10, 25, 50]) {
      const got = atkOf(applyStatLevelsToStats(base, levels({ attack: lvl }))) - at1;
      const promised = getStatBonusValue('attack', lvl) - getStatBonusValue('attack', 1);
      const drift = Math.abs(got - promised) / promised;
      assert.ok(drift <= 0.1, `уровень ${lvl}: обещано +${promised}, дошло +${got}`);
    }
  });

  it('на максимуме выходит около 2500 — как задал владелец', () => {
    const d = atkOf(applyStatLevelsToStats(base, levels({ attack: 50 })))
      - atkOf(applyStatLevelsToStats(base, levels({ attack: 1 })));
    assert.ok(d >= 2200 && d <= 2800, `+${d} ATK за 50 уровней`);
  });

  it('каждый купленный уровень реально двигает ATK', () => {
    // Прежние +1 силы давали ~+1.8 ATK — на фоне тысячных значений это ноль,
    // и игрок справедливо читал покупку как обман.
    let prev = -Infinity;
    for (const lvl of [1, 2, 3, 20]) {
      const v = atkOf(applyStatLevelsToStats(base, levels({ attack: lvl })));
      assert.ok(v > prev, `уровень ${lvl} не поднял ATK`);
      prev = v;
    }
    const step = atkOf(applyStatLevelsToStats(base, levels({ attack: 2 })))
      - atkOf(applyStatLevelsToStats(base, levels({ attack: 1 })));
    assert.ok(step >= 40, `шаг всего +${step} ATK — экран обещает +${STAT_STEP.attack}`);
  });
});

describe('интеллект: то же самое для магов', () => {
  const mage = { str: 50, int: 100, sta: 100, agi: 50, acc: 50 };
  const atkMage = (s) => Math.round(((s.int || 0) * 1.8 + (s.str || 0) * 1.1) * HERO_STAT_SCALE);

  it('прибавка совпадает с подписью', () => {
    const at1 = atkMage(applyStatLevelsToStats(mage, levels({ intellect: 1 })));
    for (const lvl of [10, 50]) {
      const got = atkMage(applyStatLevelsToStats(mage, levels({ intellect: lvl }))) - at1;
      const promised = getStatBonusValue('intellect', lvl) - getStatBonusValue('intellect', 1);
      assert.ok(Math.abs(got - promised) / promised <= 0.1, `уровень ${lvl}: обещано +${promised}, дошло +${got}`);
    }
  });
});

describe('строки, у которых боевой путь уже был — не сломались', () => {
  it('защита: процент в бою равен проценту на экране', () => {
    for (const lvl of [1, 10, 50]) {
      const pct = battleExtrasFromStatLevels(levels({ defense: lvl })).statBonuses.defensePct * 100;
      const shown = getStatBonusValue('defense', lvl);
      // Потолок — выше него подпись и не обещает (шаг × 50 уровней = потолок).
      const cap = DEF_LADDER_CAP * 100;
      assert.ok(Math.abs(pct - Math.min(cap, shown)) < 0.05, `уровень ${lvl}: бой ${pct}%, экран ${shown}%`);
      assert.equal(Math.round(STAT_STEP.defense * 50 * 10) / 10, cap, 'подпись на 50-м уровне обязана совпасть с потолком');
    }
  });

  it('скорость и крит-урон тоже читают витринную таблицу', () => {
    const ex = battleExtrasFromStatLevels(levels({ attackSpeed: 20, critDamage: 20 }));
    assert.equal(Math.round(ex.equipSpecials.attackSpeed * 100 * 10) / 10, getStatBonusValue('attackSpeed', 20));
    assert.equal(Math.round(ex.equipSpecials.critDamage * 100 * 10) / 10, getStatBonusValue('critDamage', 20));
  });
});

describe('таблицы связаны, а не совпали случайно', () => {
  it('сырая прибавка атаки выведена из витринного шага', () => {
    // Делится и на шкалу боевых чисел: сырая прибавка ложится в статы ДО
    // scaleHeroStats, и без деления обещание экрана утраивалось в бою.
    assert.equal(STAT_RAW_GAIN.attack.str, Math.round(STAT_STEP.attack / (1.8 * HERO_STAT_SCALE)));
    assert.equal(STAT_RAW_GAIN.intellect.int, Math.round(STAT_STEP.intellect / (1.8 * HERO_STAT_SCALE)));
  });
});
