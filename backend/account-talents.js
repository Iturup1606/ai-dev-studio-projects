/**
 * Account-level Экспертиза / Таланты — долгая прокачка через Кровавые рубины.
 * Отдельно от hero.expertise (str/int/sta/agi/acc).
 */

const TALENT_IDS = [
  'power',
  'vitality',
  'defense',
  'resourceGain',
  'critDamage',
  'agility',
  'critChance',
  'luck',
];

// Было 50: одна ветка до максимума = 240 000 рубинов, все восемь = 17,5 лет при
// дневном потолке 300. Потолок 25 делает ветку реальной долгой целью (~45 дней
// на ветку), не ломая уже прокачанных — выше 25 никто дойти не мог.
const TALENT_MAX_LEVEL = 25;
const COST_BASE = 100;
/** Softer mid/late curve than 1.15 — talent 20/30 reachable in months, not years. */
const COST_GROWTH_BETA = 1.12;

const TALENT_DEFS = {
  power: {
    id: 'power',
    name: 'Кровавая сила',
    icon: '⚔️',
    description: 'Усиливает атаку всех героев.',
    bonusType: 'percent',
    bonusPerLevel: 1,
    bonusLabel: 'к атаке',
    applyTo: 'attack',
  },
  vitality: {
    id: 'vitality',
    name: 'Живучесть',
    icon: '❤️',
    description: 'Увеличивает запас здоровья отряда.',
    bonusType: 'percent',
    bonusPerLevel: 1,
    bonusLabel: 'к HP',
    applyTo: 'health',
  },
  defense: {
    id: 'defense',
    name: 'Стойкость',
    icon: '🛡️',
    description: 'Снижает получаемый урон.',
    bonusType: 'percent',
    bonusPerLevel: 1,
    bonusLabel: 'к защите',
    applyTo: 'defense',
  },
  resourceGain: {
    id: 'resourceGain',
    name: 'Добыча',
    icon: '⛏️',
    description: 'Больше ресурсов с наград и пассивного дохода.',
    bonusType: 'percent',
    bonusPerLevel: 1,
    bonusLabel: 'к ресурсам',
    applyTo: 'resources',
  },
  critDamage: {
    id: 'critDamage',
    name: 'Кровавый удар',
    icon: '💥',
    description: 'Усиливает критические удары.',
    bonusType: 'percent',
    bonusPerLevel: 1,
    bonusLabel: 'к крит-урону',
    applyTo: 'critDamage',
  },
  agility: {
    id: 'agility',
    name: 'Скорость',
    icon: '⚡',
    description: 'Ускоряет атаки героев.',
    bonusType: 'flat_pct',
    bonusPerLevel: 0.3,
    bonusLabel: 'к скорости атаки',
    applyTo: 'attackSpeed',
  },
  critChance: {
    id: 'critChance',
    name: 'Точность',
    icon: '🎯',
    description: 'Повышает шанс критического удара.',
    bonusType: 'flat_pct',
    bonusPerLevel: 0.2,
    bonusLabel: 'к шансу крита',
    applyTo: 'critChance',
  },
  luck: {
    id: 'luck',
    name: 'Удача',
    icon: '🍀',
    description: 'Чаще редкие награды и кровавые рубины.',
    bonusType: 'flat_pct',
    bonusPerLevel: 0.2,
    bonusLabel: 'к редким наградам',
    applyTo: 'luck',
  },
};

function defaultAccountExpertise() {
  return {
    power: 0,
    vitality: 0,
    defense: 0,
    agility: 0,
    critChance: 0,
    critDamage: 0,
    resourceGain: 0,
    luck: 0,
  };
}

function isHeroStyleExpertise(exp) {
  return exp && (exp.str != null || exp.int != null || exp.sta != null);
}

function ensureAccountExpertise(user) {
  if (!user) return defaultAccountExpertise();
  if (user.bloodRubies == null || Number.isNaN(user.bloodRubies)) {
    user.bloodRubies = 0;
  }
  user.bloodRubies = Math.max(0, Math.floor(user.bloodRubies));

  if (!user.expertise || typeof user.expertise !== 'object' || isHeroStyleExpertise(user.expertise)) {
    user.expertise = defaultAccountExpertise();
  }
  const exp = user.expertise;
  for (const id of TALENT_IDS) {
    if (exp[id] == null || Number.isNaN(exp[id])) exp[id] = 0;
    exp[id] = Math.min(TALENT_MAX_LEVEL, Math.max(0, Math.floor(exp[id])));
  }
  for (const key of Object.keys(exp)) {
    if (!TALENT_IDS.includes(key)) delete exp[key];
  }
  return exp;
}

