/**
 * Точность после насыщения шанса крита (2.0.11).
 *
 * Жалоба владельца: «крит больше 50 не поднимается, тогда давай сделаем не
 * проценты, а что-то другое». Проверка это подтвердила и вскрыла два разных
 * дефекта, которые складывались в одну картину:
 *
 *  1. Вклад точности в ШАНС насыщается на acc ≈ 413 — а столько герой набирает
 *     уже к 20 уровню. Вся точность, добытая дальше (уровни, звёзды, снаряжение
 *     — у развитого игрока это 2000+, у предельного почти 7000), не давала
 *     ничего.
 *  2. Карточка вдобавок резала показ по 50% при боевом потолке 65% и не знала о
 *     купленном крит-шансе: игрок покупал проценты, а число не двигалось вообще.
 *
 * Теперь излишек точности идёт в СИЛУ крита, а витрина считает теми же
 * формулами, что и бой.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  accCritDamageBonus, ACC_CRIT_DMG_CAP, ACC_CRIT_SOFT_CAP, ACC_CRIT_COEF, CRIT_MULT_CAP,
} = require('../combat-engine');

const SATURATION = ACC_CRIT_SOFT_CAP / ACC_CRIT_COEF; // точность, на которой шанс упёрся в потолок

test('до насыщения шанса точность в силу крита не идёт', () => {
  // Иначе прибавку получили бы и новички, и слабые монстры — сложность PvE
  // поехала бы там, где её никто не просил трогать.
  assert.equal(accCritDamageBonus(0), 0);
  assert.equal(accCritDamageBonus(SATURATION * 0.5), 0);
  assert.equal(accCritDamageBonus(SATURATION), 0);
});

test('точность сверх порога больше не пропадает', () => {
  // 2.0.20: порог насыщения крит-ШАНСА отодвинут с 412 очков точности до 4500
  // (раньше он выбирался у любого развитого героя, и стат переставал быть
  // выбором). Излишек сверх порога по-прежнему идёт в силу крита, просто сам
  // порог теперь там, где ему и место — ближе к пределу развития.
  const early = accCritDamageBonus(5200);    // только-только перешагнул порог
  const developed = accCritDamageBonus(7000); // вложился в точность
  const maxed = accCritDamageBonus(60000);    // предел: 10★ и полный комплект

  assert.ok(early > 0, 'сразу за порогом прибавки нет — жалоба не устранена');
  assert.ok(developed > early, 'вложения развитого игрока не читаются');
  assert.ok(maxed >= developed, 'у предельного героя прибавка не должна падать');
  assert.equal(maxed, 0.5, 'потолок прибавки — 50%');
});

test('прибавка ограничена и не пробивает потолок множителя крита', () => {
  assert.equal(accCritDamageBonus(1e9), ACC_CRIT_DMG_CAP);
  // База 1.8 + купленный крит-урон (до +0.5 с прокачки) + точность (до +0.5)
  // обязаны укладываться в общий кап, иначе кап начнёт молча съедать покупки.
  assert.ok(1.8 + 0.5 + ACC_CRIT_DMG_CAP <= CRIT_MULT_CAP, 'сумма источников пробивает CRIT_MULT_CAP');
});

test('карточка героя считает крит теми же формулами, что бой', () => {
  // Копия формулы в интерфейсе — известная первопричина жалоб «купленные
  // проценты ничего не дают», поэтому сервер обязан отдавать готовые числа.
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /crit: heroCritChancePct\(/, 'crit на карточке считается своей формулой');
  assert.match(src, /critDmg: heroCritMultiplier\(/, 'сила крита не отдаётся клиенту');
  assert.doesNotMatch(src, /Math\.min\(50, \(computedStats\.acc/, 'остался прежний кап показа 50%');

  const heroPage = require('node:fs')
    .readFileSync(require('node:path').join(__dirname, '..', '..', 'frontend', 'src', 'components', 'HeroDetailPage.jsx'), 'utf8');
  assert.doesNotMatch(heroPage, /Math\.min\(50, combat\.crit/, 'карточка героя всё ещё режет крит по 50%');
});

test('бой считает крит-урон из всех источников, а не только из базы', () => {
  const { simulateBattle } = require('../combat-engine');
  const fighter = (opts = {}) => ({
    templateId: 't',
    name: `Боец${opts.tag || ''}`,
    level: 40,
    // 2.0.19: точность в общей шкале боевых чисел (×15) — прежние 420 давали
    // крит раз в девять ударов, и прибавка тонула в шуме.
    stats: { str: 900, int: 200, sta: 800, agi: 500, acc: opts.acc || 4600 },
    maxHp: 40000,
    equipSpecials: opts.specials || {},
    skills: [{ slot: 1, name: 'Hit', damagePct: 200, cooldown: 2, unlockLevel: 1, level: 5 }],
  });
  const avgHit = (opts) => {
    let sum = 0;
    let n = 0;
    for (let i = 0; i < 200; i += 1) {
      const r = simulateBattle([fighter(opts)], [fighter({ tag: '-цель' })], null, { seed: `d${i}` });
      for (const e of r.log || []) {
        if (e.attacker === `Боец${opts.tag || ''}` && e.damage > 0) { sum += e.damage; n += 1; }
      }
    }
    return n ? sum / n : 0;
  };

  const base = avgHit({});
  // Крит-урон с прокачки и снаряжения (equipSpecials.critDamage).
  assert.ok(avgHit({ specials: { critDamage: 0.5 } }) > base * 1.08, 'купленный крит-урон не доходит до боя');
  // Излишек точности — второй источник, ради которого всё и затевалось.
  assert.ok(avgHit({ acc: 75000 }) > base * 1.05, 'излишек точности в бою не работает');
});

test('предметы со свойством «крит» перестали быть пустышкой', () => {
  const { gearBonusForWearer, combatBonusToFighterMods } = require('../equipment-roll');
  const item = { props: [{ key: 'crit', value: 12, isPercent: true }] };
  // Проценты снаряжения считаются от собственного стата носителя. Пока
  // heroCombatBase отдавал crit: 0, свойство молча пропускалось — предмет
  // выпадал (вес 10 в роллах), надевался и не давал ничего.
  assert.deepEqual(gearBonusForWearer(item, { crit: 0 }), {}, 'контроль: при нулевой базе прибавки нет');
  const bonus = gearBonusForWearer(item, { crit: 50 });
  assert.ok(bonus.crit > 0, 'предмет с критом не даёт прибавки');
  // 2026-09-13: «Точность» с вещи доходит до бойца через стат точности — от неё
  // и шанс, и сила крита, и пробитие. Прямой ×0.01 в шанс был ошибкой: плоские
  // значения 135–939 давали +1.35…+9.39 и упирали крит в потолок с одной вещи.
  const mods = combatBonusToFighterMods(bonus);
  assert.ok(mods.stats.acc > 0, 'прибавка не доходит до бойца');
  assert.equal(mods.critChanceBonus, 0, '«Точность» с вещи не должна идти в шанс крита напрямую');
  const flat = combatBonusToFighterMods(gearBonusForWearer({ props: [{ key: 'crit', value: 939 }] }, {}));
  assert.equal(flat.critChanceBonus, 0, 'мифическая «Точность» 939 упирала крит в потолок одной вещью');
  assert.equal(flat.stats.acc, 939);

  // И сама база больше не нулевая.
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'server.js'), 'utf8');
  const baseFn = src.slice(src.indexOf('function heroCombatBase'));
  assert.doesNotMatch(baseFn.slice(0, baseFn.indexOf('\n}')), /crit: 0/, 'heroCombatBase снова отдаёт crit: 0');
});

test('проценты снаряжения считаются от начальных параметров, а не от вложений', () => {
  // Решение владельца: процент не должен идти от процента. База для прибавок —
  // базовые статы, уровень, звёзды, редкость и тир; экспертиза, прокачка
  // характеристик и таланты аккаунта в неё не входят. Замер до правки: предмет
  // «+10% силы» давал +83 герою 2★ без вложений и +194 ему же с прокачкой.
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'server.js'), 'utf8');
  const fn = src.slice(src.indexOf('function statsForPercentBase'));
  const body = fn.slice(0, fn.indexOf('\n}'));
  assert.match(body, /starStatMultiplier\(hero\.stars\)/, 'звёзды обязаны входить в базу процентов');
  assert.match(body, /rarityStatBoost\(hero\)/, 'редкость обязана входить в базу процентов');
  assert.doesNotMatch(body, /expertise/, 'экспертиза не должна входить — это процент от процента');
  assert.doesNotMatch(body, /statLevels/, 'прокачка характеристик не должна входить');

  const baseFn = src.slice(src.indexOf('function heroCombatBase'));
  assert.match(
    baseFn.slice(0, baseFn.indexOf('\n}')),
    /statsForPercentBase\(hero\)/,
    'снаряжение снова считает проценты от полных статов',
  );
});

test('защита работает числом: сильнее защита — слабее удар по герою', () => {
  const { statDefenseMitigation, STAT_DEF_MAX } = require('../combat-engine');
  const attacker = { stats: { str: 900, int: 200, sta: 800, agi: 500, acc: 420 }, role: 'attacker' };
  const tank = { stats: { str: 600, int: 200, sta: 1400, agi: 400, acc: 600 }, role: 'tank' };
  const mage = { stats: { str: 200, int: 900, sta: 500, agi: 500, acc: 300 }, role: 'mage' };

  assert.ok(statDefenseMitigation(tank, attacker) > statDefenseMitigation(mage, attacker),
    'танк обязан держать удар лучше мага — иначе стат «Защита» снова ничего не значит');
  assert.ok(statDefenseMitigation(mage, attacker) > 0, 'у мага защита не работает вовсе');
  assert.ok(statDefenseMitigation(tank, attacker) <= STAT_DEF_MAX, 'вклад защиты пробил свой потолок');
  // Защита относительна: против вдвое более сильного бьющего она слабее.
  const strong = { stats: { str: 2700, int: 600, sta: 800, agi: 500, acc: 420 }, role: 'attacker' };
  assert.ok(statDefenseMitigation(tank, strong) < statDefenseMitigation(tank, attacker),
    'снижение не зависит от силы бьющего — с ростом статов все упрутся в потолок');
});
