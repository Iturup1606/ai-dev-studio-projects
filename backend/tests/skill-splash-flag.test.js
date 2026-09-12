// Рикошет навыка (5-й уровень: удар задевает вторую цель вдвое слабее) идёт в
// логе тем же именем навыка. Без пометки игрок видел мелкие цифры и считал, что
// прокачка не работает (жалоба 2026-09). Рикошет помечен isSplash, основной
// удар — нет; на 4-м уровне рикошета нет вовсе.
const test = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');

function unit(name, side, { level = 5, hp = 400000 } = {}) {
  return {
    name, templateId: `t_${name}`, combatantId: `${side}-${name}`, role: 'attacker', element: 'fire', level: 40,
    rarity: 'legendary', stats: { str: 900, int: 100, sta: 300, agi: 100, acc: 100 }, maxHp: hp, side,
    skills: [{ slot: 1, name: 'Test Slash', damagePct: 230, cooldown: 3, level, behavior: {} }],
  };
}

function splashEvents(level) {
  const res = simulateBattle(
    [unit('hero', 'A', { level })],
    [unit('d1', 'B', { level: 0 }), unit('d2', 'B', { level: 0 })],
    null,
    { seed: `splash-${level}`, maxRounds: 8 },
  );
  const mine = res.log.filter((e) => e.skillName === 'Test Slash' && e.damage > 0);
  return { mine, splash: mine.filter((e) => e.isSplash), main: mine.filter((e) => !e.isSplash) };
}

test('5-й уровень: рикошет по второй цели помечен isSplash, основной удар — нет', () => {
  const { main, splash } = splashEvents(5);
  assert.ok(main.length > 0, 'навык бил');
  assert.ok(splash.length > 0, 'на 5-м уровне есть рикошет');
  const avgMain = main.reduce((s, e) => s + e.damage, 0) / main.length;
  const avgSplash = splash.reduce((s, e) => s + e.damage, 0) / splash.length;
  assert.ok(avgSplash < avgMain * 0.8, `рикошет слабее основного удара (${avgSplash} vs ${avgMain})`);
});

test('4-й уровень: рикошета нет, пометок нет', () => {
  const { splash, mine } = splashEvents(4);
  assert.ok(mine.length > 0);
  assert.equal(splash.length, 0);
});
