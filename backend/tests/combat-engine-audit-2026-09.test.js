/**
 * Фиксы аудита боевого движка (сентябрь 2026).
 *
 * 1. Сплэш (рикошет по второй цели) не наносится, если шипы первой цели
 *    убили атакующего — тот же гейт, что у AoE-пути.
 * 2. expose УСИЛИВАЕТ урон по цели без защитных источников: отрицательная
 *    митигация больше не отбрасывается проверкой `> 0`.
 * 3. Лог боя фиксирует только реально наложенные статусы: иммунитет/затухание
 *    контроля отклонили наложение — событие статус не показывает.
 * 4. stun+freeze затухают СОВМЕСТНО: за пропущенный ход уменьшаются оба
 *    статуса, связка не даёт аддитивные пропуски в обход DR.
 * 5. Щит пассивки aegisgen виден в логе событием (фронт реплеит бой по логу).
 */
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');

/** Боец с управляемыми статами (тот же подход, что в combat-battle-arena-passives). */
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
  if (curHp != null) u.hp = curHp;
  if (statuses) u.statuses = statuses;
  return u;
}

describe('1. сплэш после смерти кастера от шипов первой цели', () => {
  it('мёртвый атакующий не бьёт вторую цель', () => {
    const attacker = [{
      name: 'Splasher', role: 'mage', level: 1,
      stats: { str: 50, int: 50, sta: 50, agi: 50, acc: 50 },
      // Запаса ровно столько, чтобы шипы первой цели убили посреди замаха
      // (калибровка — как в combat-aoe-death.test.js).
      maxHp: 90, skills: [{
        slot: 1, name: 'Cleave', desc: 'splashes', unlockLevel: 1,
        damagePct: 100, healPct: 0, cooldown: 0, behavior: { splash: true },
      }],
    }];
    const enemies = [
      {
        name: 'Thorns Tank', role: 'tank', level: 1,
        stats: { str: 1, int: 1, sta: 50, agi: 1, acc: 1 },
        maxHp: 1000, thornsPct: 0.8, skills: [],
      },
      {
        name: 'Second Target', role: 'archer', level: 1,
        stats: { str: 1, int: 1, sta: 50, agi: 1, acc: 1 },
        maxHp: 1000, skills: [],
      },
    ];
    // Навык слота 1 выпадает с вероятностью и только со второго раунда —
    // перебираем сиды до боя, где Cleave реально ударил по танку и атакующий
    // погиб от его шипов.
    let found = null;
    for (let i = 0; i < 300 && !found; i += 1) {
      const result = simulateBattle(attacker, enemies, null, { seed: `splash-death-${i}`, maxRounds: 8 });
      const primary = result.log.find((e) => e.skillName === 'Cleave' && e.target === 'Thorns Tank' && e.damage > 0);
      const diedByThorns = result.log.some((e) => e.kind === 'reflect' && e.target === 'Splasher' && e.targetHpLeft === 0);
      if (primary && diedByThorns) found = result;
    }
    assert.ok(found, 'не нашлось сида, где шипы первой цели убивают атакующего на Cleave');
    // Считаем только удары ПОСЛЕ смертельного отражения: раньше по ходу боя
    // Splasher мог легально бить Second Target основным ударом.
    const deathIdx = found.log.findIndex((e) => e.kind === 'reflect' && e.target === 'Splasher' && e.targetHpLeft === 0);
    const splash = found.log.slice(deathIdx + 1)
      .filter((e) => e.skillName === 'Cleave' && e.target === 'Second Target' && e.damage > 0);
    assert.equal(splash.length, 0, `мёртвый атакующий нанёс сплэш по второй цели: ${splash.length} удар(ов)`);
  });
});

