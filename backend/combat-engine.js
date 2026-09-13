/**
 * Core PvE/PvP battle simulation — shared by server and balance tools.
 */
const { resolveSkillFx, OFFENSIVE_STATUSES } = require('./battle-effects');
const { designateCommander, isCommanderRole, isSupportRole, onSupportSlot } = require('./commander');
// Одно правило выбора основного стата на оба калькулятора мощи — иначе они
// снова разъедутся (см. комментарий в estimateBattlerPower).
// Общий делитель урона — одна ручка на длину боя, см. combat-scale.js.
const { DAMAGE_SCALE } = require('./combat-scale');
const {
  classifySkillAction,
  resolveSkillBehavior,
  isPureUtilitySkill,
  skillHasExplicitCombatFields,
  isAoeSkill,
  hasCatalogBehavior,
} = require('./skill-behavior');
// Прокачка навыков (ступени, перки, шкала уровня) — отдельный модуль.
const {
  SKILL_MAX_LEVEL,
  SKILL_DAMAGE_LEVELS,
  SKILL_DAMAGE_CAP_MULT,
  SKILL_DEEP_CAP_MULT,
  hasSkillPerk,
  SKILL_COOLDOWN_LEVEL,
  SKILL_SPLASH_LEVEL,
  SKILL_COOLDOWN2_LEVEL,
  SKILL_SPLASH2_LEVEL,
  DEAD_PERK_DAMAGE_BONUS,
  deadPerkCount,
  deadPerkDamageMult,
  SKILL_STEP_HERO,
  SKILL_STEP_SOFT,
  SKILL_STEP_DEEP,
  skillLevelScale,
  CC_STEP_DURATION,
  CC_DURATION_CAP,
  ccDurationTurns,
  MIN_SKILL_COOLDOWN,
  deadPerkEffectMult,
} = require('./combat/skill-levels');
// Роли, контры и состав отряда — отдельный модуль.
const {
  inferRole,
  COMBAT_TARGETING,
  roleFamily,
  ROLE_COUNTER,
  MONSTER_WEAKNESS_BONUS,
  counterRoleFor,
  SAME_ELEMENT_BONUS,
  squadElement,
  applySquadElementBonus,
  MYTHIC_RIVALRY_HP_PENALTY,
  mythicCount,
  applyMythicRivalry,
  roleCounterMultiplier,
} = require('./combat/roles');
// Оценка мощи бойца — отдельный модуль (входит в хэш версии баланса).
const {
  SKILL_POWER_DAMAGE,
  SKILL_POWER_HEAL,
  SKILL_POWER_BEHAVIOR,
  skillsPowerFactor,
  estimateBattlerPower,
} = require('./combat/power');
// Крит и защита: шанс и сила крита (точность, редкость), защита от статов, пробитие точностью. — отдельный модуль.
const {
  ACC_CRIT_COEF,
  ACC_CRIT_SOFT_CAP,
  CRIT_CHANCE_CAP,
  CRIT_MULT_CAP,
  ACC_CRIT_DMG_PER_POINT,
  ACC_CRIT_DMG_CAP,
  STAT_DEF_ATTACK_WEIGHT,
  STAT_DEF_MAX,
  statDefenseValue,
  accuracyPierce,
  statDefenseMitigation,
  RARITY_CRIT_MULT,
  baseCritMultiplier,
  accCritDamageBonus,
  softCap,
  softFloor,
  softBudget,
} = require('./combat/crit-defense');
// Статусы: наложение и истечение, затухание контроля, стаки DoT, влияние интеллекта на контроль и лечение. — отдельный модуль.
const {
  CC_SKIP_TURN,
  CC_BLOCK_SKILLS,
  hasTaunt,
  hasActiveStatus,
  isSkipControlled,
  intShare,
  intHealFactor,
  intCcFactor,
  intCcResist,
  applyStatusToTarget,
  statusPower,
  expireStatuses,
  supportHealFactor,
  antiHealFactor,
  DOT_MAX_STACKS,
} = require('./combat/statuses');
// Пассивки battle-arena и кап урона со временем: таблица пассивок, триггеры, ауры, кап тика DoT по кастеру. — отдельный модуль.
const {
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
  expectedHitForDotCap,
  dotTickCapForCaster,
} = require('./combat/passives');
// Цели и попадание: сидированный ГСЧ, центр строя, выбор цели, расчёт удара с критом, уклонение. — отдельный модуль.
const {
  createSeededRng,
  pickTarget,
  resolveHit,
  baseDodgeChance,
  checkDodge,
} = require('./combat/targeting');
// Отчёт о бое: сводка урона, лечения и действий по сторонам. — отдельный модуль.
const {
  buildCombatReport,
} = require('./combat/report');
// Действия бойца: ярость, выбор действия (ульта, навык, атака), перезарядки, множители урона и лечения навыка, эффекты навыков-баффов. — отдельный модуль.
const {
  RAGE_PER_ACTION,
  RAGE_PER_HIT_TAKEN,
  RAGE_PER_CRIT_TAKEN,
  RAGE_MAX,
  SKILLS_FROM_ROUND,
  chooseAction,
  skillCooldownRounds,
  skillDamageMultiplier,
  skillHealMultiplier,
  skillHasDamage,
  skillHasHeal,
  NEGATIVE_STATUSES,
  applyUtilityBuffEffects,
  skillWouldHelp,
  tickCooldowns,
  isHeroUnit,
  rageCapOf,
  ultRageThreshold,
  rageFromHit,
  rageForAction,
  RAGE_PER_KILL_HERO,
} = require('./combat/actions');
// Вампиризм навыка (behavior.lifesteal): доля нанесённого урона, которая лечит
// героя. Зеркало карточки — frontend/src/utils/skillStats.js SKILL_LIFESTEAL_PCT.
const SKILL_LIFESTEAL_PCT = 0.25;

/**
 * Fx навыка из каталога — только визуал. Статус, подобранный fx-маппингом по
 * ИМЕНИ, раньше вешался по-настоящему поверх behavior: Bloody Slash поджигал,
 * Heaven's Verdict замедлял, а The Unmaking оглушал дважды за удар (fx + behavior)
 * и вдвое быстрее выжигал затухание контроля цели. Статусы таких навыков вешает
 * behavior; лог берёт их оттуда же (ветка logStatus в pushHit).
 */
function catalogFx(fx, skill) {
  if (!hasCatalogBehavior(skill) || !fx?.statusApply) return fx;
  return { ...fx, statusApply: null, statusDuration: 0 };
}


// Лидерская аура КОМАНДИРА по роли — постоянный командный бафф (заказ владельца:
// «если командир, увеличивает союзным атаку/защиту»). Разные роли — разные
// способности. Значения скромные: обе стороны обычно с командиром, поэтому в
// PvP это ~нейтрально; в PvE растут обе стороны, длина боя чуть короче.
//
// ВАЖНО: аура НЕ мутирует статы. atk — чистый множитель исходящего урона
// (commanderDmgMult), def — passiveDefPct (снижение входящего). Оба НЕ входят в
// estimateBattlerPower и кап DoT, поэтому отображаемая мощь и «единая мощь»
// (squadPowers === powerA) остаются согласованными — иначе бой врал бы про силу.
// 2.1.x: числа переехали в shared/passives.json (leadership.aura) — карточка
// героя показывает эту строку в пассивке, и брать её ей больше неоткуда, кроме
// как из таблицы, по которой считает бой.
//
// 2026-09-12 (решение владельца по референсу: «если герой командир — даёт
// дополнительно бонус всем, а не командирам — бонус командиру и себе в
// пассивках»; «пассивка — одна характеристика, а не атака и защита сразу»).
// Бонус больше не зависит от роли: его задаёт ПАССИВКА героя. Та же
// характеристика, что пассивка даёт самому герою (атака, защита, здоровье или
// крит), уходит отряду:
//   — герой-командир: всем союзникам, доля commanderShare от его значения;
//   — не командир: себе и командиру, доля followerShare (командира нет — себе);
//     с 2026-09-13 в отряде со строем — только с места «ОПОРА» (SUPPORT_SLOT).
// Значение растёт с уровнем пассивки — тем же множителем, что и сама пассивка.
const LEADERSHIP = require('../shared/passives.json').leadership;
function applyStatBonus(f, stat, x) {
  if (!f || !(x > 0)) return;
  if (stat === 'passiveAtk') f.commanderDmgMult = (Number(f.commanderDmgMult) || 1) * (1 + x);
  else if (stat === 'passiveDef') f.passiveDefPct = (f.passiveDefPct || 0) + x;
  else if (stat === 'passiveCrit') f.critChanceBonus = (f.critChanceBonus || 0) + x;
  else if (stat === 'passiveHp') {
    const before = f.maxHp;
    f.maxHp = Math.max(1, Math.round(f.maxHp * (1 + x)));
    f.curHp = Math.max(1, Math.round(f.curHp * (f.maxHp / Math.max(1, before))));
  }
}
// Уточнение владельца (2026-09-12): «у кого есть значок командира — пишешь
// "если герой командир", у кого нет — "увеличивает себе и командиру"; если
// герой не командир, не должно быть слишком много баффов». Поэтому:
//   — атакер/маг (может быть командиром): бонус отряду ТОЛЬКО когда он командир;
//   — танк/саппорт (командиром не бывает): своя прибавка — всему отряду
//     (teamStat), вторая характеристика — себе и командиру.
function applyCommanderAura(team, commander) {
  for (const f of team || []) {
    if (!f) continue;
    if (f.teamStat && f.teamValue > 0) {
      for (const al of team) applyStatBonus(al, f.teamStat, f.teamValue);
    }
    if (!f.leaderStat || !(f.leaderValue > 0)) continue;
    if (isCommanderRole(f.role)) {
      if (f !== commander) continue;
      const x = f.leaderValue * LEADERSHIP.commanderShare;
      for (const al of team) { if (al) { applyStatBonus(al, f.leaderStat, x); al.commanderAura = true; } }
    } else {
      // 2026-09-13: «себе и командиру» — только с места «ОПОРА» (commander.js
      // SUPPORT_SLOT); отряд без расстановки — прежнее правило.
      if (!onSupportSlot(team, f)) continue;
      const x = f.leaderValue * LEADERSHIP.followerShare;
      applyStatBonus(f, f.leaderStat, x);
      if (commander && commander !== f) applyStatBonus(commander, f.leaderStat, x);
    }
  }
}

// Длина боя с БЮДЖЕТОМ УРОНА (мировой/ежедневный/гильд-босс): раунды — это
// бюджет, за который отряд должен снять с босса максимум. Такой бой обязан
// кончаться по пределу, иначе «бюджет» перестаёт быть бюджетом. Поведение
// такого боя (эскалация sudden death, исход по очкам) — прежнее.
const BOSS_BATTLE_ROUNDS = 24;
// 2.0.20: 36 → 50. Живучесть героев выросла (HP_PER_STA), бои стали длиннее,
// и прежняя страховка начала срабатывать как обычный исход у отрядов без
// снаряжения — 30% боёв упирались в предел и решались остатком здоровья.
const MAX_ROUNDS_HARD_CAP = 50;
// Обычный бой (арена, данж, башня, форты, война) идёт ДО УНИЧИТОЖЕНИЯ одной
// стороны — победы «по очкам» (выжившие → %HP → урон) как обычного исхода
// больше нет. Раунды остаются счётчиком и основой длительностей/кульдаунов;
// предел — только страховка, до которой бой доходить не должен: sudden death
// ниже усиливается, пока живые не начнут умирать.
// 1.9.61: страховка опущена 120 → 30. Замер 420 боёв разными составами:
// медиана 16 раундов, 90% укладываются в 28, 99% в 34, самый долгий 37 — то
// есть до тридцатого доживает 4% боёв, а прежний предел был втрое длиннее
// самого долгого реального боя и просто жёг время расчёта (бои считаются на
// бессерверных функциях с жёстким лимитом). Усиление sudden death при этом
// ОСТАЁТСЯ включённым — именно оно и доводит бой до добивания. Передавать
// предел через options.maxRounds для этого нельзя: явный предел включает
// бюджетный режим, а он усиление выключает, и доля боёв, решённых по
// здоровью, подскакивает с 4% до 16.4% (замер на тех же парах).
// 2.0.20: 30 → 44. Замер после подъёма живучести: отряд В СНАРЯЖЕНИИ кончает
// бой за 19.6 раунда (это и есть цель владельца), а голый отряд — за 28.1, и
// при прежнем пределе почти треть таких боёв не доводилась до добивания.
const ELIMINATION_MAX_ROUNDS = 44;
// PvP — до 50 раундов и без ничьих (решение владельца 2026-09-13: «ничьи не
// должно быть, бьётся до 50 раундов»; 12.09 предел снимали совсем — страховка
// 300). Бой добивает нарастание с SUDDEN_DEATH_FROM_ROUND — урон +12% за раунд,
// лечение затухает до нуля, кап удара растёт; редкий бой, доживший до 50-го,
// решается долей HP → нанесённым уроном → жребием по сиду (итог боя ниже).
const PVP_MAX_ROUNDS = 50;
// Щит-запас героя на арене (решение владельца 13.09 после аудита): в единицах
// урона арены щит стал честным, как лечение, но щитовые герои потеряли 4–5 п.п.,
// танки 3–4. Множитель возвращает щиту долю в арене, не ломая единиц.
const PVP_SHIELD_POOL_MULT = 1.5;
// Перелечение героя игрока уходит в щит-запас (решение владельца 13.09): лечение
// теряло 25–98% в перелечении, и множитель лечения был мёртвым вложением.
// Доля 50% и потолок 20% HP — как у пассивки aegisgen.
const OVERHEAL_SHIELD_SHARE = 0.5;
const OVERHEAL_SHIELD_CAP = 0.20;
// Шанс «Доп. удара» = скорость атаки × 2 (решение владельца 13.09): даже с
// полным ударом вложение «+10% скорости» оставалось в шуме (+0.6±0.9 п.п.).
// Шанс сверх 100% не сгорает — усиливает сам доп. удар (как крит сверх 100%).
const ATTACK_SPEED_CHANCE_MULT = 2;
// «Доп. удар» героя игрока — повтор его «Атаки» (навык 1-го слота: процент и
// уровень) в этой доле (решение владельца 13.09). Удар от базовой атаки был в
// 5–7 раз слабее удара навыком на 10-м уровне, и строка прокачки «Скорость
// атаки» 40→50 давала −0.1±1.1 п.п. при +1.4–2.2 у «Атаки» и «Силы крита».
const ATTACK_SPEED_HIT_SHARE = 0.5;
// Раунд, с которого начинается sudden death. Та же точка, что была при
// пределе 24 (maxRounds − 4 = 20): темп обычных боёв не меняется.
// Точка добивания сдвинута вместе с пределом (та же дистанция в 10 раундов до
// страховки): раньше sudden death включался в середине обычного боя и гнал темп
// там, где бой и так шёл нормально.
const SUDDEN_DEATH_FROM_ROUND = 34;
/** Per-hit damage caps as fraction of target maxHp (kind → pct). */
// PvE (2026-09-13, «ульта успевает в любом бою»): бои башни и подземелья идут
// 1–6 раундов, и ульта с 4-го раунда почти не выходила (25–99% навыков без
// каста). Героям игрока в PvE — стартовая ярость в половину цены ульты и ульта
// со 2-го раунда. Арена и монстры — прежние правила.
const SKILLS_FROM_ROUND_PVE_ULT = 2;
const PVE_START_RAGE_SHARE = 0.5;

const HIT_CAP_PCT = {
  ultimate: 0.80,
  power: 0.60,
  aoe: 0.48,
  attack: 0.42,
  reflect: 0.35,
  default: 0.42,
};
function seasonDamageMult(fighter, seasonModifier) {
  if (!seasonModifier) return 1;
  let mult = 1;
  if (seasonModifier.element && fighter.element === seasonModifier.element && seasonModifier.elementDamageBonus) {
    mult *= seasonModifier.elementDamageBonus;
  }
  if (seasonModifier.role && fighter.role === seasonModifier.role && seasonModifier.roleDamageBonus) {
    mult *= seasonModifier.roleDamageBonus;
  }
  return mult;
}

function seasonHealMult(seasonModifier) {
  if (!seasonModifier?.healFactor) return 1;
  return seasonModifier.healFactor;
}

/**
 * Версия формата лога боя. Поднимать, когда клиентский реплей
 * (frontend/public/arena/engine.js, ENGINE_LOG_VERSION) без обновления покажет
 * новый лог неверно: новое обязательное поле, смена смысла существующего.
 * Необязательные новые поля версию не требуют — движок их просто не читает.
 */
const BATTLE_LOG_VERSION = 1;

