/**
 * Аудит боя и навыков 13.09.2026 — сторожа исправлений (отчёт: memory
 * combat-audit-2026-09-13). Каждый блок — одна находка аудита.
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');
const { buildCombatReport } = require('../combat/report');

describe('аудит 13.09: отчёт о бое', () => {
  it('стороны берутся из события, а не из имени — один герой у обеих сторон', () => {
    const hit = (atk, dmg) => ({
      round: 1, attacker: 'Velvet', target: 'Velvet', attackerSide: atk, targetSide: atk === 'A' ? 'B' : 'A',
      damage: dmg, kind: 'hit', actionType: 'attack',
    });
    const report = buildCombatReport({
      winner: 'B',
      teamAResult: [{ name: 'Velvet' }],
      teamBResult: [{ name: 'Velvet' }],
      log: [hit('A', 100), hit('B', 300), hit('B', 20)],
    });
    assert.equal(report.sides.A.directDamage, 100);
    assert.equal(report.sides.B.directDamage, 320);
    assert.equal(report.sides.A.damageTaken, 320);
    assert.equal(report.sides.B.damageTaken, 100);
  });

  it('старый лог без полей стороны — по имени, как раньше', () => {
    const report = buildCombatReport({
      winner: 'A',
      teamAResult: [{ name: 'Ally' }],
      teamBResult: [{ name: 'Foe' }],
      log: [{ round: 1, attacker: 'Ally', target: 'Foe', damage: 50, kind: 'hit', actionType: 'attack' }],
    });
    assert.equal(report.sides.A.directDamage, 50);
    assert.equal(report.sides.B.damageTaken, 50);
  });
});

describe('аудит 13.09: длительность статусов и контроль', () => {
  const { applyStatusToTarget, expireStatuses, statusPower } = require('../combat/statuses');
  const unit = () => ({ statuses: [], stats: { str: 100, int: 0 } });

  it('статус на N ходов действует N раундов после наложения (истечение — в начале раунда)', () => {
    for (const type of ['buff', 'burn', 'curse', 'regen']) {
      const t = unit();
      applyStatusToTarget(t, type, 2, 5, 1);
      for (const r of [6, 7]) {
        expireStatuses([t], r);
        assert.ok(statusPower(t, type, r) > 0, `${type}: раунд ${r} — ещё действует`);
      }
      expireStatuses([t], 8);
      assert.equal(statusPower(t, type, 8), 0, `${type}: раунд 8 — истёк`);
    }
  });

  it('пропуск хода по-прежнему считает пропуски, а не раунды', () => {
    const t = unit();
    assert.equal(applyStatusToTarget(t, 'stun', 2, 5, 1), 2);
    assert.equal(t.statuses[0].remainingSkips, 2);
    assert.equal(t.statuses[0].expiresRound, 7);
  });

  it('стан, заморозка и сон не ложатся поверх другого пропуска хода', () => {
    const t = unit();
    assert.ok(applyStatusToTarget(t, 'stun', 2, 3, 1) > 0);
    assert.equal(applyStatusToTarget(t, 'freeze', 2, 3, 1), 0);
    assert.equal(applyStatusToTarget(t, 'sleep', 1, 3, 1), 0);
  });

  it('затухание общее: заморозка сразу после стана короче', () => {
    const t = unit();
    applyStatusToTarget(t, 'stun', 2, 3, 1);
    t.statuses[0].remainingSkips = 0; // стан отыграл
    assert.equal(applyStatusToTarget(t, 'freeze', 2, 5, 1), 1, '2 × 0.6 → 1 ход');
  });
});

describe('аудит 13.09: ульты по правилу владельца', () => {
  // «Ульты не должны бить по 2 раза, а один, но процент выше чем обычная атака».
  const HEROES = require('../../shared/heroes-config.json').heroes;
  const damagingUlts = () => HEROES
    .map((h) => ({ h, ult: h.skills.find((s) => s.slot === 3), atk: h.skills.find((s) => s.slot === 1) }))
    .filter(({ ult }) => ult && ult.damagePct > 0);

  it('ударная ульта бьёт один раз и сильнее «Атаки» своего героя', () => {
    for (const { h, ult, atk } of damagingUlts()) {
      assert.ok(!ult.behavior?.extraAttack, `${h.heroId}: ульта «${ult.name}» бьёт дважды`);
      assert.ok(ult.damagePct > (atk?.damagePct || 0), `${h.heroId}: ульта ${ult.damagePct}% не выше «Атаки» ${atk?.damagePct}%`);
    }
  });

  it('ульта всадника бьёт двоих, ассасина — не всех (модель ролей 13.09)', () => {
    for (const { h, ult } of damagingUlts()) {
      if (h.combatRole === 'cavalry' || h.combatRole === 'assassin') {
        assert.ok(!ult.behavior?.aoe, `${h.heroId} (${h.combatRole}): ульта «${ult.name}» бьёт всех`);
      }
    }
  });
});

describe('аудит 13.09: мёртвые перки', () => {
  const { deadPerkCount } = require('../combat-engine');
  it('ульта: перки 3 и 7 снимают ярость — у упёршейся в пол 60 они мёртвы', () => {
    const ult = (rageCost, level) => ({ slot: 3, name: 'U', damagePct: 200, rageCost, level, behavior: {} });
    assert.equal(deadPerkCount(ult(60, 3)), 1);
    assert.equal(deadPerkCount(ult(60, 7)), 2);
    assert.equal(deadPerkCount(ult(70, 3)), 0);
    assert.equal(deadPerkCount(ult(70, 7)), 1);
    assert.equal(deadPerkCount(ult(100, 7)), 0);
  });
  it('«вторая цель» 5-го уровня мертва у навыка, который и так бьёт двоих', () => {
    const hit = (splash, level) => ({ slot: 1, name: 'H', damagePct: 150, cooldown: 4, level, behavior: splash ? { splash: true } : {} });
    assert.equal(deadPerkCount(hit(true, 5)), 1);
    assert.equal(deadPerkCount(hit(false, 5)), 0);
    assert.equal(deadPerkCount(hit(true, 9)), 1, 'третья цель 9-го уровня у splash-навыка живая');
  });
});

describe('аудит 13.09: «Доп. удар»', () => {
  it('боец, убитый шипами своим же ударом, доп. удар не наносит', () => {
    const attacker = [{
      name: 'Glass', stats: { str: 900, int: 10, sta: 50, agi: 90, acc: 60 },
      maxHp: 1000, hp: 30, level: 20, skills: [], equipSpecials: { attackSpeed: 1 },
    }];
    const target = [{
      name: 'Spikes', stats: { str: 1, int: 1, sta: 500, agi: 1, acc: 1 },
      maxHp: 200000, level: 20, skills: [], thornsPct: 0.35,
    }];
    let deaths = 0;
    for (let i = 0; i < 8; i += 1) {
      const r = simulateBattle(attacker, target, null, { seed: `thorn-death-${i}`, useCurrentHp: true, maxRounds: 3 });
      const deathIdx = r.log.findIndex((e) => e.target === 'Glass' && e.targetHpLeft <= 0);
      if (deathIdx < 0) continue;
      deaths += 1;
      const after = r.log.slice(deathIdx + 1).filter((e) => e.attacker === 'Glass' && e.damage > 0);
      assert.deepEqual(after.map((e) => e.skillName), [], `сид ${i}: мёртвый ударил`);
    }
    assert.ok(deaths > 0, 'сценарий должен убивать атакующего шипами');
  });
});
