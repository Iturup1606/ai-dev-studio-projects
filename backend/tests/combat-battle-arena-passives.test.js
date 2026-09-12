/**
 * Пассивные способности battle-arena (перенос 2.1.x).
 *
 * До переноса у героев был только статовый костыль (passiveAtk/Def/…), а самой
 * механики донора — условных множителей, аур, тиков и воскрешения — в движке
 * не было: 37 пассивок ростера лежали мёртвым текстом. Здесь каждая группа
 * проверяется боем с фиксированным seed: один и тот же бой гоняется с
 * пассивкой и без неё (behavior.passiveId = null), множитель виден по урону.
 *
 * Числа — из донора (battle-arena engine.js applyHit/tickStatuses), mapping
 * статусов: frozen → freeze, остальные имена совпадают с нашим движком.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { simulateBattle, BA_PASSIVE_IDS } = require('../combat-engine');
const HEROES = require('../../shared/heroes-config.json').heroes;

/** Боец с управляемыми статами; passiveId приезжает слотом-4, как в конфиге. */
function mkUnit(name, { passiveId = null, hp = 100000, str = 100, int = 100, sta = 100,
  agi = 100, acc = 0, role = 'cavalry', level = 40, skills = [], curHp = null, statuses = null } = {}) {
  const passiveSkill = passiveId ? [{
    slot: 4, passive: true, name: `P:${passiveId}`, desc: passiveId, unlockLevel: 1,
    damagePct: 0, healPct: 0, durationTurns: 0, cooldown: 0, level: 0,
    behavior: { passive: true, passiveId },
  }] : [];
  const u = {
    templateId: name, name, element: 'neutral', level, role,
    stats: { str, int, sta, agi, acc },
    maxHp: hp,
    skills: [...skills, ...passiveSkill],
  };
  if (curHp != null) u.hp = curHp;             // стартует раненым (useCurrentHp)
  if (statuses) u.statuses = statuses;         // стартовые статусы (prep переносит)
  return u;
}

/** Один и тот же бой с пассивкой и без; seed общий — rng-цепочки совпадают. */
function runPair(makeTeamA, makeTeamB, seed = 'ba') {
  const withP = simulateBattle(makeTeamA(true), makeTeamB(true), null, { seed, useCurrentHp: true });
  const without = simulateBattle(makeTeamA(false), makeTeamB(false), null, { seed, useCurrentHp: true });
  return { withP, without };
}

/** Урон первого удара A→B в двух прогонах (атакующий — первый юнит A). */
function firstHitDmg(result, attackerName) {
  const e = result.log.find((x) => x.attacker === attackerName && x.damage > 0
    && (x.kind === 'attack' || x.kind === 'crit' || x.kind === 'power'));
  return e ? e.damage : 0;
}

function ratio(withP, without, attackerName) {
  const a = firstHitDmg(withP, attackerName);
  const b = firstHitDmg(without, attackerName);
  assert.ok(a > 0 && b > 0, `ожидался удар ${attackerName} в обоих прогонах`);
  return a / b;
}

const almost = (actual, expected, msg) => {
  assert.ok(Math.abs(actual - expected) / expected < 0.03, `${msg}: ${actual} вместо ~${expected}`);
};

// ── Усиление урона атакующего ───────────────────────────────────────────────

test('execute: +20% по целям ниже 50% HP, выше порога — без бонуса', () => {
  // Цель стартует на 40% HP (useCurrentHp) — условие донора выполнено с первого удара.
  const below = runPair(
    (on) => [mkUnit('A', { passiveId: on ? 'execute' : null, str: 200, agi: 200 })],
    () => [mkUnit('B', { hp: 100000, curHp: 40000 })],
  );
  almost(ratio(below.withP, below.without, 'A'), 1.2, 'execute <50%');
  // Цель на 90% HP — бонуса быть не должно.
  const above = runPair(
    (on) => [mkUnit('A', { passiveId: on ? 'execute' : null, str: 200, agi: 200 })],
    () => [mkUnit('B', { hp: 100000, curHp: 90000 })],
    'ba2',
  );
  almost(ratio(above.withP, above.without, 'A'), 1.0, 'execute >50% не срабатывает');
});