function simulateBattle(teamA, teamB, focusTargetName = null, options = {}) {
  const rng = createSeededRng(options.seed);
  const useCurrentHp = options.useCurrentHp === true;
  // Ручка выключения защитного процента (defPct, пассивная защита, стат
  // «Защита», BA-ауры). Арена её НЕ использует: routes/battle.js передаёт
  // noDefensePct: false — защита возвращена на арену в 2.0.20 (см. комментарий
  // у вызова). Флаг оставлен для будущих режимов.
  const noDefensePct = options.noDefensePct === true;
  // PvP-бой: включает ролевой буст стат-защиты (2.0.27, только арена). PvE не
  // ставит этот флаг — там защита и сложность прежние.
  const isPvp = options.pvp === true;
  const seasonModifier = options.seasonModifier || null;
  // Явный options.maxRounds = бой с бюджетом урона (боссы, тесты, симуляторы):
  // предел и эскалация прежние. Без него — бой на уничтожение: длинный
  // страховочный предел + усиливающийся sudden death (см. константы выше).
  const explicitMaxRounds = Number.isFinite(Number(options.maxRounds)) && Number(options.maxRounds) > 0
    ? Math.round(Number(options.maxRounds))
    : null;
  const budgetMode = explicitMaxRounds != null;
  // PvE-добавки героям игрока (стартовая ярость, ульта со 2-го раунда) — только
  // в боях с монстрами на уничтожение: башня, подземелье, карта (ревью 13.09).
  // Не в бою с лимитом раундов (мировой, ежедневный, альянсовый босс: урон по
  // ним — рейтинг и награды, запас боссов прогнозировался по старым правилам —
  // добавки подняли урон ×1.66) и не там, где с обеих сторон отряды игроков
  // (война альянсов, форт): это PvP по сути.
  const sideHasPlayer = (list) => (list || []).some((h) => h && h.playerHero);
  const pveSkillBoost = !options.pvp && !budgetMode && !(sideHasPlayer(teamA) && sideHasPlayer(teamB));
  const maxRounds = budgetMode
    ? Math.max(1, Math.min(MAX_ROUNDS_HARD_CAP, explicitMaxRounds))
    : (options.pvp ? PVP_MAX_ROUNDS : ELIMINATION_MAX_ROUNDS);
  const suddenDeathFrom = budgetMode
    ? Math.max(1, maxRounds - 4)
    : SUDDEN_DEATH_FROM_ROUND;
  // Эскалация sudden death в бою на уничтожение: лечение затухает до нуля, а
  // потолок урона за удар поднимается — «вечной» раскладки (хил перекрывает
  // урон) быть не может, и бой обязан кончиться добиванием, а не пределом.
  // В бюджетном режиме обе ручки выключены: урон по боссу не должен съехать.
  const sdStep = () => Math.max(0, round - suddenDeathFrom + 1);
  const sdHealScale = () => (budgetMode || round < suddenDeathFrom ? 1 : Math.max(0, 1 - 0.15 * sdStep()));
  const sdHitCapPct = (basePct) => (budgetMode || round < suddenDeathFrom
    ? basePct
    : Math.min(1, basePct + Math.min(0.5, 0.04 * sdStep())));
  // Запас здоровья этого боя: PvP поднимает его (см. PVP_HP_SCALE), остальные
  // режимы считают как прежде.
  const hpScale = Number(options.hpScale) > 0 ? Number(options.hpScale) : 1;
  // Масштаб эффектов «% от макс. HP» (2.1.x, аудит боя). Лечение навыков,
  // пассивные хилы, реген и DoT считаются от maxHp, который hpScale уже
  // раздул, а прямой урон режется damageScale. На арене (÷10 урона, ×5 HP)
  // лечение шло 192–198% от урона, 80% боёв упирались в предел раундов и
  // решались процентом HP. Множитель возвращает соотношение «урон : лечение :
  // DoT» к тому же, что в PvE (там оба масштаба = 1 и множитель = 1).
  // Вампиризм и шипы считаются от уже уменьшенного урона — их не трогаем.
  const pctHpEffectBase = (Number(options.damageScale) > 0 ? Number(options.damageScale) : DAMAGE_SCALE) / hpScale;
  // Перевод щит-запаса («сырые» единицы HP носителя) в единицы урона боя: как
  // лечение и DoT (pctHpEffectScale), на арене — с множителем щита.
  const shieldUnitScale = () => (pctHpEffectScale > 0 ? pctHpEffectScale : 1) * (options.pvp ? PVP_SHIELD_POOL_MULT : 1);
  // Разгон урона (PvP, см. PVP_DAMAGE_RAMP в combat-scale): первые раунды бьют
  // слабее и доходят до полного к fullAt. Масштаб один на ВСЁ, что снимает или
  // возвращает здоровье, — прямой урон (pushHit), DoT, лечение и реген навыков.
  // Если разогнать только прямой урон, яды и хилеры в начале боя стали бы
  // впятеро сильнее ударов и перекроили бы расклад героев.
  const ramp = options.damageRamp;
  const rampOn = !!(ramp && Number(ramp.fullAt) > 1 && Number(ramp.start) > 0 && Number(ramp.start) < 1);
  const damageRampAt = (r) => (rampOn
    ? Math.min(1, ramp.start + (1 - ramp.start) * (Math.max(1, r) - 1) / (ramp.fullAt - 1))
    : 1);
  let pctHpEffectScale = pctHpEffectBase * damageRampAt(1);
  const prep = (list, side) => list.map((h, index) => ({
    ...h,
    combatantId: `${side}-${h.uid || h.templateId || h.name || 'unit'}-${index}`,
    curHp: Math.max(1, Math.round((useCurrentHp
      ? Math.max(1, Math.min(h.maxHp, Number.isFinite(h.hp) ? Math.round(h.hp) : h.maxHp))
      : Math.max(1, Math.round(h.maxHp || 1))) * hpScale)),
    maxHp: Math.max(1, Math.round((h.maxHp || 1) * hpScale)),
    side,
    // Статы КОПИРУЕМ (2.0.11). Спред выше поверхностный, поэтому боец получал
    // ту же ссылку, что и герой снаружи, — а applyPassives пишет в неё
    // напрямую. Пять боёв подряд одним объектом накручивали силу Морозной
    // Вдовы с 606 до 1067. Живые режимы это не задевало (там боец собирается
    // заново на каждый бой), а вот симуляторы баланса строят отряд ОДИН раз и
    // гоняют сотни боёв — калибровка сложности поехала бы вверх.
    stats: { ...(h.stats || {}) },
    // Делитель урона этого боя (PvP его понижает, см. PVP_DAMAGE_SCALE).
    // Живёт на бойце, а не глобально: иначе два одновременных боя
    // разных режимов затирали бы масштаб друг другу.
    damageScale: Number(options.damageScale) > 0 ? Number(options.damageScale) : DAMAGE_SCALE,
    role: h.role || inferRole(h.stats),
    skills: h.skills || [],
    level: h.level || 1,
    cds: { 1: 0, 2: 0, 3: 0, 4: 0 },
    // Стартовая ярость героя игрока в PvE — половина цены ульты (2026-09-13):
    // вместе с ультой со 2-го раунда она успевает и в коротком бою.
    rage: (pveSkillBoost && h.playerHero) ? Math.round(PVE_START_RAGE_SHARE * ultRageThreshold(h)) : 0,
    statuses: Array.isArray(h.statuses)
      ? h.statuses
        .filter((s) => s && s.type)
        .map((s) => ({
          type: s.type,
          expiresRound: Number.isFinite(s.expiresRound) ? s.expiresRound : 99,
          // Сила уже ограничена при наложении (applyStatusToTarget: монстрам —
          // 2.5, героям игрока — без среза, 2026-09-13). Второй срез здесь резал
          // стак DoT (до 3 наложений) до одного при пересборке снапшота.
          // Снапшот — входные данные: битое/раздутое значение не должно давать
          // бесконечный статус (ревью 13.09). 25 — далеко за пределом, до
          // которого доходит честное наложение героя игрока.
          power: Number.isFinite(s.power) ? Math.min(25, Math.max(0.5, s.power)) : 1,
          // Остаток пропусков контроля переживает пересборку (useCurrentHp-
          // снапшоты): иначе оглушённый в снапшоте боец «оттаивал» мгновенно.
          remainingSkips: Number.isFinite(s.remainingSkips) ? s.remainingSkips : undefined,
          // Кап DoT-тика переживает пересборку статуса (useCurrentHp-снапшоты).
          tickCap: Number.isFinite(s.tickCap) ? s.tickCap : undefined,
          // Поля «вложений без стен» (2026-09-13) тоже переживают пересборку:
          // запас щита, основа DoT от удара кастера, пометка «наложил герой
          // игрока». И число стаков DoT — без него три стака становились одним,
          // и стакать можно было сверх DOT_MAX_STACKS.
          // Запас щита — не больше максимума HP носителя, стаки — не больше
          // DOT_MAX_STACKS, основа DoT — неотрицательная.
          absorbHp: Number.isFinite(s.absorbHp) ? Math.max(0, Math.min(Number(h.maxHp) || 0, s.absorbHp)) : undefined,
          dotBase: Number.isFinite(s.dotBase) ? Math.max(0, s.dotBase) : undefined,
          playerSrc: s.playerSrc ? true : undefined,
          stacks: Number.isFinite(s.stacks) ? Math.max(1, Math.min(DOT_MAX_STACKS, Math.round(s.stacks))) : undefined,
        }))
      : [],
    cheatDeathUsed: false,
    mythicTraitKey: h.mythicTraitKey || null,
    voidClockUsed: false,
    abyssalDominionUsed: false,
    skipNextTurn: false,
    // Кэш behavior-флагов уровня бойца (срабатывают вне конкретного навыка),
    // чтобы не дергать resolveSkillBehavior на каждый удар.
    counterOnDodge: (h.skills || []).some((s) => resolveSkillBehavior(s).counterOnDodge),
  }));

  /**
   * ПАССИВНЫЕ НАВЫКИ (2.0.10).
   *
   * До этого все навыки были активными: боец раз в несколько раундов выбирал
   * один из четырёх и бил. Пассивка — навык с `passive: true`: он не занимает
   * ход, не имеет кулдауна и действует весь бой.
   *
   * Реализован не как статус с длительностью, а как ПОСТОЯННЫЙ МНОЖИТЕЛЬ статов
   * при сборке бойца. Причина: статусы истекают, чистятся `cleanse` и
   * перекрываются одноимённым баффом — пассивка не должна ни истекать, ни
   * сниматься врагом, иначе она перестаёт быть свойством героя.
   *
   * Что понимает: `passiveAtk`, `passiveDef`, `passiveHp`, `passiveSpd`,
   * `passiveCrit` — доли (0.12 = +12%). Уровень навыка НЕ учитываем: пассивка
   * открывается сразу и растёт вместе со статами героя.
   */
  const applyPassives = (fighter) => {
    let hpMult = 1;
    for (const skill of fighter.skills || []) {
      if (!skill?.passive) continue;
      // Пассивка — веха 10 уровня, как ульта у остальных героев. Неоткрытый
      // навык приходит в бой со `level: 0`, но остаётся в списке: без этой
      // проверки герой получал бы бонус с первого уровня в обход лестницы.
      const unlock = Number(skill.unlockLevel) || 1;
      if ((Number(fighter.level) || 1) < unlock) continue;
      const bh = resolveSkillBehavior(skill) || {};
      // Механика донора (battle-arena): id пассивки приезжает в behavior и
      // выставляется бойцу — дальше её разводят resolveHit/pushHit/тик раунда.
      // Тот же уровневый гейт, что у статовых бонусов: до вехи пассивки нет.
      if (bh.passiveId && !fighter.passiveId) {
        fighter.passiveId = bh.passiveId;
        fighter.passiveName = skill.name || null;
      }
      // Уровень навыка усиливает пассивку (2.0.13). Раньше он не учитывался
      // вовсе: игрок платил алмазы за улучшение, уровень рос, а проценты
      // стояли на месте.
      //
      // Шаг больше, чем у активных умений (15% против 8% за уровень): у
      // активного навыка прокачка двигает крупное число урона, а у пассивки —
      // проценты в районе десяти, и при шаге 8% пять уровней меняли силу героя
      // меньше чем на 4%. Такую прибавку за алмазы никто не заметит.
      const lvlScale = skillLevelScale(skill, PASSIVE_LEVEL_STEP);
      const gain = (v) => (Number(v) || 0) * lvlScale;
      // 2026-09-12 (решение владельца): у танка и саппорта своя прибавка
      // пассивки идёт ВСЕМУ отряду — её раздаёт applyCommanderAura вместе с
      // бонусом командира; атакеры и маги получают её сами.
      const teamPassive = isSupportRole(fighter.role);
      if (bh.passiveAtk && !teamPassive) {
        const atk = gain(bh.passiveAtk);
        fighter.stats.str = Math.round(fighter.stats.str * (1 + atk));
        fighter.stats.int = Math.round(fighter.stats.int * (1 + atk));
      }
      // Защита — процент снижения входящего урона, а НЕ прибавка к sta: в бою
      // sta не участвует вовсе (живучесть приходит готовым maxHp), и «+10% к
      // защите» через неё было бы пустышкой — замер показал ровно это.
      if (bh.passiveDef && !teamPassive) fighter.passiveDefPct = (fighter.passiveDefPct || 0) + gain(bh.passiveDef);
      if (bh.passiveSpd && !teamPassive) fighter.stats.agi = Math.round(fighter.stats.agi * (1 + gain(bh.passiveSpd)));
      if (bh.passiveCrit && !teamPassive) fighter.critChanceBonus = (fighter.critChanceBonus || 0) + gain(bh.passiveCrit);
      if (bh.passiveHp && !teamPassive) hpMult *= 1 + gain(bh.passiveHp);
      // Отрядный бонус пассивки (2026-09-12, решение владельца: «командиру —
      // другая характеристика»). Себе пассивка даёт свою характеристику, а через
      // командира уходит ДРУГАЯ — behavior.leaderStat. Величина — от значения
      // самой пассивки на её уровне (см. applyCommanderAura).
      const selfStat = ['passiveAtk', 'passiveDef', 'passiveHp', 'passiveCrit', 'passiveSpd'].find((k) => bh[k]);
      if (selfStat && bh.leaderStat) {
        fighter.leaderStat = bh.leaderStat;
        fighter.leaderValue = gain(bh[selfStat]);
      }
      if (selfStat && teamPassive) {
        fighter.teamStat = selfStat;
        fighter.teamValue = gain(bh[selfStat]);
      }
    }
    if (hpMult !== 1) {
      // Живучесть поднимаем и у максимума, и у текущего HP: иначе боец начинал
      // бой раненым (curHp остался бы прежним при выросшем maxHp).
      const before = fighter.maxHp;
      fighter.maxHp = Math.max(1, Math.round(fighter.maxHp * hpMult));
      fighter.curHp = Math.max(1, Math.round(fighter.curHp * (fighter.maxHp / Math.max(1, before))));
    }
    return fighter;
  };

  const a = prep(teamA, 'A').map(applyPassives);
  const b = prep(teamB, 'B').map(applyPassives);

  // Командир каждого отряда — ближайший к первому слоту атакующий герой. Его
  // баффы уходят на весь отряд, а танки/саппорты баффают себя и командира
  // (см. applyUtilityBuffEffects). Метка живёт на бойце весь бой.
  const commanderA = designateCommander(a);
  const commanderB = designateCommander(b);
  // Лидерская аура: командир постоянно усиливает отряд (заказ владельца — «если
  // командир, то увеличивает союзным атаку/защиту»). Разные способности по роли:
  // это и есть «разные способности навыков» на уровне лидера. Модель — как у
  // пассивок: постоянный множитель статов при сборке, не истекающий статус.
  applyCommanderAura(a, commanderA);
  applyCommanderAura(b, commanderB);
  // Стартовый HP для реплея клиента (serializeSide → startHp). Только запись,
  // на ход боя не влияет; hpLeft в итоге — уже остаток ПОСЛЕ боя.
  for (const f of [...a, ...b]) f.startHp = f.curHp;
  const log = [];
  let round = 1;

  const aliveA = () => a.filter(f => f.curHp > 0);
  const aliveB = () => b.filter(f => f.curHp > 0);
  const sideTeam = (fighter) => (fighter.side === 'A' ? a : b);
  const baseDamage = (f) => {
    let mult = (f.damageMult || 1) * seasonDamageMult(f, seasonModifier);
    if (f.mythicTraitKey === 'first_vein') {
      const controlled = hasActiveStatus(f, CC_SKIP_TURN, round)
        || hasActiveStatus(f, CC_BLOCK_SKILLS, round);
      if (controlled) {
        // First Vein: mark ATK bonus resets while controlled
      } else {
        const foes = f.side === 'A' ? b : a;
        const marked = foes.filter((e) => e.curHp > 0 && statusPower(e, 'mark', round) > 0).length;
        mult *= 1 + Math.min(0.45, marked * 0.08);
      }
    }
    // Late-fight sudden death: escalate damage so regen stalemates resolve.
    if (round >= suddenDeathFrom) {
      mult *= 1 + 0.12 * (round - suddenDeathFrom + 1);
    }
    const role = String(f.role || '').toLowerCase();
    const usesInt = role === 'mage' || role === 'support';
    const primary = usesInt ? f.stats.int : f.stats.str;
    const secondary = usesInt ? f.stats.str : f.stats.int;
    return (primary * 1.8 + secondary * 1.1) * mult;
  };

  function tryAbyssalDominion(fighter) {
    if (fighter.mythicTraitKey !== 'abyssal_dominion' || fighter.abyssalDominionUsed) return;
    if (fighter.curHp <= 0 || fighter.curHp > fighter.maxHp * 0.5) return;
    fighter.abyssalDominionUsed = true;
    applyStatusToTarget(fighter, 'shield', 2, round, 2.2);
    applyStatusToTarget(fighter, 'taunt', 1, round, 1);
    log.push({
      round,
      attacker: fighter.name,
      target: fighter.name,
      attackerId: fighter.combatantId,
      targetId: fighter.combatantId,
      attackerSide: fighter.side,
      targetSide: fighter.side,
      damage: 0,
      targetHpLeft: fighter.curHp,
      kind: 'buff',
      skillName: 'Abyssal Dominion',
      actionType: 'mythic',
      statusApply: 'shield',
      statusDuration: 2,
      attackerRage: fighter.rage,
      targetRage: fighter.rage,
    });
  }

  function pushHit(attacker, target, dmgRaw, isCrit, kind, skillName, actionType, skill = null, isRiposte = false) {
    // ДЕЛИТЕЛЬ УРОНА — здесь, а не в resolveHit. Через resolveHit проходят не
    // все удары: замер показал, что обычная атака делилась правильно (÷9.7), а
    // площадная почти нет (÷1.8) — площадь и часть навыков считают урон своим
    // путём. pushHit же — единственная точка, через которую проходит КАЖДЫЙ
    // удар, поэтому масштаб применяется ровно один раз и ко всему.
    const dmgScale = (attacker?.damageScale || DAMAGE_SCALE) * damageRampAt(round);
    if (dmgScale !== 1) dmgRaw = Math.max(0, Math.round(dmgRaw * dmgScale));
    // Что именно повесил behavior-путь — для лога (2.0.11). Раньше в событии
    // стоял только статус из fx, и по логу нельзя было доказать, что метка,
    // анти-хил или замедление вообще применились: аудит ловил их лишь по
    // состоянию цели.
    const behaviorStatuses = [];
    // Длительности тех же статусов (2026-09-13): реплей рисует по ним бейдж и
    // гасит его в срок — раньше дебаффы с ударов в реплее не показывались вовсе.
    const behaviorDurations = [];
    const applyBehaviorStatus = (type, duration, power, tickCap = null) => {
      // В лог попадает только ФАКТ наложения: иммунитет или затухание контроля
      // могли отклонить статус — тогда событие не должно его показывать.
      // Возвращает фактическую длительность (0 — не наложился) для правки бейджа.
      // Убитый этим ударом статусов не получает (пункт 3 плана после аудита:
      // 4% дебаффов в PvP и 21% в PvE уходили в труп).
      if (target.curHp <= 0) return 0;
      const applied = applyStatusToTarget(target, type, duration, round, power, tickCap, attacker, skill);
      if (applied) {
        behaviorStatuses.push(type);
        behaviorDurations.push(typeof applied === 'number' && applied > 0 ? applied : (Number(duration) || 0));
      }
      return applied;
    };
    const fx = catalogFx(resolveSkillFx(skillName, kind, actionType, skill), skill);
    const skillBehavior = skill ? resolveSkillBehavior(skill) : {};
    if (checkDodge(attacker, target, rng, round)) {
      const dodgeStatus = (fx.statusApply && OFFENSIVE_STATUSES.has(fx.statusApply)) ? fx.statusApply : null;
      log.push({
        round, attacker: attacker.name, target: target.name, damage: 0, targetHpLeft: target.curHp,
        attackerId: attacker.combatantId, targetId: target.combatantId,
        attackerSide: attacker.side, targetSide: target.side,
        kind: 'dodge', skillName: skillName || null, actionType: actionType || kind,
        // Ключ i18n скилла (монстры/боссы); фронт: t(skillNameKey) || skillName.
        skillNameKey: skill?.nameKey || null,
        attackerRage: attacker.rage, targetRage: target.rage,
        fxType: fx.groundFx,
        statusApply: dodgeStatus,
        statusDuration: dodgeStatus ? (fx.statusDuration || 0) : 0,
      });
      // Veil Riposte: боец с counterOnDodge отвечает базовой атакой на любое
      // своё уклонение. isRiposte запрещает встречную контратаку — иначе два
      // дуэлянта с этим флагом зациклили бы друг друга.
      if (!isRiposte && target.counterOnDodge && target.curHp > 0 && attacker.curHp > 0) {
        const riposte = resolveHit(target, baseDamage(target), rng, round);
        pushHit(target, attacker, riposte.damage, riposte.isCrit, 'attack', null, 'attack', null, true);
      }
      return false;
    }
    const roleMult = roleCounterMultiplier(attacker.role, target.role, target);
    const counterMult = roleMult;
    const buffPow = statusPower(attacker, 'buff', round);
    // Бафф атаки: +18%×сила (≈+25% на 1 уровне навыка) — жанровое значение
    // (RAID ±25/50%); прежние +11% не окупали ход служебного навыка (2026-09-13).
    const buffMult = buffPow > 0 ? 1 + buffPow * 0.18 : 1;
    const slowAtk = statusPower(attacker, 'slow', round);
    // Потолки 0.35 / полы 0.7 заменены плавными кривыми (2026-09-13, «вложения
    // без стен»): до прежнего порога значение то же, дальше растёт медленнее, но
    // не упирается. Сила статусов монстров ≤ 2.5 до порогов не доходит — PvE
    // эти кривые не сдвигают; растёт только сила навыков героев 6–10 уровня.
    const slowDmgMult = slowAtk > 0 ? softFloor(1 - 0.1 * slowAtk, 0.7) : 1;
    const markPow = statusPower(target, 'mark', round);
    const markMult = markPow > 0 ? 1 + softCap(0.12 * markPow, 0.35) : 1;
    // Проклятие (2026-09-13) — проклятый БЬЁТ слабее (−14%×сила), а не
    // получает больше урона: иначе оно повторяло уязвимость и метку один в один.
    const cursePow = statusPower(attacker, 'curse', round);
    const curseMult = cursePow > 0 ? softFloor(1 - 0.14 * cursePow, 0.65) : 1;
    // ── Пассивки battle-arena: усиление урона атакующего (донор applyHit) ──
    // Мультипликативно с остальными множителями, ДО бюджета митигации и капа
    // удара. Пороги HP проверяются на момент удара, статусы — активные.
    let baPassiveMult = 1;
    const baPid = attacker.passiveId;
    if (baPid) {
      const tgtHas = (types) => hasActiveStatus(target, types, round);
      const tgtHpFrac = target.maxHp > 0 ? target.curHp / target.maxHp : 1;
      const atkHpFrac = attacker.maxHp > 0 ? attacker.curHp / attacker.maxHp : 1;
      // Условие и множитель — из общей таблицы (shared/passives.json). Раньше
      // они стояли здесь литералами, и карточка героя не могла показать, что
      // именно делает пассивка: игрок видел только «Атака +10%», одинаковую у
      // всех. Теперь бой и подпись читают одно число.
      const pd = PASSIVE_DEFS[baPid];
      if (pd && pd.kind === 'damage' && passiveTriggerFires(pd, { tgtHpFrac, atkHpFrac, tgtHas })) {
        baPassiveMult *= pd.mult;
      }
    }
    // Ауры атаки: пока жив держатель на стороне атакующего — бьёт вся команда.
    const baAttackerTeam = sideTeam(attacker);
    for (const [pid, def] of PASSIVE_AURA_ATK) {
      if (baAttackerTeam.some((o) => o.curHp > 0 && o.passiveId === pid)) baPassiveMult *= def.mult;
    }
    let dmg = Math.max(1, Math.round(dmgRaw * counterMult * buffMult * markMult * curseMult * slowDmgMult * baPassiveMult));
    // Пороговые/условные множители навыков — все строго ДО HIT_CAP (кап остаётся
    // финальной линией защиты баланса). Клампы: mult ≤ 2, pct от maxHp ≤ 0.15.
    const execute = skillBehavior.execute;
    if (execute && target.maxHp > 0) {
      // Добивание: порог проверяется по HP цели ДО этого удара
      const thr = Math.max(0, Math.min(0.9, Number(execute.threshold) || 0));
      const mult = Math.min(2, Number(execute.mult) || 1);
      if (target.curHp / target.maxHp <= thr) {
        dmg = Math.max(1, Math.round(dmg * mult));
      } else if (target.isBoss) {
        // 2.0.21 (жалоба владельца: «первый в рейтинге босса нанёс слишком
        // много, хотя второй и третий сильнее»).
        //
        // У мирового босса запас здоровья измеряется десятками миллионов и за
        // заход не падает даже вполовину — порог добивания недостижим в
        // принципе. Значит герой, у которого добивание стоит на ДВУХ лучших
        // навыках (450% урона), выходил на босса фактически без них: замер дал
        // 6.7 М за сутки против 88.7 М у героя с пробитием — разброс в
        // тринадцать раз при том, что атака у первого ВЫШЕ. Рейтинг решал не
        // прокачка, а наличие пары «боссовых» героев.
        //
        // Против босса добивание теперь работает всегда, но вполсилы: половина
        // бонуса вместо полного. Смысл навыка сохранён — он по-прежнему сильнее
        // всего на добитой цели, — а мёртвым на боссе быть перестал.
        dmg = Math.max(1, Math.round(dmg * (1 + (mult - 1) * 0.5)));
      }
    }
    const rageBelow = skillBehavior.rageBelow;
    if (rageBelow && attacker.maxHp > 0) {
      // Ярость на низком HP атакующего
      const thr = Math.max(0, Math.min(0.9, Number(rageBelow.threshold) || 0));
      if (attacker.curHp / attacker.maxHp <= thr) {
        dmg = Math.max(1, Math.round(dmg * Math.min(2, Number(rageBelow.mult) || 1)));
      }
    }
    if (skillBehavior.vsDebuffed) {
      // Бонус по ослабленной цели: любой активный негативный статус
      const debuffed = (target.statuses || []).some(
        (s) => NEGATIVE_STATUSES.has(s.type) && s.expiresRound > round,
      );
      if (debuffed) {
        dmg = Math.max(1, Math.round(dmg * Math.min(2, Number(skillBehavior.vsDebuffed) || 1)));
      }
    }
    if (skillBehavior.maxHpScale) {
      // Плоская добавка от maxHp цели — анти-босс/анти-танк профиль.
      //
      // 1.9.64: добавка ограничена ТРОЙНЫМ собственным ударом героя. Без этого
      // она не зависела от прокачки вовсе: 6% от здоровья цели против героя —
      // это 1.8К, а против мирового босса с 30 миллионами HP — 1.8 МИЛЛИОНА за
      // удар. Замер: единственный герой с таким навыком (Ashen Dragon Hunter)
      // выбивал по боссу 5.6М за бой при 140–290К у любого другого, включая
      // мификов. Отсюда и жалоба владельца «игрок с 13.8К мощи обошёл игрока с
      // 54.1К»: у первого был этот лучник, и его вклад не зависел ни от статов,
      // ни от уровня.
      //
      // Против героев ограничение не срабатывает (там добавка и так меньше
      // обычного удара) — анти-танковая роль навыка сохранена.
      // 2.0.20: потолок добавки снижен с тройного удара до ОДНОГО. Жалоба
      // владельца — «слабые игроки наносят по мировому боссу больше сильных».
      // Разбор показал: доля от здоровья цели почти не зависит от вложений
      // игрока, поэтому у босса с огромным запасом HP она превращалась в
      // премию за наличие конкретного героя. При тройном потолке Ashen Dragon
      // Hunter выбивал 49 тыс. урона на 1000 мощи против 33 тыс. у следующего
      // за ним — то есть решал не отряд, а один навык. С одинарным потолком
      // разброс между героями упал с ×6.1 до ×4.5, а сам навык остался
      // анти-танковым: против героев ограничение по-прежнему не срабатывает.
      const pct = Math.max(0, Math.min(0.15, Number(skillBehavior.maxHpScale) || 0));
      dmg += Math.min(Math.round(target.maxHp * pct), dmg);
    }
    // Front-line cover: a bypass attacker (mage/archer/assassin) reaching past a
    // still-living tank at a non-tank target loses part of the hit — the tank
    // guards the back row, so going around it is never free.
    if ((attacker.role === 'mage' || attacker.role === 'archer' || attacker.role === 'assassin') && target.role !== 'tank') {
      const guarded = sideTeam(target).some((f) => f.role === 'tank' && f.curHp > 0 && f !== target);
      if (guarded) dmg = Math.max(1, Math.round(dmg * (1 - COMBAT_TARGETING.rangedCoverPenalty)));
    }
    // Единый бюджет митигации: поглощение (absorb) + щит + защита (defPct) складываются
    // и ограничены ОДНИМ капом 0.80 (мин. 20% урона проходит). Раньше absorb (кап 0.7) и
    // defPct (кап 0.75) применялись перемножением → до ~92.5% снижения, и танки стопорили
    // damage-race. Общий аддитивный кап это устраняет, оставляя защиту сильной, но не глухой.
    const absorb = target.equipSpecials?.damageAbsorb || 0;
    const shieldPow = statusPower(target, 'shield', round);
    const shieldAbsorb = shieldPow > 0 ? Math.min(0.35, 0.15 * shieldPow) : 0;
    // noDefensePct выключает весь защитный процент (defPct + пассивка + стат
    // «Защита»). Флаг оставлен как ручка: сейчас его НИКТО не передаёт — на
    // арене защита возвращена в 2.0.20 (routes/battle.js шлёт false), бои
    // удлиннила живучесть, и «оборонительный налог» 1.9.81 перестал решать исход.
    const defPct = noDefensePct ? 0 : (target.statBonuses?.defensePct || 0);
    // Пассивная защита героя (2.0.10) идёт в тот же бюджет митигации: она под тем
    // же капом 0.80 и так же пробивается pierce — свойство героя не должно быть
    // сильнее снаряжения. Выключается вместе с остальным defPct флагом выше.
    const passiveDef = noDefensePct ? 0 : (target.passiveDefPct || 0);
    // Стат «Защита» — с 2.0.11 он тоже режет урон, а не только украшает карточку.
    const statDef = noDefensePct ? 0 : statDefenseMitigation(target, attacker, isPvp);
    // fortify (battle-arena): носитель получает МЕНЬШЕ урона — идёт в общий
    // бюджет митигации с капом 0.80 (как щит, тоже эффект навыка).
    // expose — анти-fortify: цель получает БОЛЬШЕ урона (уходит в минус пула).
    const fortifyPow = statusPower(target, 'fortify', round);
    const exposePow = statusPower(target, 'expose', round);
    const fortifyMit = Math.min(0.30, 0.10 * fortifyPow);
    // Уязвимость на монстре от удара героя игрока — «колено» на 0.40, а не
    // потолок (2026-09-13: на 10-м уровне 100% наложений упирались в 0.40).
    const exposeAmp = attacker.playerHero ? softCap(0.14 * exposePow, 0.40) : Math.min(0.40, 0.14 * exposePow);
    if (target.playerHero) {
      // ГЕРОЙ ИГРОКА (2026-09-13, «вложения без стен», combat/crit-defense.js).
      // Источники защиты складываются долями, как раньше, но без стен: стат
      // «Защита» D/(D+A) без потолков 0.50/0.70, щит и fortify — «колено» на
      // прежних 35% / 30%, а общий бюджет 0.80 — не обрезка, а плавный выход к
      // 100% (softBudget): до 0.80 всё как было, выше каждое вложение
      // добавляет, но снятый урон никогда не доходит до 100%. Замер до правки:
      // у тяжёлого отряда 89–92% ударов упирались в бюджет. Первый вариант —
      // единицы живучести 1/(1+Σ r/(1−r)) — замер A/B отверг: он ослаблял
      // защиту героев на всех тирах (урон по ним ×1.2–1.8), даже там, где
      // бюджет не упирался; просели лекари и танки, fresh на F10 99 → 96%.
      // Уязвимость — отдельный множитель (1 + 0.14×сила), без потолка 0.40.
      // Против «бессмертного танка» защита гаснет в sudden death так же, как
      // лечение (sdHealScale): бой обязан кончиться добиванием.
      // pierce по-прежнему игнорирует всю защиту.
      if (!skillBehavior.pierce) {
        const statDefRaw = noDefensePct ? 0 : statDefenseMitigation(target, attacker, isPvp, true);
        // Щита в сумме нет: у героя игрока он — запас HP (поглощение ниже,
        // перед вычитанием урона), а не процент в бюджете.
        const sum = absorb + defPct + passiveDef + statDefRaw
          + softCap(0.10 * fortifyPow, 0.30);
        // Затухание защиты — только на арене (ревью 13.09): в PvE монстры
        // защиту не теряют, и гасить её одной стороне — сдвиг сложности.
        const mitigation = softBudget(sum) * (options.pvp ? sdHealScale() : 1);
        dmg = Math.max(1, Math.round(dmg * (1 - mitigation) * (1 + 0.14 * exposePow)));
      }
    } else {
      // pierce: удар навыком игнорирует весь пул митигации (absorb+щит+defPct);
      // контры и HIT_CAP при этом работают как обычно.
      const mitigation = skillBehavior.pierce
        ? 0
        : Math.max(-0.30, Math.min(0.80, absorb + shieldAbsorb + defPct + passiveDef + statDef + fortifyMit - exposeAmp));
      // Отрицательная митигация — тоже рабочее значение: expose против цели без
      // защитных источников УСИЛИВАЕТ урон на exposeAmp (нижний кап −0.30, как и
      // кап самого exposeAmp при наложении). Раньше усиление отбрасывалось
      // проверкой `> 0`, и expose-навыки против «голой» цели не делали ничего.
      if (mitigation !== 0) dmg = Math.max(1, Math.round(dmg * (1 - mitigation)));
    }
    // Пассивки battle-arena защитника и защитные ауры — мультипликативно ПОСЛЕ
    // бюджета митигации, как в доноре (там — после def и до щита). Осознанное
    // решение при переносе: итоговый пол урона при полном стеке (кап пула 0.80
    // × 0.9 frostguard × 0.92 dawnward × 0.9 aegisward) ≈ 14.9%, а не 20% —
    // в доноре свой пол (~12%), нам такая глубина нужна не была, но и резать
    // перенесённые пассивки — тоже. Выключаются тем же флагом noDefensePct.
    if (!noDefensePct) {
      let baTakenMult = 1;
      const tgtPid = target.passiveId;
      const selfDef = PASSIVE_DEFS[tgtPid];
      if (selfDef && selfDef.kind === 'selfDef') baTakenMult *= selfDef.taken;
      const baTargetTeam = sideTeam(target);
      for (const [pid, def] of PASSIVE_AURA_DEF) {
        if (baTargetTeam.some((o) => o.curHp > 0 && o.passiveId === pid)) baTakenMult *= def.taken;
      }
      if (baTakenMult < 1) dmg = Math.max(1, Math.round(dmg * baTakenMult));
    }
    if (seasonModifier?.role === target.role && seasonModifier.damageTakenMult) {
      dmg = Math.max(1, Math.round(dmg * seasonModifier.damageTakenMult));
    }
    // Weekly boss modifier (armor_break): цель получает больше урона на этой неделе
    if (target.weeklyModifier?.damageTakenMult) {
      dmg = Math.max(1, Math.round(dmg * target.weeklyModifier.damageTakenMult));
    }
    // 1.9.71: «урон по боссу» с дополнительного слота перековки. Работает по
    // ЛЮБОМУ помеченному боссу PvE (мировой, альянсовый, подземелье, башня,
    // карта, ежедневный) и не действует в PvP — там боссов нет вовсе.
    //
    // Место выбрано до потолка удара (maxHit) намеренно: множитель усиливает
    // удар, но не пробивает ограничитель. Иначе повторилась бы история капа
    // DoT — процент, посчитанный от здоровья босса, обходил бы все рамки.
    if (target.isBoss) {
      const vsBoss = attacker.equipSpecials?.bossDamage || 0;
      if (vsBoss > 0) dmg = Math.max(1, Math.round(dmg * (1 + vsBoss)));
    }
    // Потолок за удар. В бою на уничтожение sudden death поднимает и его
    // (sdHitCapPct), иначе кап 42% + кап митигации 80% могли бы удержать
    // «вечную» раскладку против сильного лечения. В бюджетном режиме — как было.
    const maxHitPct = sdHitCapPct(HIT_CAP_PCT[kind] ?? HIT_CAP_PCT.default);
    // hitCapOnBaseHp (бой башни, TOWER_HP_SCALE): запас HP растягивает бой, а
    // потолок удара считается от исходного HP — иначе он рос вместе с запасом,
    // и силовой босс бил втрое больнее (замер 13.09: F10 85% → 0%).
    const maxHit = Math.max(1, Math.round(target.maxHp * maxHitPct / (options.hitCapOnBaseHp ? hpScale : 1)));
    // Удар героя игрока (2026-09-13): вместо обрезки — «колено». До потолка удар
    // идёт целиком, сверх — на 35%: крит, уровень навыка и урон по боссу работают
    // и выше порога (замер до правки: в башне навыки теряли на потолке до 84%
    // урона, сила и крит-урон на рубежах давали +0…0.4%). Удары монстров —
    // прежний жёсткий потолок: это сложность PvE.
    dmg = attacker.playerHero ? Math.round(softCap(dmg, maxHit)) : Math.min(dmg, maxHit);

    // Щит героя игрока — запас HP (2026-09-13, combat/statuses.js
    // SHIELD_POOL_PER_POWER): поглощает урон целиком, пока не кончится;
    // исчерпанный щит снимается. Процентного щита у героя игрока больше нет —
    // он тонул в бюджете защиты и не рос с 3-го по 10-й уровень.
    // Масштаб запаса — как у лечения и DoT (pctHpEffectScale = делитель урона
    // арены / запас HP боя × разгон): запас считается от maxHp, который подбор
    // темпа раздувает, а удар арены умножен на ×0.25 и разгон. Без масштаба
    // щит на арене гасил в 7–8 раз больше полученного урона (ревью 13.09). В PvE
    // масштаб 1. Исчерпанный щит снимается со статусов целиком — иначе его сила
    // оставалась, и слабое повторное наложение доливало запас до сильного.
    let absorbedByShield = 0;
    let shieldBroken = false;
    if (target.playerHero && dmg > 0) {
      const idx = (target.statuses || []).findIndex((s) => s.type === 'shield' && s.expiresRound > round && s.absorbHp > 0);
      if (idx >= 0) {
        const sh = target.statuses[idx];
        const scale = shieldUnitScale();
        absorbedByShield = Math.min(Math.round(sh.absorbHp * scale), dmg);
        sh.absorbHp = Math.max(0, sh.absorbHp - absorbedByShield / scale);
        dmg -= absorbedByShield;
        if (sh.absorbHp < 1) { target.statuses.splice(idx, 1); shieldBroken = true; }
      }
    }

    const wouldDie = target.curHp - dmg <= 0;
    const alliesOfTarget = sideTeam(target);
    const voidClockBearer = alliesOfTarget.find(
      (f) => f.mythicTraitKey === 'void_clock' && f.curHp > 0 && !f.voidClockUsed,
    );
    if (wouldDie && voidClockBearer) {
      const before = target.curHp;
      dmg = Math.max(0, before - 1);
      target.curHp = 1;
      voidClockBearer.voidClockUsed = true;
      target.skipNextTurn = true;
      log.push({
        round,
        attacker: voidClockBearer.name,
        target: target.name,
        attackerId: voidClockBearer.combatantId,
        targetId: target.combatantId,
        attackerSide: voidClockBearer.side,
        targetSide: target.side,
        damage: 0,
        targetHpLeft: 1,
        kind: 'buff',
        skillName: 'Void Clock',
        actionType: 'mythic',
        attackerRage: voidClockBearer.rage,
        targetRage: target.rage,
      });
    } else if (wouldDie && target.cheatDeath && !target.cheatDeathUsed) {
      const before = target.curHp;
      dmg = Math.max(0, before - 1);
      target.curHp = 1;
      target.cheatDeathUsed = true;
      // Спасение от смерти должно быть видно игроку: иначе юнит выживает
      // с 1 HP после «смертельного» числа без объяснения.
      log.push({
        round,
        attacker: target.name,
        target: target.name,
        attackerId: target.combatantId,
        targetId: target.combatantId,
        attackerSide: target.side,
        targetSide: target.side,
        damage: 0,
        targetHpLeft: 1,
        kind: 'buff',
        skillName: 'Cheat Death',
        actionType: 'cheat_death',
        attackerRage: target.rage,
        targetRage: target.rage,
      });
    } else {
      dmg = Math.min(dmg, target.curHp);
      target.curHp = Math.max(0, target.curHp - dmg);
    }
    tryAbyssalDominion(target);
    // Пассивка soulward: гибель цели лечит живую команду ЕЁ стороны.
    if (target.curHp <= 0) noteFighterDeath(target);
    // Добивание заряжает ульту героя (ульта от ярости, 2026-09-13).
    if (target.curHp <= 0 && isHeroUnit(attacker)) {
      attacker.rage = Math.min(rageCapOf(attacker), (attacker.rage || 0) + RAGE_PER_KILL_HERO);
    }

    target.rage = Math.min(rageCapOf(target), (target.rage || 0) + rageFromHit(target, dmg, isCrit));
    // Сон — мягкий контроль: удар по спящему будит его (2026-09-13).
    if (dmg > 0 && target.curHp > 0 && (target.statuses || []).some((s) => s.type === 'sleep')) {
      target.statuses = target.statuses.filter((s) => s.type !== 'sleep');
      target.ccGuardUntil = round + 1; // проснувшийся — тоже ход без контроля
    }

    const lifestealPct = (attacker.lifestealPct || 0)
      + (attacker.equipSpecials?.lifesteal || 0) // вампиризм с роллов экипировки
      // vamp (battle-arena): статус-вампиризм — хил от наносимого урона.
      + 0.15 * statusPower(attacker, 'vamp', round)
      // Пассивки battle-arena: lifesteal 15% / soulreap 5% от наносимого урона
      // (донор applyHit). Идут в общий кап вампиризма 0.45.
      + passiveNum(attacker.passiveId, 'lifesteal', 'pct')
      // Вампиризм навыка (2026-09-13 — эффект «Атаки» всадников): 25% урона.
      + (skillBehavior.lifesteal ? SKILL_LIFESTEAL_PCT : 0);
    let lifestealHeal = 0;
    if (lifestealPct > 0 && dmg > 0 && attacker.curHp > 0) {
      const antiHealMult = antiHealFactor(attacker, round);
      // sdHealScale: в бою на уничтожение вампиризм затухает в sudden death,
      // иначе самолечение могло бесконечно перекрывать урон.
      // Герой игрока (2026-09-13): «колено» на 0.45 вместо стены — навык,
      // пассивка и печать складываются, избыток работает на 35%.
      const lifestealEff = attacker.playerHero ? softCap(lifestealPct, 0.45) : Math.min(0.45, lifestealPct);
      const heal = Math.round(dmg * lifestealEff * antiHealMult * sdHealScale());
      if (heal > 0) {
        attacker.curHp = Math.min(attacker.maxHp, attacker.curHp + heal);
        lifestealHeal = heal;
      }
    }

    // Пассивки battle-arena при нанесении урона (донор applyHit).
    if (attacker.passiveId === 'aegisgen' && dmg > 0 && attacker.curHp > 0) {
      // «Клинок и щит»: щит от нанесённого урона на 2 раунда. У донора щит —
      // фиксированная сумма (10% урона); у нас щит — процент поглощения
      // (0.15 за единицу силы, кап 0.35), поэтому сила привязана к доле удара
      // от maxHp атакующего: удар в 12.5% maxHp → сила 1.
      const sp = Math.max(0.5, Math.min(2, (dmg / Math.max(1, attacker.maxHp)) * 8));
      // У героя игрока щит — запас HP (13.09). Как у донора: запас = 10% урона,
      // копится до 20% maxHp. Силу щита (sp) для запаса не берём — иначе запас
      // 5–20% maxHp обновлялся на КАЖДОМ ударе и резал входящий урон вчетверо
      // (ревью 13.09). Запас хранится в «сырых» единицах, как у прочих щитов.
      const prevPool = attacker.playerHero
        ? ((attacker.statuses || []).find((s) => s.type === 'shield' && s.expiresRound > round)?.absorbHp || 0)
        : 0;
      // Щит виден в логе событием (как прочие щиты) — иначе иконка на бойце
      // появлялась без объяснения, а фронт реплеит бой именно по логу.
      if (applyStatusToTarget(attacker, 'shield', 2, round, sp)) {
        if (attacker.playerHero) {
          const sh = (attacker.statuses || []).find((s) => s.type === 'shield');
          const scale = shieldUnitScale();
          if (sh) sh.absorbHp = Math.min(Math.round(0.20 * attacker.maxHp), prevPool + Math.round((0.10 * dmg) / scale));
        }
        log.push({
          round,
          attacker: attacker.name,
          target: attacker.name,
          attackerId: attacker.combatantId,
          targetId: attacker.combatantId,
          attackerSide: attacker.side,
          targetSide: attacker.side,
          damage: 0,
          targetHpLeft: attacker.curHp,
          kind: 'buff',
          skillName: attacker.passiveName || null,
          actionType: 'passive',
          fxType: 'shield',
          statusApply: 'shield',
          statusDuration: 2,
          attackerRage: attacker.rage,
          targetRage: attacker.rage,
        });
      }
    }
    if (attacker.passiveId === 'bloodpact' && dmg > 0) {
      // Командный вампиризм: 30% урона — самому раненому живому союзнику
      // (включая самого атакующего, как lowestAlly в доноре).
      const liveAllies = sideTeam(attacker).filter((o) => o.curHp > 0);
      const low = liveAllies.length
        ? liveAllies.reduce((m, o) => (o.curHp / o.maxHp) < (m.curHp / m.maxHp) ? o : m, liveAllies[0])
        : null;
      if (low) {
        const heal = Math.round(dmg * PASSIVE_DEFS.bloodpact.pct * antiHealFactor(low, round) * sdHealScale());
        if (heal > 0) {
          low.curHp = Math.min(low.maxHp, low.curHp + heal);
          // Лечение от пассивки видно в логе, как и обычный вампиризм.
          log.push({
            round,
            attacker: attacker.name,
            target: low.name,
            attackerId: attacker.combatantId,
            targetId: low.combatantId,
            attackerSide: attacker.side,
            targetSide: low.side,
            damage: -heal,
            targetHpLeft: low.curHp,
            kind: 'heal',
            skillName: attacker.passiveName || null,
            actionType: 'passive',
            attackerRage: attacker.rage,
            targetRage: low.rage,
          });
        }
      }
    }
    const chillDef = PASSIVE_DEFS[attacker.passiveId];
    if (chillDef && chillDef.kind === 'onHitStatus' && dmg > 0 && target.curHp > 0 && rng() < chillDef.chance) {
      // Мерзлота: шанс замедлить цель — через общий rng движка; попадает в
      // behaviorStatuses события удара. Числа — из shared/passives.json.
      applyBehaviorStatus(chillDef.status, chillDef.turns, 1);
    }

    // Бафф 'thorns' (reflect-навыки) добавляется к экипировочному thornsPct;
    // общий кап отражения остаётся 0.35. Пассивка thorns battle-arena (18%) —
    // в тот же пул под тем же капом.
    const thornsPct = (target.thornsPct || 0) + statusPower(target, 'thorns', round) * 0.08
      + passiveNum(target.passiveId, 'thorns', 'pct');
    let thornsDamage = 0;
    if (thornsPct > 0 && dmg > 0 && attacker.curHp > 0) {
      // Шипы героя игрока (2026-09-13): «колено» на 0.35 вместо стены.
      const thornsEff = target.playerHero ? softCap(thornsPct, 0.35) : Math.min(0.35, thornsPct);
      const reflect = Math.max(1, Math.round(dmg * thornsEff));
      // Отражение не обходит защиту от смерти: Void Clock и cheat-death
      // атакующего срабатывают так же, как от прямого удара или DoT-тика.
      if (attacker.curHp - reflect <= 0) {
        const alliesOfAttacker = sideTeam(attacker);
        const attackerVoidClock = alliesOfAttacker.find(
          (f) => f.mythicTraitKey === 'void_clock' && f.curHp > 0 && !f.voidClockUsed,
        );
        if (attackerVoidClock) {
          attacker.curHp = 1;
          attackerVoidClock.voidClockUsed = true;
          attacker.skipNextTurn = true;
          log.push({
            round,
            attacker: attackerVoidClock.name,
            target: attacker.name,
            attackerId: attackerVoidClock.combatantId,
            targetId: attacker.combatantId,
            attackerSide: attackerVoidClock.side,
            targetSide: attacker.side,
            damage: 0,
            targetHpLeft: 1,
            kind: 'buff',
            skillName: 'Void Clock',
            actionType: 'mythic',
            attackerRage: attackerVoidClock.rage,
            targetRage: attacker.rage,
          });
        } else if (attacker.cheatDeath && !attacker.cheatDeathUsed) {
          attacker.curHp = 1;
          attacker.cheatDeathUsed = true;
          log.push({
            round,
            attacker: attacker.name,
            target: attacker.name,
            attackerId: attacker.combatantId,
            targetId: attacker.combatantId,
            attackerSide: attacker.side,
            targetSide: attacker.side,
            damage: 0,
            targetHpLeft: 1,
            kind: 'buff',
            skillName: 'Cheat Death',
            actionType: 'cheat_death',
            attackerRage: attacker.rage,
            targetRage: attacker.rage,
          });
        } else {
          attacker.curHp = 0;
        }
      } else {
        attacker.curHp -= reflect;
      }
      thornsDamage = reflect;
    }
    // Отражение может убить атакующего — soulward его стороны срабатывает
    // так же, как от прямого удара (донор: смерть — она и в Африке смерть).
    if (attacker.curHp <= 0) noteFighterDeath(attacker);

    // Damage hits may only apply offensive statuses from FX (never shield/regen/buff on the foe)
    const offensiveFxStatus = (fx.statusApply && OFFENSIVE_STATUSES.has(fx.statusApply))
      ? fx.statusApply
      : null;
    const offensiveFxDuration = offensiveFxStatus ? (fx.statusDuration || 0) : 0;

    // Behavior-driven statuses for log/UI when FX has no offensive status
    let logStatus = offensiveFxStatus;
    let logDuration = offensiveFxDuration;
    if (!logStatus && skill) {
      const dur = Math.max(1, Number(skill?.durationTurns) || 2);
      // stun реально вешается на цель ниже — показываем его на самом ударе,
      // иначе стан был виден только в статус-панели, а не в записи лога.
      // Длительности duration-CC — уже с учётом уровня навыка (ccDurationTurns).
      if (skillBehavior.stun) { logStatus = 'stun'; logDuration = ccDurationTurns(Number(skill?.durationTurns) || 1, skill); }
      else if (skillBehavior.freeze) { logStatus = 'freeze'; logDuration = ccDurationTurns(1, skill); }
      else if (skillBehavior.sleep) { logStatus = 'sleep'; logDuration = isAoeSkill(skill) ? 1 : ccDurationTurns(dur, skill); }
      else if (skillBehavior.blind) { logStatus = 'blind'; logDuration = Math.max(1, Number(skill?.durationTurns) || 1); }
      else if (skillBehavior.silence) { logStatus = 'silence'; logDuration = ccDurationTurns(dur, skill); }
      else if (skillBehavior.slow) { logStatus = 'slow'; logDuration = dur; }
      else if (skillBehavior.mark) { logStatus = 'mark'; logDuration = 3; }
      else if (skillBehavior.antiHeal) { logStatus = 'anti_heal'; logDuration = 2; }
    }
    // Weekly boss modifier (poison_miasma / frost_slow): удары босса вешают статус
    const weeklyOnHit = attacker.weeklyModifier?.onHitStatus || null;
    const weeklyOnHitDuration = weeklyOnHit
      ? Math.max(1, Number(attacker.weeklyModifier?.duration) || 1)
      : 0;
    if (!logStatus && weeklyOnHit) {
      logStatus = weeklyOnHit;
      logDuration = weeklyOnHitDuration;
    }
    // Кража ATK (stealAtk): в логе удара виден curse на цели
    if (!logStatus && skillBehavior.stealAtk) {
      logStatus = 'curse';
      logDuration = Math.max(1, Math.round(Number(skillBehavior.stealAtk.duration) || 2));
    }

    // Фактически применяемая длительность FX-статуса (после skillLevelScale) — чтобы
    // UI показывал «Nх» и гасил иконку по реальному сроку, а не по сырому значению.
    const offensiveFxDurationApplied = (offensiveFxStatus && offensiveFxDuration > 0)
      ? Math.max(1, Math.round(offensiveFxDuration * skillLevelScale(skill, SKILL_STEP_SOFT, 1.8)))
      : 0;

    const hitEntry = {
      round, attacker: attacker.name, target: target.name,
      attackerId: attacker.combatantId, targetId: target.combatantId,
      attackerSide: attacker.side, targetSide: target.side,
      damage: dmg, targetHpLeft: target.curHp,
      // Щит-запас героя игрока (13.09): сколько удара он поглотил и разбился ли.
      // Без этих полей реплей не видел ударов, целиком съеденных щитом (33–51%
      // ударов по героям), а пузырь щита висел до конца срока.
      absorbed: absorbedByShield > 0 ? absorbedByShield : undefined,
      shieldBroken: shieldBroken || undefined,
      kind: isCrit ? 'crit' : kind, skillName: skillName || null,
      skillNameKey: skill?.nameKey || null,
      actionType: (attacker.ultSkillName && skillName === attacker.ultSkillName) ? 'ultimate' : (actionType || kind),
      // крит ульты не должен терять кинематику; ульта от ярости — тоже ульта
      isUltimate: kind === 'ultimate' || (attacker.ultSkillName && skillName === attacker.ultSkillName) || undefined,
      isCounter: counterMult > 1,
      // Ответ на уклонение (counterOnDodge). Без этого поля контратаки шли, но
      // в логе были неотличимы от обычных ударов.
      isRiposte: isRiposte || undefined,
      // Статусы, наложенные behavior-путём: метка, анти-хил, замедление и т.д.
      behaviorStatuses: behaviorStatuses.length ? behaviorStatuses : undefined,
      roleCounter: roleMult > 1,    // ролевое преимущество (×) — для плашки «🔰 Контра»
      // Слабость монстра (weakTo, ×1.35) идёт тем же roleCounter, что и кольцо
      // ролей (×1.18), — клиент не отличал «СЛАБОСТЬ» от «КОНТРЫ». Флаг только
      // для показа: множитель выше считается как прежде.
      isWeakness: (roleMult > 1 && roleMult === MONSTER_WEAKNESS_BONUS) || undefined,
      attackerRage: attacker.rage, targetRage: target.rage,
      fxType: fx.groundFx,
      statusApply: logStatus,
      statusDuration: logDuration,
      statusDurationApplied: offensiveFxDurationApplied || undefined,
      lifestealHeal: lifestealHeal || undefined,
      thornsDamage: thornsDamage || undefined,
    };
    log.push(hitEntry);
    if (lifestealHeal > 0) {
      log.push({
        round,
        attacker: attacker.name,
        target: attacker.name,
        attackerId: attacker.combatantId,
        targetId: attacker.combatantId,
        attackerSide: attacker.side,
        targetSide: attacker.side,
        damage: -lifestealHeal,
        targetHpLeft: attacker.curHp,
        kind: 'heal',
        skillName: skillName || null,
        skillNameKey: skill?.nameKey || null,
        actionType: 'lifesteal',
        attackerRage: attacker.rage,
        targetRage: attacker.rage,
        fxType: 'heal',
        statusApply: null,
        statusDuration: 0,
      });
    }
    if (thornsDamage > 0) {
      log.push({
        round,
        attacker: target.name,
        target: attacker.name,
        attackerId: target.combatantId,
        targetId: attacker.combatantId,
        attackerSide: target.side,
        targetSide: attacker.side,
        damage: thornsDamage,
        targetHpLeft: attacker.curHp,
        kind: 'reflect',
        skillName: null,
        actionType: 'thorns',
        attackerRage: target.rage,
        targetRage: attacker.rage,
        fxType: 'physical',
        statusApply: null,
        statusDuration: 0,
      });
    }
    // Стан/заморозку, которые навык вешает и по fx, и по поведению, накладываем
    // ОДНИМ наложением в ветке поведения ниже (длительность — большая из двух).
    // Раньше их было два за удар: второе продлевало блок и лишний раз двигало
    // затухание контроля, а теперь считалось бы повторным станом и отклонялось.
    const fxCcMerged = CC_SKIP_TURN.has(offensiveFxStatus) && !!skillBehavior[offensiveFxStatus];
    const fxCcDuration = fxCcMerged ? offensiveFxDurationApplied : 0;
    if (offensiveFxStatus && offensiveFxDuration > 0 && target.curHp > 0 && !fxCcMerged) {
      const statusPow = skill ? skillLevelScale(skill, SKILL_STEP_HERO) : 1;
      // Кап тика вычисляется в момент наложения и хранится на статусе — поэтому
      // работает и после смерти кастера (аудит §10: burn по 30M-HP боссу).
      const tickCap = (DOT_TICK_STATUSES.has(offensiveFxStatus) && target.capDotTicks)
        ? dotTickCapForCaster(attacker)
        : undefined;
      applyStatusToTarget(target, offensiveFxStatus, offensiveFxDurationApplied, round, statusPow, tickCap, attacker);
    }
    if (skillBehavior.mark) {
      applyBehaviorStatus('mark', 3, skillLevelScale(skill, SKILL_STEP_HERO));
    }
    if (skillBehavior.antiHeal) {
      // Сила анти-хила растёт с уровнем: лечение цели режется на 55%×pow.
      applyBehaviorStatus('anti_heal', 2, skillLevelScale(skill, SKILL_STEP_HERO));
    }
    if (skillBehavior.slow) {
      applyBehaviorStatus('slow', Math.max(1, Number(skill?.durationTurns) || 2), skillLevelScale(skill, SKILL_STEP_HERO));
    }
    if (skillBehavior.silence) {
      applyBehaviorStatus('silence', ccDurationTurns(Number(skill?.durationTurns) || 2, skill), 1);
    }
    if (skillBehavior.blind) {
      // Шанс промаха — сила статуса (×14% за power), она и растёт с уровнем.
      applyBehaviorStatus('blind', Math.max(1, Number(skill?.durationTurns) || 1), skillLevelScale(skill, SKILL_STEP_HERO));
    }
    if (skillBehavior.stun) {
      // Массовый стан — 1 ход, одиночный и «по двоим» — до 2 (решение владельца
      // 13.09: «оглушение всех на 1 ход, двоих на 2»).
      const stunTurns = isAoeSkill(skill) ? 1 : Math.max(ccDurationTurns(Number(skill?.durationTurns) || 1, skill),
        offensiveFxStatus === 'stun' ? fxCcDuration : 0);
      const applied = applyBehaviorStatus('stun', stunTurns, 1);
      // Бейдж — на РЕАЛЬНЫЙ срок пропусков (INT-резист/DR цели могли урезать
      // стан): иначе клиент держит «оглушён» дольше, чем боец пропускает, и тот
      // «атакует под оглушением».
      // Стан по уже оглушённой цели не наложился — бейджа быть не должно (иначе
      // клиент показывает свежий стан, а цель ходит по старому сроку).
      if (hitEntry.statusApply === 'stun') {
        if (applied) hitEntry.statusDuration = applied;
        else { hitEntry.statusApply = null; hitEntry.statusDuration = 0; }
      }
    }
    if (skillBehavior.freeze) {
      // Раньше freeze с удара жил только в логе (реально вешал его FX-маппинг);
      // behavior-заморозка теперь применяется по-настоящему, с ростом длительности.
      const freezeTurns = isAoeSkill(skill) ? 1 : Math.max(ccDurationTurns(1, skill),
        offensiveFxStatus === 'freeze' ? fxCcDuration : 0);
      const applied = applyBehaviorStatus('freeze', freezeTurns, 1);
      if (hitEntry.statusApply === 'freeze') {
        if (applied) hitEntry.statusDuration = applied;
        else { hitEntry.statusApply = null; hitEntry.statusDuration = 0; }
      }
    }
    if (skillBehavior.sleep) {
      // Сон кладётся ПОСЛЕ урона этого же удара — будит только следующий удар.
      const sleepTurns = isAoeSkill(skill) ? 1 : ccDurationTurns(Number(skill?.durationTurns) || 2, skill);
      const applied = applyBehaviorStatus('sleep', sleepTurns, 1);
      if (hitEntry.statusApply === 'sleep') {
        if (applied) hitEntry.statusDuration = applied;
        else { hitEntry.statusApply = null; hitEntry.statusDuration = 0; }
      }
    }
    // battle-arena: статусы с удара по явному ключу поведения (а не только по
    // fx-маппингу имён): burn/bleed/wither/expose. Проклятие — ТОЛЬКО через
    // отдельный ключ curseOnHit: behavior.curse инферится из текста описаний
    // текущих навыков, и каждый такой удар получал бы лишнее проклятие.
    if (skillBehavior.burn) {
      applyBehaviorStatus('burn', Math.max(1, Number(skill?.durationTurns) || 2), skillLevelScale(skill, SKILL_STEP_HERO),
        target.capDotTicks ? dotTickCapForCaster(attacker) : null);
    }
    if (skillBehavior.curseOnHit) {
      applyBehaviorStatus('curse', Math.max(1, Number(skill?.durationTurns) || 2), skillLevelScale(skill, SKILL_STEP_HERO));
    }
    if (skillBehavior.bleed) {
      applyBehaviorStatus('bleed', Math.max(1, Number(skill?.durationTurns) || 2), skillLevelScale(skill, SKILL_STEP_HERO),
        target.capDotTicks ? dotTickCapForCaster(attacker) : null);
    }
    if (skillBehavior.wither) {
      applyBehaviorStatus('wither', Math.max(2, Number(skill?.durationTurns) || 2), skillLevelScale(skill, SKILL_STEP_HERO));
    }
    if (skillBehavior.expose) {
      applyBehaviorStatus('expose', Math.max(1, Number(skill?.durationTurns) || 2), skillLevelScale(skill, SKILL_STEP_HERO));
    }
    // battle-arena dispel с удара: снимаем с цели ПОЛОЖИТЕЛЬНЫЕ статусы.
    if (skillBehavior.dispel && target.curHp > 0) {
      const hadBuffs = (target.statuses || []).some((s) => !NEGATIVE_STATUSES.has(s.type));
      target.statuses = (target.statuses || []).filter((s) => NEGATIVE_STATUSES.has(s.type));
      // Маркер для фронта: без него dispel с удара был в логе невидим — снятые
      // баффы продолжали висеть на юните до раунда истечения. Дописываем в уже
      // запушенную запись (тот же приём, что behaviorStatuses ниже).
      if (hadBuffs) hitEntry.dispelledBuffs = true;
    }
    // Weekly boss modifier: статус с каждого удара босса (poison/freeze и т.п.)
    if (weeklyOnHit && dmg > 0 && target.curHp > 0) {
      applyStatusToTarget(target, weeklyOnHit, weeklyOnHitDuration, round, 1);
    }
    // Кража ATK: проклятие цели + равный бафф атакующему
    if (skillBehavior.stealAtk) {
      const stealDur = Math.max(1, Math.round(Number(skillBehavior.stealAtk.duration) || 2));
      const stealPow = skillLevelScale(skill, SKILL_STEP_HERO);
      if (target.curHp > 0) applyStatusToTarget(target, 'curse', stealDur, round, stealPow, null, attacker);
      applyStatusToTarget(attacker, 'buff', stealDur, round, stealPow);
    }
    // Ускорение по помеченной цели: markPow посчитан до удара — «на момент удара»
    if (skillBehavior.hasteVsMark && markPow > 0) {
      const hasteDur = Math.max(1, Math.round(Number(skillBehavior.hasteVsMark.duration) || 2));
      applyStatusToTarget(attacker, 'evasion', hasteDur, round, 1);
    }
    // Статусы behavior-пути — в уже записанное событие: сам лог пишется выше,
    // до применения эффектов, поэтому дополняем запись здесь.
    if (behaviorStatuses.length) {
      hitEntry.behaviorStatuses = behaviorStatuses;
      hitEntry.behaviorDurations = behaviorDurations;
    }
    // Лог фиксирует только реально наложенный статус: запись собиралась ДО
    // применения, а иммунитет/затухание контроля могли его отклонить (или
    // weekly-статус не встал из-за dmg=0/гибели цели). Если на цели статуса
    // нет — убираем его из события, иначе фронт рисует эффект, которого не было.
    if (hitEntry.statusApply && (target.curHp <= 0 || statusPower(target, hitEntry.statusApply, round) <= 0)) {
      hitEntry.statusApply = null;
      hitEntry.statusDuration = 0;
      delete hitEntry.statusDurationApplied;
    }
    return true;
  }

  // Наблюдаемость капа DoT (мировой босс): total — DoT-тиков за бой,
  // capped — из них урезанных per-caster капом (срабатывает только у целей
  // с capDotTicks). Возвращаются в результате боя; агрегат суток копит
  // роут мирового босса — ответ «кап применился N раз» одним запросом.
  let dotTicksTotal = 0;
  let dotTicksCapped = 0;

  /**
   * Гибель бойца: пассивка soulward («Хранитель душ», донор — spawnDeath).
   * Пока на стороне павшего жив держатель soulward, вся живая команда лечится
   * на 8% от maxHp каждого. Флаг deathHandled гарантирует один срабатывание
   * на смерть; воскрешение его сбрасывает — повторная гибель лечит снова,
   * как в доноре.
   */
  function noteFighterDeath(f) {
    if (f.curHp > 0 || f.deathHandled) return;
    f.deathHandled = true;
    const team = sideTeam(f);
    const keeper = team.find((o) => o.curHp > 0 && o.passiveId === 'soulward');
    if (!keeper) return;
    for (const al of team) {
      if (al.curHp <= 0) continue;
      const heal = Math.round(al.maxHp * PASSIVE_DEFS.soulward.pct * pctHpEffectScale * antiHealFactor(al, round) * sdHealScale());
      if (heal <= 0) continue;
      al.curHp = Math.min(al.maxHp, al.curHp + heal);
      log.push({
        round,
        attacker: al.name,
        target: al.name,
        attackerId: al.combatantId,
        targetId: al.combatantId,
        attackerSide: al.side,
        targetSide: al.side,
        damage: -heal,
        targetHpLeft: al.curHp,
        kind: 'regen',
        skillName: keeper.passiveName || 'Soul Keeper',
        actionType: 'passive',
        attackerRage: al.rage,
        targetRage: al.rage,
      });
    }
  }

  /**
   * Тиковые пассивки battle-arena (донор — tickStatuses), начало раунда.
   * Пока жив держатель: naturebond +3% от maxHp каждому союзнику,
   * starblessing +2%, timeless +3%, moonborn +4% себе; valor лечит самого
   * раненого союзника на 3% от maxHp ДЕРЖАТЕЛЯ. У донора срабатывает один
   * держатель каждого типа (units.find) — здесь так же. Лечение режется
   * анти-хилом и sudden death, как остальное исцеление движка.
   */
  function applyPassiveRoundHeals() {
    for (const team of [a, b]) {
      const live = team.filter((f) => f.curHp > 0);
      if (!live.length) continue;
      const has = (id) => live.some((f) => f.passiveId === id);
      const teamPct = (has('naturebond') ? PASSIVE_DEFS.naturebond.pct : 0)
        + (has('starblessing') ? PASSIVE_DEFS.starblessing.pct : 0)
        + (has('timeless') ? PASSIVE_DEFS.timeless.pct : 0);
      const healAndLog = (f, amount, sourceName) => {
        if (amount <= 0) return;
        f.curHp = Math.min(f.maxHp, f.curHp + amount);
        log.push({
          round,
          attacker: f.name,
          target: f.name,
          attackerId: f.combatantId,
          targetId: f.combatantId,
          attackerSide: f.side,
          targetSide: f.side,
          damage: -amount,
          targetHpLeft: f.curHp,
          kind: 'regen',
          skillName: sourceName || null,
          actionType: 'passive',
          attackerRage: f.rage,
          targetRage: f.rage,
        });
      };
      for (const f of live) {
        const pct = teamPct + (f.passiveId === 'moonborn' ? PASSIVE_DEFS.moonborn.pct : 0);
        if (pct <= 0) continue;
        healAndLog(f, Math.round(f.maxHp * pct * pctHpEffectScale * antiHealFactor(f, round) * sdHealScale()), f.passiveName);
      }
      const valorHolder = live.find((f) => f.passiveId === 'valor');
      if (valorHolder) {
        const low = live.reduce((m, f2) => (f2.curHp / f2.maxHp) < (m.curHp / m.maxHp) ? f2 : m, live[0]);
        healAndLog(low, Math.round(valorHolder.maxHp * PASSIVE_DEFS.valor.pct * pctHpEffectScale * antiHealFactor(low, round) * sdHealScale()), valorHolder.passiveName);
      }
    }
  }

  function applyRoundStatusEffects(fighters) {
    fighters.forEach((f) => {
      if (f.curHp <= 0) return;
      let delta = 0;
      const burnPow = statusPower(f, 'burn', round);
      const poisonPow = statusPower(f, 'poison', round);
      const dotPow = statusPower(f, 'dot', round);
      const bleedPow = statusPower(f, 'bleed', round);
      const regenPow = statusPower(f, 'regen', round);
      // Кап DoT против мирового босса (аудит §10): читается со статуса,
      // повесившего DoT, — работает и после смерти кастера. Для целей без
      // capDotTicks (PvP, данж, прочие боссы) всегда Infinity — тик прежний.
      const dotTickCapOf = (type) => {
        if (!f.capDotTicks) return Infinity;
        const active = (f.statuses || []).filter((s) => s.type === type && s.expiresRound > round);
        if (!active.length) return Infinity;
        const strongest = active.reduce((m, s) => ((s.power || 1) > (m.power || 1) ? s : m), active[0]);
        return Number.isFinite(strongest.tickCap) ? strongest.tickCap : Infinity;
      };
      // dotType — доминирующий источник тика, чтобы UI показывал верную иконку
      // (яд ≠ ожог), а не всегда 🔥.
      let dotType = null;
      let dotTop = 0;
      // DoT героя игрока (2026-09-13, «вложения без стен»): статус несёт dotBase —
      // удар кастера (combat/statuses.js). Тик считается от него, а не от HP
      // цели: растёт с вложениями и уровнем навыка, толщина врага премии не даёт,
      // поэтому общий потолок 4.5% HP к нему не применяется (в PvE он резал
      // 46–100% тиков, уровни DoT с 3-го были мёртвыми). Масштаб — как у прямого
      // удара: делитель урона арены и разгон. Коэффициенты — доля удара кастера
      // за тик на единицу силы статуса.
      const DOT_DMG_COEF = { burn: 0.10, poison: 0.10, dot: 0.04, bleed: 0.085 };
      const dmgTickScale = (Number(options.damageScale) > 0 ? Number(options.damageScale) : DAMAGE_SCALE) * damageRampAt(round);
      const dotBaseFor = (type) => (f.statuses || []).reduce(
        (m, s) => (s.type === type && s.expiresRound > round && s.dotBase > 0 ? Math.max(m, s.dotBase) : m), 0);
      let pctDelta = 0;   // тики от HP цели — под общим потолком ниже
      let dmgDelta = 0;   // тики от удара кастера — без потолка
      const tickOf = (type, pow, pctOfHp, minTick) => {
        if (!(pow > 0)) return;
        dotTicksTotal += 1;
        const raw = Math.max(minTick, Math.round(f.maxHp * pctOfHp * pow * pctHpEffectScale));
        const cap = dotTickCapOf(type);
        const pctTick = Math.min(cap, raw);
        // DoT героя игрока — большее из двух: прежний тик от HP цели (под общим
        // потолком ниже) или тик от удара кастера (мимо потолка). Так он не
        // слабее прежнего — замер: эталонный отряд 10 уровня добивал босса F10
        // именно %HP-тиком, и чистый «от удара» ронял F10 с 85% до 1%, — а
        // сверх него растёт с вложениями без стены.
        const base = dotBaseFor(type);
        // Тик от удара тоже под пер-кастерным капом мирового босса, а сравнивается
        // с %HP-тиком уже ПОСЛЕ общего потолка (ревью 13.09): иначе выбирался
        // %HP-тик, который потом резался ниже тика от удара.
        const dmgTick = base > 0 ? Math.min(cap, Math.max(1, Math.round(base * DOT_DMG_COEF[type] * pow * dmgTickScale))) : 0;
        const aggCap = Math.max(6, Math.round(f.maxHp * DOT_TICK_CAP_PCT * pctHpEffectScale));
        const pctEff = (!options.pvp || f.isBoss || f.capDotTicks) ? Math.min(pctTick, aggCap) : softCap(pctTick, aggCap);
        if (dmgTick > pctEff) {
          dmgDelta -= dmgTick;
          if (dmgTick > dotTop) { dotTop = dmgTick; dotType = type; }
          return;
        }
        if (cap < raw) dotTicksCapped += 1;
        pctDelta -= pctTick;
        if (pctTick > dotTop) { dotTop = pctTick; dotType = type; }
      };
      // 2026-09-13: урон по времени поднят до жанра (яд RAID 2.5–5%/ход).
      tickOf('burn', burnPow, 0.03, 6);
      tickOf('poison', poisonPow, 0.03, 8);
      // Generic DoT (FX status "dot") ticks like a light burn
      tickOf('dot', dotPow, 0.012, 6);
      // bleed (battle-arena): кровотечение — DoT со своей иконкой (🩸), тикает
      // между ожогом и ядом и стакается так же.
      tickOf('bleed', bleedPow, 0.025, 7);
      delta += pctDelta;
      // ПОТОЛОК УРОНА ПО ВРЕМЕНИ (1.9.68, вместе со стаками).
      //
      // Тик считается в процентах от максимума HP ЦЕЛИ. Со стаками сила ожога
      // растёт втрое, и по мировому боссу с 30 млн HP один тик доходил бы до
      // 2.7 млн — то же самое, на чём в 1.9.64 погорел «урон в процентах от HP».
      // Суммарный тик по времени ограничен DOT_TICK_CAP_PCT от максимума цели:
      // стаки остаются осмысленными на героях и не ломают боссов.
      const dotCap = Math.max(6, Math.round(f.maxHp * DOT_TICK_CAP_PCT * pctHpEffectScale));
      if (delta < -dotCap) {
        // «Колено» вместо общего потолка — только на арене (2026-09-13, «вложения
        // без стен»): стаки, уровни навыка и второй DoT-герой работают и сверх
        // 4.5% — на 35%. Замер до правки: на арене обрезано 100% тиков, срезано
        // 49–55% урона по времени. В PvE потолок прежний и жёсткий для всех: тик
        // считается от HP ЦЕЛИ, и без потолка он платит за толщину врага, а не
        // за вложения игрока (враг 900 тыс. HP получал ~97 тыс. за тик вместо
        // 40 тыс. — та же премия, что у боссов в 1.9.68, 2.7 млн за тик).
        const hardCap = !options.pvp || f.isBoss || f.capDotTicks;
        const capped = hardCap ? dotCap : Math.round(softCap(-delta, dotCap));
        if (dotTop > capped) dotTop = capped;
        delta = -capped;
      }
      // Тики от удара кастера (DoT героя игрока) — после потолка, мимо него.
      delta += dmgDelta;
      if (regenPow > 0) {
        // Бюджетный режим (боссы): прежняя формула с полом 0.25. Бой на
        // уничтожение: реген затухает до нуля вместе с остальным лечением.
        const regenScale = round >= suddenDeathFrom
          ? (budgetMode ? Math.max(0.25, 1 - 0.2 * (round - suddenDeathFrom + 1)) : sdHealScale())
          : 1;
        const antiHealMult = antiHealFactor(f, round);
        // 2026-09-13: регенерация 5.5%×сила (≈8%/ход) — жанр 7.5–15%, было 3%.
        delta += Math.max(8, Math.round(f.maxHp * 0.055 * regenPow * regenScale * antiHealMult * pctHpEffectScale));
      }
      if (delta === 0) return;
      const before = f.curHp;
      f.curHp = Math.max(0, Math.min(f.maxHp, f.curHp + delta));
      if (before === f.curHp) return;
      // DoT (burn/poison/dot) can kill — give cheatDeath and Void Clock the same
      // protection they get against direct hits, so a burn/poison tick doesn't
      // bypass a death-prevention mechanic the player paid for.
      if (delta < 0 && f.curHp <= 0) {
        const alliesOfTarget = sideTeam(f);
        const voidClockBearer = alliesOfTarget.find(
          (a) => a.mythicTraitKey === 'void_clock' && a.curHp > 0 && !a.voidClockUsed,
        );
        if (voidClockBearer) {
          f.curHp = 1;
          voidClockBearer.voidClockUsed = true;
          f.skipNextTurn = true;
          log.push({
            round,
            attacker: voidClockBearer.name,
            target: f.name,
            attackerId: voidClockBearer.combatantId,
            targetId: f.combatantId,
            attackerSide: voidClockBearer.side,
            targetSide: f.side,
            damage: 0,
            targetHpLeft: 1,
            kind: 'buff',
            skillName: 'Void Clock',
            actionType: 'mythic',
            attackerRage: voidClockBearer.rage,
            targetRage: f.rage,
          });
        } else if (f.cheatDeath && !f.cheatDeathUsed) {
          f.curHp = 1;
          f.cheatDeathUsed = true;
          // Видимое спасение от DoT-тика (см. такую же запись в pushHit)
          log.push({
            round,
            attacker: f.name,
            target: f.name,
            attackerId: f.combatantId,
            targetId: f.combatantId,
            attackerSide: f.side,
            targetSide: f.side,
            damage: 0,
            targetHpLeft: 1,
            kind: 'buff',
            skillName: 'Cheat Death',
            actionType: 'cheat_death',
            attackerRage: f.rage,
            targetRage: f.rage,
          });
        }
      }
      // DoT-тик тоже может убить: soulward стороны павшего срабатывает и здесь
      // (спасённые Void Clock / cheat-death имеют curHp 1 — сюда не попадают).
      if (f.curHp <= 0) noteFighterDeath(f);
      tryAbyssalDominion(f);
      log.push({
        round,
        attacker: f.name,
        target: f.name,
        attackerId: f.combatantId,
        targetId: f.combatantId,
        attackerSide: f.side,
        targetSide: f.side,
        damage: before - f.curHp,
        targetHpLeft: f.curHp,
        kind: delta < 0 ? 'dot' : 'regen',
        dotType: delta < 0 ? dotType : undefined,
        skillName: null,
        actionType: 'status_tick',
        attackerRage: f.rage,
        targetRage: f.rage,
      });
    });
  }

  function actTurn(fighter, enemies, allies) {
    if (fighter.curHp <= 0) return;
    tickCooldowns(fighter);

    if (fighter.skipNextTurn) {
      fighter.skipNextTurn = false;
      log.push({
        round, attacker: fighter.name, target: fighter.name,
        attackerId: fighter.combatantId, targetId: fighter.combatantId,
        attackerSide: fighter.side, targetSide: fighter.side,
        damage: 0, targetHpLeft: fighter.curHp, kind: 'skip',
        skillName: 'Void Clock', actionType: 'mythic_delay',
        attackerRage: fighter.rage, targetRage: fighter.rage,
      });
      return;
    }

    // Пропуск хода по контролю (stun/freeze). Затухание СОВМЕСТНОЕ: за один
    // пропущенный ход уменьшаются ВСЕ статусы из CC_SKIP_TURN, а не только
    // первый. Иначе связка stun(2)+freeze(1) давала 3 пропуска подряд — два
    // разных типа контроля складывались аддитивно в обход затухания (DR
    // считается per-type и такую связку не видел). Суммарный пропуск теперь —
    // максимум из длительностей, как и задумано для одного статуса.
    const ccList = (fighter.statuses || []).filter(
      (s) => CC_SKIP_TURN.has(s.type) && (s.remainingSkips || 0) > 0,
    );
    if (ccList.length) {
      const cc = ccList.reduce((m, s) => ((s.remainingSkips || 0) > (m.remainingSkips || 0) ? s : m), ccList[0]);
      for (const s of ccList) {
        s.remainingSkips -= 1;
        if (s.remainingSkips <= 0) fighter.statuses = fighter.statuses.filter((x) => x !== s);
      }
      // ХОД БЕЗ КОНТРОЛЯ (2026-09-13, аудит — «ограничители срабатывания»,
      // как окна стойкости в AFK): контроль кончился — до конца следующего своего
      // хода боец не принимает новый стан/заморозку/сон. Цепочка «стан за станом»
      // больше не запирает героя, даже когда станящих в отряде соперника трое.
      if (!(fighter.statuses || []).some((s) => CC_SKIP_TURN.has(s.type) && (s.remainingSkips || 0) > 0)) {
        fighter.ccGuardUntil = round + 1;
      }
      log.push({
        round, attacker: fighter.name, target: fighter.name,
        attackerId: fighter.combatantId, targetId: fighter.combatantId,
        attackerSide: fighter.side, targetSide: fighter.side,
        damage: 0, targetHpLeft: fighter.curHp, kind: 'skip',
        skillName: null, actionType: 'skip',
        statusApply: cc.type, statusDuration: Math.max(1, (cc.remainingSkips || 0) + 1),
        attackerRage: fighter.rage, targetRage: fighter.rage,
      });
      return;
    }

    const liveEnemies = enemies.filter(e => e.curHp > 0);
    if (!liveEnemies.length) return;

    const focus = fighter.side === 'A' ? focusTargetName : null;
    const skillsBlocked = hasActiveStatus(fighter, CC_BLOCK_SKILLS, round);
    // Пункт 2 плана после аудита навыков: навык поддержки, от которого сейчас
    // нет пользы (нечего очищать, все здоровы, щит ещё висит), ИИ не тратит.
    const isUseful = (skill) => skillWouldHelp(fighter, allies, skill, round);
    // Ульта героя игрока в PvE — со 2-го раунда (2026-09-13): бой идёт 1–6
    // раундов, и с 4-го она почти не выходила. Арена и монстры — прежний 4-й.
    const ultFromRound = (pveSkillBoost && fighter.playerHero) ? SKILLS_FROM_ROUND_PVE_ULT : undefined;
    const action = chooseAction(fighter, { skillsBlocked, round, isUseful, ultFromRound }, rng);
    fighter.rage = Math.min(rageCapOf(fighter), (fighter.rage || 0) + rageForAction(fighter));
    // Удары ульты, сработавшей от ярости, помечаются в логе как ульта (баннер реплея).
    fighter.ultSkillName = action.rageUlt ? (action.skill?.name || null) : null;
    const base = baseDamage(fighter);

    /**
     * Воскрешение павшего союзника (battle-arena: ульты Soul Gate / Undying
     * Rebirth, behavior.revive — доля maxHp, с которой союзник встаёт).
     * Донор воскрешает первого павшего; павших нет — воскрешать некого,
     * навык просто делает своё лечение (revive молча пропускается).
     * Воскрешённый очищается от статусов и сможет погибнуть снова
     * (deathHandled сброшен — soulward на повторной гибели сработает).
     * Паритет с донором: cheatDeathUsed, ярость и кулдауны НЕ сбрасываются —
     * донор чистит только статусы. Сознательно оставлено: бесплатный второй
     * cheat-death на одном бойце ломал бы ценность спасения от смерти.
     */
    function maybeReviveFallenAlly(skill, behavior) {
      const frac = Math.min(0.9, Number(behavior?.revive) || 0);
      if (frac <= 0) return;
      const fallen = allies.filter((al) => al.curHp <= 0);
      if (!fallen.length) return;
      const target = fallen[0];
      target.curHp = Math.max(1, Math.round(target.maxHp * frac));
      target.statuses = [];
      target.deathHandled = false;
      log.push({
        round,
        attacker: fighter.name,
        target: target.name,
        attackerId: fighter.combatantId,
        targetId: target.combatantId,
        attackerSide: fighter.side,
        targetSide: target.side,
        damage: 0,
        targetHpLeft: target.curHp,
        kind: 'revive',
        skillName: skill.name,
        skillNameKey: skill.nameKey || null,
        actionType: 'revive',
        attackerRage: fighter.rage,
        targetRage: target.rage,
      });
    }

    /**
     * Перелечение (over — в единицах урона боя) → щит-запас героя игрока:
     * OVERHEAL_SHIELD_SHARE от излишка, запас не выше OVERHEAL_SHIELD_CAP HP.
     * Щит сильнее потолка (от навыка) не трогаем. Возвращает прибавку в
     * единицах боя — для лога.
     */
    function overhealToShield(target, over) {
      if (!(over > 0) || target.curHp <= 0) return 0;
      const cap = Math.round(OVERHEAL_SHIELD_CAP * target.maxHp);
      const existing = (target.statuses || []).find((s) => s.type === 'shield' && s.expiresRound > round);
      const prev = existing?.absorbHp || 0;
      if (prev >= cap) return 0;
      const scale = shieldUnitScale();
      const add = Math.min(cap - prev, Math.round((over * OVERHEAL_SHIELD_SHARE) / scale));
      if (!(add > 0)) return 0;
      if (!existing && !applyStatusToTarget(target, 'shield', 2, round, 0.5)) return 0;
      const sh = existing || (target.statuses || []).find((s) => s.type === 'shield' && s.expiresRound > round);
      if (!sh) return 0;
      sh.absorbHp = prev + add;
      return Math.round(add * scale);
    }

    function applyHealToTarget(target, skill, healAmount) {
      if (healAmount <= 0) return;
      const antiHealMult = antiHealFactor(target, round);
      // sdHealScale: в бою на уничтожение лечение навыками затухает в sudden
      // death (до нуля) — гарантия, что бой кончится добиванием, а не пределом.
      const effectiveHeal = Math.round(healAmount * antiHealMult * sdHealScale());
      if (effectiveHeal <= 0) return;
      const hpBefore = target.curHp;
      target.curHp = Math.min(target.maxHp, target.curHp + effectiveHeal);
      // Перелечение героя игрока — в щит-запас (см. OVERHEAL_SHIELD_SHARE).
      const shieldGain = target.playerHero ? overhealToShield(target, effectiveHeal - (target.curHp - hpBefore)) : 0;
      const fx = catalogFx(resolveSkillFx(skill.name, 'heal', 'support', skill), skill);
      log.push({
        round, attacker: fighter.name, target: target.name,
        attackerId: fighter.combatantId, targetId: target.combatantId,
        attackerSide: fighter.side, targetSide: target.side,
        damage: -effectiveHeal, targetHpLeft: target.curHp, kind: 'heal', skillName: skill.name,
        skillNameKey: skill.nameKey || null,
        shieldGain: shieldGain > 0 ? shieldGain : undefined,
        actionType: 'support',
        attackerRage: fighter.rage, targetRage: target.rage,
        fxType: fx.groundFx, statusApply: fx.statusApply, statusDuration: fx.statusDuration,
      });
      if (fx.statusApply && fx.statusDuration > 0) {
        const statusPow = skillLevelScale(skill, SKILL_STEP_HERO);
        const duration = Math.max(1, Math.round(fx.statusDuration * skillLevelScale(skill, SKILL_STEP_SOFT, 1.8)));
        applyStatusToTarget(target, fx.statusApply, duration, round, statusPow, null, fighter, skill);
      }
    }

    function logBuffAction(skill, appliedStatuses = []) {
      const priority = ['freeze', 'stun', 'silence', 'blind', 'curse', 'mark', 'anti_heal', 'slow', 'taunt', 'shield', 'evasion', 'haste', 'buff_crit', 'buff', 'regen'];
      const primary = priority
        .map((t) => appliedStatuses.find((s) => s.type === t))
        .find(Boolean)
        || appliedStatuses.find((s) => s.type !== 'cleanse')
        || appliedStatuses[0]
        || null;
      const fxMap = {
        slow: 'ice', freeze: 'arcane', stun: 'arcane', shield: 'shield', buff: 'buff', buff_crit: 'buff',
        evasion: 'wind', haste: 'wind', taunt: 'shield', silence: 'dark', blind: 'dark', mark: 'physical', anti_heal: 'dark',
        curse: 'dark', regen: 'heal', thorns: 'shield',
      };
      log.push({
        round,
        attacker: fighter.name,
        target: primary?.target || fighter.name,
        attackerId: fighter.combatantId,
        attackerSide: fighter.side,
        // Иконки/эффекты цели по id — иначе в зеркалках бафф ложится на врага
        targetId: primary?.targetId || fighter.combatantId,
        targetSide: primary?.targetSide || fighter.side,
        damage: 0,
        targetHpLeft: fighter.curHp,
        kind: 'buff',
        skillName: skill.name,
        skillNameKey: skill.nameKey || null,
        actionType: 'buff',
        attackerRage: fighter.rage,
        targetRage: fighter.rage,
        fxType: fxMap[primary?.type] || 'buff',
        statusApply: primary?.type && primary.type !== 'cleanse' ? primary.type : null,
        statusDuration: primary?.duration || 0,
        appliedStatuses,
      });
    }

    function applyGuardBuffsIfNeeded(skill) {
      const behavior = resolveSkillBehavior(skill);
      if (!skillHasDamage(skill)) return null;
      if (!(behavior.shield || behavior.buffDef || behavior.buffAtk || behavior.buffCrit
        || behavior.buffEvasion || behavior.haste || behavior.taunt || behavior.cleanse || behavior.reflect)) {
        return null;
      }
      return applyUtilityBuffEffects(fighter, allies, skill, round, enemies);
    }

    function applySupportHeal(skill, healFallback = 0.18) {
      const behavior = resolveSkillBehavior(skill);
      // Воскрешение — до лечения: павший союзник встаёт и тоже получает хил
      // (донор сначала reviveUnit, потом heal по живым целям).
      maybeReviveFallenAlly(skill, behavior);
      const liveAllies = allies.filter((f) => f.curHp > 0);
      const rawHealPct = Number(skill?.healPct || 0);
      if (rawHealPct <= 0 && isPureUtilitySkill(skill)) {
        const util = applyUtilityBuffEffects(fighter, allies, skill, round, enemies);
        if (behavior.taunt) applyStatusToTarget(fighter, 'taunt', Math.max(1, Number(skill?.durationTurns) || 2), round, 1);
        logBuffAction(skill, util.applied);
        return;
      }
      // Explicit combat fields with healPct=0: no silent fallback heal
      if (rawHealPct <= 0 && skillHasExplicitCombatFields(skill)) {
        return;
      }
      // Лечение героя игрока растёт тем же шагом уровня, что урон (2026-09-13,
      // «навык защищает по полной»): «мягкий» шаг 0.05 давал за каст 11.7% HP
      // на 1-м уровне и 17.8% на 10-м при уроне ×3.4 — качать лекаря было
      // невыгодно. От затяжки защищает затухание лечения в sudden death.
      // Монстрам и боссам — прежний мягкий шаг: это сложность PvE.
      const healMult = (rawHealPct > 0
        ? skillHealMultiplier(skill, healFallback)
        : healFallback * 0.45) * skillLevelScale(skill, fighter.playerHero ? SKILL_STEP_HERO : SKILL_STEP_SOFT)
        * deadPerkEffectMult(fighter, skill) * supportHealFactor(fighter, allies) * seasonHealMult(seasonModifier);
      // Утилити-эффекты навыка, который ВДОБАВОК лечит (2.0.11). Раньше эта
      // ветка выходила из applySupportHeal раньше вызова applyUtilityBuffEffects,
      // и всё, кроме самого лечения, пропадало: «Heals all allies and clears weak
      // debuffs» не снимал ничего, «raises squad defence and strips curses» не
      // снимал и не поднимал. У чистых утилити-навыков (healPct = 0) те же флаги
      // работали — отсюда и разное поведение двух навыков одного лекаря.
      // Ударные навыки (гибрид урон + лечение) баффаются в своей power/hybrid-
      // ветке — здесь только навыки без урона, иначе бафф ложился бы дважды.
      const utilityApplied = skillHasDamage(skill) ? null
        : applyUtilityBuffEffects(fighter, allies, skill, round, enemies, { noSelfFallback: true });
      // Герою игрока — «колено» на 55%, а не потолок: уровни лечения видны и выше.
      const healCap = fighter.playerHero ? softCap(healMult, 0.55) : Math.min(0.55, healMult);
      const healEach = Math.round((fighter.maxHp || 600) * healCap * (behavior.teamHeal ? 0.72 : 1) * pctHpEffectScale);

      if (behavior.teamHeal && liveAllies.length > 1) {
        liveAllies.forEach((ally) => applyHealToTarget(ally, skill, healEach));
      } else {
        const target = liveAllies.reduce((min, f) =>
          (f.curHp / f.maxHp) < (min.curHp / min.maxHp) ? f : min, fighter);
        applyHealToTarget(target, skill, healEach);
        if (healEach <= 0 && rawHealPct <= 0) {
          applyStatusToTarget(fighter, 'buff', 2, round, skillLevelScale(skill, SKILL_STEP_HERO));
        }
      }

      // Чисто-хильные навыки (damagePct=0, healPct>0) не проходят через
      // applyGuardBuffsIfNeeded — behavior-баффы союзникам (shield/cleanse/ATK/
      // CRIT/regen) и контроль по врагам применяем здесь (Sister's Ward,
      // Saint's Light, Candle Benediction, Chain Drag, Matriarch's Claim, ...).
      // Ударные навыки (damagePct>0) баффаются в power/hybrid-ветках — не дублируем.
      const healUtility = !skillHasDamage(skill) && (behavior.shield || behavior.buffDef
        || behavior.buffAtk || behavior.buffCrit || behavior.buffEvasion || behavior.haste || behavior.regen
        || behavior.cleanse || behavior.selfCurse || behavior.taunt || behavior.reflect
        || behavior.slow || behavior.stun || behavior.freeze || behavior.silence
        || behavior.blind || behavior.mark || behavior.antiHeal || behavior.curse);
      // Баффы лечащего навыка уже наложены выше (utilityApplied) — второй вызов
      // здесь накладывал щит дважды за каст (аудит 2026-09-12: Starfall Grace), а
      // лог писался только из него и не видел невосприимчивость и крепость
      // (Eternal Rewind, World-Tree Ascendant) — реплей не показывал их значки.
      if (utilityApplied?.applied?.length) logBuffAction(skill, utilityApplied.applied);
      // taunt/reflect уже применены выше через applyUtilityBuffEffects
      if (behavior.taunt && !healUtility) {
        applyStatusToTarget(fighter, 'taunt', 2, round, 1);
      }
      // Reflect на heal-навыке (Dragon Wing Guard): шипы союзникам вместе с
      // лечением — heal-путь не проходит через applyUtilityBuffEffects.
      if (behavior.reflect && liveAllies.length && !healUtility) {
        const refDur = Math.max(1, Math.round(Number(behavior.reflect.duration) || 2));
        const refPow = Math.max(0.5, Math.min(2.5, Number(behavior.reflect.power) || 1));
        const applied = liveAllies.map((ally) => {
          applyStatusToTarget(ally, 'thorns', refDur, round, refPow);
          return { type: 'thorns', target: ally.name, duration: refDur };
        });
        logBuffAction(skill, applied);
      }
    }

    function applyCleaveSplash(primaryTarget, skill, actionMult, hitKind, actionType) {
      const behavior = resolveSkillBehavior(skill);
      // 2.0.19: пятый уровень сам даёт рикошет по второй цели. Раньше это было
      // свойством отдельных навыков (behavior.splash); теперь ещё и ступень
      // прокачки — «+1 цель» из Watcher of Realms. Числами снаряжение такое
      // не покупает: удар по двоим вместо одного не выражается в процентах.
      const fromLevel = hasSkillPerk(fighter, skill, SKILL_SPLASH_LEVEL);
      if (!behavior.splash && !fromLevel) return;
      // Шипы первой цели могли убить атакующего — мёртвый боец не бьёт вторую
      // цель (тот же гейт, что у AoE-пути выше: иначе труп наносил урон со
      // всеми on-hit пассивками и вампиризмом).
      if (fighter.curHp <= 0) return;
      const others = enemies.filter((e) => e.curHp > 0 && e.name !== primaryTarget.name);
      if (!others.length) return;
      const second = others.reduce((best, e) => (e.curHp < best.curHp ? e : best), others[0]);
      // Ульта «по двоим» (всадники, 2026-09-13) бьёт вторую цель в полную силу:
      // рикошет вполсилы остаётся у навыков и перков уровня.
      const splashMult = (fighter.ultSkillName && skill?.name === fighter.ultSkillName)
        ? actionMult
        : Math.max(0.35, actionMult * 0.5);
      // Рикошет помечаем в логе (isSplash): он идёт тем же именем навыка и вдвое
      // слабее — без пометки игрок видел мелкие цифры навыка и решал, что
      // прокачка не работает (жалоба 2026-09: «прокачал — бьёт как раньше»).
      const markSplash = (from, tgt) => {
        for (let i = from; i < log.length; i += 1) {
          if (log[i] && log[i].targetId === tgt.combatantId && log[i].skillName === skill.name) log[i].isSplash = true;
        }
      };
      let from = log.length;
      const { damage, isCrit } = resolveHit(fighter, base * splashMult, rng, round);
      pushHit(fighter, second, damage, isCrit, hitKind, skill.name, actionType, skill);
      markSplash(from, second);
      // Девятый уровень (2.1.x): рикошет идёт дальше — в третью цель той же силы.
      if (!hasSkillPerk(fighter, skill, SKILL_SPLASH2_LEVEL) || fighter.curHp <= 0) return;
      const rest = enemies.filter((e) => e.curHp > 0 && e.name !== primaryTarget.name && e.name !== second.name);
      if (!rest.length) return;
      const third = rest.reduce((best, e) => (e.curHp < best.curHp ? e : best), rest[0]);
      from = log.length;
      const hit3 = resolveHit(fighter, base * splashMult, rng, round);
      pushHit(fighter, third, hit3.damage, hit3.isCrit, hitKind, skill.name, actionType, skill);
      markSplash(from, third);
    }

    // preferHighAtk (Blade Orbit): цель — живой враг с макс. str+int вместо
    // стандартного pickTarget.
    function pickSkillTarget(behavior) {
      const live = enemies.filter((e) => e.curHp > 0);
      if (!live.length) return null;
      if (behavior.preferHighAtk) {
        return live.reduce((best, e) =>
          ((e.stats.str + e.stats.int) > (best.stats.str + best.stats.int) ? e : best), live[0]);
      }
      // battle-arena: таргет «lowest» — живой враг с минимальным HP.
      if (behavior.preferLowHp) {
        return live.reduce((best, e) => (e.curHp < best.curHp ? e : best), live[0]);
      }
      const tgt = pickTarget(fighter, live, focus, rng, round);
      // Станящий навык не тратится на уже оглушённого (пункт 3 плана после
      // аудита навыков): повторный стан блок не продлевает, поэтому бьём того,
      // кто ещё ходит. Провокация по-прежнему сильнее этого правила.
      if ((behavior.stun || behavior.freeze) && tgt && isSkipControlled(tgt) && !hasTaunt(tgt, round)) {
        const fresh = live.filter((e) => !isSkipControlled(e));
        if (fresh.length) return pickTarget(fighter, fresh, focus, rng, round);
      }
      return tgt;
    }

    // doubleHit: второй удар по той же цели с ×0.6 урона, тоже через pushHit
    function maybeDoubleHit(behavior, first, actionMult, hitKind, actionType) {
      if (!behavior.doubleHit || !first.landed) return;
      if (fighter.curHp <= 0 || first.tgt.curHp <= 0) return;
      const { damage, isCrit } = resolveHit(fighter, base * actionMult * 0.6, rng, round);
      pushHit(fighter, first.tgt, damage, isCrit, hitKind, action.skill.name, actionType, action.skill);
    }

    // extraAttack: шанс бесплатно повторить навык один раз (кулдаун уже
    // выставлен; повтор не вызывает новый повтор — цепочек нет by design).
    // Скорость атаки (2.1.x, аудит боя): шанс дополнительного удара после
    // АТАКУЮЩЕГО навыка, а не только после обычной атаки. Навыки выходят каждый
    // раз, как готовы, и обычных атак почти нет — стат был пустышкой (+10 п. →
    // 50.8% побед в зеркале). Удар — полный базовый (решение владельца 13.09:
    // при половине «+10% скорости» давали ~+1% урона, замер −0.1±0.5 п.п.).
    /** Сила «Доп. удара»: у героя игрока — доля его «Атаки», у прочих — базовый удар. */
    function attackSpeedHitBase() {
      if (!fighter.playerHero) return base;
      const atk = (fighter.skills || []).find((s) => Number(s.slot) === 1 && (Number(s.level) || 0) > 0 && Number(s.damagePct) > 0);
      if (!atk) return base;
      const mult = skillDamageMultiplier(atk, 1, fighter) * skillLevelScale(atk, SKILL_STEP_HERO);
      return base * Math.max(1, ATTACK_SPEED_HIT_SHARE * mult);
    }

    function maybeAttackSpeedHit() {
      const atkSpdSkill = fighter.equipSpecials?.attackSpeed || 0;
      const pSkill = ATTACK_SPEED_CHANCE_MULT * atkSpdSkill;
      if (!(atkSpdSkill > 0) || fighter.curHp <= 0 || rng() >= Math.min(1, pSkill)) return;
      const live3 = enemies.filter((e) => e.curHp > 0);
      if (!live3.length) return;
      const tgt3 = pickTarget(fighter, live3, focus, rng, round);
      const extra3 = resolveHit(fighter, attackSpeedHitBase() * Math.max(1, pSkill), rng, round);
      pushHit(fighter, tgt3, extra3.damage, extra3.isCrit, 'attack', 'Доп. удар', 'attack', null);
    }

    function maybeExtraAttack(behavior, first, strike) {
      if (!behavior.extraAttack || !first?.landed || fighter.curHp <= 0) return;
      if (rng() < Math.min(1, Number(behavior.extraAttack.chance) || 0)) {
        strike();
      }
    }

    if (action.type === 'aoe') {
      const behavior = resolveSkillBehavior(action.skill);
      // Само/командные баффы AoE-навыка (щит, провокация, +атака, укреп): power/
      // hybrid-ветки их применяют, а площадная — нет, и «Challenge» не провоцировал,
      // «щит себе» у Everflame не появлялся. Применяем тем же путём, что и удары.
      const aoeGuard = applyGuardBuffsIfNeeded(action.skill);
      if (aoeGuard?.applied?.length) logBuffAction(action.skill, aoeGuard.applied);
      const actionMult = skillDamageMultiplier(action.skill, 0.65, fighter) * skillLevelScale(action.skill, SKILL_STEP_HERO)
        * deadPerkDamageMult(fighter, action.skill);
      const hitKind = (action.skill?.slot === 4) ? 'ultimate' : 'aoe';
      const strikeAll = (targets) => {
        let landed = false;
        for (const tgt of targets) {
          // Thorns from an earlier target can kill the caster mid-swing — stop the
          // AoE immediately so a dead attacker doesn't keep hitting the rest.
          if (fighter.curHp <= 0) break;
          const { damage, isCrit } = resolveHit(fighter, base * actionMult, rng, round);
          if (pushHit(fighter, tgt, damage, isCrit, hitKind, action.skill.name, 'aoe', action.skill)) landed = true;
        }
        return landed;
      };
      const landed = strikeAll(liveEnemies);
      // extraAttack: шанс бесплатно повторить веер по ещё живым врагам (кулдаун
      // уже выставлен; повтор не может триггерить ещё один повтор).
      if (landed && fighter.curHp > 0 && behavior.extraAttack
        && rng() < Math.min(1, Number(behavior.extraAttack.chance) || 0)) {
        strikeAll(enemies.filter((e) => e.curHp > 0));
      }
      // Hybrid AoE (Bloodstorm, Siphon, …): area damage then heal
      if (skillHasHeal(action.skill)) applySupportHeal(action.skill, 0.14);
      if (landed) maybeAttackSpeedHit();
      return;
    }

    if (action.type === 'buff') {
      const util = applyUtilityBuffEffects(fighter, allies, action.skill, round, enemies);
      logBuffAction(action.skill, util.applied);
      return;
    }

    if (action.type === 'support') {
      if (isPureUtilitySkill(action.skill)) {
        const util = applyUtilityBuffEffects(fighter, allies, action.skill, round, enemies);
        logBuffAction(action.skill, util.applied);
        return;
      }
      applySupportHeal(action.skill, 0.18);
      // Only poke when skill has no explicit combat fields (legacy) and no heal.
      const canPoke = !skillHasDamage(action.skill)
        && !skillHasHeal(action.skill)
        && !isPureUtilitySkill(action.skill)
        && !skillHasExplicitCombatFields(action.skill);
      if (canPoke) {
        const buffDamage = Math.round(base * 0.35 * skillLevelScale(action.skill, SKILL_STEP_SOFT));
        if (buffDamage > 0) {
          const tgt = pickTarget(fighter, liveEnemies, focus, rng, round);
          const hit = resolveHit(fighter, buffDamage, rng, round);
          pushHit(fighter, tgt, hit.damage, hit.isCrit, 'power', action.skill.name, 'support', action.skill);
        }
      }
      return;
    }

    if (action.type === 'hybrid') {
      if (skillHasHeal(action.skill)) applySupportHeal(action.skill, 0.14);
      const behavior = resolveSkillBehavior(action.skill);
      const guard = applyGuardBuffsIfNeeded(action.skill);
      // Логируем guard-баффы и для hybrid с healPct>0: heal-ветка (applySupportHeal)
      // для damage-навыков buff-лог не пишет, так что двойной записи не будет.
      if (guard?.applied?.length) {
        logBuffAction(action.skill, guard.applied);
      }
      const actionMult = skillDamageMultiplier(action.skill, 1.25, fighter) * skillLevelScale(action.skill, SKILL_STEP_HERO)
        * deadPerkDamageMult(fighter, action.skill);
      const strike = () => {
        const tgt = pickSkillTarget(behavior);
        if (!tgt) return null;
        const { damage, isCrit } = resolveHit(fighter, base * actionMult, rng, round);
        const landed = pushHit(fighter, tgt, damage, isCrit, 'power', action.skill.name, 'hybrid', action.skill);
        const res = { tgt, landed };
        maybeDoubleHit(behavior, res, actionMult, 'power', 'hybrid');
        return res;
      };
      const first = strike();
      if (!first) return;
      applyCleaveSplash(first.tgt, action.skill, actionMult, 'power', 'hybrid');
      maybeExtraAttack(behavior, first, strike);
      maybeAttackSpeedHit();
      return;
    }

    if (action.type === 'ultimate') {
      const ultHeal = Number(action.skill?.healPct || 0);
      const ultDamage = Number(action.skill?.damagePct || 0);
      if (isPureUtilitySkill(action.skill) || (ultDamage <= 0 && ultHeal <= 0 && skillHasExplicitCombatFields(action.skill))) {
        const util = applyUtilityBuffEffects(fighter, allies, action.skill, round, enemies);
        logBuffAction(action.skill, util.applied);
        return;
      }
      if (ultHeal > 0 && ultDamage <= 0) {
        applySupportHeal(action.skill, ultHeal / 100);
        return;
      }
      // Slot-4 AoE ultimates keep area targeting with ultimate FX/kind.
      if (isAoeSkill(action.skill)) {
        const actionMult = skillDamageMultiplier(action.skill, 0.85, fighter) * skillLevelScale(action.skill, SKILL_STEP_HERO)
          * deadPerkDamageMult(fighter, action.skill);
        for (const tgt of liveEnemies) {
          if (fighter.curHp <= 0) break; // dead caster stops the ultimate AoE
          const { damage, isCrit } = resolveHit(fighter, base * actionMult, rng, round);
          pushHit(fighter, tgt, damage, isCrit, 'ultimate', action.skill.name, 'ultimate', action.skill);
        }
        if (skillHasHeal(action.skill)) applySupportHeal(action.skill, 0.14);
        return;
      }
      const tgt = pickTarget(fighter, liveEnemies, focus, rng, round);
      const actionMult = skillDamageMultiplier(action.skill, 2.2, fighter) * skillLevelScale(action.skill, SKILL_STEP_HERO)
        * deadPerkDamageMult(fighter, action.skill);
      const { damage, isCrit } = resolveHit(fighter, base * actionMult, rng, round);
      pushHit(fighter, tgt, damage, isCrit, 'ultimate', action.skill.name, 'ultimate', action.skill);
      // Одиночная ульта тоже задевает вторую цель на пятом уровне.
      applyCleaveSplash(tgt, action.skill, actionMult, 'ultimate', 'ultimate');
      if (ultHeal > 0) applySupportHeal(action.skill, ultHeal / 100);
      return;
    }

    if (action.type === 'rage_power') {
      const tgt = pickTarget(fighter, liveEnemies, focus, rng, round);
      const { damage, isCrit } = resolveHit(fighter, base * 1.85, rng, round);
      pushHit(fighter, tgt, damage, isCrit, 'power', 'Прорыв ярости', 'ultimate', null);
      return;
    }

    if (action.type === 'power') {
      const behavior = resolveSkillBehavior(action.skill);
      const guard = applyGuardBuffsIfNeeded(action.skill);
      if (guard?.applied?.length) logBuffAction(action.skill, guard.applied);
      const actionMult = skillDamageMultiplier(action.skill, 1.4, fighter) * skillLevelScale(action.skill, SKILL_STEP_HERO)
        * deadPerkDamageMult(fighter, action.skill);
      const strike = () => {
        const tgt = pickSkillTarget(behavior);
        if (!tgt) return null;
        const { damage, isCrit } = resolveHit(fighter, base * actionMult, rng, round);
        const landed = pushHit(fighter, tgt, damage, isCrit, 'power', action.skill.name, 'power', action.skill);
        const res = { tgt, landed };
        maybeDoubleHit(behavior, res, actionMult, 'power', 'power');
        return res;
      };
      const first = strike();
      if (!first) return;
      applyCleaveSplash(first.tgt, action.skill, actionMult, 'power', 'power');
      maybeExtraAttack(behavior, first, strike);
      maybeAttackSpeedHit();
      return;
    }

    const tgt = pickTarget(fighter, liveEnemies, focus, rng, round);
    const { damage, isCrit } = resolveHit(fighter, base, rng, round);
    pushHit(fighter, tgt, damage, isCrit, 'attack', null, 'attack');

    const atkSpd = fighter.equipSpecials?.attackSpeed || 0;
    // fighter.curHp: шипы могли убить самого бойца его же ударом — мёртвый
    // «Доп. удар» не наносит. Проверка после rng(), чтобы поток сида не сдвигать.
    const pAtk = ATTACK_SPEED_CHANCE_MULT * atkSpd;
    if (atkSpd > 0 && rng() < Math.min(1, pAtk) && tgt.curHp > 0 && fighter.curHp > 0) {
      const live2 = enemies.filter(e => e.curHp > 0);
      if (live2.length) {
        const tgt2 = pickTarget(fighter, live2, focus, rng, round);
        // Полный базовый удар, как после навыка (13.09).
        const extra = resolveHit(fighter, attackSpeedHitBase() * Math.max(1, pAtk), rng, round);
        pushHit(fighter, tgt2, extra.damage, extra.isCrit, 'attack', 'Доп. удар', 'attack', null);
      }
    }
  }

  while (aliveA().length > 0 && aliveB().length > 0 && round <= maxRounds) {
    pctHpEffectScale = pctHpEffectBase * damageRampAt(round);
    expireStatuses([...a, ...b], round);
    applyRoundStatusEffects([...a, ...b]);
    // Тиковые пассивки battle-arena (naturebond/starblessing/timeless/moonborn/
    // valor) — сразу после тика статусов, как tickStatuses в доноре.
    applyPassiveRoundHeals();
    const order = [...aliveA(), ...aliveB()]
      .map((f) => {
        const slowPow = statusPower(f, 'slow', round);
        const hastePow = statusPower(f, 'haste', round);
        // Скорость = agi. Замедление и ускорение симметричны (±18% за единицу
        // силы статуса), каждое со своим потолком: подряд висящие баффы не
        // должны выкручивать очередь до бесконечности.
        // Кривые вместо потолков (2026-09-13, «вложения без стен»): до прежних
        // ×0.45 / ×1.8 то же, дальше медленнее — сила статусов героев 6–10
        // уровня не сгорает. Статусы монстров (≤ 2.5) до порогов не доходят.
        const agiMult = (slowPow > 0 ? softFloor(1 - 0.18 * slowPow, 0.45) : 1)
          * (hastePow > 0 ? 1 + softCap(0.18 * hastePow, 0.8) : 1);
        return { f, roll: f.stats.agi * agiMult * (0.85 + rng() * 0.3) };
      })
      .sort((x, y) => y.roll - x.roll)
      .map((x) => x.f);

    for (const fighter of order) {
      if (fighter.curHp <= 0) continue;
      if (aliveA().length === 0 || aliveB().length === 0) break;
      if (fighter.side === 'A') actTurn(fighter, b, a);
      else actTurn(fighter, a, b);
    }
    round++;
  }

  const timedOut = aliveA().length > 0 && aliveB().length > 0;
  let winner = aliveA().length > aliveB().length ? 'A'
    : aliveB().length > aliveA().length ? 'B' : 'draw';
  if (winner === 'draw') {
    const hpSum = (list) => list.reduce((s, h) => s + h.curHp, 0);
    const maxSum = (list) => list.reduce((s, h) => s + h.maxHp, 0);
    const pctA = maxSum(a) > 0 ? hpSum(a) / maxSum(a) : 0;
    const pctB = maxSum(b) > 0 ? hpSum(b) / maxSum(b) : 0;
    if (pctA > pctB + 0.001) winner = 'A';
    else if (pctB > pctA + 0.001) winner = 'B';
    else if (timedOut || isPvp) {
      // Near-equal HP%: break ties by damage dealt (regen stalemates). В PvP —
      // и при одновременной гибели обеих сторон (тик DoT), не только на пределе.
      const dmgDealt = (side) => log.reduce((s, e) => {
        if (!(e.damage > 0)) return s;
        const fromA = e.attackerSide === 'A';
        if (side === 'A' && fromA) return s + e.damage;
        if (side === 'B' && !fromA) return s + e.damage;
        return s;
      }, 0);
      const dA = dmgDealt('A');
      const dB = dmgDealt('B');
      if (dA > dB) winner = 'A';
      else if (dB > dA) winner = 'B';
    }
  }
  // PvP без ничьих (владелец 13.09): полное равенство — жребий по сиду боя.
  // rng() зовётся уже после боя, поток сида самого боя не сдвигает.
  if (winner === 'draw' && isPvp) winner = rng() < 0.5 ? 'A' : 'B';

  const battlerPower = estimateBattlerPower;
  const serializeSide = (side) => side.map((h) => ({
    combatantId: h.combatantId,
    name: h.name,
    // Ключ i18n имени юнита (монстры/боссы/стражи); фронт: t(nameKey) || name.
    nameKey: h.nameKey || null,
    templateId: h.templateId,
    monsterId: h.monsterId || null,
    unitType: h.unitType || (h.monsterId ? 'monster' : null),
    image: h.image || null,
    hpLeft: h.curHp,
    maxHp: h.maxHp,
    // HP на старте боя (после пассивок/ауры, до первого хода). Реплею клиента
    // нужна та же шкала, что у targetHpLeft в логе: иначе полоска HP считалась
    // от своих статов арены, а текущее значение — от серверного абсолюта.
    startHp: Number.isFinite(h.startHp) ? h.startHp : h.maxHp,
    // Цена ульты в ярости и потолок ярости (2026-09-13): реплей подсвечивает
    // карточку героя, когда attackerRage/targetRage из лога дошли до цены.
    rageCost: ultRageThreshold(h),
    rageCap: rageCapOf(h),
    role: h.role,
    element: h.element || null,
    isBoss: !!h.isBoss,
    // Строй игрока (formation.js) решает исход боя, но раньше клиент об этом
    // не знал и рисовал "фронт" своей эвристикой (роль "танк"/средний живой) —
    // расходилось с тем, кого реально бьют первым. null — отряд без разметки
    // строя (PvE-враги, старые бои): клиент остаётся на прежней эвристике.
    formationSlot: Number.isFinite(h.formationSlot) ? h.formationSlot : null,
    isFront: Number.isFinite(h.formationSlot) ? h.formationSlot === 0 : null,
    statuses: (h.statuses || [])
      .filter((s) => s && s.type)
      .map((s) => ({
        type: s.type,
        power: s.power || 1,
        expiresRound: s.expiresRound,
      })),
  }));
  return {
    winner, log,
    // Версия формата лога для реплея клиента: движок боя сообщает свою в
    // ba:ready, и хост пересоздаёт устаревший (открытый до деплоя) движок.
    logVersion: BATTLE_LOG_VERSION,
    teamAResult: serializeSide(a),
    teamBResult: serializeSide(b),
    powerA: a.reduce((s, h) => s + battlerPower(h), 0),
    powerB: b.reduce((s, h) => s + battlerPower(h), 0),
    // Наблюдаемость капа DoT: тиков за бой и сколько из них урезал кап
    // (ненулевое только против целей с capDotTicks — боевой копии мирового босса).
    dotTicksTotal,
    dotTicksCapped,
  };
}

