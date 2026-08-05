// Счётчик боя: вклад каждого героя (1.9.50, просьба игрока).
//
// «The battle report should have a damage and healing bar for each hero to
// identify the total damage dealt.»
//
// Считается из УЖЕ имеющегося лога — ни сервера, ни хранилища не трогает.
// Метрик три, и это принципиально: чистый счётчик урона всегда показывает
// танка и лекаря балластом, и игроки начинают их выбрасывать, хотя танк ценен
// тем, сколько ПРИНЯЛ, а лекарь — сколько вернул.
import { describe, it, expect } from 'vitest';
import { computeHeroDamageStats, squadBattleTotals } from './battleOutcome';

const battle = () => ({
  teamAResult: [
    { name: 'Танк', combatantId: 'a1', hpLeft: 100, maxHp: 1000 },
    { name: 'Маг', combatantId: 'a2', hpLeft: 800, maxHp: 900 },
    { name: 'Лекарь', combatantId: 'a3', hpLeft: 700, maxHp: 800 },
  ],
  log: [
    // Маг бьёт больше всех.
    { attackerId: 'a2', attackerSide: 'A', targetId: 'b1', targetSide: 'B', damage: 600, kind: 'attack' },
    { attackerId: 'a2', attackerSide: 'A', targetId: 'b1', targetSide: 'B', damage: 400, kind: 'crit' },
    // Танк бьёт мало, но принимает почти всё.
    { attackerId: 'a1', attackerSide: 'A', targetId: 'b1', targetSide: 'B', damage: 100, kind: 'attack' },
    { attackerId: 'b1', attackerSide: 'B', targetId: 'a1', targetSide: 'A', damage: 700, kind: 'attack' },
    { attackerId: 'b1', attackerSide: 'B', targetId: 'a2', targetSide: 'A', damage: 100, kind: 'attack' },
    // Лекарь не бьёт вовсе, но лечит. ВАЖНО: движок пишет лечение
    // ОТРИЦАТЕЛЬНЫМ уроном — фикстура повторяет боевой формат один в один,
    // иначе тест проходит на выдуманных данных.
    { attackerId: 'a3', attackerSide: 'A', targetId: 'a1', targetSide: 'A', damage: -250, kind: 'heal' },
    { attackerId: 'a3', attackerSide: 'A', targetId: 'a2', targetSide: 'A', damage: -150, kind: 'heal' },
  ],
});

const byName = (rows, name) => rows.find((r) => r.name === name);

describe('счётчик боя', () => {
  it('нанесённый урон считается по атакующему', () => {
    const rows = computeHeroDamageStats(battle());
    expect(byName(rows, 'Маг').damage).toBe(1000);
    expect(byName(rows, 'Танк').damage).toBe(100);
    expect(byName(rows, 'Лекарь').damage).toBe(0);
  });

  it('полученный урон считается по ЦЕЛИ — иначе танк выглядит бесполезным', () => {
    const rows = computeHeroDamageStats(battle());
    expect(byName(rows, 'Танк').taken).toBe(700);
    expect(byName(rows, 'Маг').taken).toBe(100);
    expect(byName(rows, 'Лекарь').taken).toBe(0);
  });

  it('лечение засчитывается ЛЕКАРЮ, а не тому, кого лечили', () => {
    // 1.9.66, жалоба игрока: «единственная легендарная лекарка вообще не
    // лечит». Лечила она исправно — врал счётчик. Причин было две:
    //   1. движок пишет лечение отрицательным уроном, а разбор брал только
    //      положительные числа, поэтому в колонке стоял ноль;
    //   2. лечение писалось в строку ЦЕЛИ, и лекарь в своей строке видел ноль
    //      даже после первой правки.
    // Смысл колонки — «сколько вернул лекарь», поэтому пишем её тому, кто лечил.
    const rows = computeHeroDamageStats(battle());
    expect(byName(rows, 'Лекарь').healed).toBe(400);
    expect(byName(rows, 'Танк').healed).toBe(0);
    expect(byName(rows, 'Маг').healed).toBe(0);
  });

  it('лечение не попадает в полученный урон', () => {
    // Отрицательный урон не должен просочиться в колонку «принял».
    const rows = computeHeroDamageStats(battle());
    expect(byName(rows, 'Танк').taken).toBe(700);
  });

  it('лечение не попадает в нанесённый урон', () => {
    const rows = computeHeroDamageStats(battle());
    // Лекарь «нанёс» 400 лечения — в счётчике урона у него ноль.
    expect(byName(rows, 'Лекарь').damage).toBe(0);
  });

  it('удары врага не приписываются нашим героям', () => {
    const rows = computeHeroDamageStats(battle());
    const total = rows.reduce((s, r) => s + r.damage, 0);
    expect(total).toBe(1100); // 1000 маг + 100 танк, без 800 вражеских
  });

  it('доля от урона отряда показывает, кто тащит', () => {
    const rows = computeHeroDamageStats(battle());
    expect(byName(rows, 'Маг').damagePct).toBe(91);
    expect(byName(rows, 'Танк').damagePct).toBe(9);
    expect(byName(rows, 'Лекарь').damagePct).toBe(0);
  });

  it('итог по отряду складывает все три метрики', () => {
    const totals = squadBattleTotals(computeHeroDamageStats(battle()));
    expect(totals).toEqual({ damage: 1100, taken: 800, healed: 400 });
  });

  it('лучший по урону помечается звездой', () => {
    const rows = computeHeroDamageStats(battle());
    expect(byName(rows, 'Маг').isMvp).toBe(true);
    expect(byName(rows, 'Танк').isMvp).toBeUndefined();
  });

  it('пустой бой не роняет расчёт', () => {
    expect(computeHeroDamageStats(null)).toEqual([]);
    expect(computeHeroDamageStats({ log: [] })).toEqual([]);
    expect(squadBattleTotals(null)).toEqual({ damage: 0, taken: 0, healed: 0 });
  });

  it('старый лог без targetId не ломает счётчик', () => {
    // До появления combatantId цели опознавались по имени.
    const rows = computeHeroDamageStats({
      teamAResult: [{ name: 'Танк', combatantId: 'a1', hpLeft: 1, maxHp: 10 }],
      log: [{ attacker: 'Враг', target: 'Танк', damage: 50, kind: 'attack', attackerSide: 'B', targetSide: 'A' }],
    });
    expect(byName(rows, 'Танк').taken).toBe(50);
  });
});
