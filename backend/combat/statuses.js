/**
 * Статусы: наложение и истечение, затухание контроля, стаки DoT, влияние интеллекта на контроль и лечение.
 * Вынесено из combat-engine.js (аудит боя, разбиение монолита) без изменения
 * поведения — сторожит tests/combat-golden.test.js.
 */
const { hasSkillPerk, SKILL_SPLASH_LEVEL } = require('./skill-levels');

// Сон (2026-09-13): пропуск хода, как стан, но первый же удар будит (combat-engine pushHit).
const CC_SKIP_TURN = new Set(['stun', 'freeze', 'sleep']);
const CC_BLOCK_SKILLS = new Set(['silence']);

function hasTaunt(fighter, currentRound) {
  return hasActiveStatus(fighter, new Set(['taunt']), currentRound);
}

function hasActiveStatus(fighter, types, currentRound) {
  return (fighter.statuses || []).some((s) => types.has(s.type) && s.expiresRound > currentRound);
}

/** Цель ещё пропускает ходы от стана/заморозки — новый контроль её не продлит. */
function isSkipControlled(fighter) {
  return (fighter?.statuses || []).some((s) => CC_SKIP_TURN.has(s.type) && (s.remainingSkips || 0) > 0);
}


/**
 * ЗАТУХАНИЕ КОНТРОЛЯ (1.9.68).
 *
 * До этого повторный стан по той же цели длился полную длительность, и отряд с
 * двумя станящими навыками запирал героя насмерть: у нас нет ни сопротивления,
 * ни иммунитета, а бой идёт всего ~7 раундов — два стана по два хода это уже
 * больше половины боя. Стандартное решение жанра: каждое следующее применение
 * ТОГО ЖЕ типа контроля по той же цели короче предыдущего, а после четвёртого
 * цель невосприимчива, пока счётчик не остынет.
 *
 * Множители 1 → 0.6 → 0.35 → 0.15 → иммунитет. Счётчик живёт на самой цели и
 * сбрасывается, если контроля этого типа не было CC_DR_RESET_ROUNDS раундов.
 *
 * Кривая подобрана замером, а не на глаз: при более щедрых 0.5/0.25/0.1 контроль
 * слабел и у МОНСТРОВ тоже, и башня F20 уходила с 70% на 71.8% — за верхнюю
 * границу «лёгкой зоны», которую стережёт тест. Эти множители возвращают PvE в
 * рамки и при этом убирают бесконечный стан-лок.
 */
const CC_DR_TYPES = new Set(['stun', 'freeze', 'silence', 'sleep']);
const CC_DR_STEPS = [1, 0.6, 0.35, 0.15];
const CC_DR_RESET_ROUNDS = 3;
/** Потолок пропуска хода от одного наложения стана/заморозки (2.1.x). */
const CC_SKIP_MAX_TURNS = 2;

/** Во сколько раз короче будет следующий контроль этого типа по этой цели. */
function ccDiminishFactor(target, statusType, currentRound) {
  if (!CC_DR_TYPES.has(statusType)) return 1;
  const dr = target.ccDr && target.ccDr[statusType];
  if (!dr) return 1;
  if (currentRound - dr.lastRound > CC_DR_RESET_ROUNDS) return 1;  // остыл
  return CC_DR_STEPS[dr.count] ?? 0;                               // 0 = иммунитет
}

// Окно остывания считается от КОНЦА контроля (2.1.x, аудит боя), а не от
// момента наложения. Раньше стан на 5 ходов, повторяемый раз в 4–5 раундов,
// каждый раз заставал счётчик «остывшим» (с наложения прошло > 3 раундов) и
// шёл полной длительностью — затухание не срабатывало вовсе.
function noteCcApplied(target, statusType, currentRound, duration = 0) {
  if (!CC_DR_TYPES.has(statusType)) return;
  if (!target.ccDr) target.ccDr = {};
  const endsRound = currentRound + Math.max(0, Number(duration) || 0);
  const dr = target.ccDr[statusType];
  if (!dr || currentRound - dr.lastRound > CC_DR_RESET_ROUNDS) {
    target.ccDr[statusType] = { count: 1, lastRound: endsRound };
    return;
  }
  dr.count = Math.min(CC_DR_STEPS.length, dr.count + 1);
  dr.lastRound = Math.max(dr.lastRound, endsRound);
}

