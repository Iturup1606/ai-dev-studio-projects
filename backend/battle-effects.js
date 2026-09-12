/**
 * Maps skill names / action kinds to battlefield FX and status effects for battle log.
 * Catalog skills are English — keyword inference + optional skill combat fields.
 */

const STATUS_DURATIONS = {
  slow: 2,
  burn: 3,
  poison: 3,
  stun: 2,
  shield: 2,
  regen: 2,
  buff: 3,
  blind: 2,
  freeze: 1,
  curse: 2,
  silence: 2,
  mark: 3,
  taunt: 2,
  anti_heal: 2,
  evasion: 2,
  buff_crit: 2,
  dot: 3,
};

const OFFENSIVE_STATUSES = new Set([
  'burn', 'poison', 'stun', 'freeze', 'silence', 'blind', 'curse', 'slow', 'mark', 'anti_heal', 'dot',
  'bleed', 'wither', 'expose',
]);
const FRIENDLY_STATUSES = new Set(['regen', 'shield', 'buff', 'buff_crit', 'taunt', 'evasion', 'fortify', 'immune', 'vamp']);
/** CC / control that must stay on utility skills for log + FX (not converted to regen). */
const UTILITY_KEEP_STATUSES = new Set([
  'silence', 'blind', 'slow', 'mark', 'curse', 'anti_heal', 'stun', 'freeze', 'taunt', 'evasion',
]);

