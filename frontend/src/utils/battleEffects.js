/**
 * Battle FX + status icon metadata — mirrors backend/battle-effects.js
 */

const FX_BASE = '/images/battle-fx';
export const FX_VER = '7';

function fxImg(name) {
  return `${FX_BASE}/${name}.webp?v=${FX_VER}`;
}

export const ACTION_ICONS = {
  attack: fxImg('action-attack'),
  skill: fxImg('action-skill'),
  heal: fxImg('action-heal'),
};

export const STATUS_META = {
  slow:   { icon: '❄️', label: 'Замедление', labelKey: 'statusFx.slow', color: '#7ec8e8', isDebuff: true },
  burn:   { icon: '🔥', label: 'Поджог', labelKey: 'statusFx.burn', color: '#ff6b35', isDebuff: true },
  poison: { icon: '☠️', label: 'Яд', labelKey: 'statusFx.poison', color: '#6fcf97', isDebuff: true },
  stun:   { icon: '💫', label: 'Оглушение', labelKey: 'statusFx.stun', color: '#ffd93d', isDebuff: true },
  shield: { icon: '🛡️', label: 'Щит', labelKey: 'statusFx.shield', color: '#6eb5ff', isDebuff: false },
  regen:  { icon: '💚', label: 'Исцеление', labelKey: 'statusFx.regen', color: '#6fcf97', isDebuff: false },
  buff:   { icon: '⚡', label: 'Усиление', labelKey: 'statusFx.buff', color: '#f6cd5f', isDebuff: false },
  buff_crit: { icon: '💥', label: 'Крит. фокус', labelKey: 'statusFx.buff_crit', color: '#ff9d3d', isDebuff: false },
  blind:  { icon: '🌑', label: 'Ослепление', labelKey: 'statusFx.blind', color: '#9aa3ad', isDebuff: true },
  silence:{ icon: '🚫', label: 'Молчание', labelKey: 'statusFx.silence', color: '#e85d5d', isDebuff: true },
  freeze: { icon: '🧊', label: 'Заморозка', labelKey: 'statusFx.freeze', color: '#a8d8ff', isDebuff: true },
  curse:  { icon: '💜', label: 'Проклятие', labelKey: 'statusFx.curse', color: '#b57bff', isDebuff: true },
  mark:   { icon: '🎯', label: 'Метка', labelKey: 'statusFx.mark', color: '#ff6b6b', isDebuff: true },
  taunt:  { icon: '📢', label: 'Провокация', labelKey: 'statusFx.taunt', color: '#f6cd5f', isDebuff: false },
  anti_heal: { icon: '💔', label: 'Антихил', labelKey: 'statusFx.anti_heal', color: '#c0392b', isDebuff: true },
  evasion:{ icon: '💨', label: 'Уклонение', labelKey: 'statusFx.evasion', color: '#7ec8e8', isDebuff: false },
  // Ускорение (2.0.5) — зеркало замедления: двигает очередь хода в свою сторону.
  haste:  { icon: '🌀', label: 'Ускорение', labelKey: 'statusFx.haste', color: '#8fe3c8', isDebuff: false },
  dot:    { icon: '🔥', label: 'DoT', labelKey: 'statusFx.dot', color: '#ff6b35', isDebuff: true },
  thorns: { icon: '🛡️', label: 'Шипы', labelKey: 'statusFx.thorns', color: '#8fd6a0', isDebuff: false },
  // Событие снятия баффов с цели (appliedStatuses type 'dispel' / hitEntry.dispelledBuffs).
  // Не статус на юните — маркер для флоатера/фильтров, в unitStatuses не попадает.
  dispel: { icon: '🌀', label: 'Снятие усилений', labelKey: 'statusFx.dispel', color: '#9adfff', isDebuff: false },
};

const STATUS_ICON_ALIAS = {
  mark: 'curse',
  taunt: 'shield',
  anti_heal: 'silence',
  evasion: 'buff',
  buff_crit: 'buff',
  dot: 'burn',
};

export const GROUND_FX_CLASS = {
  ice: 'battle-fx--ice',
  fire: 'battle-fx--fire',
  poison: 'battle-fx--poison',
  lightning: 'battle-fx--lightning',
  heal: 'battle-fx--heal',
  shield: 'battle-fx--shield',
  dark: 'battle-fx--dark',
  curse: 'battle-fx--curse',
  arcane: 'battle-fx--arcane',
  physical: 'battle-fx--physical',
  buff: 'battle-fx--buff',
  ultimate: 'battle-fx--ultimate',
  holy: 'battle-fx--holy',
  wind: 'battle-fx--wind',
  earth: 'battle-fx--earth',
};

