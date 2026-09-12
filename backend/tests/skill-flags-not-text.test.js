const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { resolveSkillFx } = require('../battle-effects');
const { utilityTargetScope, utilityDebuffIsAoe } = require('../combat/actions');
const { isAoeSkill } = require('../skill-behavior');
const heroesConfig = require('../../shared/heroes-config.json');

// Пункт 5 плана после аудита навыков: у навыков каталога механику и стихию
// удара решают явные поля (behavior, fx), а не слова в имени и описании.
// Регулярки по тексту остаются только навыкам без каталожного behavior.

describe('навык каталога: флаги вместо текста', () => {
  it('стихия удара берётся из fx, даже если имя в сейве устарело', () => {
    const skill = { slot: 1, name: 'Frost Cleave', damagePct: 200, behavior: { bleed: true }, fx: { groundFx: 'lightning' } };
    assert.equal(resolveSkillFx('Frost Cleave', 'power', 'power', skill).groundFx, 'lightning');
    assert.equal(resolveSkillFx('Old Fire Slash', 'power', 'power', skill).groundFx, 'lightning');
  });

  it('стихия из механики (поджог) сильнее поля fx', () => {
    const skill = { slot: 1, name: 'Ice Burn', damagePct: 200, behavior: { burn: true }, fx: { groundFx: 'ice' } };
    assert.equal(resolveSkillFx('Ice Burn', 'power', 'power', skill).groundFx, 'fire');
  });

  it('у каждого ударного навыка каталога без стихии из механики есть fx', () => {
    const missing = [];
    for (const h of heroesConfig.heroes) for (const s of h.skills) {
      if (s.passive || !(Number(s.damagePct) > 0)) continue;
      const b = s.behavior || {};
      if (b.burn || b.freeze || b.wither || b.poison) continue;
      const g = resolveSkillFx(s.name, 'power', 'power', s).groundFx;
      if (!s.fx && g && g !== 'physical') missing.push(`${h.heroId}.${s.slot} ${s.name} → ${g}`);
    }
    assert.deepEqual(missing, [], 'стихия выводится из имени, а не из поля fx');
  });

  it('слово «ally» в описании не расширяет охват навыка каталога', () => {
    const skill = { slot: 2, name: 'Rally Ward', desc: 'Shields himself and his ally.', damagePct: 0, behavior: { shield: true } };
    assert.equal(utilityTargetScope(skill, 'cavalry'), 'selfOrTeam');
    assert.equal(utilityTargetScope({ ...skill, behavior: { shield: true, teamBuff: true } }, 'cavalry'), 'team');
  });

  it('«all enemies» в описании не делает контроль массовым — только флаг aoe', () => {
    const skill = { slot: 2, name: 'Frost Web', desc: 'Slows all enemies.', damagePct: 0, behavior: { slow: true } };
    assert.equal(utilityDebuffIsAoe(skill), false);
    assert.equal(utilityDebuffIsAoe({ ...skill, behavior: { slow: true, aoe: true } }), true);
    assert.equal(isAoeSkill({ slot: 1, name: 'Storm', desc: 'Hits all enemies.', damagePct: 150, behavior: { bleed: true } }), false);
  });

  it('навык без каталожного behavior (монстр) по-прежнему читается по тексту', () => {
    const monster = { slot: 2, name: 'Frost Web', desc: 'Slows all enemies.', damagePct: 0 };
    assert.equal(utilityDebuffIsAoe(monster), true);
    assert.equal(utilityTargetScope({ slot: 2, name: 'Pack Howl', desc: 'Empowers all allies.', damagePct: 0 }, 'cavalry'), 'team');
  });
});