/** Explicit overrides — English catalog + legacy Russian names */
const SKILL_OVERRIDES = {
  // Legacy RU (kept for old saves / NPC names)
  'Ледяной Укол': { groundFx: 'ice', status: 'slow', duration: 2 },
  'Пламенный Удар': { groundFx: 'fire', status: 'burn', duration: 2 },
  'Ядовитая Стрела': { groundFx: 'poison', status: 'poison', duration: 3 },
  'Живая Вода': { groundFx: 'heal', status: 'regen', duration: 2 },
  'Стена Света': { groundFx: 'shield', status: 'shield', duration: 2 },
  'Боевой Клич': { groundFx: 'buff', status: 'buff', duration: 2 },
  'Кровавый Удар': { groundFx: 'physical', status: null, duration: 0 },

  // Reworked ex-"summon" skills — now real effects (no summon engine). Buff →
  // allies, curse/mark → the enemy target; AoE-only ones need no status here.
  'Crown of the Fallen': { groundFx: 'buff', status: 'buff', duration: 2 },
  'Legion of the Crypt': { groundFx: 'buff', status: 'buff', duration: 3 },
  'Crypt Aura': { groundFx: 'buff', status: 'buff', duration: 2 },
  'Totem of Hunger': { groundFx: 'buff', status: 'buff', duration: 2 },
  'Bone Chant': { groundFx: 'curse', status: 'curse', duration: 2 },
  'Spirit Link': { groundFx: 'curse', status: 'curse', duration: 2 },
  'Bone Servant': { groundFx: 'physical', status: 'mark', duration: 2 },

  // English catalog — support / utility (no offensive statuses)
  // Hybrid: burn on damage hits; sanitizeFx converts to regen on heal/support
  'Ember Blessing': { groundFx: 'fire', status: 'burn', duration: 2 },
  'Ember Mending': { groundFx: 'heal', status: 'regen', duration: 2 },
  'Candle Blessing': { groundFx: 'heal', status: 'regen', duration: 2 },
  'Candle Benediction': { groundFx: 'heal', status: 'regen', duration: 2 },
  'Warm Light': { groundFx: 'holy', status: 'regen', duration: 2 },
  'Purifying Glow': { groundFx: 'holy', status: 'regen', duration: 1 },
  'Hex Nest': { groundFx: 'heal', status: 'regen', duration: 2 },
  'Velvet Hex': { groundFx: 'heal', status: 'regen', duration: 2 },
  'Crown of the Deep Void': { groundFx: 'dark', status: 'regen', duration: 2 },
  'Hold the Line': { groundFx: 'shield', status: 'shield', duration: 1 },
  'Militia Stand': { groundFx: 'shield', status: 'taunt', duration: 2 },
  'Chapel Wall': { groundFx: 'shield', status: 'shield', duration: 1 },
  'Chapel Bastion': { groundFx: 'shield', status: 'taunt', duration: 2 },
  'Chapel Oath': { groundFx: 'shield', status: 'taunt', duration: 1 },
  'Infernal Pact': { groundFx: 'buff', status: 'buff', duration: 2 },
  'Rattle Hex': { groundFx: 'dark', status: 'curse', duration: 2 },
  "Widow's Web": { groundFx: 'dark', status: 'slow', duration: 1 },
  "Widow's Lull": { groundFx: 'dark', status: 'silence', duration: 2 },
  'Glacial Bind': { groundFx: 'ice', status: 'slow', duration: 2 },
  'Silk Snare': { groundFx: 'wind', status: 'slow', duration: 2 },
  'Royal Bloodbind': { groundFx: 'dark', status: 'slow', duration: 2 },
  'Blood Frenzy': { groundFx: 'physical', status: null, duration: 0 },
  'Blood Prayer': { groundFx: 'holy', status: 'regen', duration: 2 },
  'Blood Litany': { groundFx: 'holy', status: 'regen', duration: 2 },
  'Blood Totem': { groundFx: 'buff', status: 'buff', duration: 2 },
  'Blood Mirror': { groundFx: 'shield', status: 'shield', duration: 2 },
  'Blood Prophecy': { groundFx: 'arcane', status: null, duration: 0 },
  'Blood Mark Brand': { groundFx: 'dark', status: 'mark', duration: 3 },
  'War Banner of Blood': { groundFx: 'buff', status: 'buff', duration: 2 },
  'Rain of Embers': { groundFx: 'fire', status: 'burn', duration: 2 },
  'Marked Shot': { groundFx: 'physical', status: 'mark', duration: 2 },
  'Hunter Focus': { groundFx: 'buff', status: 'buff', duration: 2 },
  'Woodland Aim': { groundFx: 'buff', status: 'buff', duration: 2 },
  'Mist Apocalypse': { groundFx: 'dark', status: null, duration: 0 },
  'Mist Veil': { groundFx: 'wind', status: 'blind', duration: 1 },
  'Crimson Bastion': { groundFx: 'shield', status: 'taunt', duration: 2 },
  "Keeper's Roar": { groundFx: 'buff', status: 'taunt', duration: 2 },
  'Beast Roar': { groundFx: 'buff', status: 'taunt', duration: 2 },
  'Rift Maw': { groundFx: 'dark', status: 'taunt', duration: 1 },
  'Night Veil': { groundFx: 'wind', status: 'evasion', duration: 1 },
  'Forest Camouflage': { groundFx: 'wind', status: 'evasion', duration: 1 },
  'Silk Mirage': { groundFx: 'wind', status: 'evasion', duration: 1 },
  'Crimson Smoke': { groundFx: 'dark', status: 'evasion', duration: 1 },
  "Herald's Curse": { groundFx: 'dark', status: 'mark', duration: 3 },
  'Tide Slash': { groundFx: 'physical', status: null, duration: 0 },
  // Self-бафф (ATK + lifesteal): "Blood Marks" в desc не должно инферить mark на себя
  "Matriarch's Claim": { groundFx: 'buff', status: 'buff', duration: 2 },

  // Lightning / thunder catalog
  'Storm Charge': { groundFx: 'lightning', status: null, duration: 0 },
  'Thunder Charge': { groundFx: 'lightning', status: 'stun', duration: 1 },
  'Storm Lancer': { groundFx: 'lightning', status: null, duration: 0 },
  'Oath Gallop': { groundFx: 'buff', status: 'buff', duration: 2 },

  // Stun / turn-delay CC
  'Time Fracture': { groundFx: 'arcane', status: 'stun', duration: 1 },
  'Time Collapse': { groundFx: 'arcane', status: 'stun', duration: 1 },
  'Bloodglass Reversal': { groundFx: 'arcane', status: 'stun', duration: 1 },
  'Hourglass Bind': { groundFx: 'arcane', status: 'freeze', duration: 1 },

  // Elemental catalog fixes (name alone mis-infers storm/cleaver/rot)
  'Pale Storm': { groundFx: 'ice', status: 'slow', duration: 2 },
  'Frost Chant': { groundFx: 'ice', status: 'slow', duration: 2 },
  'Frozen Lure': { groundFx: 'ice', status: 'freeze', duration: 1 },
  'Frozen Aria': { groundFx: 'ice', status: 'buff', duration: 2 },
  'Empress Hail': { groundFx: 'ice', status: 'freeze', duration: 1 },
  'Imperial Frost': { groundFx: 'ice', status: 'freeze', duration: 1 },
  'Icebound Guard': { groundFx: 'ice', status: 'shield', duration: 2 },
  'Frost Guard': { groundFx: 'ice', status: 'shield', duration: 2 },
  'Anvil Strike': { groundFx: 'fire', status: 'burn', duration: 2 },
  'Anvil Judgment': { groundFx: 'fire', status: 'burn', duration: 2 },
  'Ash Chains': { groundFx: 'fire', status: 'burn', duration: 2 },
  'Ash Brand': { groundFx: 'fire', status: 'mark', duration: 2 },
  'Burning Chains': { groundFx: 'fire', status: 'burn', duration: 2 },
  'Pyre Surge': { groundFx: 'fire', status: 'burn', duration: 2 },
  'Hellsplitter': { groundFx: 'fire', status: 'burn', duration: 2 },
  'Hell Cleaver': { groundFx: 'fire', status: 'burn', duration: 2 },
  'Cataclysm Roar': { groundFx: 'fire', status: 'buff', duration: 2 },
  'Cinder Cleaver': { groundFx: 'fire', status: 'burn', duration: 2 },
  'Rotten Hex': { groundFx: 'poison', status: 'poison', duration: 3 },
  'Rot Cloud': { groundFx: 'poison', status: 'poison', duration: 2 },
  'Grave Whisper': { groundFx: 'poison', status: 'poison', duration: 3 },
  'Brood Bite': { groundFx: 'poison', status: 'poison', duration: 2 },
  "King's Miasma": { groundFx: 'poison', status: 'poison', duration: 3 },
};