export const GROUND_FX_PATCH = {
  ice: fxImg('ice-patch'),
  fire: fxImg('fire-patch'),
  poison: fxImg('poison-patch'),
  lightning: fxImg('lightning-patch'),
  heal: fxImg('heal-patch'),
  shield: fxImg('shield-patch'),
  dark: fxImg('dark-patch'),
  curse: fxImg('dark-patch'),
  arcane: fxImg('arcane-patch'),
  physical: fxImg('physical-patch'),
  buff: fxImg('buff-patch'),
  ultimate: fxImg('ultimate-patch'),
  holy: fxImg('holy-patch'),
  wind: fxImg('wind-patch'),
  earth: fxImg('earth-patch'),
};

export const PROJECTILE_FX = {
  ice: fxImg('proj-ice-bolt'),
  fire: fxImg('proj-fire'),
  lightning: fxImg('proj-lightning'),
};

export const WEAPON_PROJECTILES = {
  axe: fxImg('proj-axe'),
  hammer: fxImg('proj-hammer'),
  'ice-bolt': fxImg('proj-ice-bolt'),
};

export const GROUND_CRACK_IMG = fxImg('ground-crack');
export const IMPACT_SLAM_IMG = fxImg('impact-slam');

export const IMPACT_FX = {
  ice: fxImg('impact-ice'),
  fire: fxImg('impact-fire'),
  lightning: fxImg('impact-lightning'),
  physical: fxImg('impact-physical'),
  arcane: fxImg('impact-arcane'),
  ultimate: fxImg('impact-ultimate'),
  dark: fxImg('impact-arcane'),
  curse: fxImg('impact-arcane'),
  poison: fxImg('impact-physical'),
  heal: fxImg('impact-ice'),
  shield: fxImg('impact-arcane'),
  buff: fxImg('impact-fire'),
  holy: fxImg('impact-ice'),
  wind: fxImg('impact-lightning'),
  earth: fxImg('impact-physical'),
};

export const SLASH_ARC_IMG = fxImg('slash-arc');

// v3 VFX-пак: новые квадратные иконки баффов/дебафов (ic_*). Ключ статуса игры →
// файл спрайта в /images/vfx/effects/. taunt/def_down переиспользуют fx_-спрайты.
const STATUS_VFX_ICON = {
  slow: 'ic_slow', burn: 'ic_burn', poison: 'ic_poison', stun: 'ic_stun',
  shield: 'ic_shield', regen: 'ic_regen', buff: 'ic_atk_up', buff_crit: 'ic_crit_up',
  blind: 'ic_acc_down', silence: 'ic_silence', freeze: 'ic_freeze', curse: 'ic_curse',
  mark: 'ic_mark', anti_heal: 'ic_heal_down', evasion: 'ic_evasion', dot: 'ic_burn',
  taunt: 'fx_taunt', thorns: 'ic_reflect', haste: 'ic_spd_up',
  // на случай, если бэкенд логирует более гранулярные статусы:
  atk_up: 'ic_atk_up', def_up: 'ic_def_up', spd_up: 'ic_spd_up', crit_up: 'ic_crit_up',
  acc_up: 'ic_acc_up', lifesteal: 'ic_lifesteal', reflect: 'ic_reflect', heal: 'ic_heal',
  bleed: 'ic_bleed', atk_down: 'ic_atk_down', def_down: 'fx_def_down',
  acc_down: 'ic_acc_down', heal_down: 'ic_heal_down',
};