module.exports = {
  BATTLE_LOG_VERSION,
  skillsPowerFactor,
  SKILL_POWER_DAMAGE,
  SKILL_POWER_HEAL,
  SKILL_POWER_BEHAVIOR,
  SKILLS_FROM_ROUND,
  MIN_SKILL_COOLDOWN,
  // Пассивки battle-arena: список id, которые понимает движок (для теста
  // конфига — каждая пассивка ростера обязана быть из этого списка).
  BA_PASSIVE_IDS,
  counterRoleFor,
  baseDodgeChance,
  roleFamily,
  ROLE_COUNTER,
  SAME_ELEMENT_BONUS,
  squadElement,
  applySquadElementBonus,
  MYTHIC_RIVALRY_HP_PENALTY,
  mythicCount,
  applyMythicRivalry,
  ACC_CRIT_COEF,
  ACC_CRIT_SOFT_CAP,
  CRIT_CHANCE_CAP,
  CRIT_MULT_CAP,
  ACC_CRIT_DMG_PER_POINT,
  ACC_CRIT_DMG_CAP,
  accCritDamageBonus,
  RARITY_CRIT_MULT,
  baseCritMultiplier,
  PASSIVE_LEVEL_STEP,
  intShare,
  intHealFactor,
  intCcFactor,
  intCcResist,
  STAT_DEF_ATTACK_WEIGHT,
  STAT_DEF_MAX,
  statDefenseValue,
  accuracyPierce,
  statDefenseMitigation,
  MONSTER_WEAKNESS_BONUS,
  BOSS_BATTLE_ROUNDS,
  ELIMINATION_MAX_ROUNDS,
  PVP_MAX_ROUNDS,
  SUDDEN_DEATH_FROM_ROUND,
  MAX_ROUNDS_HARD_CAP,
  inferRole,
  simulateBattle,
  createSeededRng,
  estimateBattlerPower,
  DOT_TICK_CAP_MULT,
  expectedHitForDotCap,
  dotTickCapForCaster,
  buildCombatReport,
  skillLevelScale,
  skillDamageMultiplier,
  applyCommanderAura,
  LEADERSHIP,
  skillCooldownRounds,
  SKILL_COOLDOWN_LEVEL,
  SKILL_SPLASH_LEVEL,
  DEAD_PERK_DAMAGE_BONUS,
  deadPerkCount,
  SKILL_COOLDOWN2_LEVEL,
  SKILL_SPLASH2_LEVEL,
  SKILL_DAMAGE_LEVELS,
  PASSIVE_DEFS,
  LEADERSHIP,
  SKILL_DAMAGE_CAP_MULT,
  SKILL_DEEP_CAP_MULT,
  SKILL_MAX_LEVEL,
  SKILL_STEP_HERO,
  SKILL_STEP_SOFT,
  SKILL_STEP_DEEP,
  ccDurationTurns,
  CC_STEP_DURATION,
  CC_DURATION_CAP,
  antiHealFactor,
  classifySkillAction,
  supportHealFactor,
  COMBAT_TARGETING,
  pickTarget,
};