// Английские корни — со словесной границей: «ice» ловил «twice» (все ульты
// «бьёт дважды» рисовались льдом), «ash» — «Slash/Bash/Smash» (огонь на
// ударах щитом и кровотечениях), «hell» — «shell», «shatter» — Earthshatter.
const ICE_RE = /лед|мороз|замороз|мерзлот|вьюг|снеж|холод|\bic(?:e|y)\b|frost|frozen|glaci|tundra|winter|\bhail|chill|arctic|\bsnow|blizzard|pale\s+storm/i;
const FIRE_RE = /огн|плам|изверж|дыхан|горнил|раскал|пыла|fire|ember|cinder|infernal|molten|pyre|scorch|blaze|burn|\bhell|\bash(?:en)?\b|anvil/i;
const POISON_RE = /(?<![а-яёa-z])яд|отрав|зелье смерти|poison|venom|plague|toxic|miasma|rotten|rot\s+cloud|brood/i;
const LIGHTNING_RE = /молн|гром|торнадо|гроз|элект|thunder|lightning|volt|spark|chain\s+lightning|(?<!pale\s)\bstorm\b/i;
const HEAL_RE = /исцел|живая вода|лечит|восстан|благослов|heal|blessing|benediction|litany|prayer|restor|purif/i;
const HOLY_RE = /свет|луч|ореол|небесн|священ|божеств|holy|seraph|celestial|judgment|saint|lunar|moon/i;
const SHIELD_RE = /(?<![а-яёa-z])щит|барьер|панцир|оплот|наковальн|guard|wall|armor|barrier|bulwark|bastion|stand|oath/i;
const STUN_RE = /оглуш|обездвиж|сбивает|пропуск|stun|delays?\s+(?:one\s+)?enem|delays?\s+all\s+enem|time\s+collapse|time\s+fracture/i;
const SILENCE_RE = /молчан|немот|запрет.*маг|блок.*скил|silence|lull|mute/i;
const DARK_RE = /тьм|проклят|бездн|сглаз|ночь|тенев|поглощ|void|abyss|crypt|widow|hellblade|grave.?mist|dark/i;
const BUFF_RE = /клич|ярость|прилив|усил|бафф|\+.*%|focus|tempo|fury|surge|march|banner|frenzy|pact|aim/i;
const WIND_RE = /ветер|ураган|вихр|порыв|wind|gale|gust|volley|veil|silk|web|snare/i;
const EARTH_RE = /камен|земл|скал|обвал|quake|stone|titan|crush|rupture|bone|earth|seismic|growth|bramble|thorn|root/i;
const ARCANE_RE = /аркан|магич|чар|звёзд|звезд|arcane|rune|oracle|chrono|time|glass|hourglass/i;
const PHYSICAL_RE = /удар|клинок|меч|рассеч|кровав|молот|копь|strike|slash|cleaver|blade|thrust|charge|duel|execution|swing|shot|bolt|barrage/i;
const SLOW_RE = /slow|bind|chill|freeze|snare|web|glacial|winter|domain/i;
const MARK_RE = /mark|brand|метк/i;
const CURSE_RE = /curse|hex|проклят|сглаз/i;
const TAUNT_FX_RE = /taunt|провокац|draws?\s+(slight\s+)?threat|roar|bastion|oath/i;
const EVASION_FX_RE = /evas|dodge|camouflage|mirage|smoke|veil(?!\s+rip)|night\s+veil|silk\s+mirage/i;

