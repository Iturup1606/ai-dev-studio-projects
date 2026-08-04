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
  // 1.9.61. Замер вскрыл главное: после перевода танков на щиты самолечение
  // стало исключительным преимуществом двух героев. У Лорда Вейра урон навыков
  // МЕНЬШЕ, чем у Velvet Hellblade (851% против 1031%), и атака ниже — а побед
  // 72% против 47%. Разница только в лечении: 70% против нуля. У Королевы то же
  // при уроне ниже, чем у Bloodglass Chronomancer.
  //
  // Правим множителем отсюда, а не процентами в каталоге: healMult в формулу
  // мощи не входит, поэтому число у владельцев этих героев не упадёт.
  lord_veyr_the_crimson: { healMult: 0.45 },
  crimson_throne_queen: { healMult: 0.45 },

  // Common / uncommon healers — dampen solo sustain.
  // 1.9.61: прежних 0.88 и 0.9 не хватало вовсе — замер дал 98% и 100% побед.
  // Лечение 147% и 173% при уроне 120% и 223% делало их неубиваемыми: бой идёт
  // до уничтожения, а убить их нечем. Прижимаем сильнее.
  candle_acolyte: { healMult: 0.42 },
  // Одного лечения ей мало: даже при ×0.15 держалась на 70% побед — у неё
  // ещё и урон выше своей редкости. Прижимаем обе стороны.
  blood_candle_sister: { healMult: 0.40, damageMult: 0.8 },
  bloodline_militia_spearman: { healMult: 0.93 },

  // Статические выбросы урона vs peers редкости (аудит 20.07): eff-атака выше
  // своей ступени на 20–29% — прижимаем к кривой, не трогая базовые статы.
  // 1.9.61: прежний срез 0.78 после перехода на бой до уничтожения увёл его в
  // 15% побед — теперь он, наоборот, отстающий.
  grave_mist_adept: { damageMult: 1.25 },
  ashchain_pyromancer: { damageMult: 1.15 }, // тот же случай, что у grave_mist_adept
  velvet_blood_oracle: { damageMult: 1.0 },  // срез снят: под добиванием он не выброс
  // Отстающие после перехода на бой до уничтожения (замер 1.9.61).
  plague_hex_witch: { damageMult: 1.5 },
  bone_choir_necromancer: { damageMult: 1.4 },
  crimson_rune_seer: { damageMult: 1.35 },
  pale_frost_shaman: { damageMult: 1.35 },
  rust_guard_recruit: { damageMult: 1.4 },
  red_anvil_veteran: { damageMult: 1.4 },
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
