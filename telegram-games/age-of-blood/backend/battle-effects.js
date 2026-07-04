/**
 * Maps skill names / action kinds to battlefield FX and status effects for battle log.
 * Grouped by effect type — all 40 heroes covered via keyword + slot fallbacks.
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
};

/** Explicit overrides for well-known skills */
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
  'Зелье Смерти': { groundFx: 'poison', status: 'poison', duration: 2 },
  'Шаровая Молния': { groundFx: 'lightning', status: null, duration: 0 },
  'Удар Грозы': { groundFx: 'lightning', status: 'stun', duration: 1 },
  'Цепная Молния': { groundFx: 'lightning', status: null, duration: 0 },
  'Конец Света': { groundFx: 'lightning', status: 'stun', duration: 2 },
  'Гнев Кузнеца': { groundFx: 'fire', status: 'stun', duration: 1 },
  'Живая Вода': { groundFx: 'heal', status: 'regen', duration: 2 },
  'Луч Света': { groundFx: 'holy', status: 'regen', duration: 2 },
  'Ореол Света': { groundFx: 'holy', status: 'regen', duration: 2 },
  'Благословение': { groundFx: 'holy', status: 'regen', duration: 2 },
  'Стена Света': { groundFx: 'shield', status: 'shield', duration: 2 },
  'Щит Родины': { groundFx: 'shield', status: 'shield', duration: 2 },
  'Щит Веры': { groundFx: 'shield', status: 'shield', duration: 2 },
  'Наковальня Щита': { groundFx: 'shield', status: 'shield', duration: 2 },
  'Пылающий Щит': { groundFx: 'shield', status: 'shield', duration: 2 },
  'Раскалённый Оплот': { groundFx: 'shield', status: 'shield', duration: 3 },
  'Цепи Бездны': { groundFx: 'dark', status: 'stun', duration: 2 },
  'Проклятие Чар': { groundFx: 'dark', status: 'silence', duration: 2 },
  'Тёмный Приговор': { groundFx: 'dark', status: 'silence', duration: 2 },
  'Падающие Звёзды': { groundFx: 'ice', status: 'slow', duration: 2 },
  'Морозная Пелена': { groundFx: 'ice', status: 'slow', duration: 2 },
  'Первый Луч': { groundFx: 'holy', status: 'blind', duration: 2 },
  'Небесное Пламя': { groundFx: 'arcane', status: 'blind', duration: 1 },
  'Прилив Сил': { groundFx: 'buff', status: 'buff', duration: 2 },
  'Боевой Клич': { groundFx: 'buff', status: 'buff', duration: 2 },
  'Ярость Воина': { groundFx: 'buff', status: 'buff', duration: 3 },
  'Ураган': { groundFx: 'wind', status: 'slow', duration: 2 },
  'Вихрь Клинков': { groundFx: 'wind', status: null, duration: 0 },
  'Каменный Удар': { groundFx: 'earth', status: 'stun', duration: 1 },
  'Землетрясение': { groundFx: 'earth', status: 'stun', duration: 2 },
  'Каменная Стена': { groundFx: 'earth', status: 'shield', duration: 2 },
  'Священный Свет': { groundFx: 'holy', status: 'regen', duration: 2 },
  'Божественный Гнев': { groundFx: 'holy', status: 'blind', duration: 1 },
  'Теневой Удар': { groundFx: 'dark', status: 'silence', duration: 2 },
  'Поглощение Душ': { groundFx: 'dark', status: 'silence', duration: 3 },
  'Магический Взрыв': { groundFx: 'arcane', status: null, duration: 0 },
  'Арканный Луч': { groundFx: 'arcane', status: 'blind', duration: 2 },
  'Кровавый Удар': { groundFx: 'physical', status: null, duration: 0 },
  'Рассекающий Удар': { groundFx: 'physical', status: null, duration: 0 },
  'Молот Судьбы': { groundFx: 'ultimate', status: 'stun', duration: 2 },
  'Апокалипсис': { groundFx: 'ultimate', status: null, duration: 0 },
  'Ледяная Стрела': { groundFx: 'ice', status: 'slow', duration: 2 },
  'Огненный Шар': { groundFx: 'fire', status: 'burn', duration: 2 },
  'Молния Смерти': { groundFx: 'lightning', status: 'stun', duration: 1 },
};