/**
 * СТАКИ УРОНА ПО ВРЕМЕНИ (1.9.68).
 *
 * Ожог и яд перезаписывались по максимуму силы: третий ожог не был сильнее
 * первого, хотя описание обещает обратное. Теперь они копятся до DOT_MAX_STACKS,
 * а сила стака складывается — архетип «навесил горение и отошёл» наконец
 * работает. Остальные статусы по-прежнему обновляются, а не множатся: два щита
 * или две провокации складывать нельзя, это ломает бой.
 */
const DOT_STACK_TYPES = new Set(['dot', 'burn', 'poison', 'bleed']);
const DOT_MAX_STACKS = 3;
/**
 * РОЛЬ ИНТЕЛЛЕКТА (2.0.11).
 *
 * До этого INT был «половиной стата»: он стоял в интерфейсе, но в бою делал
 * ровно одно — слагаемое в формуле урона (×1.8 у мага и лекаря, ×1.1 у всех
 * остальных). Лечение считалось процентом от здоровья лекаря и на интеллект не
 * смотрело вовсе, контроль и сопротивление ему — тоже.
 *
 * Решение владельца — дать интеллекту собственную роль, а не убирать его (как
 * сделано в RAID и AFK Arena, где стата нет вовсе). Интеллект теперь отвечает
 * за три вещи: силу лечения, силу контроля и сопротивление чужому контролю.
 *
 * Считаем от ДОЛИ интеллекта в паре «сила + интеллект», а не от абсолютного
 * значения: статы растут с уровнями, звёздами и снаряжением, и любая константа
 * в знаменателе означала бы, что к концу игры все упираются в потолок. Доля же
 * описывает характер героя и не зависит от масштаба — у мага она около 0.8, у
 * воина около 0.2, и такой она остаётся всю игру.
 */
function intShare(stats = {}) {
  const int = Number(stats.int) || 0;
  const str = Number(stats.str) || 0;
  const sum = int + str;
  return sum > 0 ? int / sum : 0;
}

// Лечение: маг-лекарь лечит примерно на треть сильнее воина с тем же навыком.
const INT_HEAL_BASE = 0.85;
const INT_HEAL_SPAN = 0.60;
// Сила контроля: интеллект усиливает статус, но мягче, чем лечение — контроль
// и так решает исход, удваивать его нельзя.
const INT_CC_BASE = 0.90;
const INT_CC_SPAN = 0.40;
// Сопротивление: доля срезаемой длительности чужого контроля, с потолком.
const INT_CC_RESIST_COEF = 0.45;
const INT_CC_RESIST_MAX = 0.35;

function intHealFactor(fighter) {
  return INT_HEAL_BASE + INT_HEAL_SPAN * intShare(fighter?.stats);
}

function intCcFactor(fighter) {
  return INT_CC_BASE + INT_CC_SPAN * intShare(fighter?.stats);
}

function intCcResist(fighter) {
  return Math.min(INT_CC_RESIST_MAX, intShare(fighter?.stats) * INT_CC_RESIST_COEF);
}

/** Статусы, которые интеллект помогает стряхнуть (только вражеские). */
const INT_RESISTABLE = new Set(['stun', 'freeze', 'silence', 'slow', 'blind', 'curse', 'sleep']);