function talentUpgradeCost(currentLevel) {
  const lv = Math.max(0, Math.floor(currentLevel || 0));
  return Math.floor(COST_BASE * Math.pow(COST_GROWTH_BETA, lv));
}

function talentBonusValue(talentId, level) {
  const def = TALENT_DEFS[talentId];
  if (!def) return 0;
  const lv = Math.max(0, Math.floor(level || 0));
  return lv * def.bonusPerLevel;
}

function formatTalentBonus(talentId, level) {
  const def = TALENT_DEFS[talentId];
  if (!def) return '—';
  const v = talentBonusValue(talentId, level);
  if (def.bonusType === 'flat_pct') {
    return `+${v.toFixed(1)}%`;
  }
  return `+${v}%`;
}

function accountResourceGainMultiplier(expertise) {
  const lv = expertise?.resourceGain || 0;
  return 1 + lv * 0.01;
}

function accountLuckBonus(expertise) {
  return (expertise?.luck || 0) * 0.002;
}

function applyAccountTalentsToStats(stats, expertise) {
  const e = expertise || defaultAccountExpertise();
  const powerMult = 1 + (e.power || 0) * 0.01;
  const vitalityMult = 1 + (e.vitality || 0) * 0.01;
  return {
    ...stats,
    str: Math.round((stats.str || 0) * powerMult),
    int: Math.round((stats.int || 0) * powerMult),
    sta: Math.round((stats.sta || 0) * vitalityMult),
  };
}

function accountTalentBattleExtras(expertise) {
  const e = expertise || defaultAccountExpertise();
  const defensePct = Math.min(0.5, (e.defense || 0) * 0.01);
  return {
    statBonuses: { defensePct },
    critChanceBonus: (e.critChance || 0) * 0.002,
    equipSpecials: {
      attackSpeed: (e.agility || 0) * 0.003,
      critDamage: (e.critDamage || 0) * 0.01,
    },
  };
}

function mergeBattleExtras(baseExtras, talentExtras) {
  const b = baseExtras || { statBonuses: {}, equipSpecials: {} };
  const t = talentExtras || { statBonuses: {}, equipSpecials: {} };
  return {
    statBonuses: {
      defensePct: Math.min(0.6, (b.statBonuses?.defensePct || 0) + (t.statBonuses?.defensePct || 0)),
    },
    critChanceBonus: (b.critChanceBonus || 0) + (t.critChanceBonus || 0),
    equipSpecials: {
      attackSpeed: (b.equipSpecials?.attackSpeed || 0) + (t.equipSpecials?.attackSpeed || 0),
      critDamage: (b.equipSpecials?.critDamage || 0) + (t.equipSpecials?.critDamage || 0),
      finalDamage: b.equipSpecials?.finalDamage || 0,
      damageAbsorb: b.equipSpecials?.damageAbsorb || 0,
    },
  };
}

/**
 * Unified final hero stats for combat and UI.
 */
function calculateFinalHeroStats(hero, playerExpertise, kazarmaLvl, baseStatsFn) {
  const rawStats = baseStatsFn(hero);
  const stats = applyAccountTalentsToStats(rawStats, playerExpertise);
  const sta = stats.sta || 0;
  const baseHp = Math.round((sta * require('./combat-scale').HP_PER_STA + 600) * (1 + (kazarmaLvl || 1) * 0.05));
  return {
    stats,
    maxHp: baseHp,
    talentExtras: accountTalentBattleExtras(playerExpertise),
  };
}

function scaleRewardsByAccountTalents(rewards, expertise) {
  if (!rewards) return rewards;
  const mult = accountResourceGainMultiplier(expertise);
  if (mult === 1) return rewards;
  const out = { ...rewards };
  for (const k of ['gold', 'wood', 'stone', 'iron', 'crystals', 'heroDust', 'summonCards']) {
    if (out[k]) out[k] = Math.round(out[k] * mult);
  }
  return out;
}

// Дневной потолок ЗАработанных кровавых рубинов — против farm-to-win (рубины качают
// постоянные аккаунт-таланты +ATK/+HP/-урон). Платные/админ-источники не капятся.
const BLOOD_RUBY_DAILY_CAP = 300;
// 'exchange' — обмен золота на рубины (1 млн → 100, свой лимит 2/день). Владелец
// решил: обмен всегда доступен, не упирается в общий дневной потолок 300.
const RUBY_UNCAPPED_SOURCES = new Set(['season_pass', 'debug', 'shop_purchase', 'exchange']);
function isUncappedRubySource(source) {
  const s = String(source || '');
  return s.startsWith('admin_grant') || RUBY_UNCAPPED_SOURCES.has(s);
}

