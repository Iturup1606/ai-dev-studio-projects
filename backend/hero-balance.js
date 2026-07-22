/**
 * Per-hero combat tuning — small multipliers to correct outliers without rewriting stats.
 * Values stay close to 1.0 so roster power curve remains intact.
 */

const DEFAULT_MODS = Object.freeze({
  damageMult: 1,
  hpMult: 1,
  healMult: 1,
});

/** @type {Record<string, Partial<typeof DEFAULT_MODS>>} */
const HERO_BALANCE_MODS = {
  // Commons — archer underperformed, brawler slightly behind healers in 1v1.
  ash_village_archer: { damageMult: 1.12 },
  graveyard_brawler: { damageMult: 1.06 },

  // Legendary underperformers — mostly buff-only kits with no damage in config.
  bloodglass_chronomancer: { damageMult: 1.16 },
  grave_king_malachar: { damageMult: 1.15 },
  ironblood_marshal: { damageMult: 1.18 },
  frostmourne_empress: { damageMult: 1.14 },
  infernal_war_god: { damageMult: 1.06 },

  // Legendary overperformers in solo — heavy self-sustain.
  dragonblood_warden: { healMult: 0.82, hpMult: 0.96 },
  moon_crown_valkyrie: { healMult: 0.88 },
  lord_veyr_the_crimson: { healMult: 0.85 },

  // Common / uncommon healers — dampen solo sustain.
  candle_acolyte: { healMult: 0.88 },
  blood_candle_sister: { healMult: 0.9 },
  bloodline_militia_spearman: { healMult: 0.93 },

  // Статические выбросы урона vs peers редкости (аудит 20.07): eff-атака выше
  // своей ступени на 20–29% — прижимаем к кривой, не трогая базовые статы.
  grave_mist_adept: { damageMult: 0.78 },   // uncommon, бил как rare-маг (+29%)
  ashchain_pyromancer: { damageMult: 0.79 }, // рекорд эпиков (+27%)
  velvet_blood_oracle: { damageMult: 0.84 }, // +20% к peers
};

function getHeroBalanceMods(templateId) {
  const patch = HERO_BALANCE_MODS[templateId] || {};
  return {
    damageMult: patch.damageMult ?? DEFAULT_MODS.damageMult,
    hpMult: patch.hpMult ?? DEFAULT_MODS.hpMult,
    healMult: patch.healMult ?? DEFAULT_MODS.healMult,
  };
}

module.exports = {
  DEFAULT_MODS,
  HERO_BALANCE_MODS,
  getHeroBalanceMods,
};