export function statusIconSrc(type) {
  const ic = STATUS_VFX_ICON[type];
  // ?v= обязателен: SW кэширует /images/* CacheFirst на 30 дней, без cache-bust
  // замена иконки на проде до игрока не доезжает (тот же FX_VER, что у battle-fx).
  if (ic) return fxAssetSrc(`/images/vfx/effects/${ic}.webp`);
  const file = STATUS_ICON_ALIAS[type] || type;
  return fxImg(`status-${file}`);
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
  const isAreaDamage = entry.actionType === 'aoe' || entry.kind === 'aoe';
  if (isAreaDamage && Number(entry.damage || 0) > 0) {
    const areaType = ['fire', 'ice', 'lightning', 'poison', 'dark', 'arcane', 'holy', 'wind', 'earth', 'physical']
      .includes(fx.groundFx) ? fx.groundFx : 'physical';
    // Стихийная волна по земле: шипы льда, столбы огня, тьма и т.п. под врагами
    const lineType = ['ice', 'fire', 'dark', 'earth', 'poison', 'lightning', 'holy'].includes(areaType)
      ? areaType : null;
    return {
      ...vfx,
      projectile: null,
      live: false,
      rain: areaType,
      line: lineType,
      multi: Math.max(3, vfx.multi || 1),
      pattern: `area-${areaType}`,
    };
  }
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
  // Synced from backend/battle-effects.js
  'Кровавый Удар': { groundFx: 'physical', status: null, duration: 0 },
  // Переделанные ex-"summon" навыки (1.4.9): бафф → союзники, curse/mark → цель-враг
  'Crown of the Fallen': { groundFx: 'buff', status: 'buff', duration: 2 },
  'Legion of the Crypt': { groundFx: 'buff', status: 'buff', duration: 3 },
  'Crypt Aura': { groundFx: 'buff', status: 'buff', duration: 2 },
  'Totem of Hunger': { groundFx: 'buff', status: 'buff', duration: 2 },
  'Bone Chant': { groundFx: 'curse', status: 'curse', duration: 2 },
  'Spirit Link': { groundFx: 'curse', status: 'curse', duration: 2 },
  'Bone Servant': { groundFx: 'physical', status: 'mark', duration: 2 },
  // Self-бафф (ATK + lifesteal): "Blood Marks" в desc не должно инферить mark на себя
  "Matriarch's Claim": { groundFx: 'buff', status: 'buff', duration: 2 },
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
  'Chapel Wall': { groundFx: 'shield', status: 'shield', duration: 1 },
  'Infernal Pact': { groundFx: 'buff', status: 'buff', duration: 2 },
  'Widow\'s Lull': { groundFx: 'dark', status: 'silence', duration: 2 },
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
  'Militia Stand': { groundFx: 'shield', status: 'taunt', duration: 2 },
  'Chapel Oath': { groundFx: 'shield', status: 'taunt', duration: 1 },
  'Chapel Bastion': { groundFx: 'shield', status: 'taunt', duration: 2 },
  'Crimson Bastion': { groundFx: 'shield', status: 'taunt', duration: 2 },
  "Keeper's Roar": { groundFx: 'buff', status: 'taunt', duration: 2 },
  'Beast Roar': { groundFx: 'buff', status: 'taunt', duration: 2 },
  'Rift Maw': { groundFx: 'dark', status: 'taunt', duration: 1 },
  'Night Veil': { groundFx: 'wind', status: 'evasion', duration: 1 },
  'Forest Camouflage': { groundFx: 'wind', status: 'evasion', duration: 1 },
  'Silk Mirage': { groundFx: 'wind', status: 'evasion', duration: 1 },
  'Crimson Smoke': { groundFx: 'dark', status: 'evasion', duration: 1 },
  "Herald's Curse": { groundFx: 'dark', status: 'mark', duration: 3 },
  'Rattle Hex': { groundFx: 'dark', status: 'curse', duration: 2 },
  'Tide Slash': { groundFx: 'physical', status: null, duration: 0 },
  "Widow's Web": { groundFx: 'dark', status: 'slow', duration: 1 },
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
  // Lightning / thunder
  'Storm Charge': { groundFx: 'lightning', status: null, duration: 0 },
  'Thunder Charge': { groundFx: 'lightning', status: 'stun', duration: 1 },
  'Storm Lancer': { groundFx: 'lightning', status: null, duration: 0 },
  'Oath Gallop': { groundFx: 'buff', status: 'buff', duration: 2 },
  // Stun / turn-delay CC
  'Time Fracture': { groundFx: 'arcane', status: 'stun', duration: 1 },
  'Time Collapse': { groundFx: 'arcane', status: 'stun', duration: 1 },
  'Bloodglass Reversal': { groundFx: 'arcane', status: 'stun', duration: 1 },
  'Hourglass Bind': { groundFx: 'arcane', status: 'freeze', duration: 1 },
};