test('berserk: +25%, когда сам атакующий ниже 50% HP', () => {
  const r = runPair(
    (on) => [mkUnit('A', { passiveId: on ? 'berserk' : null, str: 200, agi: 200, hp: 100000, curHp: 40000 })],
    () => [mkUnit('B', { hp: 200000 })],
  );
  almost(ratio(r.withP, r.without, 'A'), 1.25, 'berserk <50%');
});

test('resonance: +30% по целям с дебаффом, по чистой цели — нет', () => {
  const debuffed = runPair(
    (on) => [mkUnit('A', { passiveId: on ? 'resonance' : null, str: 200, agi: 200 })],
    () => [mkUnit('B', { statuses: [{ type: 'curse', expiresRound: 99, power: 1 }] })],
  );
  almost(ratio(debuffed.withP, debuffed.without, 'A'), 1.3, 'resonance по дебаффнутой');
  const clean = runPair(
    (on) => [mkUnit('A', { passiveId: on ? 'resonance' : null, str: 200, agi: 200 })],
    () => [mkUnit('B')],
    'ba3',
  );
  almost(ratio(clean.withP, clean.without, 'A'), 1.0, 'resonance по чистой не срабатывает');
});

test('static/undertow/lichlord/predator/deathmark: статусные и пороговые множители', () => {
  const cases = [
    ['static', 'stun', 1.3], ['undertow', 'slow', 1.25], ['frostaura', 'freeze', 1.25],
    ['stormreap', 'stun', 1.25], ['lichlord', 'curse', 1.25], ['plaguemark', 'wither', 1.25],
    ['miasma', 'poison', 1.06], ['temporal', 'slow', 1.1], ['predator', 'bleed', 1.2],
  ];
  for (const [pid, st, mult] of cases) {
    const r = runPair(
      (on) => [mkUnit('A', { passiveId: on ? pid : null, str: 200, agi: 200 })],
      () => [mkUnit('B', { statuses: [{ type: st, expiresRound: 99, power: 1 }] })],
      `st-${pid}`,
    );
    almost(ratio(r.withP, r.without, 'A'), mult, `${pid} по ${st}`);
  }
  const dm = runPair(
    (on) => [mkUnit('A', { passiveId: on ? 'deathmark' : null, str: 200, agi: 200 })],
    () => [mkUnit('B', { hp: 100000, curHp: 25000 })],
    'dm',
  );
  almost(ratio(dm.withP, dm.without, 'A'), 1.25, 'deathmark <30%');
  const demon = runPair(
    (on) => [mkUnit('A', { passiveId: on ? 'demonwrath' : null, str: 200, agi: 200, hp: 100000, curHp: 40000 })],
    () => [mkUnit('B', { hp: 200000 })],
    'dw',
  );
  almost(ratio(demon.withP, demon.without, 'A'), 1.15, 'demonwrath <50%');
  const lum = runPair(
    (on) => [mkUnit('A', { passiveId: on ? 'luminance' : null, str: 200, agi: 200, hp: 100000, curHp: 90000 })],
    () => [mkUnit('B', { hp: 200000 })],
    'lm',
  );
  almost(ratio(lum.withP, lum.without, 'A'), 1.12, 'luminance >70%');
});

// ── Ауры ────────────────────────────────────────────────────────────────────

