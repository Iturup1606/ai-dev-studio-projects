/**
 * Battle FX + status icon metadata — mirrors backend/battle-effects.js
 */

const FX_BASE = '/images/battle-fx';
export const FX_VER = '4';

export const ACTION_ICONS = {
  attack: `${FX_BASE}/action-attack.png?v=${FX_VER}`,
  skill: `${FX_BASE}/action-skill.png?v=${FX_VER}`,
  heal: `${FX_BASE}/action-heal.png?v=${FX_VER}`,
};

export const STATUS_META = {
  slow:   { icon: '❄️', label: 'Замедление', color: '#7ec8e8', isDebuff: true },
  burn:   { icon: '🔥', label: 'Поджог', color: '#ff6b35', isDebuff: true },
  poison: { icon: '☠️', label: 'Яд', color: '#6fcf97', isDebuff: true },
  stun:   { icon: '💫', label: 'Оглушение', color: '#ffd93d', isDebuff: true },
  shield: { icon: '🛡️', label: 'Щит', color: '#6eb5ff', isDebuff: false },
  regen:  { icon: '💚', label: 'Исцеление', color: '#6fcf97', isDebuff: false },
  buff:   { icon: '⚡', label: 'Усиление', color: '#f6cd5f', isDebuff: false },
  blind:  { icon: '🌑', label: 'Ослепление', color: '#9aa3ad', isDebuff: true },
  silence:{ icon: '🚫', label: 'Молчание', color: '#e85d5d', isDebuff: true },
  freeze: { icon: '🧊', label: 'Заморозка', color: '#a8d8ff', isDebuff: true },
  curse:  { icon: '💜', label: 'Проклятие', color: '#b57bff', isDebuff: true },
};

export const GROUND_FX_CLASS = {
  ice: 'battle-fx--ice',
  fire: 'battle-fx--fire',
  poison: 'battle-fx--poison',
  lightning: 'battle-fx--lightning',
  heal: 'battle-fx--heal',
  shield: 'battle-fx--shield',
  dark: 'battle-fx--dark',
  arcane: 'battle-fx--arcane',
  physical: 'battle-fx--physical',
  buff: 'battle-fx--buff',
  ultimate: 'battle-fx--ultimate',
  holy: 'battle-fx--holy',
  wind: 'battle-fx--wind',
  earth: 'battle-fx--earth',
};

export const GROUND_FX_PATCH = {
  ice: `${FX_BASE}/ice-patch.png?v=${FX_VER}`,
  fire: `${FX_BASE}/fire-patch.png?v=${FX_VER}`,
  poison: `${FX_BASE}/poison-patch.png?v=${FX_VER}`,
  lightning: `${FX_BASE}/lightning-patch.png?v=${FX_VER}`,
  heal: `${FX_BASE}/heal-patch.png?v=${FX_VER}`,
  shield: `${FX_BASE}/shield-patch.png?v=${FX_VER}`,
  dark: `${FX_BASE}/dark-patch.png?v=${FX_VER}`,
  arcane: `${FX_BASE}/arcane-patch.png?v=${FX_VER}`,
  physical: `${FX_BASE}/physical-patch.png?v=${FX_VER}`,
  buff: `${FX_BASE}/buff-patch.png?v=${FX_VER}`,
  ultimate: `${FX_BASE}/ultimate-patch.png?v=${FX_VER}`,
  holy: `${FX_BASE}/holy-patch.png?v=${FX_VER}`,
  wind: `${FX_BASE}/wind-patch.png?v=${FX_VER}`,
  earth: `${FX_BASE}/earth-patch.png?v=${FX_VER}`,
};

export const PROJECTILE_FX = {
  ice: `${FX_BASE}/proj-ice-bolt.png?v=${FX_VER}`,
  fire: `${FX_BASE}/proj-fire.png?v=${FX_VER}`,
  lightning: `${FX_BASE}/proj-lightning.png?v=${FX_VER}`,
};

export const WEAPON_PROJECTILES = {
  axe: `${FX_BASE}/proj-axe.png?v=${FX_VER}`,
  hammer: `${FX_BASE}/proj-hammer.png?v=${FX_VER}`,
  'ice-bolt': `${FX_BASE}/proj-ice-bolt.png?v=${FX_VER}`,
};

export const GROUND_CRACK_IMG = `${FX_BASE}/ground-crack.png?v=${FX_VER}`;
export const IMPACT_SLAM_IMG = `${FX_BASE}/impact-slam.png?v=${FX_VER}`;

