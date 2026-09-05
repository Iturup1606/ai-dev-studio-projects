// Механика командира (2.1.x).
//
// Заказ владельца: командир (только атакующие роли) усиливает весь отряд; танки
// и саппорты вместо этого баффают себя и командира. Тесты держат три инварианта:
// назначение командира, роль-гейт, и что аура командира реально усиливает отряд.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  designateCommander, isCommanderRole, isSupportRole, heroCanCommand,
} = require('../commander');
const { applyCommanderAura, COMMANDER_AURA, BOND_BUFF } = require('../combat-engine');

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

describe('аура командира усиливает отряд', () => {
  const mk = (name, role) => ({
    uid: name, name, role, isCommander: false,
    stats: { str: 300, int: 200, sta: 200, agi: 120, acc: 90 },
  });

  it('маг-командир даёт всему отряду множитель урона +10%', () => {
    const team = [mk('Cmd', 'mage'), mk('A1', 'cavalry'), mk('A2', 'tank')];
    const cmd = designateCommander(team);
    applyCommanderAura(team, cmd);
    team.forEach((f) => assert.equal(f.commanderDmgMult, 1.10, `${f.name} +10% урона`));
    assert.equal(cmd.name, 'Cmd');
  });

  it('аура НЕ мутирует статы (мощь остаётся согласованной)', () => {
    const team = [mk('Cmd', 'mage'), mk('A1', 'cavalry')];
    const before = team.map((f) => ({ ...f.stats }));
    applyCommanderAura(team, designateCommander(team));
    team.forEach((f, i) => assert.deepEqual(f.stats, before[i], `${f.name} статы не тронуты`));
  });

  it('лучник-командир даёт отряду и защиту (разные способности по ролям)', () => {
    const team = [mk('Cmd', 'archer'), mk('A1', 'mage')];
    applyCommanderAura(team, designateCommander(team));
    assert.ok(team.every((f) => f.passiveDefPct === COMMANDER_AURA.archer.def), 'def-аура у всех');
  });

  it('без командира ауры нет', () => {
    const team = [mk('T', 'tank'), mk('H', 'support')];
    applyCommanderAura(team, designateCommander(team));
    team.forEach((f) => assert.ok(!f.commanderDmgMult && !f.passiveDefPct));
  });

  it('роли различаются способностями (разные ауры)', () => {
    const keys = Object.keys(COMMANDER_AURA);
    assert.ok(['mage', 'cavalry', 'assassin', 'archer'].every((r) => keys.includes(r)));
    assert.notDeepEqual(COMMANDER_AURA.archer, COMMANDER_AURA.mage);
  });

  it('танк/саппорт кормят командира: бонд на себя И командира', () => {
    const team = [mk('Cmd', 'mage'), mk('Tank', 'tank'), mk('Sup', 'support')];
    const cmd = designateCommander(team);
    applyCommanderAura(team, cmd);
    // Танк даёт защиту себе и командиру.
    assert.equal(team[1].passiveDefPct, BOND_BUFF.tank.def, 'танк защитил себя');
    assert.ok((cmd.passiveDefPct || 0) >= BOND_BUFF.tank.def, 'командир получил защиту от танка');
    // Саппорт даёт атаку себе и командиру (поверх лидерской ауры мага у командира).
    assert.ok(team[2].commanderDmgMult > 1, 'саппорт усилил себя');
  });

  it('бонд-баффы различаются по роли (танк — защита, саппорт — атака)', () => {
    assert.ok(BOND_BUFF.tank.def && !BOND_BUFF.tank.atk);
    assert.ok(BOND_BUFF.support.atk && !BOND_BUFF.support.def);
  });
});