test('warbanner: команда +12% урона, пока держатель жив; после гибели — нет', () => {
  // A1 — держатель знамени (танк, его бьют первым и быстро убивают),
  // A2 — ударник: его урон и есть измеряемая величина.
  const makeA = (on) => [
    mkUnit('A1-banner', { passiveId: on ? 'warbanner' : null, role: 'tank', hp: 3000, agi: 50 }),
    mkUnit('A2-striker', { str: 150, agi: 150, hp: 500000, role: 'mage' }),
  ];
  const makeB = () => [mkUnit('B-boss', { str: 4000, agi: 300, hp: 5000000, role: 'cavalry' })];
  const { withP, without } = runPair(makeA, makeB, 'banner');
  const deathEntry = withP.log.find((e) => e.target === 'A1-banner' && e.targetHpLeft === 0);
  assert.ok(deathEntry, 'держатель знамени должен погибнуть в этом бою');
  const hitsOf = (res) => res.log.filter((e) => e.attacker === 'A2-striker' && e.damage > 0);
  const hw = hitsOf(withP);
  const hn = hitsOf(without);
  assert.equal(hw.length, hn.length, 'rng-цепочки разъехались — бой пошёл иначе');
  assert.ok(hw.length >= 3, 'мало ударов для проверки ауры до/после');
  let checkedBefore = 0;
  let checkedAfter = 0;
  hw.forEach((h, i) => {
    const r = h.damage / hn[i].damage;
    if (h.round < deathEntry.round) { almost(r, 1.12, `warbanner до гибели (раунд ${h.round})`); checkedBefore += 1; }
    else if (h.round > deathEntry.round) { almost(r, 1.0, `warbanner после гибели (раунд ${h.round})`); checkedAfter += 1; }
  });
  assert.ok(checkedBefore >= 1 && checkedAfter >= 1, 'нужны удары и до, и после гибели держателя');
});

test('aegisward: команда −10% входящего, пока держатель жив', () => {
  // Держатель эгиды — в стороне от фронта; бьют мага, аура режет урон по нему.
  const r = runPair(
    () => [mkUnit('A-att', { str: 200, agi: 200 })],
    (on) => [
      mkUnit('B1-aegis', { passiveId: on ? 'aegisward' : null, role: 'tank', hp: 5000000, agi: 10 }),
      mkUnit('B2-target', { hp: 5000000, agi: 10, role: 'mage' }),
    ],
    'aegis',
  );
  // Фронт — танк, поэтому сравниваем урон именно по держателю ауры (B1):
  // с живой аурой он получает ×0.9.
  almost(ratio(r.withP, r.without, 'A-att'), 0.9, 'aegisward −10% входящего');
});

test('warcry (+8%) и dawnward (−8%) тоже живут по держателю', () => {
  const wc = runPair(
    (on) => [mkUnit('A', { passiveId: on ? 'warcry' : null, str: 200, agi: 200 })],
    () => [mkUnit('B')],
    'wc',
  );
  almost(ratio(wc.withP, wc.without, 'A'), 1.08, 'warcry +8%');
  const dw = runPair(
    () => [mkUnit('A', { str: 200, agi: 200 })],
    (on) => [mkUnit('B', { passiveId: on ? 'dawnward' : null })],
    'dw2',
  );
  almost(ratio(dw.withP, dw.without, 'A'), 0.92, 'dawnward −8%');
});

// ── Защита держателя ────────────────────────────────────────────────────────

test('ironshell/sandarmor/frostguard: снижение входящего урона держателя', () => {
  const cases = [['ironshell', 0.9], ['sandarmor', 0.92], ['frostguard', 0.9], ['bonearmor', 0.85], ['guardian', 0.85]];
  for (const [pid, mult] of cases) {
    const r = runPair(
      () => [mkUnit('A', { str: 200, agi: 200 })],
      (on) => [mkUnit('B', { passiveId: on ? pid : null })],
      `def-${pid}`,
    );
    almost(ratio(r.withP, r.without, 'A'), mult, `${pid} снижение входящего`);
  }
});

// ── Эффекты при нанесении урона ─────────────────────────────────────────────

test('lifesteal: держатель лечится на 15% от нанесённого урона', () => {
  const res = simulateBattle(
    [mkUnit('A', { passiveId: 'lifesteal', str: 200, agi: 200, hp: 100000, curHp: 30000 })],
    [mkUnit('B', { hp: 5000000 })],
    null, { seed: 'ls', useCurrentHp: true },
  );
  const hit = res.log.find((e) => e.attacker === 'A' && e.damage > 0 && e.lifestealHeal > 0);
  assert.ok(hit, 'нет вампиризма от пассивки lifesteal');
  almost(hit.lifestealHeal / hit.damage, 0.15, 'доля вампиризма');
});