/**
 * Сколько рубинов ещё влезет сегодня из ОГРАНИЧЕННОГО источника.
 *
 * Нужен покупателям, которые платят вперёд: обменник берёт золото и обязан
 * отказать ДО списания, если потолок не вместит всю покупку — иначе игрок
 * заплатит миллион и получит меньше обещанного или ничего.
 */
/**
 * Остаток дневного потолка рубинов.
 *
 * `now` обязателен для вызывающих, которые сами работают с переданным
 * временем (обмен на Базаре): без него функция брала системные часы, и
 * проверка потолка сверялась с ДРУГИМ днём, чем остальная операция — защита
 * «не продавать, когда потолок набран» молча не срабатывала.
 */
function bloodRubyDailyLeft(user, source = 'unknown', now = Date.now()) {
  if (isUncappedRubySource(source)) return Infinity;
  const today = new Date(now).toISOString().slice(0, 10);
  const earned = user?.rubyEarnDay === today ? (Number(user.rubyEarnToday) || 0) : 0;
  return Math.max(0, BLOOD_RUBY_DAILY_CAP - earned);
}

function addBloodRubies(user, amount, source = 'unknown') {
  ensureAccountExpertise(user);
  let n = Math.max(0, Math.floor(amount || 0));
  if (n <= 0) return 0;
  if (!isUncappedRubySource(source)) {
    const today = new Date().toISOString().slice(0, 10);
    if (user.rubyEarnDay !== today) { user.rubyEarnDay = today; user.rubyEarnToday = 0; }
    const left = Math.max(0, BLOOD_RUBY_DAILY_CAP - (user.rubyEarnToday || 0));
    n = Math.min(n, left);
    if (n <= 0) return 0;
    user.rubyEarnToday = (user.rubyEarnToday || 0) + n;
  }
  user.bloodRubies += n;
  return n;
}

function rollInt(min, max, rng = Math.random) {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return lo + Math.floor(rng() * (hi - lo + 1));
}

/** Beta drop tables — luck slightly boosts chance. */
function rollBloodRubyDrop(context, expertise, rng = Math.random) {
  const luck = accountLuckBonus(expertise);
  const tables = {
    mob_normal: { chance: 0.12, min: 1, max: 3 },
    mob_rare: { chance: 0.25, min: 3, max: 8 },
    boss: { chance: 0.65, min: 10, max: 30 },
    map_stage: { chance: 0.1, min: 1, max: 4 },
    map_boss: { chance: 0.55, min: 8, max: 22 },
    chest_wood: { chance: 0.22, min: 5, max: 12 },
    chest_iron: { chance: 0.35, min: 12, max: 25 },
    chest_gold: { chance: 0.5, min: 25, max: 50 },
    boss_chest: { chance: 0.4, min: 8, max: 20 },
    daily_quest: { chance: 1, min: 8, max: 18 },
    daily_login: { chance: 1, min: 10, max: 25 },
  };
  const table = tables[context];
  if (!table) return 0;
  const chance = Math.min(0.95, table.chance + luck);
  if (rng() >= chance) return 0;
  return rollInt(table.min, table.max, rng);
}

function resolvePveRubyContext(ctx, difficulty) {
  if (ctx.isBoss) return 'boss';
  if (ctx.worldIdx != null) return ctx.isBoss || ctx.stageIdx === 9 ? 'map_boss' : 'map_stage';
  if (difficulty >= 8) return 'mob_rare';
  return 'mob_normal';
}

function publicTalentRow(talentId, level) {
  const def = TALENT_DEFS[talentId];
  const lv = Math.max(0, Math.floor(level || 0));
  const maxed = lv >= TALENT_MAX_LEVEL;
  return {
    id: talentId,
    name: def.name,
    icon: def.icon,
    description: def.description,
    level: lv,
    maxLevel: TALENT_MAX_LEVEL,
    bonus: formatTalentBonus(talentId, lv),
    bonusValue: talentBonusValue(talentId, lv),
    nextBonus: maxed ? null : formatTalentBonus(talentId, lv + 1),
    nextBonusValue: maxed ? null : talentBonusValue(talentId, lv + 1),
    upgradeCost: maxed ? null : talentUpgradeCost(lv),
    maxed,
  };
}

