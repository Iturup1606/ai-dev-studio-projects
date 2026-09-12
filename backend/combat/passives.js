/**
 * Пассивки battle-arena и кап урона со временем: таблица пассивок, триггеры, ауры, кап тика DoT по кастеру.
 * Вынесено из combat-engine.js (аудит боя, разбиение монолита) без изменения
 * поведения — сторожит tests/combat-golden.test.js.
 */
const { powerUsesInt } = require('../hero-power');
const { ACC_CRIT_COEF, ACC_CRIT_SOFT_CAP, CRIT_CHANCE_CAP, CRIT_MULT_CAP } = require('./crit-defense');

/** Шаг усиления ПАССИВНОГО навыка за уровень (у активных — SKILL_STEP_HERO). */
const PASSIVE_LEVEL_STEP = 0.15;

/** Потолок суммарного тика урона по времени — доля максимума HP цели за раунд. */
const DOT_TICK_CAP_PCT = 0.045;

// Кап DoT-тика против мирового босса (аудит §10, docs/BALANCE_AUDIT.md):
// тик burn/poison/dot считается от maxHp ЦЕЛИ (1.2%/1.5% за раунд), а боевая
// копия мирового босса имеет фиксированные 30M HP — тик 360K превосходил средний
// удар героя в ~245 раз и в одиночку решал рейтинг события (98% урона топового
// dps по боссу — burn с «огненного» имени навыка). Кап = 3 × ожидаемый удар
// кастера (прецедент — кап maxHpScale-навыка в 1.9.64). Применяется только к
// целям с флагом capDotTicks (ставится только копии мирового босса): PvP,
// подземелье/башня, ежедневный и гильдейский боссы не затронуты — см. коммит.
const DOT_TICK_CAP_MULT = 3;
const DOT_TICK_STATUSES = new Set(['burn', 'poison', 'dot', 'bleed']);

/**
 * Пассивные способности battle-arena (перенос 2.1.x).
 *
 * Механика донора (battle-arena engine.js applyHit/tickStatuses) поверх
 * статовых бонусов applyPassives: условные множители урона, ауры, защита,
 * эффекты при ударе, тиковое лечение, крит-бонусы и воскрешение.
 * id механики приезжает в behavior пассивного слота как `passiveId`
 * (scripts/build-new-heroes-config.mjs) и выставляется бойцу в applyPassives.
 *
 * Статусы донора → наши имена: frozen → freeze, остальные совпадают
 * (burn/curse/slow/stun/bleed/wither/expose/poison уже есть в движке).
 */
/**
 * Пассивки battle-arena: числа и условия — из общей таблицы shared/passives.json.
 *
 * Раньше они стояли в этом файле литералами, и карточка героя показать их не
 * могла: игрок видел только общие прибавки «Атака +10%, Здоровье +5%»,
 * одинаковые почти у всех — отсюда жалоба «навыки как будто одинаковые».
 * Теперь бой и подпись читают одно и то же число, разойтись им негде.
 */
const PASSIVE_DEFS = require('../../shared/passives.json').passives;
const PASSIVE_AURA_ATK = Object.entries(PASSIVE_DEFS).filter(([, d]) => d.kind === 'auraAtk');
const PASSIVE_AURA_DEF = Object.entries(PASSIVE_DEFS).filter(([, d]) => d.kind === 'auraDef');

/** Число механики, если у бойца именно эта пассивка (иначе 0). */
function passiveNum(pid, kind, field) {
  const d = pid ? PASSIVE_DEFS[pid] : null;
  return d && d.kind === kind ? (Number(d[field]) || 0) : 0;
}