test('thorns: 18% полученного урона возвращается атакующему', () => {
  const res = simulateBattle(
    [mkUnit('A', { str: 200, agi: 200, hp: 5000000 })],
    [mkUnit('B', { passiveId: 'thorns', hp: 5000000 })],
    null, { seed: 'th' },
  );
  const hit = res.log.find((e) => e.attacker === 'A' && e.damage > 0 && e.thornsDamage > 0);
  assert.ok(hit, 'нет отражения от пассивки thorns');
  almost(hit.thornsDamage / hit.damage, 0.18, 'доля отражения');
});

test('aegisgen: атака даёт держателю щит на 2 раунда', () => {
  const res = simulateBattle(
    [mkUnit('A', { passiveId: 'aegisgen', str: 50000, agi: 200 })],
    [mkUnit('B', { hp: 1000, agi: 10 })],
    null, { seed: 'ag' },
  );
  // A убивает B первым ударом — щит ещё не истёк и виден в итоговых статусах.
  const me = res.teamAResult.find((u) => u.name === 'A');
  assert.ok(me.statuses.some((s) => s.type === 'shield'), 'щит от aegisgen не появился');
});

test('bloodpact: 30% урона лечит самого раненого союзника', () => {
  const res = simulateBattle(
    [
      mkUnit('A1-pact', { passiveId: 'bloodpact', str: 200, agi: 200, role: 'mage' }),
      mkUnit('A2-wounded', { hp: 100000, curHp: 20000, agi: 10, role: 'tank' }),
    ],
    [mkUnit('B', { hp: 5000000, agi: 5 })],
    null, { seed: 'bp', useCurrentHp: true },
  );
  const heal = res.log.find((e) => e.actionType === 'passive' && e.kind === 'heal' && e.target === 'A2-wounded');
  assert.ok(heal, 'bloodpact не полечил раненого союзника');
  const hit = res.log.find((e) => e.attacker === 'A1-pact' && e.damage > 0);
  almost(-heal.damage / hit.damage, 0.3, 'доля лечения bloodpact');
});

test('chill: удары с шансом 25% замедляют цель', () => {
  const res = simulateBattle(
    [mkUnit('A', { passiveId: 'chill', str: 100, agi: 300 })],
    [mkUnit('B', { hp: 50000000, agi: 5 })],
    null, { seed: 'chill' },
  );
  const slowed = res.log.filter((e) => e.attacker === 'A' && (e.behaviorStatuses || []).includes('slow'));
  assert.ok(slowed.length >= 1, 'chill ни разу не замедлил цель за бой');
  // Без пассивки замедлений с ударов быть не должно.
  const plain = simulateBattle(
    [mkUnit('A', { str: 100, agi: 300 })],
    [mkUnit('B', { hp: 50000000, agi: 5 })],
    null, { seed: 'chill' },
  );
  assert.equal(plain.log.filter((e) => (e.behaviorStatuses || []).includes('slow')).length, 0);
});

// ── Тиковое лечение ─────────────────────────────────────────────────────────

test('naturebond/starblessing: команда лечится в начале каждого раунда, пока держатель жив', () => {
  const res = simulateBattle(
    [
      mkUnit('A1-druid', { passiveId: 'naturebond', hp: 100000, curHp: 50000, agi: 10, role: 'tank' }),
      mkUnit('A2-ally', { hp: 100000, curHp: 50000, agi: 10, role: 'mage' }),
    ],
    [mkUnit('B', { str: 10, hp: 50000000, agi: 5 })],
    null, { seed: 'nb', useCurrentHp: true },
  );
  const ticks = res.log.filter((e) => e.actionType === 'passive' && e.kind === 'regen' && e.attackerSide === 'A');
  assert.ok(ticks.length >= 6, `тиков команды мало: ${ticks.length}`);
  const t = ticks.find((e) => e.target === 'A2-ally');
  almost(-t.damage, Math.round(100000 * 0.03), 'naturebond 3% от maxHp союзника');
  // Держатель погиб — тики прекращаются.
  const res2 = simulateBattle(
    [
      mkUnit('A1-druid', { passiveId: 'naturebond', hp: 1000, curHp: 1000, agi: 10, role: 'tank' }),
      mkUnit('A2-ally', { hp: 500000, curHp: 250000, agi: 10, role: 'mage' }),
    ],
    [mkUnit('B', { str: 50000, hp: 50000000, agi: 300 })],
    null, { seed: 'nb2', useCurrentHp: true },
  );
  const deathRound = (res2.log.find((e) => e.target === 'A1-druid' && e.targetHpLeft === 0) || {}).round;
  assert.ok(deathRound, 'держатель naturebond должен погибнуть');
  const afterTicks = res2.log.filter((e) => e.actionType === 'passive' && e.kind === 'regen'
    && e.attackerSide === 'A' && e.round > deathRound);
  assert.equal(afterTicks.length, 0, 'naturebond тикает после гибели держателя');
});

