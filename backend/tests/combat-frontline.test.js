// «Бьют того, кто в центре» (1.9.21, правило владельца).
//
// Жалоба: «в бою всегда стоит в центре танк и все его первым бьют, если стоит
// другой — бьют его; если в составе есть танк, он автоматически встаёт в центр».
// Так рисовал экран боя (BattleScene двигал танка в средний слот), но сервер о
// строе не знал: ближники били танка лишь по весу агро, а маг, лучник и ассасин
// целились в самого мягкого бойца тыла. Игрок видел танка по центру и удары мимо.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { pickTarget } = require('../combat-engine');

const mk = (name, role, hp = 1000, sta = 100) => ({
  name, role, side: 'B', curHp: hp, maxHp: hp,
  stats: { str: 100, int: 100, sta, agi: 100, acc: 100 },
});
const rng = () => 0.5;
const attacker = (role) => ({ role, side: 'A', name: `atk_${role}`, stats: {} });

describe('центр строя принимает удар', () => {
  it('танк в составе — цель для ЛЮБОЙ роли, включая стрелков', () => {
    const tank = mk('Танк', 'tank', 5000, 300);
    const enemies = [mk('Маг', 'mage', 800, 40), tank, mk('Лучник', 'archer', 700, 45)];
    for (const role of ['melee', 'cavalry', 'support', 'mage', 'archer', 'assassin']) {
      assert.equal(pickTarget(attacker(role), enemies, null, rng, 1), tank,
        `${role} обязан бить танка, пока тот жив`);
    }
  });

  it('порядок в отряде не важен — танк встаёт в центр сам', () => {
    const tank = mk('Танк', 'tank');
    for (const enemies of [
      [tank, mk('Маг', 'mage'), mk('Лучник', 'archer')],
      [mk('Маг', 'mage'), mk('Лучник', 'archer'), tank],
      [mk('Маг', 'mage'), tank, mk('Лучник', 'archer')],
    ]) {
      assert.equal(pickTarget(attacker('archer'), enemies, null, rng, 1), tank);
    }
  });

  it('танка нет — бьют того, кто стоит в центре', () => {
    // Раскладка боя: живые смыкают ряды и центрируются, центр — средний из них.
    const mage = mk('Маг', 'mage', 800, 40);
    const archer = mk('Лучник', 'archer', 900, 50);
    const cav = mk('Всадник', 'cavalry', 1200, 90);
    assert.equal(pickTarget(attacker('melee'), [mage, archer, cav], null, rng, 1), archer,
      'из троих центр — второй');
    assert.equal(pickTarget(attacker('mage'), [mage, archer], null, rng, 1), archer,
      'из двоих центр — второй, даже если первый мягче');
    assert.equal(pickTarget(attacker('assassin'), [mage], null, rng, 1), mage,
      'один боец — он же центр');
  });

  it('танк пал — центр занимает следующий, а не «самый мягкий»', () => {
    const tank = mk('Танк', 'tank', 5000, 300);
    const mage = mk('Маг', 'mage', 800, 40);
    const archer = mk('Лучник', 'archer', 900, 50);
    const enemies = [mage, tank, archer];
    assert.equal(pickTarget(attacker('archer'), enemies, null, rng, 1), tank);
    tank.curHp = 0;
    assert.equal(pickTarget(attacker('archer'), enemies, null, rng, 1), archer,
      'после падения танка центром становится второй из живых');
  });

  it('двое танков — в центре тот, кто крепче держится', () => {
    const hurt = mk('Танк ранен', 'tank', 5000);
    const fresh = mk('Танк свеж', 'tank', 5000);
    hurt.curHp = 500;
    assert.equal(pickTarget(attacker('melee'), [hurt, fresh], null, rng, 1), fresh);
  });

  it('провокация по-прежнему сильнее строя', () => {
    const tank = mk('Танк', 'tank', 5000, 300);
    const bait = mk('Приманка', 'mage', 600, 30);
    bait.statuses = [{ type: 'taunt', expiresRound: 5, power: 1 }];
    const got = pickTarget(attacker('melee'), [tank, bait], null, rng, 1);
    assert.equal(got.name, 'Приманка', 'провокация уводит удар с центра');
  });

  it('ручной фокус игрока по-прежнему работает', () => {
    const tank = mk('Танк', 'tank', 5000, 300);
    const mage = mk('Маг', 'mage', 800, 40);
    assert.equal(pickTarget(attacker('archer'), [tank, mage], 'Маг', rng, 1), mage);
    // …но только для стороны игрока: ИИ фокус не получает.
    const ai = { role: 'archer', side: 'B', name: 'ai', stats: {} };
    assert.equal(pickTarget(ai, [tank, mage], 'Маг', rng, 1), tank);
  });

  it('выбор цели детерминирован — не зависит от случайности', () => {
    const enemies = [mk('Маг', 'mage'), mk('Танк', 'tank'), mk('Лучник', 'archer')];
    const first = pickTarget(attacker('melee'), enemies, null, () => 0.01, 1);
    for (const roll of [0.2, 0.5, 0.75, 0.99]) {
      assert.equal(pickTarget(attacker('melee'), enemies, null, () => roll, 1), first);
    }
  });
});