function applyStatusToTarget(target, statusType, duration, currentRound, power = 1, tickCap = null, caster = null, skill = null) {
  // Возвращает ФАКТИЧЕСКУЮ длительность наложенного статуса (число ходов; для
  // stun/freeze — итоговый remainingSkips), либо 0 при отказе (иммунитет,
  // затухание контроля до нуля, нулевая длительность). Число ≥1 истинно, 0 —
  // ложно, поэтому вызовы `if (applyStatusToTarget(...))` работают как прежде.
  // Длительность нужна логу: DR и INT-резист цели урезают контроль, а бейдж
  // должен показывать РЕАЛЬНЫЙ срок, иначе оглушённый «бьёт» на лишних ходах.
  if (!statusType || duration <= 0) return 0;
  // immune (battle-arena): носитель невосприимчив к stun/freeze — контроль
  // просто не накладывается, пока висит иммунитет. Паритет с донором: там
  // addStatus блокирует ровно type==='stun'||'frozen', остальные статусы
  // иммунитет не отражает — сознательно оставлено как есть.
  if (CC_SKIP_TURN.has(statusType) && statusPower(target, 'immune', currentRound) > 0) return 0;
  // Ход без контроля после стана/заморозки/сна (combat-engine, ccGuardUntil).
  if (CC_SKIP_TURN.has(statusType) && Number(target.ccGuardUntil) >= currentRound) return 0;
  const dr = ccDiminishFactor(target, statusType, currentRound);
  if (dr <= 0) return 0;                      // цель невосприимчива к этому контролю
  // Интеллект цели срезает длительность вражеского контроля, интеллект кастера
  // усиливает его. Друг на друга (щиты, реген, баффы) это не действует — там
  // caster не передаётся, а тип не входит в INT_RESISTABLE.
  //
  // 2.0.19: на пятом уровне навык пробивает сопротивление — эффект держится
  // столько, сколько обещано. Это вторая половина последней ступени (первая —
  // рикошет по второй цели): прокачка перестаёт быть процентом и начинает
  // менять само поведение навыка.
  const piercing = hasSkillPerk(caster, skill, SKILL_SPLASH_LEVEL);
  const resist = (!piercing && INT_RESISTABLE.has(statusType)) ? intCcResist(target) : 0;
  // Потолок пропуска хода (2.1.x, аудит боя): стан/заморозка не длиннее
  // CC_SKIP_MAX_TURNS. Ульты с массовым станом на 3–5 ходов запирали героя —
  // 29–32% ходов терялись в контроле, рекорд 41 ход подряд.
  const rawDuration = Math.max(1, Math.round(duration * dr * (1 - resist)));
  const normalizedDuration = CC_SKIP_TURN.has(statusType) ? Math.min(CC_SKIP_MAX_TURNS, rawDuration) : rawDuration;
  const casterInt = caster && INT_RESISTABLE.has(statusType) ? intCcFactor(caster) : 1;
  const clampedPower = Math.max(0.5, Math.min(2.5, (power || 1) * casterInt));
  const newExpires = currentRound + normalizedDuration;
  if (!target.statuses) target.statuses = [];
  const existing = target.statuses.find((s) => s.type === statusType);
  // Повторный стан/заморозка по уже запертой цели не продлевает блок (пункт 3
  // плана после аудита навыков): два станящих навыка подряд держали героя по
  // 4 хода вместо 2, и 13% станов в PvP ложились на уже оглушённых. Пока цель
  // пропускает ходы, новое наложение ничего не делает и не копит затухание.
  if (existing && CC_SKIP_TURN.has(statusType) && (existing.remainingSkips || 0) > 0) return 0;
  if (existing) {
    if (DOT_STACK_TYPES.has(statusType)) {
      // Урон по времени копится стаками, а не перезаписывается. Сила растёт
      // ТОЛЬКО пока счётчик стаков не упёрся в потолок — иначе четвёртое и
      // последующие наложения продолжали бы усиливать эффект в обход лимита.
      const prevStacks = existing.stacks || 1;
      if (prevStacks < DOT_MAX_STACKS) {
        existing.stacks = prevStacks + 1;
        existing.power = Math.min(2.5 * DOT_MAX_STACKS, (existing.power || 1) + clampedPower);
      } else {
        existing.power = Math.max(existing.power || 1, clampedPower);
      }
      existing.expiresRound = Math.max(existing.expiresRound || 0, newExpires);
      // Сила стакуется сразу от нескольких кастеров, поэтому для DoT кап —
      // максимум капов всех внёсших стак (правило «кап более сильного
      // наложения» из ветки ниже здесь бы не сработало: power уже суммарная).
      if (Number.isFinite(tickCap)) {
        existing.tickCap = Math.max(existing.tickCap || 1, Math.max(1, Math.round(tickCap)));
      }
      return normalizedDuration;
    }
    // Re-applying the same status keeps the STRONGER value: never downgrade an
    // active status by overwriting it with a weaker/shorter fresh application.
    existing.power = Math.max(existing.power || 1, clampedPower);
    existing.expiresRound = Math.max(existing.expiresRound || 0, newExpires);
    if (CC_SKIP_TURN.has(statusType)) {
      existing.remainingSkips = Math.min(CC_SKIP_MAX_TURNS, Math.max(existing.remainingSkips || 0, normalizedDuration));
    }
    noteCcApplied(target, statusType, currentRound, normalizedDuration);
    // Кап тика принадлежит более сильному наложению: перевешивание более
    // слабым кастером не должно занижать уже стоящий кап и наоборот.
    if (Number.isFinite(tickCap) && clampedPower >= (existing.power || 1)) {
      existing.tickCap = Math.max(1, Math.round(tickCap));
    }
    // Для контроля с пропуском хода бейджу нужен итоговый remainingSkips
    // (усиление могло продлить уже висящий стан), остальным — новая длительность.
    return CC_SKIP_TURN.has(statusType) ? (existing.remainingSkips || normalizedDuration) : normalizedDuration;
  }
  target.statuses.push({
    type: statusType,
    expiresRound: newExpires,
    remainingSkips: CC_SKIP_TURN.has(statusType) ? normalizedDuration : undefined,
    stacks: DOT_STACK_TYPES.has(statusType) ? 1 : undefined,
    power: clampedPower,
    tickCap: Number.isFinite(tickCap) ? Math.max(1, Math.round(tickCap)) : undefined,
  });
  noteCcApplied(target, statusType, currentRound, normalizedDuration);
  return normalizedDuration;
}