test('valor: самый раненый союзник +3% от maxHp ДЕРЖАТЕЛЯ каждый раунд', () => {
  const res = simulateBattle(
    [
      mkUnit('A1-valor', { passiveId: 'valor', hp: 200000, agi: 10, role: 'tank' }),
      mkUnit('A2-ally', { hp: 100000, curHp: 30000, agi: 10, role: 'mage' }),
    ],
    [mkUnit('B', { str: 10, hp: 50000000, agi: 5 })],
    null, { seed: 'val', useCurrentHp: true },
  );
  const t = res.log.find((e) => e.actionType === 'passive' && e.kind === 'regen' && e.target === 'A2-ally');
  assert.ok(t, 'valor не лечит раненого союзника');
  almost(-t.damage, Math.round(200000 * 0.03), 'valor 3% от maxHp держателя');
});

test('starblessing (+2%) и moonborn (+4% себе) и timeless (+3%)', () => {
  const res = simulateBattle(
    [
      mkUnit('A1-oracle', { passiveId: 'starblessing', hp: 100000, curHp: 50000, agi: 10, role: 'tank' }),
      mkUnit('A2-moon', { passiveId: 'moonborn', hp: 100000, curHp: 50000, agi: 10, role: 'mage' }),
    ],
    [mkUnit('B', { str: 10, hp: 50000000, agi: 5 })],
    null, { seed: 'sb', useCurrentHp: true },
  );
  const oracle = res.log.find((e) => e.actionType === 'passive' && e.kind === 'regen' && e.target === 'A1-oracle');
  almost(-oracle.damage, Math.round(100000 * 0.02), 'starblessing 2% держателю');
  const moon = res.log.find((e) => e.actionType === 'passive' && e.kind === 'regen' && e.target === 'A2-moon');
  // A2 — под чужой аурой starblessing (2%) и своей moonborn (4%): 6% суммарно.
  almost(-moon.damage, Math.round(100000 * 0.06), 'moonborn+starblessing на одном бойце');
  const tm = simulateBattle(
    [mkUnit('A1-time', { passiveId: 'timeless', hp: 100000, curHp: 50000, agi: 10 })],
    [mkUnit('B', { str: 10, hp: 50000000, agi: 5 })],
    null, { seed: 'tm', useCurrentHp: true },
  );
  const t = tm.log.find((e) => e.actionType === 'passive' && e.kind === 'regen' && e.target === 'A1-time');
  almost(-t.damage, Math.round(100000 * 0.03), 'timeless 3% команде');
});

test('soulward: гибель союзника лечит живую команду на 8% maxHp', () => {
  const res = simulateBattle(
    [mkUnit('A-killer', { str: 50000, agi: 300, hp: 5000000 })],
    [
      mkUnit('B1-keeper', { passiveId: 'soulward', hp: 100000, curHp: 40000, agi: 10, role: 'mage' }),
      mkUnit('B2-victim', { hp: 1000, agi: 10, role: 'tank' }),
    ],
    null, { seed: 'sw', useCurrentHp: true },
  );
  const t = res.log.find((e) => e.actionType === 'passive' && e.kind === 'regen' && e.target === 'B1-keeper');
  assert.ok(t, 'soulward не сработал на гибель союзника');
  almost(-t.damage, Math.round(100000 * 0.08), 'soulward 8% от maxHp');
});