export const IMPACT_FX = {
  ice: `${FX_BASE}/impact-ice.png?v=${FX_VER}`,
  fire: `${FX_BASE}/impact-fire.png?v=${FX_VER}`,
  lightning: `${FX_BASE}/impact-lightning.png?v=${FX_VER}`,
  physical: `${FX_BASE}/impact-physical.png?v=${FX_VER}`,
  arcane: `${FX_BASE}/impact-arcane.png?v=${FX_VER}`,
  ultimate: `${FX_BASE}/impact-ultimate.png?v=${FX_VER}`,
  dark: `${FX_BASE}/impact-arcane.png?v=${FX_VER}`,
  poison: `${FX_BASE}/impact-physical.png?v=${FX_VER}`,
  heal: `${FX_BASE}/impact-ice.png?v=${FX_VER}`,
  shield: `${FX_BASE}/impact-arcane.png?v=${FX_VER}`,
  buff: `${FX_BASE}/impact-fire.png?v=${FX_VER}`,
  holy: `${FX_BASE}/impact-ice.png?v=${FX_VER}`,
  wind: `${FX_BASE}/impact-lightning.png?v=${FX_VER}`,
  earth: `${FX_BASE}/impact-physical.png?v=${FX_VER}`,
};

export const SLASH_ARC_IMG = `${FX_BASE}/slash-arc.png?v=${FX_VER}`;

export function statusIconSrc(type) {
  return `${FX_BASE}/status-${type}.png?v=${FX_VER}`;
}

export function fxAssetSrc(path) {
  return `${path}${path.includes('?') ? '&' : '?'}v=${FX_VER}`;
}

/** FX types that fly a live CSS/SVG projectile from attacker to target */
export const PROJECTILE_TYPES = new Set([
  'ice', 'fire', 'lightning', 'arcane', 'dark', 'holy', 'poison', 'wind',
  'arrow', 'ice-bolt', 'axe', 'hammer', 'sword',
]);

/** Melee / weapon throws use crack + slam impact */
export const CRACK_FX_TYPES = new Set(['physical', 'earth', 'ultimate']);

const AXE_RE = /топор|рассеч|кровав|секущ|axe|cleaver|chop/i;
const SWORD_RE = /клинок|меч|сабл|клинков|руб|sword|blade|duel|slash|thrust/i;
const HAMMER_RE = /молот|камен|земл|землетряс|обвал|hammer|quake|rupture|crush|titan/i;
const BOW_RE = /стрел|лук|выстрел|метк|сокол|смертельн.*точн|вихрь.*стрел|arrow|bolt|volley|pierc|ranger|hunter/i;
const MULTI_ARROW_RE = /вихрь.*стрел|смертельн.*точн|три.*выстрел|volley|flurry|orbit|choir|brood/i;

const MAGE_CLASSES = new Set(['маг', 'mage']);
const ARCHER_CLASSES = new Set(['лучник', 'archer']);
const MELEE_CLASSES = new Set(['танк', 'атакер', 'универсал', 'ассасин', 'tank', 'attacker', 'assassin', 'melee']);
const CAVALRY_CLASSES = new Set(['конница', 'cavalry']);

function vfxResult(projectile, opts = {}) {
  return {
    projectile,
    live: !!projectile,
    crack: false,
    impact: projectile || 'physical',
    weapon: false,
    multi: 1,
    ...opts,
  };
}