function statusPower(fighter, type, currentRound) {
  const active = (fighter.statuses || []).filter((s) => s.type === type && s.expiresRound > currentRound);
  if (!active.length) return 0;
  return Math.max(...active.map((s) => s.power || 1));
}


function expireStatuses(fighters, currentRound) {
  fighters.forEach((f) => {
    if (f.statuses) f.statuses = f.statuses.filter(
      (s) => (CC_SKIP_TURN.has(s.type) && (s.remainingSkips || 0) > 0) || s.expiresRound > currentRound,
    );
  });
}

function supportHealFactor(fighter, allies) {
  const live = allies.filter((f) => f.curHp > 0).length;
  const teamScale = Math.min(1, 0.52 + live * 0.16);
  // Интеллект лекаря — множитель силы лечения (2.0.11). Раньше лечение зависело
  // только от ЕГО ЖЕ здоровья, и качать интеллект лекарю было незачем.
  return teamScale * (fighter.healMult || 1) * intHealFactor(fighter);
}


/**
 * Множитель лечения под анти-хилом. Базово лечение режется на 55% (×0.45);
 * с ростом силы статуса (уровень навыка) режется сильнее. Пол 0.15: лечение
 * не обнуляется полностью даже на максимальной силе.
 */
function antiHealFactor(fighter, currentRound) {
  const pow = statusPower(fighter, 'anti_heal', currentRound);
  const factor = pow <= 0 ? 1 : Math.max(0.15, 1 - 0.55 * pow);
  // wither (battle-arena): цель получает меньше исцеления (−60% за единицу
  // силы статуса). Берётся худший из двух анти-хилов.
  const witherPow = statusPower(fighter, 'wither', currentRound);
  if (witherPow <= 0) return factor;
  return Math.min(factor, Math.max(0.1, 1 - 0.6 * witherPow));
}

module.exports = {
  CC_SKIP_TURN,
  CC_BLOCK_SKILLS,
  hasTaunt,
  hasActiveStatus,
  isSkipControlled,
  CC_DR_TYPES,
  CC_DR_STEPS,
  CC_DR_RESET_ROUNDS,
  CC_SKIP_MAX_TURNS,
  ccDiminishFactor,
  noteCcApplied,
  DOT_STACK_TYPES,
  DOT_MAX_STACKS,
  intShare,
  INT_HEAL_BASE,
  INT_HEAL_SPAN,
  INT_CC_BASE,
  INT_CC_SPAN,
  INT_CC_RESIST_COEF,
  INT_CC_RESIST_MAX,
  intHealFactor,
  intCcFactor,
  intCcResist,
  INT_RESISTABLE,
  applyStatusToTarget,
  statusPower,
  expireStatuses,
  supportHealFactor,
  antiHealFactor,
};
