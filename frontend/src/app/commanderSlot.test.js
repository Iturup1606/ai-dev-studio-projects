import { describe, it, expect } from 'vitest';
import { commanderUidOfSquad, pillarUidOfSquad, heroCanCommand, COMMANDER_SLOT, SUPPORT_SLOT } from './gameUiShared';

// Владелец 13.09: «командирами не все могут быть, а атакеры и маги, поэтому
// навык на месте командира только у них; у саппортов, лечилок и танков — надпись
// „увеличивает себе и командиру“». Зеркало backend/commander.js designateCommander.
describe('место командира в отряде', () => {
  const roles = { cav: 'cavalry', mage: 'mage', tank: 'tank', sup: 'support', arch: 'archer' };
  const roleByUid = (uid) => roles[uid];

  it('место командира — средний слот', () => {
    expect(COMMANDER_SLOT).toBe(1);
  });

  it('командир — маг или атакер на среднем месте', () => {
    expect(commanderUidOfSquad(['tank', 'mage', 'cav'], roleByUid)).toBe('mage');
    expect(commanderUidOfSquad(['tank', 'arch', 'sup'], roleByUid)).toBe('arch');
  });

  it('танк или саппорт на среднем месте — командира нет, даже если атакер стоит рядом', () => {
    expect(commanderUidOfSquad(['cav', 'tank', 'mage'], roleByUid)).toBeNull();
    expect(commanderUidOfSquad(['mage', 'sup', 'cav'], roleByUid)).toBeNull();
  });

  it('пустое среднее место — командира нет', () => {
    expect(commanderUidOfSquad(['cav', null, 'mage'], roleByUid)).toBeNull();
    expect(commanderUidOfSquad([], roleByUid)).toBeNull();
  });

  // 2026-09-13: третье место — «ОПОРА»; метка «Опора» — только у танка или
  // саппорта на нём (зеркало backend/commander.js SUPPORT_SLOT).
  it('место опоры — третий слот, опора — танк или саппорт на нём', () => {
    expect(SUPPORT_SLOT).toBe(2);
    expect(pillarUidOfSquad(['cav', 'mage', 'tank'], roleByUid)).toBe('tank');
    expect(pillarUidOfSquad(['tank', 'mage', 'sup'], roleByUid)).toBe('sup');
  });

  it('атакер на месте опоры или танк на другом месте — опоры нет', () => {
    expect(pillarUidOfSquad(['tank', 'mage', 'cav'], roleByUid)).toBeNull();
    expect(pillarUidOfSquad(['tank', 'sup', null], roleByUid)).toBeNull();
    expect(pillarUidOfSquad([], roleByUid)).toBeNull();
  });

  it('командовать могут только маги и атакеры', () => {
    for (const r of ['mage', 'cavalry', 'assassin', 'archer']) expect(heroCanCommand(r)).toBe(true);
    for (const r of ['tank', 'support']) expect(heroCanCommand(r)).toBe(false);
  });
});
