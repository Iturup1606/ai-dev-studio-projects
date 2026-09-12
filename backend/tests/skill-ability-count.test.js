const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { heroes } = require('../../shared/heroes-config.json');

// Решение владельца (2026-09-12): «в одном навыке 4 способности и более не
// должно быть» — Несотворение било, оглушало, иссушало и проклинало разом.
// Способность — урон, лечение и каждый эффект. Охват («по всем», «рядом»,
// «дважды», «на весь отряд», «слабейшего») — это кого задевает навык, а не
// отдельная способность.
const SCOPE = new Set(['aoe', 'splash', 'preferLowHp', 'extraAttack', 'teamHeal', 'teamBuff', 'allyTwo', 'guardBelow']);

describe('в навыке не больше трёх способностей', () => {
  for (const h of heroes) {
    it(h.heroId, () => {
      for (const s of h.skills) {
        if (s.passive) continue;
        const b = s.behavior || {};
        const abilities = [
          ...(s.damagePct > 0 ? ['урон'] : []),
          ...(s.healPct > 0 ? ['лечение'] : []),
          ...Object.keys(b).filter((k) => b[k] && !SCOPE.has(k)),
        ];
        assert.ok(abilities.length <= 3, `${s.name}: ${abilities.length} способностей — ${abilities.join(', ')}`);
      }
    });
  }
});
