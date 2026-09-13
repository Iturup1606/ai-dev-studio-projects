/**
 * Решения владельца после аудита боя 13.09 («делай всё»): щит арены ×1.5,
 * полный «Доп. удар», перелечение в щит, вилка автоподбора 0.8–1.25×, темп
 * башни (показ растянутой версии того же исхода), ежедневный босс по пробному
 * бою.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');
const { simulateTowerBattle, TOWER_PACE, paceScaleAt } = require('../pve-pace');
const { calibrateDailyBossTeam, DAILY_BOSS_PACE } = require('../daily-boss');
const { pickPvpOpponent } = require('../pvp-season');
const heroesConfig = require('../../shared/heroes-config.json');

describe('«Доп. удар» от скорости атаки — полный базовый удар', () => {
  it('средний доп. удар не меньше 80% обычной атаки (был 50–75%)', () => {
    const a = [{ name: 'Fast', playerHero: true, role: 'cavalry', level: 20,
      stats: { str: 300, int: 10, sta: 200, agi: 90, acc: 60 }, maxHp: 50000, skills: [], equipSpecials: { attackSpeed: 0.5 } }];
    const b = [{ name: 'Dummy', role: 'tank', level: 20, stats: { str: 1, int: 1, sta: 500, agi: 1, acc: 1 }, maxHp: 5e7, skills: [] }];
    const extra = []; const plain = [];
    for (let i = 0; i < 20; i += 1) {
      const r = simulateBattle(a, b, null, { seed: `as-${i}`, maxRounds: 10 });
      for (const e of r.log) if (e.attacker === 'Fast' && e.damage > 0) (e.skillName === 'Доп. удар' ? extra : plain).push(e.damage);
    }
    const avg = (x) => x.reduce((s, v) => s + v, 0) / Math.max(1, x.length);
    assert.ok(extra.length > 20, `доп. ударов ${extra.length}`);
    assert.ok(avg(extra) / avg(plain) > 0.8, `доп. удар ×${(avg(extra) / avg(plain)).toFixed(2)} от атаки`);
  });
});

describe('«Доп. удар»: шанс = скорость атаки × 2, избыток — в силу удара', () => {
  const run = (attackSpeed) => {
    const a = [{ name: 'Fast', playerHero: true, role: 'cavalry', level: 20,
      stats: { str: 300, int: 10, sta: 200, agi: 90, acc: 60 }, maxHp: 50000, skills: [], equipSpecials: { attackSpeed } }];
    const b = [{ name: 'Dummy', role: 'tank', level: 20, stats: { str: 1, int: 1, sta: 500, agi: 1, acc: 1 }, maxHp: 5e7, skills: [] }];
    const extra = []; const plain = [];
    for (let i = 0; i < 30; i += 1) {
      const r = simulateBattle(a, b, null, { seed: `as2-${i}`, maxRounds: 10 });
      for (const e of r.log) if (e.attacker === 'Fast' && e.damage > 0) (e.skillName === 'Доп. удар' ? extra : plain).push(e.damage);
    }
    const avg = (x) => x.reduce((s, v) => s + v, 0) / Math.max(1, x.length);
    return { rate: extra.length / Math.max(1, plain.length), ratio: avg(extra) / avg(plain) };
  };
  it('скорость 0.2 → доп. удар примерно в 40% атак', () => {
    const { rate } = run(0.2);
    assert.ok(rate > 0.3 && rate < 0.5, `доля доп. ударов ${rate.toFixed(2)}`);
  });
  it('скорость 0.75 → шанс 150%: удар каждый раз и в полтора раза сильнее', () => {
    const { rate, ratio } = run(0.75);
    // Не 100%: среди «обычных» ударов есть и «Прорыв ярости» без доп. удара.
    assert.ok(rate > 0.85, `доля доп. ударов ${rate.toFixed(2)}`);
    assert.ok(ratio > 1.3, `доп. удар ×${ratio.toFixed(2)} от атаки`);
  });
});

describe('перелечение героя игрока уходит в щит', () => {
  it('лекарь с запасом лечения даёт щит (shieldGain в логе), и щит потом гасит удар', () => {
    const tpl = heroesConfig.heroes.find((h) => h.heroId === 'ba_aeon');
    const hero = (n) => ({ name: n, uid: n, templateId: tpl.heroId, playerHero: true, role: 'support', rarity: tpl.rarity, level: 30,
      stats: { str: 100, int: 400, sta: 300, agi: 100, acc: 100 }, maxHp: 40000,
      skills: tpl.skills.filter((s) => !s.passive).map((s) => ({ ...s, level: 5 })) });
    const foe = [{ name: 'Foe', role: 'cavalry', level: 30, stats: { str: 250, int: 10, sta: 300, agi: 80, acc: 120 }, maxHp: 400000, skills: [] }];
    const r = simulateBattle([hero('S1'), hero('S2')], foe, null, { seed: 'oh-ba_aeon', maxRounds: 12 });
    const gains = r.log.filter((e) => e.kind === 'heal' && e.shieldGain > 0);
    assert.ok(gains.length > 0, 'перелечение не дало щита');
    assert.ok(r.log.some((e) => e.targetSide === 'A' && e.absorbed > 0), 'щит ни разу не поглотил удар');
  });
});

describe('автоподбор арены: вилка силы 0.8–1.25×', () => {
  const mk = (id, rating) => ({ id, name: id, heroes: [{ name: `${id}-h`, templateId: null, level: 10, stars: 1 }], arenaRating: rating });
  const powerOf = (map) => (u) => map[u.id];
  it('соперник в вилке — живой игрок', () => {
    const users = { me: mk('me', 1000), a: mk('a', 1010), b: mk('b', 1020) };
    const pick = pickPvpOpponent('me', users, powerOf({ me: 1000, a: 1100, b: 2000 }));
    assert.equal(pick.opponentId, 'a');
  });
  it('равного по силе нет даже вне окна рейтинга — манекен', () => {
    const users = { me: mk('me', 1000), a: mk('a', 1010), b: mk('b', 1900) };
    const pick = pickPvpOpponent('me', users, powerOf({ me: 1000, a: 1600, b: 500 }));
    assert.equal(pick.opponentId, null);
    assert.equal(pick.matchQuality, 'bot');
  });
  it('в окне рейтинга никого в вилке, но есть за окном — берём за окном', () => {
    const users = { me: mk('me', 1000), a: mk('a', 1010), far: mk('far', 1600) };
    const pick = pickPvpOpponent('me', users, powerOf({ me: 1000, a: 3000, far: 1050 }));
    assert.equal(pick.opponentId, 'far');
    assert.equal(pick.matchQuality, 'wide');
  });
});

describe('темп башни: растянутая версия того же исхода', () => {
  const stub = (plan) => {
    const calls = [];
    const fn = (a, b, f, opts) => {
      calls.push(opts);
      const key = opts.hpScale > 1 ? String(opts.seed).split('~')[1] : 'base';
      const p = plan[key] || plan.other;
      return { winner: p.winner, log: [{ round: p.rounds }] };
    };
    return { fn, calls };
  };
  it('длинный бой не трогается — один прогон', () => {
    const s = stub({ base: { winner: 'A', rounds: 20 } });
    const r = simulateTowerBattle([], [], null, { seed: 'x' }, s.fn);
    assert.equal(s.calls.length, 1);
    assert.equal(r.pace.stretched, false);
  });
  it('короткий бой: берётся первый растянутый с тем же победителем', () => {
    const s = stub({ base: { winner: 'B', rounds: 3 }, pace0: { winner: 'A', rounds: 14 }, pace1: { winner: 'B', rounds: 13 }, other: { winner: 'A', rounds: 12 } });
    const r = simulateTowerBattle([], [], null, { seed: 'x' }, s.fn);
    assert.equal(r.winner, 'B');
    assert.equal(r.pace.stretched, true);
    assert.equal(r.pace.seed, 'x~pace1');
    assert.ok(r.pace.hpScale > 1 && r.pace.hpScale <= TOWER_PACE.maxMult);
    assert.ok(s.calls.slice(1).every((o) => o.hitCapOnBaseHp === true), 'потолок удара — от исходного HP');
  });
  it('исход не совпал ни разу — показывается обычный бой', () => {
    const s = stub({ base: { winner: 'B', rounds: 3 }, other: { winner: 'A', rounds: 14 } });
    const r = simulateTowerBattle([], [], null, { seed: 'x' }, s.fn);
    assert.equal(r.winner, 'B');
    assert.equal(r.pace.stretched, false);
  });
  it('растяжка попыток мягчеет к последней', () => {
    assert.equal(paceScaleAt(4, 0), 4);
    assert.ok(paceScaleAt(4, 1) < 4 && paceScaleAt(4, TOWER_PACE.tries - 1) > 1);
  });
  it('живой бой детерминирован сидом и исход равен обычному бою', () => {
    const tpl = heroesConfig.heroes.find((h) => h.heroId === 'ba_dragonlord');
    const hero = { name: 'A1', uid: 'A1', templateId: tpl.heroId, playerHero: true, role: tpl.combatRole, rarity: tpl.rarity, level: 40,
      stats: { str: 900, int: 100, sta: 300, agi: 150, acc: 200 }, maxHp: 30000, skills: tpl.skills.filter((s) => !s.passive).map((s) => ({ ...s, level: 5 })) };
    const foe = { name: 'M1', role: 'tank', level: 40, stats: { str: 120, int: 10, sta: 300, agi: 10, acc: 50 }, maxHp: 60000, skills: [] };
    const base = simulateBattle([hero], [foe], null, { seed: 'tp' });
    const r1 = simulateTowerBattle([hero], [foe], null, { seed: 'tp' });
    const r2 = simulateTowerBattle([hero], [foe], null, { seed: 'tp' });
    assert.equal(r1.winner, base.winner);
    assert.deepEqual(r1.pace, r2.pace);
    assert.equal(JSON.stringify(r1.log), JSON.stringify(r2.log));
  });
});

describe('ежедневный босс: сила и запас по пробному бою', () => {
  const team = [{ name: 'H1', maxHp: 2000 }, { name: 'H2', maxHp: 1000 }];
  const boss = [{ name: 'Boss', maxHp: 5000, stats: { str: 100, int: 50, sta: 80, agi: 20, acc: 20 } }];
  it('запас = урон отряда за killRounds, атака — под живучесть отряда', () => {
    // Проба: 6 раундов, по боссу 6000 (1000/раунд), по отряду 600 (100/раунд).
    const simulate = () => ({ log: [
      { round: 6, targetSide: 'B', damage: 6000 },
      { round: 6, targetSide: 'A', damage: 600 },
    ] });
    const [b] = calibrateDailyBossTeam(team, boss, { seed: 's', simulate });
    const P = DAILY_BOSS_PACE;
    assert.equal(b.maxHp, Math.round(5000 * ((1000 * P.killRounds) / 5000)));
    const offense = (3000 / 100) / (P.killRounds * P.surviveRatio);
    assert.equal(b.stats.str, Math.round(100 * offense));
    assert.equal(b.stats.int, Math.round(50 * offense));
    assert.equal(b.stats.sta, 80, 'живучесть босса задаёт запас HP, а не sta');
  });
  it('босс пал в пробе — следующая проба на поднятом запасе', () => {
    const seen = [];
    const simulate = (t, bt) => {
      seen.push(bt[0].maxHp);
      return { log: [{ round: 1, targetSide: 'B', damage: bt[0].maxHp }, { round: 1, targetSide: 'A', damage: 10 }] };
    };
    calibrateDailyBossTeam(team, boss, { seed: 's', simulate });
    assert.ok(seen.length >= 2 && seen[1] > seen[0], `пробы: ${seen.join(', ')}`);
  });
  it('без движка — босс без изменений', () => {
    assert.equal(calibrateDailyBossTeam(team, boss, {}), boss);
  });
});
