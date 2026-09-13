// Механика командира (2.1.x).
//
// Заказ владельца: командир (только атакующие роли) усиливает весь отряд; танки
// и саппорты вместо этого баффают себя и командира. Тесты держат три инварианта:
// назначение командира, роль-гейт, и что аура командира реально усиливает отряд.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  designateCommander, isCommanderRole, isSupportRole, heroCanCommand, SUPPORT_SLOT, onSupportSlot,
} = require('../commander');
const { applyCommanderAura, LEADERSHIP } = require('../combat-engine');

describe('назначение командира', () => {
  it('командир — ближайший к первому слоту атакующий', () => {
    const team = [{ name: 'T', role: 'tank' }, { name: 'M', role: 'mage' }, { name: 'H', role: 'support' }];
    const cmd = designateCommander(team);
    assert.equal(cmd?.name, 'M');
    assert.equal(team[1].isCommander, true);
    assert.equal(team[0].isCommander, false);
    assert.equal(team[2].isCommander, false);
  });

  it('первый слот в приоритете, если он атакующий', () => {
    const team = [{ name: 'A', role: 'assassin' }, { name: 'C', role: 'cavalry' }];
    assert.equal(designateCommander(team)?.name, 'A');
  });

  it('без атакующих командира нет', () => {
    const team = [{ name: 'T', role: 'tank' }, { name: 'H', role: 'support' }];
    assert.equal(designateCommander(team), null);
    assert.ok(team.every((f) => f.isCommander === false));
  });

  it('роль-гейт: атакующие могут вести, опора — нет', () => {
    for (const r of ['mage', 'cavalry', 'assassin', 'archer']) assert.ok(isCommanderRole(r), r);
    for (const r of ['tank', 'support']) {
      assert.ok(!isCommanderRole(r), r);
      assert.ok(isSupportRole(r), r);
    }
    assert.ok(heroCanCommand({ combatRole: 'mage' }));
    assert.ok(!heroCanCommand({ combatRole: 'tank' }));
  });
});