/** Сработало ли условие усиливающей пассивки на этом ударе. */
function passiveTriggerFires(def, ctx) {
  switch (def.trigger) {
    case 'targetHpBelow': return ctx.tgtHpFrac < def.arg;
    case 'selfHpBelow': return ctx.atkHpFrac < def.arg;
    case 'selfHpAbove': return ctx.atkHpFrac > def.arg;
    case 'targetDebuffed': return ctx.tgtHas(BA_DEBUFFS);
    case 'targetStunSlow': return ctx.tgtHas(BA_STUN_SLOW);
    case 'targetSlowFrozen': return ctx.tgtHas(BA_SLOW_FROZEN);
    case 'targetCurseWither': return ctx.tgtHas(BA_CURSE_WITHER);
    case 'targetCursePoison': return ctx.tgtHas(BA_CURSE_POISON);
    case 'targetBleedBurn': return ctx.tgtHas(BA_BLEED_BURN);
    default: return false;
  }
}

const BA_PASSIVE_IDS = new Set([
  // усиление урона атакующего
  'execute', 'berserk', 'resonance', 'static', 'undertow', 'stormreap',
  'frostaura', 'lichlord', 'plaguemark', 'miasma', 'demonwrath', 'temporal',
  'predator', 'luminance', 'deathmark',
  // ауры (пока держатель жив)
  'warbanner', 'warcry', 'dawnward', 'aegisward',
  // защита держателя (bonearmor/guardian — в ростере нет, оставлены донором)
  'bonearmor', 'guardian', 'sandarmor', 'frostguard', 'ironshell',
  // при нанесении урона
  'lifesteal', 'aegisgen', 'bloodpact', 'soulreap', 'chill', 'thorns',
  // тик раунда / гибель союзника
  'naturebond', 'moonborn', 'valor', 'starblessing', 'timeless', 'soulward',
  // крит
  'assassin', 'venomfang', 'shadowstep',
]);
const BA_DEBUFFS = new Set(['burn', 'curse', 'slow', 'freeze', 'stun', 'bleed', 'wither', 'expose']);
const BA_STUN_SLOW = new Set(['stun', 'slow']);
const BA_SLOW_FROZEN = new Set(['slow', 'freeze']);
const BA_CURSE_WITHER = new Set(['curse', 'wither']);
const BA_CURSE_POISON = new Set(['curse', 'poison']);
const BA_BLEED_BURN = new Set(['bleed', 'burn']);

/**
 * Ожидаемый удар бойца для капа DoT: база × ожидание крита.
 * Детерминированная оценка — без статусов, разброса и sudden death.
 */
function expectedHitForDotCap(f) {
  const s = f.stats || {};
  // Правило выбора основного стата — общее с estimateBattlerPower (hero-power),
  // чтобы копии не разошлись: у мага и лекаря он int, у остальных str.
  const usesInt = powerUsesInt(s, f.role);
  const primary = usesInt ? (s.int || 0) : (s.str || 0);
  const secondary = usesInt ? (s.str || 0) : (s.int || 0);
  const base = (primary * 1.8 + secondary * 1.1) * (f.damageMult || 1);
  const critChance = Math.max(0.05, Math.min(CRIT_CHANCE_CAP,
    Math.min(ACC_CRIT_SOFT_CAP, (s.acc || 0) * ACC_CRIT_COEF) + (f.critChanceBonus || 0)));
  const critMult = Math.min(CRIT_MULT_CAP, 1.8 + (f.equipSpecials?.critDamage || 0));
  return base * (1 + critChance * (critMult - 1));
}

/** Кап одного DoT-тика против цели с capDotTicks: 3 × ожидаемый удар кастера. */
function dotTickCapForCaster(caster) {
  return Math.max(1, Math.round(expectedHitForDotCap(caster) * DOT_TICK_CAP_MULT));
}

module.exports = {
  PASSIVE_LEVEL_STEP,
  DOT_TICK_CAP_PCT,
  DOT_TICK_CAP_MULT,
  DOT_TICK_STATUSES,
  PASSIVE_DEFS,
  PASSIVE_AURA_ATK,
  PASSIVE_AURA_DEF,
  passiveNum,
  passiveTriggerFires,
  BA_PASSIVE_IDS,
  BA_DEBUFFS,
  BA_STUN_SLOW,
  BA_SLOW_FROZEN,
  BA_CURSE_WITHER,
  BA_CURSE_POISON,
  BA_BLEED_BURN,
  expectedHitForDotCap,
  dotTickCapForCaster,
};