function hashString(input) {
  const str = String(input || '');
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function enrichSkillProfile(skillName, heroClass, base = {}) {
  const sig = hashString(`${skillName || ''}:${heroClass || ''}`);
  const hueShift = (sig % 41) - 20;
  const intensity = 0.9 + ((sig % 5) * 0.08);
  const scale = 0.95 + (((sig >> 3) % 6) * 0.06);
  const out = { ...base, hueShift, intensity, scale };
  if ((out.multi || 1) <= 1 && /volley|flurry|choir|brood|orbit|pulse|storm|rain|totem|chorus/i.test(skillName || '')) {
    out.multi = 2 + ((sig >> 7) % 3);
  }
  return out;
}

/**
 * Класс героя → снаряд для базовой атаки без явного скилла.
 */
export function resolveClassVfx(heroClass, fxType, kind) {
  if (ARCHER_CLASSES.has(heroClass)) {
    return vfxResult('arrow', { impact: fxType === 'poison' ? 'poison' : 'physical', weapon: true });
  }
  if (MAGE_CLASSES.has(heroClass)) {
    const orb = fxType && PROJECTILE_TYPES.has(fxType) ? fxType : 'arcane';
    if (orb === 'physical' || orb === 'earth') return vfxResult('arcane', { impact: 'arcane' });
    return vfxResult(orb === 'ice' ? 'ice-bolt' : orb, { impact: orb === 'ice-bolt' ? 'ice' : orb });
  }
  if (CAVALRY_CLASSES.has(heroClass)) {
    if (kind === 'power') return vfxResult('sword', { crack: false, impact: 'physical', weapon: true });
    return vfxResult(null, { impact: 'physical' });
  }
  if (MELEE_CLASSES.has(heroClass)) {
    if (kind === 'power') return vfxResult('axe', { crack: true, impact: 'slam', weapon: true });
    return vfxResult(null, { impact: 'physical' });
  }
  return vfxResult(null, { impact: fxType || 'physical' });
}

/**
 * Кинематика удара: live-снаряд (топор/стрела/орб), трещина земли, тип вспышки.
 */
export function resolveWeaponVfx(skillName, fxType, kind, heroClass) {
  const name = skillName || '';
  const lower = name.toLowerCase();
  const fireRain = /rain|meteor|cataclysm|eruption|infernal|огненн.*дожд|падающ/i.test(lower);
  const iceRush = /frost|ice|glacial|icebrand|frozen|лед|мороз|вьюг/i.test(lower);

  if (fxType === 'ice' || ICE_RE.test(name)) {
    return enrichSkillProfile(skillName, heroClass, vfxResult('ice-bolt', {
      impact: 'ice',
      weapon: true,
      pattern: iceRush ? 'ice-rush' : 'ice-bolt',
      line: iceRush ? 'ice' : null,
    }));
  }
  if (fxType === 'fire' || FIRE_RE.test(name)) {
    return enrichSkillProfile(skillName, heroClass, vfxResult('fire', {
      impact: 'fire',
      pattern: fireRain ? 'fire-rain' : 'firebolt',
      rain: fireRain ? 'fire' : null,
      multi: fireRain ? 4 : 1,
    }));
  }
  if (fxType === 'lightning' || LIGHTNING_RE.test(name)) {
    return enrichSkillProfile(skillName, heroClass, vfxResult('lightning', {
      impact: 'lightning',
      pattern: /chain|fracture|collapse|storm/i.test(lower) ? 'chain-arc' : 'bolt',
      multi: /chain|storm/i.test(lower) ? 3 : 1,
    }));
  }
  if (fxType === 'arcane' || /аркан|магич|звёзд|звезд|взрыв/i.test(name)) {
    return enrichSkillProfile(skillName, heroClass, vfxResult('arcane', {
      impact: 'arcane',
      pattern: /time|chrono|glass|rune|oracle|prophecy/i.test(lower) ? 'sigil' : 'orb',
    }));
  }
  if (fxType === 'dark' || DARK_RE.test(name)) {
    return enrichSkillProfile(skillName, heroClass, vfxResult('dark', {
      impact: 'dark',
      pattern: /void|abyss|crypt|widow|grave|blood/i.test(lower) ? 'rift' : 'orb',
    }));
  }
  if (fxType === 'holy' || (HOLY_RE.test(name) && !HEAL_RE.test(name))) {
    return enrichSkillProfile(skillName, heroClass, vfxResult('holy', {
      impact: 'holy',
      pattern: /lunar|moon|seraph|celestial|judgment/i.test(lower) ? 'halo-burst' : 'ray',
    }));
  }
  if (fxType === 'poison' || POISON_RE.test(name)) {
    if (BOW_RE.test(name)) {
      return enrichSkillProfile(skillName, heroClass, vfxResult('arrow', { impact: 'poison', weapon: true, pattern: 'venom-arrow' }));
    }
    return enrichSkillProfile(skillName, heroClass, vfxResult('poison', { impact: 'poison', pattern: 'venom-cloud' }));
  }
  if (BOW_RE.test(name)) {
    const multi = MULTI_ARROW_RE.test(name) ? (name.includes('Вихрь') ? 5 : 3) : 1;
    const impact = fxType === 'poison' || POISON_RE.test(name) ? 'poison' : 'physical';
    return enrichSkillProfile(skillName, heroClass, vfxResult('arrow', { impact, weapon: true, multi, pattern: multi > 1 ? 'volley' : 'pierce' }));
  }
  if (HAMMER_RE.test(name) || fxType === 'earth') {
    return enrichSkillProfile(skillName, heroClass, vfxResult('hammer', { crack: true, impact: 'slam', weapon: true, pattern: 'quake' }));
  }
  if (SWORD_RE.test(name)) {
    return enrichSkillProfile(skillName, heroClass, vfxResult('sword', { crack: false, impact: 'physical', weapon: true, pattern: 'slash' }));
  }
  if (AXE_RE.test(name)) {
    return enrichSkillProfile(skillName, heroClass, vfxResult('axe', { crack: true, impact: 'slam', weapon: true, pattern: 'cleave' }));
  }
  if (kind === 'power' && heroClass) {
    return resolveClassVfx(heroClass, fxType, kind);
  }
  if (fxType === 'physical') {
    return enrichSkillProfile(skillName, heroClass, vfxResult('axe', { crack: true, impact: 'slam', weapon: true, pattern: 'cleave' }));
  }
  if (fxType === 'ultimate') {
    return enrichSkillProfile(skillName, heroClass, vfxResult(null, {
      crack: true,
      impact: 'ultimate',
      pattern: 'ultimate-burst',
      rain: fireRain ? 'fire' : null,
      multi: fireRain ? 5 : 1,
    }));
  }
  if (CRACK_FX_TYPES.has(fxType)) {
    return vfxResult(null, { crack: true, impact: 'slam' });
  }
  if (fxType === 'wind') {
    return enrichSkillProfile(skillName, heroClass, vfxResult('wind', { impact: 'wind', pattern: 'gust' }));
  }

  if (!name && heroClass) {
    return resolveClassVfx(heroClass, fxType, kind);
  }

  return enrichSkillProfile(skillName, heroClass, vfxResult(null, { impact: fxType || 'physical', pattern: 'hit' }));
}

/** Объединяет скилл/тип FX и класс атакующего */
export function resolveBattleVfx(entry, heroClass) {
  const fx = resolveEntryFx(entry);
  const vfx = resolveWeaponVfx(entry.skillName, fx.groundFx, entry.kind, heroClass);
  if (!vfx.live && heroClass && entry.kind !== 'heal' && entry.kind !== 'dodge') {
    const classVfx = resolveClassVfx(heroClass, fx.groundFx, entry.kind);
    if (classVfx.live && !entry.skillName) return classVfx;
  }
  return vfx;
}

/** Класс героя по имени из каталога и состава команд */
export function heroClassForAttacker(attackerName, teamA, teamB, heroesCatalog) {
  const unit = [...(teamA || []), ...(teamB || [])].find((h) => h.name === attackerName);
  if (unit?.templateId && heroesCatalog?.length) {
    const cat = heroesCatalog.find((h) => h.templateId === unit.templateId);
    if (cat?.class) return cat.class;
  }
  if (heroesCatalog?.length) {
    const cat = heroesCatalog.find((h) => h.name === attackerName);
    if (cat?.class) return cat.class;
  }
  return null;
}

export function heroClassForUnit(unitName, teamA, teamB, heroesCatalog) {
  return heroClassForAttacker(unitName, teamA, teamB, heroesCatalog);
}

export function resolveImpactMaterial(heroClass, statuses = []) {
  const cls = String(heroClass || '').toLowerCase();
  if (statuses.some((s) => s?.type === 'shield')) return 'shielded';
  if (statuses.some((s) => s?.type === 'freeze')) return 'frozen';
  if (cls.includes('tank') || cls.includes('танк') || cls.includes('cavalry') || cls.includes('конница')) return 'armor';
  if (cls.includes('mage') || cls.includes('маг')) return 'arcane';
  return 'flesh';
}

export function impactImgFor(vfx, fxType) {
  if (vfx?.impact === 'slam') return IMPACT_SLAM_IMG;
  return IMPACT_FX[fxType] || IMPACT_FX.physical;
}

/** Melee physical uses slash arc instead of projectile */
export const MELEE_FX_TYPES = new Set(['physical']);

const SKILL_OVERRIDES = {
  'Ледяной Укол': { groundFx: 'ice', status: 'slow', duration: 2 },
  'Морозная Пелена': { groundFx: 'ice', status: 'slow', duration: 2 },
  'Ледяные Путы': { groundFx: 'ice', status: 'freeze', duration: 1 },
  'Вечная Мерзлота': { groundFx: 'ice', status: 'freeze', duration: 1 },
  'Вьюга': { groundFx: 'ice', status: 'slow', duration: 2 },
  'Пламенный Удар': { groundFx: 'fire', status: 'burn', duration: 2 },
  'Пламенный Копьё': { groundFx: 'fire', status: 'burn', duration: 3 },
  'Дыхание Огня': { groundFx: 'fire', status: 'burn', duration: 3 },
  'Извержение': { groundFx: 'fire', status: 'burn', duration: 2 },
  'Пламя Зари': { groundFx: 'fire', status: 'burn', duration: 3 },
  'Ядовитая Стрела': { groundFx: 'poison', status: 'poison', duration: 3 },
  'Отравленный Клинок': { groundFx: 'poison', status: 'poison', duration: 3 },
  'Зелье Слабости': { groundFx: 'poison', status: 'poison', duration: 3 },
  'Живая Вода': { groundFx: 'heal', status: 'regen', duration: 2 },
  'Луч Света': { groundFx: 'holy', status: 'regen', duration: 2 },
  'Ореол Света': { groundFx: 'holy', status: 'regen', duration: 2 },
  'Благословение': { groundFx: 'holy', status: 'regen', duration: 2 },
  'Стена Света': { groundFx: 'shield', status: 'shield', duration: 2 },
  'Щит Родины': { groundFx: 'shield', status: 'shield', duration: 2 },
  'Цепи Бездны': { groundFx: 'dark', status: 'stun', duration: 2 },
  'Проклятие Чар': { groundFx: 'dark', status: 'silence', duration: 2 },
  'Падающие Звёзды': { groundFx: 'arcane', status: 'slow', duration: 2 },
  'Конец Света': { groundFx: 'lightning', status: 'stun', duration: 2 },
  'Шаровая Молния': { groundFx: 'lightning', status: null, duration: 0 },
  'Удар Грозы': { groundFx: 'lightning', status: 'stun', duration: 1 },
  'Цепная Молния': { groundFx: 'lightning', status: null, duration: 0 },
  'Прилив Сил': { groundFx: 'buff', status: 'buff', duration: 2 },
  'Боевой Клич': { groundFx: 'buff', status: 'buff', duration: 2 },
  'Ярость Воина': { groundFx: 'buff', status: 'buff', duration: 3 },
  'Первый Луч': { groundFx: 'holy', status: 'blind', duration: 2 },
  'Небесное Пламя': { groundFx: 'arcane', status: 'blind', duration: 1 },
  'Ураган': { groundFx: 'wind', status: 'slow', duration: 2 },
  'Каменный Удар': { groundFx: 'earth', status: 'stun', duration: 1 },
  'Землетрясение': { groundFx: 'earth', status: 'stun', duration: 2 },
};

const ICE_RE = /лед|мороз|замороз|мерзлот|вьюг|снеж|холод|ice|frost|glaci|tundra|winter|hail|chill|shatter/i;
const FIRE_RE = /огн|плам|изверж|дыхан|горнил|раскал|пыла|fire|ember|cinder|infernal|molten|pyre|scorch|hell/i;
const POISON_RE = /яд|отрав|зелье|poison|venom|plague|rot|toxic|miasma|hex/i;
const LIGHTNING_RE = /молн|гром|шторм|торнадо|гроз|элект|storm|thunder|lightning|volt|spark|chain/i;
const HEAL_RE = /исцел|живая вода|лечит|восстан|благослов|heal|blessing|gift|ward|saint|restor/i;
const HOLY_RE = /свет|луч|ореол|небесн|holy|seraph|celestial|judgment|saint|lunar|moon/i;
const SHIELD_RE = /щит|барьер|панцир|оплот|наковальн|guard|wall|armor|barrier|bulwark|bastion|ward/i;
const STUN_RE = /оглуш|обездвиж|сбивает|пропуск|bind|snare|stun|collapse|fracture/i;
const SILENCE_RE = /молчан|немот|запрет.*маг|блок.*скил|silence|hex|curse/i;
const DARK_RE = /тьм|проклят|бездн|сглаз|ночь|тенев|поглощ|void|abyss|blood|grave|crypt|widow|hellblade/i;
const BUFF_RE = /клич|ярость|прилив|усил|бафф|\+.*%|focus|tempo|fury|surge|march|banner/i;
const WIND_RE = /ветер|ураган|вихр|порыв|wind|gale|gust|volley/i;
const EARTH_RE = /камен|земл|скал|обвал|quake|stone|titan|crush|rupture/i;
const PHYSICAL_RE = /удар|клинок|меч|рассеч|кровав|молот|копь|топор|strike|slash|cleaver|blade|thrust|charge|duel|execution/i;

const STATUS_DURATIONS = {
  slow: 2, burn: 3, poison: 3, stun: 2, shield: 2, regen: 2, buff: 3, blind: 2, freeze: 1, curse: 2, silence: 2,
};

function inferFromName(skillName) {
  if (!skillName) return null;
  if (ICE_RE.test(skillName)) return { groundFx: 'ice', status: STUN_RE.test(skillName) ? 'freeze' : 'slow', duration: STUN_RE.test(skillName) ? 1 : 2 };
  if (FIRE_RE.test(skillName)) return { groundFx: 'fire', status: 'burn', duration: 2 };
  if (POISON_RE.test(skillName)) return { groundFx: 'poison', status: 'poison', duration: 3 };
  if (LIGHTNING_RE.test(skillName)) return { groundFx: 'lightning', status: STUN_RE.test(skillName) ? 'stun' : null, duration: STUN_RE.test(skillName) ? 2 : 0 };
  if (HOLY_RE.test(skillName)) return { groundFx: 'holy', status: 'regen', duration: 2 };
  if (HEAL_RE.test(skillName)) return { groundFx: 'heal', status: 'regen', duration: 2 };
  if (SHIELD_RE.test(skillName)) return { groundFx: 'shield', status: 'shield', duration: 2 };
  if (WIND_RE.test(skillName)) return { groundFx: 'wind', status: 'slow', duration: 2 };
  if (EARTH_RE.test(skillName)) return { groundFx: 'earth', status: STUN_RE.test(skillName) ? 'stun' : null, duration: STUN_RE.test(skillName) ? 2 : 0 };
  if (PHYSICAL_RE.test(skillName)) return { groundFx: 'physical', status: null, duration: 0 };
  if (STUN_RE.test(skillName)) return { groundFx: 'arcane', status: 'stun', duration: 2 };
  if (SILENCE_RE.test(skillName)) return { groundFx: 'dark', status: 'silence', duration: 2 };
  if (DARK_RE.test(skillName)) return { groundFx: 'dark', status: 'silence', duration: 2 };
  if (BUFF_RE.test(skillName)) return { groundFx: 'buff', status: 'buff', duration: 2 };
  return null;
}

/** Resolve FX from log entry (prefers backend fields, falls back to skill name) */
export function resolveEntryFx(entry) {
  if (entry.fxType || entry.statusApply) {
    return {
      groundFx: entry.fxType || null,
      status: entry.statusApply || null,
      duration: entry.statusDuration || (entry.statusApply ? STATUS_DURATIONS[entry.statusApply] : 0) || 0,
    };
  }

  const skillName = entry.skillName;
  if (skillName && SKILL_OVERRIDES[skillName]) {
    const o = SKILL_OVERRIDES[skillName];
    return { groundFx: o.groundFx, status: o.status, duration: o.duration };
  }

  const inferred = inferFromName(skillName);
  if (inferred) return inferred;

  if (entry.kind === 'heal') return { groundFx: 'heal', status: 'regen', duration: 2 };
  if (entry.kind === 'ultimate') return { groundFx: 'ultimate', status: null, duration: 0 };
  if (entry.kind === 'aoe') return { groundFx: 'arcane', status: null, duration: 0 };
  if (entry.kind === 'power') return { groundFx: 'physical', status: null, duration: 0 };
  return { groundFx: null, status: null, duration: 0 };
}

export function isOffensiveEntry(entry) {
  return entry.kind !== 'heal' && entry.kind !== 'dodge';
}

export function hasProjectile(fxType) {
  return PROJECTILE_TYPES.has(fxType);
}

export function projectileDuration(vfx, speed = 1) {
  if (!vfx?.live) return 0;
  const base = vfx.weapon ? 520 : (vfx.projectile === 'arrow' ? 340 : 380);
  const multiExtra = vfx.multi > 1 ? (vfx.multi - 1) * 80 : 0;
  return (base + multiExtra) / speed;
}

export function isMeleeFx(fxType) {
  return MELEE_FX_TYPES.has(fxType);
}

export function statusesForUnit(unitKey, statusMap) {
  return statusMap[unitKey] || [];
}
