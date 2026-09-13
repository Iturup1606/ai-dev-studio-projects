const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');
const {
  PVP_DAMAGE_SCALE, PVP_DAMAGE_RAMP, PVP_RESILIENCE_REF_POWER, PVP_RESILIENCE_MAX, PVP_PACE, pvpResilienceMult,
  HERO_STAT_SCALE, HP_PER_STA, BATTLE_HP_MULT,
} = require('../combat-scale');
const { simulatePvpBattle, pvpStartHpScale } = require('../pvp-pace');
const HEROES = require('../../shared/heroes-config.json').heroes;

// Длина PvP (2026-09-12): стойкость от мощи + разгон урона. Проверяем ручки,
// а не конкретные раунды — замеры живут в комментарии combat-scale.
const fighter = (name) => ({
  name,
  stats: { str: 400, int: 40, sta: 200, agi: 60, acc: 60 },
  maxHp: 20000,
  level: 40,
  skills: [],
});
const firstRoundDamage = (r) => r.log
  .filter((e) => e.round === 1 && e.damage > 0 && e.actionType !== 'status_tick')
  .reduce((s, e) => s + e.damage, 0);
const lastRound = (r) => r.log.reduce((m, e) => Math.max(m, Number(e.round) || 0), 0);

describe('PvP: стойкость по мощи', () => {
  it('на опорной мощи и ниже — без прибавки', () => {
    assert.equal(pvpResilienceMult(PVP_RESILIENCE_REF_POWER), 1);
    assert.equal(pvpResilienceMult(1000), 1);
    assert.equal(pvpResilienceMult(undefined), 1);
  });
  it('растёт с мощью и упирается в потолок', () => {
    const a = pvpResilienceMult(PVP_RESILIENCE_REF_POWER * 2);
    const b = pvpResilienceMult(PVP_RESILIENCE_REF_POWER * 3);
    assert.ok(a > 1 && b > a, `${a} → ${b}`);
    assert.equal(pvpResilienceMult(PVP_RESILIENCE_REF_POWER * 100), PVP_RESILIENCE_MAX);
  });
});

describe('PvP: разгон урона', () => {
  const base = { pvp: true, damageScale: PVP_DAMAGE_SCALE, seed: 'ramp-1' };
  it('первый раунд бьёт долей от полного урона', () => {
    // HP меньше, чем у fighter(): с пределом PvP в 50 раундов (13.09) дуэль на
    // 20 000 HP упирается в предел и с разгоном, и без — длину не сравнить.
    const lean = (name) => ({ ...fighter(name), maxHp: 6000 });
    const plain = simulateBattle([lean('A')], [lean('B')], null, base);
    const ramped = simulateBattle([lean('A')], [lean('B')], null, { ...base, damageRamp: PVP_DAMAGE_RAMP });
    const ratio = firstRoundDamage(ramped) / firstRoundDamage(plain);
    assert.ok(ratio > PVP_DAMAGE_RAMP.start * 0.7 && ratio < PVP_DAMAGE_RAMP.start * 1.4, `доля ${ratio.toFixed(2)}`);
    assert.ok(lastRound(ramped) > lastRound(plain), `${lastRound(plain)} → ${lastRound(ramped)}`);
  });
  it('без опции бой прежний', () => {
    const a = simulateBattle([fighter('A')], [fighter('B')], null, base);
    const b = simulateBattle([fighter('A')], [fighter('B')], null, { ...base, damageRamp: null });
    assert.deepEqual(a.log, b.log);
  });
});