// 2026-09-12: бонус отряду задаёт ПАССИВКА героя, а не роль. Командир отдаёт
// характеристику своей пассивки всем, остальные — себе и командиру.
describe('пассивка через командира усиливает отряд', () => {
  const mk = (name, role, leaderStat, leaderValue) => ({
    uid: name, name, role, isCommander: false, leaderStat, leaderValue, maxHp: 1000, curHp: 1000,
    stats: { str: 300, int: 200, sta: 200, agi: 120, acc: 90 },
  });
  const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} ≠ ${b}`);

  it('командир отдаёт характеристику своей пассивки всему отряду', () => {
    const team = [mk('Cmd', 'mage', 'passiveAtk', 0.125), mk('A1', 'cavalry'), mk('A2', 'tank')];
    const cmd = designateCommander(team);
    applyCommanderAura(team, cmd);
    assert.equal(cmd.name, 'Cmd');
    team.forEach((f) => close(f.commanderDmgMult, 1 + 0.125 * LEADERSHIP.commanderShare, `${f.name} урон`));
  });

  it('не командир даёт ту же характеристику себе и командиру', () => {
    const team = [mk('Cmd', 'mage'), mk('Tank', 'tank', 'passiveDef', 0.14), mk('Other', 'cavalry')];
    const cmd = designateCommander(team);
    applyCommanderAura(team, cmd);
    const x = 0.14 * LEADERSHIP.followerShare;
    close(team[1].passiveDefPct, x, 'танк себе');
    close(cmd.passiveDefPct, x, 'командиру');
    assert.ok(!team[2].passiveDefPct, 'третьему — нет');
  });

  it('без командира бонус остаётся себе', () => {
    const team = [mk('T', 'tank', 'passiveDef', 0.1), mk('H', 'support', 'passiveAtk', 0.1)];
    applyCommanderAura(team, designateCommander(team));
    close(team[0].passiveDefPct, 0.1 * LEADERSHIP.followerShare, 'танк');
    close(team[1].commanderDmgMult, 1 + 0.1 * LEADERSHIP.followerShare, 'саппорт');
  });

  it('здоровье растёт вместе с текущим, крит — отдельным бонусом', () => {
    const team = [mk('Cmd', 'mage', 'passiveHp', 0.2), mk('A', 'tank', 'passiveCrit', 0.1)];
    const cmd = designateCommander(team);
    applyCommanderAura(team, cmd);
    const hpMult = 1 + 0.2 * LEADERSHIP.commanderShare;
    assert.equal(team[1].maxHp, Math.round(1000 * hpMult));
    assert.equal(team[1].curHp, team[1].maxHp);
    close(cmd.critChanceBonus, 0.1 * LEADERSHIP.followerShare, 'крит командиру');
  });

  it('аура НЕ мутирует статы (мощь остаётся согласованной)', () => {
    const team = [mk('Cmd', 'mage', 'passiveAtk', 0.1), mk('A1', 'cavalry', 'passiveCrit', 0.1)];
    const before = team.map((f) => ({ ...f.stats }));
    applyCommanderAura(team, designateCommander(team));
    team.forEach((f, i) => assert.deepEqual(f.stats, before[i], `${f.name} статы не тронуты`));
  });

  it('атакер без командирства бонуса отряду не даёт («не должно быть слишком много баффов»)', () => {
    const team = [mk('Cmd', 'mage'), mk('A', 'cavalry', 'passiveDef', 0.2)];
    applyCommanderAura(team, designateCommander(team));
    team.forEach((f) => assert.ok(!f.passiveDefPct, `${f.name}: лишний бонус`));
  });

  it('танк и саппорт дают свою прибавку всему отряду', () => {
    const team = [mk('Cmd', 'mage'), { ...mk('T', 'tank'), teamStat: 'passiveDef', teamValue: 0.12 }, mk('A', 'cavalry')];
    applyCommanderAura(team, designateCommander(team));
    team.forEach((f) => close(f.passiveDefPct, 0.12, `${f.name}: защита от танка`));
  });

  it('командир даёт отряду больше, чем не командир себе', () => {
    assert.ok(LEADERSHIP.commanderShare > LEADERSHIP.followerShare);
  });
});

// 2026-09-12 (решение владельца): в выборе отряда вместо второго «ТЫЛ» — место
// «КОМАНДИР»: [ПЕРЕДНИЙ] [КОМАНДИР] [ТЫЛ]. Командирская часть пассивки
// работает только у героя на этом месте.
describe('место «КОМАНДИР» в строю', () => {
  const f = (name, role, formationSlot) => ({ name, role, formationSlot });

  it('командир — герой на среднем месте', () => {
    const team = [f('T', 'tank', 0), f('M', 'mage', 1), f('C', 'cavalry', 2)];
    assert.equal(designateCommander(team)?.name, 'M');
  });

  it('трое атакующих — командир только тот, кто на месте командира', () => {
    const team = [f('A', 'assassin', 0), f('M', 'mage', 1), f('C', 'cavalry', 2)];
    assert.equal(designateCommander(team)?.name, 'M');
    assert.equal(team[0].isCommander, false);
    assert.equal(team[2].isCommander, false);
  });

  it('танк на месте командира — командира нет', () => {
    const team = [f('A', 'cavalry', 0), f('T', 'tank', 1), f('M', 'mage', 2)];
    assert.equal(designateCommander(team), null);
    assert.ok(team.every((x) => x.isCommander === false));
  });

  it('отряд без расстановки (враги PvE) — прежнее правило', () => {
    const team = [{ name: 'T', role: 'tank' }, { name: 'M', role: 'mage' }];
    assert.equal(designateCommander(team)?.name, 'M');
  });
});

// 2026-09-13 (решение владельца): «одно место — фиксированный командир, другое —
// саппорт; если командир встаёт в клетку саппорта, его усиление командиру не
// работает». Строй [ПЕРЕДНИЙ] [КОМАНДИР] [ОПОРА].
describe('место «ОПОРА» в строю', () => {
  const mk = (name, role, formationSlot, leaderStat, leaderValue) => ({
    uid: name, name, role, formationSlot, leaderStat, leaderValue, maxHp: 1000, curHp: 1000,
  });
  const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg}: ${a} ≠ ${b}`);

  it('место опоры — третий слот', () => {
    assert.equal(SUPPORT_SLOT, 2);
  });

  it('танк на месте опоры усиливает себя и командира', () => {
    const team = [mk('A', 'cavalry', 0), mk('M', 'mage', 1), mk('T', 'tank', 2, 'passiveDef', 0.14)];
    const cmd = designateCommander(team);
    applyCommanderAura(team, cmd);
    const x = 0.14 * LEADERSHIP.followerShare;
    close(team[2].passiveDefPct, x, 'опора себе');
    close(cmd.passiveDefPct, x, 'командиру');
    assert.ok(!team[0].passiveDefPct, 'переднему — нет');
  });

  it('танк не на месте опоры бонуса «себе и командиру» не даёт', () => {
    const team = [mk('T', 'tank', 0, 'passiveDef', 0.14), mk('M', 'mage', 1), mk('C', 'cavalry', 2)];
    applyCommanderAura(team, designateCommander(team));
    team.forEach((f) => assert.ok(!f.passiveDefPct, `${f.name}: лишний бонус`));
  });

  it('атакер на месте опоры ничего не даёт', () => {
    const team = [mk('T', 'tank', 0), mk('M', 'mage', 1), mk('C', 'cavalry', 2, 'passiveAtk', 0.2)];
    const cmd = designateCommander(team);
    applyCommanderAura(team, cmd);
    assert.equal(cmd.name, 'M');
    team.forEach((f) => assert.ok(!(f.commanderDmgMult > 1), `${f.name}: лишний бонус`));
  });

  it('своя прибавка танка всему отряду работает с любого места', () => {
    const team = [{ ...mk('T', 'tank', 0), teamStat: 'passiveDef', teamValue: 0.12 }, mk('M', 'mage', 1), mk('C', 'cavalry', 2)];
    applyCommanderAura(team, designateCommander(team));
    team.forEach((f) => close(f.passiveDefPct, 0.12, `${f.name}: защита от танка`));
  });

  it('отряд без расстановки (враги PvE) — «себе и командиру» у любого не командира', () => {
    const team = [mk('T', 'tank', undefined, 'passiveDef', 0.1), mk('M', 'mage')];
    const cmd = designateCommander(team);
    applyCommanderAura(team, cmd);
    close(cmd.passiveDefPct, 0.1 * LEADERSHIP.followerShare, 'командиру');
    assert.equal(onSupportSlot(team, team[0]), true);
  });
});