function skillCombatProfile(skill) {
  if (!skill || typeof skill !== 'object') return { dmg: 0, heal: 0, utility: false, hasFields: false };
  const hasFields = Object.prototype.hasOwnProperty.call(skill, 'damagePct')
    || Object.prototype.hasOwnProperty.call(skill, 'healPct');
  const dmg = Number(skill.damagePct || 0);
  const heal = Number(skill.healPct || 0);
  return {
    dmg,
    heal,
    utility: hasFields && dmg <= 0 && heal <= 0,
    hasFields,
  };
}

function isSupportLike(skill, kind, actionType) {
  if (kind === 'heal' || actionType === 'support' || actionType === 'buff') return true;
  const p = skillCombatProfile(skill);
  if (p.heal > 0 && p.dmg <= 0) return true;
  if (p.utility) return true;
  return false;
}

function inferFromName(skillName, skill = null) {
  if (!skillName && !skill) return null;
  const n = `${skillName || ''} ${skill?.desc || ''}`;
  const dmg = Number(skill?.damagePct || 0);
  const healPct = Number(skill?.healPct || 0);
  // Heal / blessing before elemental keywords (Ember Blessing, etc.). Чисто
  // атакующий навык каталога лечением не рисуем: «Blessing of Light» бьёт всех
  // клинками, а на поле был зелёный круг лечения.
  const pureDamage = skill && dmg > 0 && healPct <= 0;
  if (!pureDamage && HEAL_RE.test(n) && !/burn|poison|frost damage|fire damage/i.test(n)) {
    return { groundFx: 'heal', status: 'regen', duration: 2 };
  }
  if (dmg <= 0 && /taunt|threat|провокац/i.test(n)) {
    return { groundFx: 'shield', status: 'taunt', duration: 2 };
  }
  if (dmg <= 0 && EVASION_FX_RE.test(n)) {
    return { groundFx: 'wind', status: 'evasion', duration: 1 };
  }
  if (SHIELD_RE.test(n) && !FIRE_RE.test(n) && dmg <= 0 && !/taunt|threat/i.test(n)) {
    return { groundFx: 'shield', status: 'shield', duration: 2 };
  }
  if (ICE_RE.test(n)) {
    return {
      groundFx: 'ice',
      status: /freeze|мерзлот|ледян.*пут/i.test(n) ? 'freeze' : 'slow',
      duration: /freeze|мерзлот/i.test(n) ? 1 : 2,
    };
  }
  if (FIRE_RE.test(n)) return { groundFx: 'fire', status: 'burn', duration: 2 };
  if (POISON_RE.test(n)) return { groundFx: 'poison', status: 'poison', duration: 3 };
  if (LIGHTNING_RE.test(n)) {
    return {
      groundFx: 'lightning',
      status: STUN_RE.test(n) ? 'stun' : null,
      duration: STUN_RE.test(n) ? 2 : 0,
    };
  }
  if (HOLY_RE.test(n)) return { groundFx: 'holy', status: 'regen', duration: 2 };
  if (WIND_RE.test(n)) {
    return {
      groundFx: 'wind',
      status: SLOW_RE.test(n) ? 'slow' : null,
      duration: SLOW_RE.test(n) ? 2 : 0,
    };
  }
  if (EARTH_RE.test(n)) {
    return {
      groundFx: 'earth',
      status: STUN_RE.test(n) ? 'stun' : null,
      duration: STUN_RE.test(n) ? 2 : 0,
    };
  }
  if (ARCANE_RE.test(n)) {
    return {
      groundFx: 'arcane',
      status: STUN_RE.test(n) ? 'stun' : (SLOW_RE.test(n) ? 'slow' : null),
      duration: STUN_RE.test(n) || SLOW_RE.test(n) ? 2 : 0,
    };
  }
  if (MARK_RE.test(n)) return { groundFx: 'dark', status: 'mark', duration: 3 };
  if (CURSE_RE.test(n) && dmg <= 0) return { groundFx: 'dark', status: 'curse', duration: 2 };
  if (PHYSICAL_RE.test(n)) return { groundFx: 'physical', status: null, duration: 0 };
  if (STUN_RE.test(n)) return { groundFx: 'arcane', status: 'stun', duration: 2 };
  if (SILENCE_RE.test(n)) return { groundFx: 'dark', status: 'silence', duration: 2 };
  if (DARK_RE.test(n)) {
    return {
      groundFx: 'dark',
      status: CURSE_RE.test(n) ? 'curse' : (SILENCE_RE.test(n) ? 'silence' : null),
      duration: CURSE_RE.test(n) || SILENCE_RE.test(n) ? 2 : 0,
    };
  }
  if (BUFF_RE.test(n)) return { groundFx: 'buff', status: 'buff', duration: 2 };
  return null;
}