// ── Крит-бонусы ─────────────────────────────────────────────────────────────

test('assassin/venomfang/shadowstep: аддитивный бонус к шансу крита', () => {
  const critRate = (pid, runs = 120) => {
    let crits = 0;
    let hits = 0;
    for (let i = 0; i < runs; i += 1) {
      const res = simulateBattle(
        [mkUnit('A', { passiveId: pid, str: 300, agi: 200, acc: 0 })],
        [mkUnit('B', { hp: 1000000, agi: 5 })],
        null, { seed: `cr${i}`, maxRounds: 6 },
      );
      for (const e of res.log) {
        if (e.attacker !== 'A' || !(e.damage > 0)) continue;
        if (e.kind !== 'attack' && e.kind !== 'crit' && e.kind !== 'power') continue;
        hits += 1;
        if (e.kind === 'crit') crits += 1;
      }
    }
    return crits / Math.max(1, hits);
  };
  const base = critRate(null);
  // База — мягкий пол 5%: acc=0, бонусов нет. Пол НЕ складывается с бонусом:
  // critChance = max(0.05, acc-вклад + бонус) — бонус замещает пол, а не
  // прибавляется к нему (как у донора: cs.crit + бонус, без двойного дна).
  // Коридоры шире статистической погрешности: seeded rng на фиксированных
  // позициях коррелирует между прогонами, точный процент замеряется боем
  // на парных seed'ах, а не сходимостью Монте-Карло.
  const inBand = (rate, lo, hi, msg) => assert.ok(rate >= lo && rate <= hi, `${msg}: ${rate} вне [${lo}, ${hi}]`);
  assert.ok(base < 0.1, `базовый крит-шанс неожиданно высок: ${base}`);
  inBand(critRate('assassin'), 0.17, 0.23, 'assassin: крит-шанс ~20%');
  inBand(critRate('venomfang'), 0.12, 0.18, 'venomfang: крит-шанс ~15%');
  inBand(critRate('shadowstep'), 0.09, 0.15, 'shadowstep: крит-шанс ~12%');
});

// ── Воскрешение ─────────────────────────────────────────────────────────────

const REVIVE_SKILL = {
  slot: 3, name: 'Soul Gate', desc: 'test', unlockLevel: 1,
  damagePct: 0, healPct: 12, durationTurns: 2, cooldown: 2, level: 0,
  behavior: { teamHeal: true, revive: 0.4 },
};

test('revive: павший союзник встаёт с долей maxHp от навыка', () => {
  const res = simulateBattle(
    [
      mkUnit('A1-priest', { skills: [REVIVE_SKILL], hp: 5000000, agi: 10, role: 'support' }),
      mkUnit('A2-victim', {
        hp: 10000, curHp: 1, agi: 10, role: 'tank',
        statuses: [{ type: 'taunt', expiresRound: 99, power: 1 }],
      }),
    ],
    [mkUnit('B', { str: 500000, agi: 300, hp: 5000000 })],
    null, { seed: 'rev', useCurrentHp: true },
  );
  const rev = res.log.find((e) => e.kind === 'revive' && e.target === 'A2-victim');
  assert.ok(rev, 'revive не сработал: павший союзник не воскрешён');
  assert.equal(rev.targetHpLeft, Math.round(10000 * 0.4), 'доля HP при воскрешении не 40%');
  assert.equal(rev.skillName, 'Soul Gate');
});

test('revive без павших не тратится впустую: навык просто лечит', () => {
  const res = simulateBattle(
    [
      mkUnit('A1-priest', { skills: [REVIVE_SKILL], hp: 5000000, curHp: 3000000, agi: 10, role: 'support' }),
      mkUnit('A2-ally', { hp: 5000000, agi: 10, role: 'mage' }),
    ],
    [mkUnit('B', { str: 10, agi: 5, hp: 5000000 })],
    null, { seed: 'rev2', useCurrentHp: true },
  );
  assert.equal(res.log.filter((e) => e.kind === 'revive').length, 0, 'revive сработал без павших');
  const heals = res.log.filter((e) => e.kind === 'heal' && e.skillName === 'Soul Gate');
  assert.ok(heals.length >= 1, 'навык не сработал вовсе — лечение тоже пропало');
});