describe('2. expose усиливает урон по цели без защитных источников', () => {
  it('урон растёт на 0.14 × сила статуса', () => {
    const run = (statuses) => simulateBattle(
      [mkUnit('A', { str: 200, int: 100, sta: 0, agi: 200, hp: 50000 })],
      // sta 0 и нет absorb/щита/fortify → пул митигации пустой; раньше expose
      // против такой цели отбрасывался вместе с отрицательным значением пула.
      [mkUnit('B', { hp: 500000, sta: 0, agi: 0, statuses })],
      null, { seed: 'expose-amp', useCurrentHp: true, maxRounds: 6 },
    );
    const plain = run(null);
    const exposed = run([{ type: 'expose', expiresRound: 99, power: 2 }]);
    const firstDmg = (r) => r.log.find((e) => e.attacker === 'A' && e.target === 'B' && e.damage > 0)?.damage || 0;
    const a = firstDmg(exposed);
    const b = firstDmg(plain);
    assert.ok(a > 0 && b > 0, 'ожидался удар A→B в обоих прогонах');
    // exposeAmp = min(0.40, 0.14 × 2) = 0.28 → урон ×1.28 (допуск на округление).
    // 2026-09-13: уязвимость поднята до жанра (+20% на 1 уровне навыка).
    const ratio = a / b;
    assert.ok(Math.abs(ratio - 1.28) / 1.28 < 0.03, `expose усилил урон: ${b} → ${a} (×${ratio.toFixed(3)} вместо ~1.28)`);
  });
});

describe('3. лог фиксирует только реально наложенные статусы', () => {
  const stunSkill = [{ slot: 1, name: 'Оглушить', damagePct: 50, cooldown: 1, behavior: { stun: true }, level: 1 }];
  it('immune-цель: событие удара НЕ содержит stun', () => {
    const res = simulateBattle(
      [mkUnit('A', { str: 200, agi: 200, skills: stunSkill })],
      [mkUnit('B', { hp: 500000, statuses: [{ type: 'immune', expiresRound: 99, power: 1 }] })],
      null, { seed: 'immune-log', useCurrentHp: true, maxRounds: 10 },
    );
    // Записи уклонения (kind 'dodge') не считаем: там statusApply — это статус,
    // который МОГ БЫ встать, попади удар, — отдельный путь лога, не про наложение.
    const withStun = res.log.filter((e) => e.kind !== 'dodge'
      && (e.statusApply === 'stun' || (e.behaviorStatuses || []).includes('stun')));
    assert.equal(withStun.length, 0, `лог показывает stun, который иммунитет отклонил: ${withStun.length} записей`);
    const targetStatuses = (res.teamBResult[0].statuses || []).map((s) => s.type);
    assert.ok(!targetStatuses.includes('stun'), `stun висит на immune-цели: ${targetStatuses}`);
  });

  it('контроль: цель БЕЗ immune — stun в логе есть (статус реально встал)', () => {
    const res = simulateBattle(
      [mkUnit('A', { str: 200, agi: 200, skills: stunSkill })],
      [mkUnit('B', { hp: 500000 })],
      null, { seed: 'immune-log', useCurrentHp: true, maxRounds: 10 },
    );
    const applied = res.log.some((e) => e.statusApply === 'stun');
    assert.ok(applied, 'в логе боя есть наложение stun — фикс не должен был его скрыть');
  });
});

describe('4. stun+freeze затухают совместно', () => {
  it('stun(2)+freeze(1) — суммарно 2 пропуска, а не 3', () => {
    const res = simulateBattle(
      [mkUnit('CCd', {
        hp: 500000, agi: 200,
        statuses: [
          { type: 'stun', expiresRound: 99, remainingSkips: 2, power: 1 },
          { type: 'freeze', expiresRound: 99, remainingSkips: 1, power: 1 },
        ],
      })],
      [mkUnit('B', { str: 1, int: 1, agi: 1, hp: 500000 })],
      null, { seed: 'cc-joint', useCurrentHp: true, maxRounds: 10 },
    );
    const skips = res.log.filter((e) => e.actionType === 'skip' && e.attacker === 'CCd');
    assert.equal(skips.length, 2, `ожидалось 2 пропуска (максимум из длительностей), получено ${skips.length}`);
  });
});

describe('5. щит пассивки aegisgen виден в логе', () => {
  it('появление щита — отдельное событие (как у прочих щитов)', () => {
    const res = simulateBattle(
      [mkUnit('Aeg', { passiveId: 'aegisgen', str: 300, agi: 200, hp: 100000 })],
      [mkUnit('B', { hp: 500000 })],
      null, { seed: 'aegisgen-log', useCurrentHp: true, maxRounds: 8 },
    );
    const events = res.log.filter((e) => e.attacker === 'Aeg' && e.statusApply === 'shield'
      && e.actionType === 'passive' && e.kind === 'buff');
    assert.ok(events.length >= 1, 'щит aegisgen появился без события в логе');
    assert.equal(events[0].skillName, 'P:aegisgen', 'событие подписано именем пассивки');
  });
});