// Темп арены (2026-09-13): запас HP подбирается под коридор PVP_PACE.
describe('PvP: темп боя под коридор раундов', () => {
  const squad = (tag, mult = 1) => ['a', 'b', 'c'].map((n) => ({
    ...fighter(`${tag}${n}`),
    stats: { str: Math.round(400 * mult), int: 40, sta: 200, agi: 60, acc: 60 },
  }));
  const inCorridor = (n) => n >= PVP_PACE.minRounds && n <= PVP_PACE.maxRounds;
  // Герои каталога 40 ур. с навыками 5, HP по боевой шкале (как стартовый
  // отряд battle-length-sim). Отряды без навыков не годятся: их бой держит один
  // sudden death. Доля попаданий тут ниже, чем на боевом пути сервера (там
  // 82–88%, см. combat-scale PVP_PACE) — проверяем механизм, а не калибровку.
  const catalogFighter = (hero, tag) => {
    const m = (1 + (40 - 1) * 0.06) * 1.95 * HERO_STAT_SCALE;
    const stats = Object.fromEntries(['str', 'int', 'agi', 'acc'].map((k) => [k, Math.round(hero.base[k] * m)]));
    stats.sta = hero.base.sta * HERO_STAT_SCALE;
    return {
      templateId: hero.heroId, name: `${hero.name}${tag}`, element: hero.backendElement || 'neutral', level: 40, role: hero.combatRole, stats,
      maxHp: Math.round((stats.sta * HP_PER_STA + 600 * HERO_STAT_SCALE) * 1.05 * BATTLE_HP_MULT),
      skills: (hero.skills || []).map((s) => ({ ...s, level: 5 })),
    };
  };
  const catalogSquad = (k, tag) => [0, 1, 2].map((j) => catalogFighter(HEROES[(k * 11 + j * 17) % HEROES.length], tag));
  const outside = (n) => Math.max(0, PVP_PACE.minRounds - n, n - PVP_PACE.maxRounds);

  it('бои каталожных отрядов уходят в коридор: попаданий больше, промах меньше', () => {
    const N = 12;
    let plainIn = 0; let pacedIn = 0; let plainMiss = 0; let pacedMiss = 0;
    for (let m = 0; m < N; m += 1) {
      const seed = `pace-cat-${m}`;
      const plain = simulateBattle(catalogSquad(2 * m, 'A'), catalogSquad(2 * m + 1, 'B'), null, {
        pvp: true, damageScale: PVP_DAMAGE_SCALE, damageRamp: PVP_DAMAGE_RAMP, seed,
      });
      const paced = simulatePvpBattle(catalogSquad(2 * m, 'A'), catalogSquad(2 * m + 1, 'B'), null, { seed });
      assert.equal(paced.pace.rounds, lastRound(paced));
      if (inCorridor(lastRound(plain))) plainIn += 1;
      if (inCorridor(paced.pace.rounds)) pacedIn += 1;
      plainMiss += outside(lastRound(plain)); pacedMiss += outside(paced.pace.rounds);
    }
    const msg = `в коридоре ${plainIn}/${N} → ${pacedIn}/${N}, раундов мимо ${plainMiss} → ${pacedMiss}`;
    assert.ok(pacedIn >= N / 2 && pacedIn > plainIn, msg);
    assert.ok(pacedMiss * 3 <= plainMiss, msg);
  });

  it('пустой отряд — один бой, без подбора', () => {
    let calls = 0;
    const stub = () => { calls += 1; return { winner: 'A', log: [] }; };
    const res = simulatePvpBattle([fighter('A')], [], null, { seed: 'pace-empty' }, stub);
    assert.equal(calls, 1);
    assert.equal(res.pace.passes, 1);
  });

  it('разгром сильного над слабым тоже тянется до коридора', () => {
    const paced = simulatePvpBattle(squad('A', 2.5), squad('B'), null, { seed: 'pace-stomp' });
    assert.equal(paced.winner, 'A');
    assert.ok(paced.pace.rounds >= PVP_PACE.minRounds - 3, `раундов ${paced.pace.rounds}`);
  });

  it('итоговый бой повторяется тем же сидом и тем же множителем HP', () => {
    const paced = simulatePvpBattle(squad('A'), squad('B'), null, { seed: 'pace-replay' });
    const replay = simulateBattle(squad('A'), squad('B'), null, {
      pvp: true, damageScale: PVP_DAMAGE_SCALE, damageRamp: PVP_DAMAGE_RAMP, seed: 'pace-replay', hpScale: paced.pace.hpScale,
    });
    assert.deepEqual(replay.log, paced.log);
  });

  it('проходов не больше maxPasses, множитель в пределах поправки, входные отряды не меняются', () => {
    const A = squad('A'); const B = squad('B', 1.4);
    const before = JSON.stringify([A, B]);
    const paced = simulatePvpBattle(A, B, null, { seed: 'pace-bounds' });
    const start = pvpStartHpScale(A, B);
    assert.ok(paced.pace.passes >= 1 && paced.pace.passes <= PVP_PACE.maxPasses);
    assert.ok(paced.pace.totalRounds <= PVP_PACE.maxTotalRounds + PVP_PACE.maxRounds, `раундов расчёта ${paced.pace.totalRounds}`);
    assert.ok(paced.pace.hpScale >= start * PVP_PACE.minMult - 1e-9 && paced.pace.hpScale <= start * PVP_PACE.maxMult + 1e-9);
    assert.equal(JSON.stringify([A, B]), before);
  });
});