// ── Конфиг: каждая пассивка ростера известна движку ─────────────────────────

test('у каждого героя конфига есть passive с известным движку id', () => {
  // Размер ростера зафиксирован явно: добавил героя — обнови число, чтобы
  // молчаливый откат конфига (54 → меньше) ловился здесь, а не в проде.
  assert.equal(HEROES.length, 54);
  for (const h of HEROES) {
    // 2026-09-12 (решение владельца): особые механики пассивок убраны —
    // пассивка это своя прибавка и бонус через командира (behavior.leaderStat).
    // Hero-level passive остаётся ради имени и иконки.
    assert.ok(h.passive && h.passive.icon, `${h.heroId}: нет hero-level passive`);
    const slot4 = (h.skills || []).find((s) => s.passive);
    assert.ok(slot4, `${h.heroId}: нет пассивного слота в skills`);
    assert.equal(slot4.behavior?.passiveId, undefined, `${h.heroId}: у пассивки снова особая механика`);
    assert.ok(slot4.behavior?.leaderStat, `${h.heroId}: нет бонуса через командира`);
    assert.equal(slot4.icon, h.passive.icon, `${h.heroId}: иконки слота-4 и passive разошлись`);
    // Иконка реально лежит в ассетах — иначе в UI будет битая картинка.
    const p = path.join(__dirname, '..', '..', 'frontend', 'public', h.passive.icon);
    assert.ok(fs.existsSync(p), `${h.heroId}: нет файла иконки ${h.passive.icon}`);
  }
});

test('revive-навык Soul Gate (soulbinder) доехал до конфига с долей из донора', () => {
  const sb = HEROES.find((h) => h.heroId === 'ba_soulbinder');
  assert.ok(sb, 'soulbinder потерялся из ростера');
  const gate = sb.skills.find((s) => s.name === 'Soul Gate');
  assert.ok(gate, 'у soulbinder нет навыка Soul Gate');
  assert.equal(gate.behavior?.revive, 0.4, 'revive 0.40 из донора не доехал');
});

test('пассивный флаг доезжает до юнитов башни (pve-tower)', () => {
  const { buildTowerHeroTeam } = require('../pve-tower');
  const { inferRole } = require('../combat-engine');
  // Минимальные шаблоны формы HERO_TEMPLATES: skills с флагом passive.
  const templates = HEROES.slice(0, 5).map((h) => ({
    id: h.heroId,
    name: h.name,
    rarity: h.rarity,
    element: h.backendElement,
    base: h.base,
    portrait: h.portrait,
    battleSide: h.battleSide,
    skills: h.skills.map((s) => ({
      ...(s.passive ? { passive: true } : {}),
      slot: s.slot, icon: s.icon, name: s.name, unlockLevel: s.unlockLevel,
      desc: s.desc, damagePct: s.damagePct ?? 0, healPct: s.healPct ?? 0,
      durationTurns: s.durationTurns ?? 0, cooldown: s.cooldown ?? 0,
      nameKey: s.nameKey, descKey: s.descKey,
      ...(s.behavior ? { behavior: s.behavior } : {}),
    })),
  }));
  const scale = (s) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v * 3]));
  const team = buildTowerHeroTeam({ floor: 50, difficulty: 50 }, {
    templates,
    scaleHeroStats: scale,
    heroStatScale: 3,
    inferRole,
    enemyCount: 3,
  });
  assert.ok(team.length >= 1);
  for (const u of team) {
    const p = u.skills.find((s) => s.slot === 4);
    assert.ok(p && p.passive === true, `${u.templateId}: флаг passive потерялся на пути в башню`);
    assert.ok(p.behavior?.leaderStat, `${u.templateId}: бонус через командира потерялся на пути в башню`);
  }
});