function publicAccountTalentsState(user) {
  ensureAccountExpertise(user);
  const exp = user.expertise;
  const talents = {};
  for (const id of TALENT_IDS) {
    talents[id] = publicTalentRow(id, exp[id]);
  }
  return {
    bloodRubies: user.bloodRubies,
    expertise: { ...exp },
    talents,
    maxLevel: TALENT_MAX_LEVEL,
    costGrowth: COST_GROWTH_BETA,
    resourceGainMultiplier: accountResourceGainMultiplier(exp),
    luckBonus: accountLuckBonus(exp),
  };
}

function upgradeAccountTalent(user, talentId) {
  ensureAccountExpertise(user);
  if (!TALENT_IDS.includes(talentId)) {
    return { ok: false, error: 'Неизвестный талант' };
  }
  const current = user.expertise[talentId] || 0;
  if (current >= TALENT_MAX_LEVEL) {
    return { ok: false, error: 'Талант уже на максимуме' };
  }
  const cost = talentUpgradeCost(current);
  if (user.bloodRubies < cost) {
    return { ok: false, error: `Недостаточно Кровавых рубинов (нужно ${cost}, есть ${user.bloodRubies})` };
  }
  user.bloodRubies -= cost;
  user.expertise[talentId] = current + 1;
  return { ok: true, talentId, newLevel: current + 1, spent: cost };
}

/**
 * Закрытие Древа мастерства (2.0.21, решение владельца).
 *
 * Вложенные РУБИНЫ возвращаются игроку — он зарабатывал их в боях и заданиях, и
 * отнимать заработанное за наше решение закрыть раздел нечестно. Ресурсы замка
 * (золото, дерево, камень, железо), потраченные в другой ветке прокачки, не
 * возвращаются — так решил владелец.
 *
 * Обнуление талантов заодно СНИМАЕТ их боевые бонусы: формулы читают
 * user.expertise и на нулях просто ничего не добавляют. Отдельно вырезать их из
 * combat-формул не нужно — и не стоит: так возврат к системе, если он
 * понадобится, остаётся вопросом одной миграции, а не переписывания боя.
 *
 * Идемпотентно: отметка expertiseRefundedAt не даёт вернуть рубины дважды при
 * повторных загрузках профиля.
 */
function refundExpertiseTree(user) {
  if (!user || user.expertiseRefundedAt) return 0;
  const talents = user.expertise;
  if (!talents || typeof talents !== 'object') {
    user.expertiseRefundedAt = Date.now();
    return 0;
  }
  let refund = 0;
  for (const id of TALENT_IDS) {
    const level = Math.max(0, Math.floor(Number(talents[id]) || 0));
    // Цена каждого купленного уровня: с нулевого до текущего.
    for (let lv = 0; lv < level; lv += 1) refund += talentUpgradeCost(lv);
    talents[id] = 0;
  }
  if (refund > 0) {
    // Начисляем НАПРЯМУЮ, мимо addBloodRubies: там действует дневной лимит
    // заработка, и на нём возврат срезался с 2696 до 300 — игрок потерял бы
    // девять десятых вложенного. Лимит существует против фарма, а это не
    // заработок, а компенсация за закрытую нами механику.
    if (!Number.isFinite(Number(user.bloodRubies))) user.bloodRubies = 0;
    user.bloodRubies = Math.max(0, Math.floor(user.bloodRubies + refund));
  }
  user.expertiseRefundedAt = Date.now();
  return refund;
}

module.exports = {
  refundExpertiseTree,
  TALENT_IDS,
  TALENT_MAX_LEVEL,
  TALENT_DEFS,
  COST_BASE,
  COST_GROWTH_BETA,
  defaultAccountExpertise,
  ensureAccountExpertise,
  talentUpgradeCost,
  talentBonusValue,
  formatTalentBonus,
  accountResourceGainMultiplier,
  accountLuckBonus,
  applyAccountTalentsToStats,
  accountTalentBattleExtras,
  mergeBattleExtras,
  calculateFinalHeroStats,
  scaleRewardsByAccountTalents,
  addBloodRubies,
  bloodRubyDailyLeft,
  BLOOD_RUBY_DAILY_CAP,
  rollBloodRubyDrop,
  resolvePveRubyContext,
  publicTalentRow,
  publicAccountTalentsState,
  upgradeAccountTalent,
};