const ICE_RE = /лед|мороз|замороз|мерзлот|вьюг|снеж|холод/i;
const FIRE_RE = /огн|плам|изверж|дыхан|горнил|раскал|пыла/i;
const POISON_RE = /яд|отрав|зелье/i;
const LIGHTNING_RE = /молн|гром|шторм|торнадо|гроз|элект/i;
const HEAL_RE = /исцел|живая вода|лечит|восстан|благослов/i;
const HOLY_RE = /свет|луч|ореол|небесн|священ|божеств/i;
const SHIELD_RE = /щит|барьер|стena|панцир|оплот|наковальн/i;
const STUN_RE = /оглуш|обездвиж|сбивает|замороз.*ход|пропуск/i;
const SILENCE_RE = /молчан|немот|запрет.*маг|блок.*скил/i;
const DARK_RE = /тьм|проклят|бездн|сглаз|ночь|тенев|поглощ/i;
const BUFF_RE = /клич|ярость|прилив|усил|бафф|\+.*%/i;
const WIND_RE = /ветер|ураган|вихр|порыв/i;
const EARTH_RE = /камен|земл|скал|обвал/i;
const ARCANE_RE = /аркан|магич|чар|звёзд|звезд/i;
const PHYSICAL_RE = /удар|клинок|меч|рассеч|кровав|молот|копь/i;

function inferFromName(skillName) {
  if (!skillName) return null;
  const n = skillName;
  if (ICE_RE.test(n)) return { groundFx: 'ice', status: STUN_RE.test(n) ? 'freeze' : 'slow', duration: STUN_RE.test(n) ? 1 : 2 };
  if (FIRE_RE.test(n)) return { groundFx: 'fire', status: 'burn', duration: 2 };
  if (POISON_RE.test(n)) return { groundFx: 'poison', status: 'poison', duration: 3 };
  if (LIGHTNING_RE.test(n)) return { groundFx: 'lightning', status: STUN_RE.test(n) ? 'stun' : null, duration: STUN_RE.test(n) ? 2 : 0 };
  if (HOLY_RE.test(n)) return { groundFx: 'holy', status: STUN_RE.test(n) ? 'blind' : 'regen', duration: 2 };
  if (HEAL_RE.test(n)) return { groundFx: 'heal', status: 'regen', duration: 2 };
  if (SHIELD_RE.test(n)) return { groundFx: 'shield', status: 'shield', duration: 2 };
  if (WIND_RE.test(n)) return { groundFx: 'wind', status: 'slow', duration: 2 };
  if (EARTH_RE.test(n)) return { groundFx: 'earth', status: STUN_RE.test(n) ? 'stun' : null, duration: STUN_RE.test(n) ? 2 : 0 };
  if (ARCANE_RE.test(n)) return { groundFx: 'arcane', status: STUN_RE.test(n) ? 'blind' : (SILENCE_RE.test(n) ? 'silence' : null), duration: STUN_RE.test(n) || SILENCE_RE.test(n) ? 2 : 0 };
  if (PHYSICAL_RE.test(n)) return { groundFx: 'physical', status: null, duration: 0 };
  if (STUN_RE.test(n)) return { groundFx: 'arcane', status: 'stun', duration: 2 };
  if (SILENCE_RE.test(n)) return { groundFx: 'dark', status: 'silence', duration: 2 };
  if (DARK_RE.test(n)) return { groundFx: 'dark', status: 'silence', duration: 2 };
  if (BUFF_RE.test(n)) return { groundFx: 'buff', status: 'buff', duration: 2 };
  return null;
}

function fallbackByKind(kind, actionType) {
  if (kind === 'heal' || actionType === 'support') {
    return { groundFx: 'heal', status: 'regen', duration: 2 };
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

function resolveSkillFx(skillName, kind, actionType) {
  if (skillName && SKILL_OVERRIDES[skillName]) {
    const o = SKILL_OVERRIDES[skillName];
    return {
      groundFx: o.groundFx,
      statusApply: o.status || null,
      statusDuration: o.duration || (o.status ? STATUS_DURATIONS[o.status] : 0) || 0,
    };
  }

  const inferred = inferFromName(skillName);
  if (inferred) {
    const dur = inferred.duration || (inferred.status ? STATUS_DURATIONS[inferred.status] : 0);
    return {
      groundFx: inferred.groundFx,
      statusApply: inferred.status || null,
      statusDuration: dur,
    };
  }

  const fb = fallbackByKind(kind, actionType);
  return {
    groundFx: fb.groundFx,
    statusApply: fb.status || null,
    statusDuration: fb.duration || (fb.status ? STATUS_DURATIONS[fb.status] : 0) || 0,
  };
}

module.exports = { resolveSkillFx, STATUS_DURATIONS, SKILL_OVERRIDES };