const ICE_RE = /лед|мороз|замороз|мерзлот|вьюг|снеж|холод|ice|frost|frozen|glaci|tundra|winter|hail|chill|shatter|pale\s+storm/i;
const FIRE_RE = /огн|плам|изверж|дыхан|горнил|раскал|пыла|fire|ember|cinder|infernal|molten|pyre|scorch|blaze|burn|hell|ash\b|anvil/i;
const POISON_RE = /яд|отрав|зелье смерти|poison|venom|plague|toxic|miasma|rotten|rot\s+cloud|brood/i;
const LIGHTNING_RE = /молн|гром|торнадо|гроз|элект|thunder|lightning|volt|spark|chain\s+lightning|(?<!pale\s)\bstorm\b/i;
const HEAL_RE = /исцел|живая вода|лечит|восстан|благослов|heal|blessing|benediction|litany|prayer|restor|purif/i;
const HOLY_RE = /свет|луч|ореол|небесн|holy|seraph|celestial|judgment|saint|lunar|moon/i;
const SHIELD_RE = /щит|барьер|панцир|оплот|наковальн|guard|wall|armor|barrier|bulwark|bastion|stand|oath/i;
const STUN_RE = /оглуш|обездвиж|сбивает|пропуск|stun|delays?\s+(?:one\s+)?enem|delays?\s+all\s+enem|time\s+collapse|time\s+fracture/i;
const SILENCE_RE = /молчан|немот|запрет.*маг|блок.*скил|silence|lull|mute/i;
const DARK_RE = /тьм|проклят|бездн|сглаз|ночь|тенев|поглощ|void|abyss|crypt|widow|hellblade|grave.?mist|dark/i;
const BUFF_RE = /клич|ярость|прилив|усил|бафф|\+.*%|focus|tempo|fury|surge|march|banner|frenzy|pact|aim/i;
const WIND_RE = /ветер|ураган|вихр|порыв|wind|gale|gust|volley|veil|silk|web|snare/i;
const EARTH_RE = /камен|земл|скал|обвал|quake|stone|titan|crush|rupture|bone/i;
const PHYSICAL_RE = /удар|клинок|меч|рассеч|кровав|молот|копь|топор|strike|slash|cleaver|blade|thrust|charge|duel|execution|swing|shot|bolt|barrage/i;
const SLOW_RE = /slow|chill|freeze|snare|web|glacial|winter|\bbinds?\b|bloodbind|замедл|пут|сковыв/i;

const STATUS_DURATIONS = {
  slow: 2, burn: 3, poison: 3, stun: 2, shield: 2, regen: 2, buff: 3, blind: 2, freeze: 1, curse: 2, silence: 2, mark: 2,
};

function inferFromName(skillName, skillDesc = '') {
  if (!skillName && !skillDesc) return null;
  const n = `${skillName || ''} ${skillDesc || ''}`;
  if (HEAL_RE.test(n) && !/burn|poison|frost damage|fire damage/i.test(n)) return { groundFx: 'heal', status: 'regen', duration: 2 };
  if (SHIELD_RE.test(n) && !FIRE_RE.test(n)) return { groundFx: 'shield', status: 'shield', duration: 2 };
  if (ICE_RE.test(n)) return { groundFx: 'ice', status: /freeze|мерзлот/i.test(n) ? 'freeze' : 'slow', duration: /freeze|мерзлот/i.test(n) ? 1 : 2 };
  if (FIRE_RE.test(n)) return { groundFx: 'fire', status: 'burn', duration: 2 };
  if (POISON_RE.test(n)) return { groundFx: 'poison', status: 'poison', duration: 3 };
  if (LIGHTNING_RE.test(n)) return { groundFx: 'lightning', status: STUN_RE.test(n) ? 'stun' : null, duration: STUN_RE.test(n) ? 2 : 0 };
  if (HOLY_RE.test(n)) return { groundFx: 'holy', status: 'regen', duration: 2 };
  if (WIND_RE.test(n)) return { groundFx: 'wind', status: SLOW_RE.test(n) ? 'slow' : null, duration: SLOW_RE.test(n) ? 2 : 0 };
  if (EARTH_RE.test(n)) return { groundFx: 'earth', status: STUN_RE.test(n) ? 'stun' : null, duration: STUN_RE.test(n) ? 2 : 0 };
  if (PHYSICAL_RE.test(n)) return { groundFx: 'physical', status: null, duration: 0 };
  if (STUN_RE.test(n)) return { groundFx: 'arcane', status: 'stun', duration: 2 };
  if (SILENCE_RE.test(n)) return { groundFx: 'dark', status: 'silence', duration: 2 };
  if (DARK_RE.test(n)) return { groundFx: 'dark', status: SILENCE_RE.test(n) ? 'silence' : null, duration: SILENCE_RE.test(n) ? 2 : 0 };
  if (BUFF_RE.test(n)) return { groundFx: 'buff', status: 'buff', duration: 2 };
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
  // dot/reflect — НЕ атаки: без них жертва/носитель шипов «бьёт сам себя»
  // (полная анимация базовой атаки на себя). Урон показывается флоатом.
  return entry.kind !== 'heal'
    && entry.kind !== 'dodge'
    && entry.kind !== 'buff'
    && entry.kind !== 'skip'
    && entry.kind !== 'regen'
    && entry.kind !== 'dot'
    && entry.kind !== 'reflect';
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