/**
 * Стихия удара из МЕХАНИКИ навыка каталога — раньше имени. Что навык делает,
 * то и видно: поджигает — огонь, замораживает — лёд, иссушает — яд. Статусы
 * здесь только для визуала: у навыков с behavior реальные эффекты вешает бой,
 * а fx-статус снимает catalogFx.
 */
function fxFromBehavior(skill, kind) {
  const b = skill && typeof skill === 'object' ? skill.behavior : null;
  if (!b || Number(skill.damagePct || 0) <= 0 || kind === 'heal') return null;
  if (b.burn) return { groundFx: 'fire', status: 'burn', duration: 2 };
  if (b.freeze) return { groundFx: 'ice', status: 'freeze', duration: 1 };
  if (b.wither || b.poison) return { groundFx: 'poison', status: 'poison', duration: 3 };
  return null;
}

/**
 * Стихия удара из ЯВНОГО поля навыка каталога (`skill.fx`), а не из имени
 * (пункт 5 плана после аудита навыков). Раньше визуал выводился регулярками по
 * имени: переименование навыка меняло стихию, а у старых сейвов имя навыка своё
 * (syncHeroSkillCombatStats берёт s.name из профиля), и один навык выглядел
 * по-разному у разных игроков. Поле — снимок прежнего вывода по имени, поэтому
 * картинка не изменилась. status здесь — только значок визуала: реальные
 * статусы вешает behavior, fx-статус каталожного навыка снимает catalogFx.
 */
