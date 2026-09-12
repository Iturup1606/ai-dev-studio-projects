const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { resolveSkillFx } = require('../battle-effects');
const { heroes } = require('../../shared/heroes-config.json');

// Стихия удара, которую рисует реплей (fxType из лога). Раньше она угадывалась
// по подстрокам имени и описания: «twice» давал лёд, «Slash/Bash» — огонь,
// атакующее «Blessing of Light» — круг лечения.
const skillByName = (name) => heroes.flatMap((h) => h.skills).find((s) => s.name === name);
const fxOf = (name, kind = 'power') => {
  const s = skillByName(name);
  assert.ok(s, `нет навыка ${name}`);
  return resolveSkillFx(s.name, kind, kind, s).groundFx;
};

describe('fx навыков каталога', () => {
  it('«twice» в описании — не лёд', () => {
    assert.equal(fxOf('Hellstorm', 'aoe'), 'fire');
    assert.equal(fxOf('Everflame Cataclysm', 'aoe'), 'fire');
    assert.notEqual(fxOf('Heaven’s Verdict', 'aoe'), 'ice');
    assert.notEqual(fxOf('Meteor Storm', 'aoe'), 'ice');
  });
  it('Slash / Bash / Smash — не огонь', () => {
    for (const n of ['Bloody Slash', 'Desert Slash', 'Shield Bash', 'Tide Bash', 'Hammer Smash']) {
      assert.notEqual(fxOf(n), 'fire', n);
    }
  });
  it('атакующий навык не рисуется лечением', () => {
    assert.notEqual(fxOf('Blessing of Light', 'aoe'), 'heal');
  });
  it('механика раньше имени: ожог — огонь, заморозка — лёд, иссушение — яд', () => {
    for (const h of heroes) {
      for (const s of h.skills) {
        const b = s.behavior || {};
        if (s.passive || !(s.damagePct > 0)) continue;
        const kind = b.aoe ? 'aoe' : 'power';
        const fx = resolveSkillFx(s.name, kind, kind, s).groundFx;
        if (b.burn) assert.equal(fx, 'fire', `${h.heroId} ${s.name}`);
        else if (b.freeze) assert.equal(fx, 'ice', `${h.heroId} ${s.name}`);
        else if (b.wither) assert.equal(fx, 'poison', `${h.heroId} ${s.name}`);
        assert.notEqual(fx, 'heal', `${h.heroId} ${s.name}`);
      }
    }
  });
});
