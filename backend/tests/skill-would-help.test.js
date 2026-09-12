const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { skillWouldHelp, chooseAction, SKILLS_FROM_ROUND } = require('../combat/actions');

// Пункт 2 плана после аудита навыков: навык поддержки, от которого сейчас нет
// пользы, ИИ героя не тратит (замер: половина чистых очищений снимала нечего,
// 30% лечений шли, когда никто не был ниже 90% HP).
const ROUND = 6;
const unit = (name, over = {}) => ({ name, role: 'cavalry', curHp: 1000, maxHp: 1000, statuses: [], ...over });
const cleanse = { slot: 2, name: 'Test Cleanse', damagePct: 0, healPct: 0, cooldown: 3, unlockLevel: 1, level: 5, behavior: { cleanse: true, teamBuff: true } };
const heal = { slot: 2, name: 'Test Heal', damagePct: 0, healPct: 20, cooldown: 3, unlockLevel: 1, level: 5, behavior: { teamHeal: true } };
const shield = { slot: 2, name: 'Test Shield', damagePct: 0, healPct: 0, cooldown: 3, unlockLevel: 1, level: 5, behavior: { shield: true, teamBuff: true } };
const strike = { slot: 1, name: 'Test Strike', damagePct: 200, cooldown: 2, unlockLevel: 1, level: 5 };

describe('польза навыка поддержки', () => {
  it('ударный навык полезен всегда', () => {
    const me = unit('Me');
    assert.equal(skillWouldHelp(me, [me], strike, ROUND), true);
  });

  it('очищение: без дебаффов — бесполезно, с дебаффом — полезно', () => {
    const me = unit('Me'); const ally = unit('Ally');
    assert.equal(skillWouldHelp(me, [me, ally], cleanse, ROUND), false);
    ally.statuses.push({ type: 'bleed', expiresRound: ROUND + 2 });
    assert.equal(skillWouldHelp(me, [me, ally], cleanse, ROUND), true);
  });

  it('лечение: все здоровы — бесполезно, раненый есть — полезно', () => {
    const me = unit('Me'); const ally = unit('Ally');
    assert.equal(skillWouldHelp(me, [me, ally], heal, ROUND), false);
    ally.curHp = 600;
    assert.equal(skillWouldHelp(me, [me, ally], heal, ROUND), true);
  });

  it('щит, который ещё висит на всех, — бесполезен', () => {
    const on = () => [{ type: 'shield', expiresRound: ROUND + 3 }];
    const me = unit('Me', { statuses: on() }); const ally = unit('Ally', { statuses: on() });
    assert.equal(skillWouldHelp(me, [me, ally], shield, ROUND), false);
    ally.statuses = [];
    assert.equal(skillWouldHelp(me, [me, ally], shield, ROUND), true);
  });

  it('бесполезный навык не тратит перезарядку — герой бьёт', () => {
    const me = unit('Me', { level: 40, rage: 0, skills: [cleanse], cds: { 1: 0, 2: 0, 3: 0, 4: 0 } });
    const round = Math.max(SKILLS_FROM_ROUND, ROUND);
    const a = chooseAction(me, { round, isUseful: (s) => skillWouldHelp(me, [me], s, round) }, () => 0.5);
    assert.equal(a.type, 'attack');
    assert.equal(me.cds[2], 0, 'перезарядка не потрачена');
  });
});