function explicitFx(skill) {
  const f = skill && typeof skill === 'object' ? skill.fx : null;
  if (!f || typeof f !== 'object' || !f.groundFx) return null;
  return { groundFx: f.groundFx, status: f.status || null, duration: Number(f.duration) || 0 };
}

function fallbackByKind(kind, actionType) {
  if (kind === 'heal' || actionType === 'support') {
    return { groundFx: 'heal', status: 'regen', duration: 2 };
  }
  if (actionType === 'buff') {
    return { groundFx: 'buff', status: 'buff', duration: 2 };
  }
  if (kind === 'ultimate') {
    return { groundFx: 'ultimate', status: null, duration: 0 };
  }
  if (kind === 'aoe') {
    return { groundFx: 'arcane', status: null, duration: 0 };
  }
  if (kind === 'power') {
    return { groundFx: 'physical', status: null, duration: 0 };
  }
  return { groundFx: null, status: null, duration: 0 };
}

function sanitizeFxForSkill(fx, skill, kind, actionType) {
  if (!fx) return { groundFx: null, statusApply: null, statusDuration: 0 };
  if (!isSupportLike(skill, kind, actionType)) return fx;

  const p = skillCombatProfile(skill);
  let status = fx.statusApply;
  let duration = fx.statusDuration || 0;
  let groundFx = fx.groundFx;

  if (status && OFFENSIVE_STATUSES.has(status)) {
    if (p.heal > 0 || kind === 'heal' || actionType === 'support') {
      // Heal skills: convert DoT-like statuses to regen, but keep intentional CC
      if (UTILITY_KEEP_STATUSES.has(status) && status !== 'burn' && status !== 'poison' && status !== 'dot') {
        // keep silence/blind/etc. on hybrid utility heals
      } else {
        status = 'regen';
        duration = Math.max(1, duration || 2);
        if (groundFx === 'fire' || groundFx === 'poison' || groundFx === 'lightning') {
          groundFx = 'heal';
        }
      }
    } else if (UTILITY_KEEP_STATUSES.has(status)) {
      // Pure utility CC — keep status for battle log / FX icons
    } else {
      // Pure utility: keep visual, drop offensive DoT status (behavior applies real effects)
      status = null;
      duration = 0;
      if (groundFx === 'fire') groundFx = 'buff';
      if (groundFx === 'poison') groundFx = 'dark';
    }
  }

  return { groundFx, statusApply: status, statusDuration: duration };
}

/**
 * @param {string} skillName
 * @param {string} kind
 * @param {string} actionType
 * @param {object} [skill] — optional catalog skill with damagePct/healPct
 */
function resolveSkillFx(skillName, kind, actionType, skill = null) {
  let raw;
  if (skillName && SKILL_OVERRIDES[skillName]) {
    const o = SKILL_OVERRIDES[skillName];
    raw = {
      groundFx: o.groundFx,
      statusApply: o.status || null,
      statusDuration: o.duration || (o.status ? STATUS_DURATIONS[o.status] : 0) || 0,
    };
  } else {
    const inferred = fxFromBehavior(skill, kind) || explicitFx(skill) || inferFromName(skillName, skill);
    if (inferred) {
      const dur = inferred.duration || (inferred.status ? STATUS_DURATIONS[inferred.status] : 0);
      raw = {
        groundFx: inferred.groundFx,
        statusApply: inferred.status || null,
        statusDuration: dur,
      };
    } else {
      const fb = fallbackByKind(kind, actionType);
      raw = {
        groundFx: fb.groundFx,
        statusApply: fb.status || null,
        statusDuration: fb.duration || (fb.status ? STATUS_DURATIONS[fb.status] : 0) || 0,
      };
    }
  }

  return sanitizeFxForSkill(raw, skill, kind, actionType);
}

module.exports = {
  resolveSkillFx,
  inferFromName,
  fxFromBehavior,
  explicitFx,
  STATUS_DURATIONS,
  SKILL_OVERRIDES,
  OFFENSIVE_STATUSES,
  FRIENDLY_STATUSES,
  isSupportLike,
  sanitizeFxForSkill,
};
