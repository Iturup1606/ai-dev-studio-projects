const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { simulateBattle } = require('../combat-engine');
const heroesConfig = require('../../shared/heroes-config.json');

// Владелец 13.09: «смотри, чтоб AoE били всех, а не одного или двух».
// Каждый навык каталога с флагом aoe — и обычный, и ульта от ярости — на каждом
// касте задевает ВСЕХ живых врагов (промах тоже считается: удар по цели был).
// Рикошеты (isSplash) не в счёт — это не удар по всем.
describe('AoE-навыки бьют всех врагов', () => {
  const aoeSkills = [];
  for (const h of heroesConfig.heroes) {
    for (const s of h.skills) if (!s.passive && s.behavior?.aoe) aoeSkills.push({ hero: h, skill: s });
  }

  it('в каталоге есть AoE-навыки', () => {
    assert.ok(aoeSkills.length >= 20, `AoE-навыков: ${aoeSkills.length}`);
  });

  it('каждый каст каждого AoE-навыка задевает всех трёх врагов', () => {
    const problems = [];
    for (const { hero: h, skill: s } of aoeSkills) {
      const caster = {
        name: 'Caster', role: h.combatRole, rarity: h.rarity, level: 40,
        stats: { str: 120, int: 120, sta: 60, agi: 60, acc: 200 }, maxHp: 900000,
        skills: h.skills.filter((x) => !x.passive).map((x) => ({ ...x, level: 5 })),
      };
      // Толстые враги: живы весь бой, чтобы каждый каст видел троих.
      const foes = [1, 2, 3].map((i) => ({
        name: `Foe${i}`, role: 'cavalry', level: 40,
        stats: { str: 20, int: 5, sta: 40, agi: 1, acc: 10 }, maxHp: 900000, skills: [],
      }));
      const r = simulateBattle([caster], foes, null, { seed: `aoe-all-${h.heroId}-${s.slot}`, maxRounds: 24, useCurrentHp: true });
      const casts = {};
      for (const e of r.log) {
        if (e.attacker !== 'Caster' || e.skillName !== s.name || e.isSplash) continue;
        if (!(e.damage > 0 || e.kind === 'dodge')) continue;
        (casts[e.round] = casts[e.round] || new Set()).add(e.target);
      }
      const sizes = Object.values(casts).map((x) => x.size);
      if (!sizes.length) problems.push(`${h.heroId}.${s.slot} ${s.name}: ни одного каста за 24 раунда`);
      else if (Math.min(...sizes) < 3) problems.push(`${h.heroId}.${s.slot} ${s.name}: целей за каст ${JSON.stringify(sizes)}`);
    }
    assert.deepEqual(problems, []);
  });
});
