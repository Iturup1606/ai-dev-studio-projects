const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { heroes } = require('../../shared/heroes-config.json');

// Решения владельца (2026-09-12): сначала «в одном навыке 4 способности и более
// не должно быть» (Несотворение било, оглушало, иссушало и проклинало разом), затем
// «наносит небольшой урон и накладывает кровотечение на 3 хода, а у некоторых —
// то снимает дебаффы, то исцеление, то защита»: не больше ДВУХ способностей.
// Где их было больше, стихия важнее оглушения (ответ владельца).
// Способность — урон, лечение и каждый эффект. Охват («по всем», «рядом»,
// «дважды», «на весь отряд», «слабейшего») — это кого задевает навык, а не
// отдельная способность.
// preferHighAtk — выбор цели («самый опасный враг»), а не отдельная способность,
// как и preferLowHp (2026-09-13: Сон Soulbinder по самому опасному).
const SCOPE = new Set(['aoe', 'splash', 'preferLowHp', 'preferHighAtk', 'extraAttack', 'teamHeal', 'teamBuff', 'allyTwo', 'guardBelow']);

describe('в навыке не больше двух способностей', () => {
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
        assert.ok(abilities.length <= 2, `${s.name}: ${abilities.length} способностей — ${abilities.join(', ')}`);
      }
    });
  }
});
