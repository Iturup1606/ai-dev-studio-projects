/**
 * Действия бойца: ярость, выбор действия (ульта, навык, атака), перезарядки, множители урона и лечения навыка, эффекты навыков-баффов.
 * Вынесено из combat-engine.js (аудит боя, разбиение монолита) без изменения
 * поведения — сторожит tests/combat-golden.test.js.
 */
const { isSupportRole } = require('../commander');
const { classifySkillAction, resolveSkillBehavior, hasCatalogBehavior } = require('../skill-behavior');
const { hasSkillPerk, SKILL_COOLDOWN_LEVEL, SKILL_COOLDOWN2_LEVEL, SKILL_STEP_HERO, skillLevelScale, ccDurationTurns, MIN_SKILL_COOLDOWN, skillRarityMult, ultRageCost, deadPerkEffectMult } = require('./skill-levels');
const { applyStatusToTarget, isSkipControlled } = require('./statuses');

const RAGE_PER_ACTION = 16;
const RAGE_PER_HIT_TAKEN = 12;
const RAGE_PER_CRIT_TAKEN = 20;
const RAGE_MAX = 100;
/**
 * Ярость ГЕРОЯ (2026-09-13, ульта от ярости). Плоские «+12 за удар» заряжали
 * ульту танка под ударами за два раунда, а мага в тылу — за шесть. Поэтому у
 * героев ярость идёт от своего хода, от ПОТЕРЯННОГО здоровья (1 ярость за 1%,
 * от 1 до 15 за удар) и за добивание. Монстры и боссы копят по-старому: на это
 * откалиброваны мировой и ежедневный боссы.
 */
const RAGE_PER_ACTION_HERO = 20;
const RAGE_PER_KILL_HERO = 10;
const RAGE_HIT_PCT_MAX = 15;

function isHeroUnit(f) {
  return !!f && String(f.unitType || '') !== 'monster' && !f.isBoss;
}

/** Ульта героя, которая заряжается яростью (слот 3, открыта уровнем), иначе null. */
function heroUltSkill(f) {
  if (!isHeroUnit(f)) return null;
  const skills = (f.skills || []).filter((s) => !s?.passive);
  if (skills.some((s) => s.slot === 4)) return null; // активный слот 4 — своя ярость-ульта
  const s3 = skills.find((s) => s.slot === 3);
  return s3 && (f.level || 1) >= (s3.unlockLevel || 30) ? s3 : null;
}

/** Потолок ярости: у героя — не ниже цены его ульты. */
function rageCapOf(f) {
  const ult = heroUltSkill(f);
  return ult ? Math.max(RAGE_MAX, ultRageCost(ult)) : RAGE_MAX;
}

/**
 * Сколько ярости нужно, чтобы боец выпустил ульту (или «Прорыв ярости» у
 * монстра/героя без открытой ульты). Реплей клиента подсвечивает по нему
 * карточку героя «ульта готова» — то же число, что проверяет chooseAction.
 */
function ultRageThreshold(f) {
  const ult = heroUltSkill(f);
  return ult ? ultRageCost(ult) : RAGE_MAX;
}

/** Ярость за полученный удар: героям — по доле потерянного здоровья. */
function rageFromHit(target, dmg, isCrit) {
  if (!isHeroUnit(target)) return isCrit ? RAGE_PER_CRIT_TAKEN : RAGE_PER_HIT_TAKEN;
  const pct = target.maxHp > 0 ? (Math.max(0, Number(dmg) || 0) / target.maxHp) * 100 : 0;
  return Math.max(1, Math.min(RAGE_HIT_PCT_MAX, Math.round(pct)));
}

/** Ярость за свой ход. */
function rageForAction(f) {
  return isHeroUnit(f) ? RAGE_PER_ACTION_HERO : RAGE_PER_ACTION;
}
/**
 * Первый раунд — только обычные удары (1.9.61, решение владельца).
 *
 * Раньше бой мог начаться с ультимейта или связки навыков, и исход решался
 * до того, как игрок вообще что-то увидел. Со второго раунда навыки доступны
 * как обычно. Правило общее для всех — и для героев, и для монстров.
 */
const SKILLS_FROM_ROUND = 2;

/**
 * СУПЕР-НАВЫК (слот 3) — не раньше четвёртого раунда (решение владельца).
 *
 * Замер до правки: супер срабатывал в РАУНДЕ 2 в 100% боёв — то есть при
 * первой же возможности, сразу после снятия запрета на навыки. Бой начинался
 * с самого сильного удара, и первые раунды не значили ничего.
 *
 * Почему гейт именно на слоте 3: ярость-ульта в chooseAction висит на слоте 4,
 * но активного слота 4 нет НИ У ОДНОГО из 54 героев нового ростера — там
 * пассивка, а она из выбора действия отфильтрована. Значит фактический «супер»
 * у всех — слот 3 (открывается на 5 уровне, самый большой процент урона,
 * перезарядка 4). Правило общее для героев и для боссов: chooseAction один
 * на всех.
 */
const SUPER_SLOT = 3;
const SUPER_FROM_ROUND = 4;

function chooseAction(attacker, options = {}, rng = Math.random) {
  const { skillsBlocked = false, round = SKILLS_FROM_ROUND } = options;
  if (skillsBlocked || round < SKILLS_FROM_ROUND) return { type: 'attack', skill: null };

  // Пассивные навыки в выбор действия НЕ попадают: они работают весь бой
  // множителем статов (см. applyPassives), и тратить на них ход нельзя —
  // иначе боец «использовал бы» пассивку вместо удара (2.0.10).
  const skills = (attacker.skills || []).filter((s) => !s?.passive);
  const lvl = attacker.level || 1;
  const s4 = skills.find(s => s.slot === 4);
  const s3 = skills.find(s => s.slot === 3);
  const s2 = skills.find(s => s.slot === 2);
  const s1 = skills.find(s => s.slot === 1);

  if (s4 && lvl >= (s4.unlockLevel || 40) && (attacker.rage || 0) >= RAGE_MAX) {
    attacker.rage = 0;
    const s4Type = classifySkillAction(s4, 'ultimate');
    // Slot-4 is the rage ultimate: keep buff/support/hybrid paths, force offensive (incl. AoE) to ultimate.
    if (s4Type === 'buff') return { type: 'buff', skill: s4 };
    if (s4Type === 'support') return { type: 'support', skill: s4 };
    if (s4Type === 'hybrid') return { type: 'hybrid', skill: s4 };
    return { type: 'ultimate', skill: s4 };
  }
  // Удар ярости у ГЕРОЕВ — только когда нет готового навыка (аудит 2026-09-12):
  // ветка стояла раньше очереди навыков и забирала 20% ходов PvP, в 93% случаев
  // вытесняя готовый навык (в 58% — ульту), хотя сам удар вдвое слабее навыка.
  // Ярость при этом не сгорает — ждёт хода без готовых навыков. У монстров и
  // боссов порядок прежний: на него откалиброваны мировой и ежедневный боссы.
  const rageFirst = String(attacker.unitType || '') === 'monster' || !!attacker.isBoss;
  // УЛЬТА ОТ ЯРОСТИ (2026-09-13): у героя слот 3 срабатывает, когда ярость дошла
  // до его цены, — первой в ходу, но не раньше SUPER_FROM_ROUND. Ульта-поддержка,
  // от которой сейчас нет пользы, ждёт: ярость не сгорает. Тип действия — тот же,
  // что давала очередь навыков (удар по всем, двойной удар и перки работают как
  // прежде); в логе удары помечаются как ульта (rageUlt → pushHit).
  const ult = heroUltSkill(attacker);
  // PvE (2026-09-13, «ульта успевает в любом бою»): бой идёт 1–6 раундов, и с
  // 4-го ульта почти не выходила. Движок передаёт героям игрока в PvE
  // ultFromRound = 2 (и стартовую ярость); арена и монстры — прежний 4-й раунд.
  const ultFrom = Number.isFinite(options.ultFromRound) ? options.ultFromRound : SUPER_FROM_ROUND;
  if (ult && round >= ultFrom && (attacker.rage || 0) >= ultRageCost(ult)
    && (typeof options.isUseful !== 'function' || options.isUseful(ult))) {
    attacker.rage = 0;
    if (!attacker.skillLastUsed) attacker.skillLastUsed = {};
    attacker.skillLastUsed[3] = round;
    return { type: classifySkillAction(ult, 'power'), skill: ult, rageUlt: true };
  }
  const rageReady = !s4 && !ult && (attacker.rage || 0) >= RAGE_MAX;
  if (rageReady && rageFirst) {
    attacker.rage = 0;
    return { type: 'rage_power', skill: null };
  }
  // 2.0.19 (решение владельца: «навыки должны срабатывать каждый раз после
  // перезарядки»). Раньше готовый навык брался с шансом 30–40% за ход, и
  // перезарядка почти ничего не значила: замер показал 0.98 срабатывания за
  // бой при перезарядке в четыре хода — навык молчал целыми боями, а игрок не
  // мог понять, почему. Теперь готов — значит применяется.
  //
  // ОЧЕРЁДНОСТЬ. Прежний жёсткий порядок «слот 3 → 2 → 1» на живом герое
  // оставлял первый навык мёртвым: замер на Velvet Hellblade за 30 раундов —
  // слот 3 сработал 13 раз, слот 2 двадцать, а слот 1 не сработал НИ РАЗУ,
  // потому что старшие слоты перехватывали каждый ход. Прокачка первого навыка
  // была выброшенными ресурсами. Теперь среди готовых выбирается тот, что
  // дольше всех не применялся: очередь доходит до каждого, а порядок остаётся
  // предсказуемым (при равенстве — старший слот).
  //
  // rng остаётся в сигнатуре: он нужен вызывающему коду и другим веткам, а
  // выкидывать параметр — ломать совместимость ради экономии строки.
  const ready = [
    { slot: 3, skill: s3, unlock: 30, fallbackCd: 5, kind: 'power' },
    { slot: 2, skill: s2, unlock: 20, fallbackCd: 4, kind: 'aoe' },
    { slot: 1, skill: s1, unlock: 10, fallbackCd: 3, kind: 'power' },
  ].filter((e) => e.skill && lvl >= (e.skill.unlockLevel || e.unlock) && (attacker.cds[e.slot] || 0) === 0
    && !(e.slot === SUPER_SLOT && round < SUPER_FROM_ROUND)
    // Ульта героя живёт на ярости, а не в очереди перезарядок.
    && !(ult && e.skill === ult)
    // Пункт 2 плана: бесполезный сейчас навык поддержки пропускаем, не тратя
    // перезарядку (skillWouldHelp). Только у героев — у монстров и боссов как было.
    && (rageFirst || typeof options.isUseful !== 'function' || options.isUseful(e.skill)));

  if (ready.length) {
    if (!attacker.skillLastUsed) attacker.skillLastUsed = {};
    // При РАВЕНСТВЕ очереди вперёд идёт бьющий навык, и только потом
    // поддержка (2.1.x). С переносом утилити во второй слот (лечение, щит,
    // снятие дебаффов у каждого героя) прежний тай-брейк «старший слот»
    // открывал бой поддержкой: в первом же ходу все навыки «ни разу не
    // применялись», и выбор падал на утилити. В коротких боях герой так и
    // умирал, не ударив ни разу ни одним навыком — замер на кастере DoT
    // против мирового босса: 10 боёв, 10 применений поддержки, ноль ударных.
    const dealsDamage = (e) => Number(e.skill?.damagePct || 0) > 0;
    const pick = ready.reduce((best, e) => {
      const a = attacker.skillLastUsed[e.slot] ?? -Infinity;   // ни разу — вперёд очереди
      const b = attacker.skillLastUsed[best.slot] ?? -Infinity;
      if (a !== b) return a < b ? e : best;
      if (dealsDamage(e) !== dealsDamage(best)) return dealsDamage(e) ? e : best;
      return e.slot > best.slot ? e : best;
    }, ready[0]);
    attacker.cds[pick.slot] = skillCooldownRounds(pick.skill, pick.fallbackCd, attacker);
    attacker.skillLastUsed[pick.slot] = round;
    return { type: classifySkillAction(pick.skill, pick.kind), skill: pick.skill };
  }
  if (rageReady) {
    attacker.rage = 0;
    return { type: 'rage_power', skill: null };
  }
  return { type: 'attack', skill: null };
}

/**
 * Перезарядка навыка — НЕ МЕНЬШЕ ДВУХ раундов (1.9.61, решение владельца).
 *
 * Навык, срабатывающий каждый раунд, перестаёт быть навыком: замер показал, что
 * весь разрыв между легендарными танками (51% против 5% побед) держался именно
 * на перезарядке защитного набора, а не на характеристиках. Нижняя граница
 * убирает этот перекос в принципе, а не у отдельных героев.
 */

function skillCooldownRounds(skill, fallback = 0, caster = null) {
  // Третий уровень укорачивает перезарядку на ход (2.0.19). При базе 4 хода это
  // +33% к тому, как часто навык вообще случается, — прибавка, которую нельзя
  // купить снаряжением. Нижняя граница в два раунда остаётся неприкосновенной.
  // Седьмой уровень — ещё один ход (2.1.x): всего −2, пол в два раунда тот же.
  const cut = (hasSkillPerk(caster, skill, SKILL_COOLDOWN_LEVEL) ? 1 : 0)
    + (hasSkillPerk(caster, skill, SKILL_COOLDOWN2_LEVEL) ? 1 : 0);
  const raw = Number(skill?.cooldown);
  if (!Number.isFinite(raw) || raw < 0) return Math.max(MIN_SKILL_COOLDOWN, fallback - cut);
  return Math.max(MIN_SKILL_COOLDOWN, Math.round(raw) - cut);
}

/**
 * Множитель урона навыка: 300% в каталоге = ×3 к обычному удару.
 *
 * 2.0.19 (решение владельца: «потолка быть не должно»). Раньше значение
 * зажималось на ×4.5, и навык с 600% в описании бил как 450% — карточка
 * обещала одно, бой считал другое. Нижняя граница 0.1 осталась: она страхует
 * от опечатки вроде damagePct: 0.5, из-за которой навык не наносил бы урона.
 */
function skillDamageMultiplier(skill, fallback, attacker = null) {
  const rm = attacker ? skillRarityMult(attacker.rarity) : 1;
  const rawPct = Number(skill?.damagePct);
  if (!Number.isFinite(rawPct) || rawPct <= 0) return fallback * rm;
  return Math.max(0.1, rawPct / 100) * rm;
}

function skillHealMultiplier(skill, fallback) {
  const rawPct = Number(skill?.healPct);
  if (!Number.isFinite(rawPct) || rawPct <= 0) return fallback;
  return Math.max(0.02, Math.min(0.7, rawPct / 100));
}

function skillHasDamage(skill) {
  return Number(skill?.damagePct || 0) > 0;
}

function skillHasHeal(skill) {
  return Number(skill?.healPct || 0) > 0;
}

const NEGATIVE_STATUSES = new Set([
  'dot', 'anti_heal', 'stun', 'freeze', 'silence', 'blind', 'curse', 'mark',
  'burn', 'poison', 'slow', 'bleed', 'wither', 'expose', 'sleep',
]);
// Словесные границы: «ally» ловил «Rally» (Ember Rally баффал весь отряд из-за
// буквосочетания в имени). Такой охват теперь задаёт явный флаг teamBuff.
const TEAM_ALLY_RE = /\ball(?:y|ies|ied)\b|союз|отряд|\bteam|\bparty\b|всех/i;

/**
 * На кого ложатся баффы, щит, реген и очищение навыка поддержки. Одна функция
 * для применения (applyUtilityBuffEffects) и для проверки пользы
 * (skillWouldHelp): иначе ИИ решал бы «полезно» по одним героям, а бафф
 * ложился бы на других.
 */
function utilityTargets(caster, allies, skill) {
  const behavior = resolveSkillBehavior(skill);
  const liveAllies = (allies || []).filter((f) => f.curHp > 0);
  const text = `${skill?.name || ''} ${skill?.desc || ''}`;
  // У навыка каталога охват решают флаги (пункт 5 плана после аудита навыков);
  // слова «союзник/отряд» в тексте — только у навыков без каталожного behavior.
  const teamWide = behavior.teamHeal || behavior.teamBuff || (!hasCatalogBehavior(skill) && TEAM_ALLY_RE.test(text));
  const commander = liveAllies.find((f) => f.isCommander)
    || (allies || []).find((f) => f.isCommander) || null;
  // Явный флаг «на весь отряд» (teamHeal/teamBuff) сильнее ролевого правила
  // «танк и поддержка — себе и командиру» (аудит 2026-09-12: Eternal Rewind
  // лечил всех, а щит, реген и очищение доставались двоим — в 87% кастов).
  const explicitTeam = !!(behavior.teamHeal || behavior.teamBuff);
  if (caster.isCommander || explicitTeam) return liveAllies.length ? liveAllies : [caster];
  if (isSupportRole(caster.role)) {
    return commander && commander !== caster && commander.curHp > 0 ? [caster, commander] : [caster];
  }
  if (behavior.allyTwo) {
    // battle-arena allyTwo: два союзника с минимальным HP (щит/хил по двоим).
    return [...liveAllies].sort((a, b) => (a.curHp / a.maxHp) - (b.curHp / b.maxHp)).slice(0, 2);
  }
  return teamWide && liveAllies.length ? liveAllies : [caster];
}

// Бафф → статус, который он вешает. «Уже висит» — если до конца больше хода.
const BUFF_STATUS = {
  shield: 'shield', buffDef: 'shield', buffAtk: 'buff', buffCrit: 'buff_crit', buffEvasion: 'evasion',
  haste: 'haste', fortify: 'fortify', immune: 'immune', vamp: 'vamp', reflect: 'thorns',
};
const HEAL_USEFUL_BELOW = 0.9;   // лечить есть смысл, если кто-то ниже 90% HP
const REGEN_USEFUL_BELOW = 0.95; // реген — если кому-то не хватает хотя бы 5%

/**
 * Будет ли от навыка польза прямо сейчас (пункт 2 плана после аудита навыков).
 *
 * Замер 2026-09-12 (1500 боёв PvP): половина чистых очищений снимала нечего,
 * 30% лечений шли, когда никто не был ниже 90% HP, щит в четверти случаев
 * обновлялся поверх действующего — из-за этого второй слот в среднем СНИЖАЛ
 * шанс победы (−3.9 п.п.): ход уходил в пустоту вместо удара. Ударный навык
 * полезен всегда; навык поддержки — если хоть одной его цели от него что-то
 * достанется. Бесполезный навык остаётся готовым — перезарядка не тратится.
 */
function skillWouldHelp(caster, allies, skill, round) {
  if (!skill || Number(skill.damagePct || 0) > 0) return true;
  const b = resolveSkillBehavior(skill);
  const live = (allies || []).filter((f) => f.curHp > 0);
  const hpShare = (f) => (f.maxHp > 0 ? f.curHp / f.maxHp : 1);
  const active = (f, type) => (f.statuses || []).some((s) => s.type === type && s.expiresRound > round + 1);
  let known = false;
  if (Number(skill.healPct || 0) > 0) {
    known = true;
    if (b.revive && (allies || []).some((f) => f.curHp <= 0)) return true;
    if (live.some((f) => hpShare(f) < HEAL_USEFUL_BELOW)) return true;
  }
  const targets = utilityTargets(caster, allies, skill);
  if (b.cleanse) {
    known = true;
    if (targets.some((t) => (t.statuses || []).some((s) => NEGATIVE_STATUSES.has(s.type) && s.expiresRound > round))) return true;
  }
  for (const [flag, type] of Object.entries(BUFF_STATUS)) {
    if (!b[flag]) continue;
    known = true;
    if (targets.some((t) => !active(t, type))) return true;
  }
  if (b.regen) {
    known = true;
    if (targets.some((t) => hpShare(t) < REGEN_USEFUL_BELOW && !active(t, 'regen'))) return true;
  }
  if (b.taunt) {
    known = true;
    if (live.length > 1 && !active(caster, 'taunt')) return true;
  }
  // Навык без распознанных эффектов (или с эффектом по врагам) не блокируем.
  return !known;
}

// opts.noSelfFallback — вызов из пути лечения (2026-09-13, аудит): у навыка
// «только лечение/воскрешение» запасной бафф атаки себе ложился в 100% кастов
// («Врата душ», «Бессмертное возрождение»), а текст о нём молчал.
function applyUtilityBuffEffects(caster, allies, skill, round, enemies = [], opts = {}) {
  const behavior = resolveSkillBehavior(skill);
  // Пустые перки навыка без урона — +10% силы эффекта каждый (2026-09-13,
  // skill-levels.js deadPerkEffectMult; только герою игрока).
  let power = skillLevelScale(skill, SKILL_STEP_HERO) * deadPerkEffectMult(caster, skill);
  const duration = Math.max(1, Number(skill?.durationTurns) || 2);
  // Усиленная защита на низком HP (Unbreakable Core): «последний рубеж» —
  // щиты/баффы кастера сильнее, когда он уже при смерти.
  const guardBelow = behavior.guardBelow;
  if (guardBelow && caster.maxHp > 0) {
    const thr = Math.max(0, Math.min(0.9, Number(guardBelow.threshold) || 0));
    if (caster.curHp / caster.maxHp <= thr) {
      // Героям игрока — без среза 2.5 (13.09, «вложения без стен»): иначе на
      // высоких уровнях «последний рубеж» ничего не добавлял.
      const boosted = power * Math.min(2, Number(guardBelow.powerMult) || 1);
      power = caster.playerHero ? boosted : Math.min(2.5, boosted);
    }
  }
  const text = `${skill?.name || ''} ${skill?.desc || ''}`;
  // КОМАНДИР (2.1.x): его баффы уходят на ВЕСЬ отряд. Танки и саппорты вместо
  // этого баффают себя И командира — «кормят» лидера. Прочие атакующие (не
  // командир) баффают по обычному правилу навыка. Хил у саппортов идёт другим
  // путём (applySupportHeal) и остаётся командным — здесь только атака/защита.
  // Само правило — в utilityTargets (им же пользуется skillWouldHelp).
  const targets = utilityTargets(caster, allies, skill);

  const applied = [];
  // applied несёт combatantId цели: фронт вешает/снимает иконки статусов по id,
  // а не по имени (PvP-зеркалки и одноимённые юниты).
  const track = (entry, fighter) => {
    applied.push({ ...entry, targetId: fighter.combatantId, targetSide: fighter.side });
  };
  for (const t of targets) {
    if (behavior.buffDef || behavior.shield) {
      applyStatusToTarget(t, 'shield', duration, round, power);
      track({ type: 'shield', target: t.name, duration }, t);
    }
    if (behavior.buffAtk) {
      applyStatusToTarget(t, 'buff', duration, round, power);
      track({ type: 'buff', target: t.name, duration }, t);
    }
    if (behavior.buffCrit) {
      applyStatusToTarget(t, 'buff_crit', duration, round, power);
      applyStatusToTarget(t, 'buff', duration, round, Math.max(0.8, power * 0.85));
      track({ type: 'buff_crit', target: t.name, duration }, t);
    }
    if (behavior.buffEvasion) {
      applyStatusToTarget(t, 'evasion', duration, round, power);
      track({ type: 'evasion', target: t.name, duration }, t);
    }
    // Ускорение (2.0.5): навыки вида «raises own SPD» / «grants SPD to allies»
    // раньше не делали НИЧЕГО — статуса скорости в движке не было.
    if (behavior.haste) {
      applyStatusToTarget(t, 'haste', duration, round, power);
      track({ type: 'haste', target: t.name, duration }, t);
    }
    if (behavior.regen) {
      applyStatusToTarget(t, 'regen', duration, round, power);
      track({ type: 'regen', target: t.name, duration }, t);
    }
    // battle-arena: союзные статусы — крепость (меньше входящего урона),
    // иммунитет к контролю, вампиризм (хил от наносимого урона).
    if (behavior.fortify) {
      applyStatusToTarget(t, 'fortify', duration, round, power);
      track({ type: 'fortify', target: t.name, duration }, t);
    }
    if (behavior.immune) {
      applyStatusToTarget(t, 'immune', duration, round, power);
      track({ type: 'immune', target: t.name, duration }, t);
    }
    if (behavior.vamp) {
      applyStatusToTarget(t, 'vamp', duration, round, power);
      track({ type: 'vamp', target: t.name, duration }, t);
    }
    if (behavior.reflect) {
      // Шипы — бафф (НЕ негативный статус): отражение считается в pushHit
      const refDur = Math.max(1, Math.round(Number(behavior.reflect.duration) || duration));
      const refPow = Math.max(0.5, Math.min(2.5, Number(behavior.reflect.power) || 1));
      applyStatusToTarget(t, 'thorns', refDur, round, refPow);
      track({ type: 'thorns', target: t.name, duration: refDur }, t);
    }
    if (behavior.cleanse) {
      t.statuses = (t.statuses || []).filter((s) => !NEGATIVE_STATUSES.has(s.type));
      track({ type: 'cleanse', target: t.name, duration: 0 }, t);
    }
  }
  if (behavior.taunt) {
    applyStatusToTarget(caster, 'taunt', duration, round, 1);
    track({ type: 'taunt', target: caster.name, duration }, caster);
  }
  // Добровольный self-debuff (Infernal Pact: ATK up ценой DEF down) — curse на
  // кастера, а не на врага: «DEF down» в описании относится к себе.
  if (behavior.selfCurse) {
    applyStatusToTarget(caster, 'curse', duration, round, 1);
    track({ type: 'curse', target: caster.name, duration }, caster);
  }

  // Debuffs from utility skills target enemies, not allies
  const liveEnemies = (enemies || []).filter((e) => e.curHp > 0);
  const aoeDebuff = utilityDebuffIsAoe(skill, behavior);
  if (liveEnemies.length && (behavior.slow || behavior.silence || behavior.mark || behavior.antiHeal || behavior.curse || behavior.blind || behavior.stun || behavior.freeze || behavior.bleed || behavior.wither || behavior.expose || behavior.dispel)) {
    // Одиночный стан/заморозка — по тому, кто ещё ходит: повторный контроль по
    // запертой цели ничего не даёт (пункт 3 плана после аудита навыков).
    const ccPool = (behavior.stun || behavior.freeze) ? liveEnemies.filter((e) => !isSkipControlled(e)) : [];
    const pool = ccPool.length ? ccPool : liveEnemies;
    const foes = aoeDebuff
      ? liveEnemies
      : [pool.reduce((best, e) =>
        ((e.curHp / e.maxHp) < (best.curHp / best.maxHp) ? e : best), pool[0])];
    // Дебаффы героя игрока — с кастером (ревью 13.09): без него сила статуса
    // резалась на 2.5, не было пометки «от игрока» (плавный пол анти-хила) и
    // основы DoT от удара, а перк 5-го уровня (пробитие сопротивления) молчал.
    // Монстрам — прежний путь без кастера: их PvE-калибровка не сдвигается.
    const dbCaster = caster?.playerHero ? caster : null;
    const dbSkill = dbCaster ? skill : null;
    for (const foe of foes) {
      if (behavior.slow) {
        applyStatusToTarget(foe, 'slow', duration, round, power, null, dbCaster, dbSkill);
        track({ type: 'slow', target: foe.name, duration }, foe);
      }
      if (behavior.stun) {
        // Массовый стан — 1 ход (как у ударов по всем), одиночный — до 2.
        const stunDur = aoeDebuff ? 1 : ccDurationTurns(Number(skill?.durationTurns) || 1, skill);
        const stunApplied = applyStatusToTarget(foe, 'stun', stunDur, round, 1, null, dbCaster, dbSkill);
        if (stunApplied) track({ type: 'stun', target: foe.name, duration: stunApplied }, foe);
      }
      if (behavior.freeze) {
        // Action-gauge freeze is brief; paired slow may use the full durationTurns.
        const freezeDur = aoeDebuff ? 1 : (behavior.slow
          ? ccDurationTurns(1, skill)
          : ccDurationTurns(Math.min(2, duration), skill));
        const freezeApplied = applyStatusToTarget(foe, 'freeze', freezeDur, round, 1, null, dbCaster, dbSkill);
        if (freezeApplied) track({ type: 'freeze', target: foe.name, duration: freezeApplied }, foe);
      }
      if (behavior.silence) {
        const silenceDur = ccDurationTurns(duration, skill);
        applyStatusToTarget(foe, 'silence', silenceDur, round, power, null, dbCaster, dbSkill);
        track({ type: 'silence', target: foe.name, duration: silenceDur }, foe);
      }
      if (behavior.blind) {
        applyStatusToTarget(foe, 'blind', Math.max(1, duration), round, power, null, dbCaster, dbSkill);
        track({ type: 'blind', target: foe.name, duration: Math.max(1, duration) }, foe);
      }
      if (behavior.mark) {
        applyStatusToTarget(foe, 'mark', Math.max(2, duration), round, power, null, dbCaster, dbSkill);
        track({ type: 'mark', target: foe.name, duration: Math.max(2, duration) }, foe);
      }
      if (behavior.antiHeal) {
        applyStatusToTarget(foe, 'anti_heal', Math.max(2, duration), round, power, null, dbCaster, dbSkill);
        track({ type: 'anti_heal', target: foe.name, duration: Math.max(2, duration) }, foe);
      }
      if (behavior.curse) {
        applyStatusToTarget(foe, 'curse', duration, round, power, null, dbCaster, dbSkill);
        track({ type: 'curse', target: foe.name, duration }, foe);
      }
      // battle-arena: кровотечение, иссушение, уязвимость — утилитарные дебаффы.
      if (behavior.bleed) {
        applyStatusToTarget(foe, 'bleed', duration, round, power, null, dbCaster, dbSkill);
        track({ type: 'bleed', target: foe.name, duration }, foe);
      }
      if (behavior.wither) {
        applyStatusToTarget(foe, 'wither', Math.max(2, duration), round, power, null, dbCaster, dbSkill);
        track({ type: 'wither', target: foe.name, duration: Math.max(2, duration) }, foe);
      }
      if (behavior.expose) {
        applyStatusToTarget(foe, 'expose', duration, round, power, null, dbCaster, dbSkill);
        track({ type: 'expose', target: foe.name, duration }, foe);
      }
      // battle-arena dispel: снятие ПОЛОЖИТЕЛЬНЫХ статусов с врагов (зеркало
      // cleanse для союзников — тот оставляет только негативные).
      if (behavior.dispel) {
        foe.statuses = (foe.statuses || []).filter((s) => NEGATIVE_STATUSES.has(s.type));
        track({ type: 'dispel', target: foe.name, duration: 0 }, foe);
      }
    }
  }

  if (!applied.length && !opts.noSelfFallback) {
    applyStatusToTarget(caster, 'buff', duration, round, power);
    applied.push({ type: 'buff', target: caster.name, duration });
  }
  return { targets, duration, power, applied };
}

function tickCooldowns(fighter) {
  for (const k of [1, 2, 3, 4]) {
    if (fighter.cds[k] > 0) fighter.cds[k] -= 1;
  }
}

/**
 * Кому достаются баффы, щит, реген и очищение навыка поддержки — то же правило,
 * что в applyUtilityBuffEffects, в виде подписи для карточки. Сервер отдаёт её
 * клиенту вместе с навыком: своей копии правила у интерфейса нет.
 *   team          — всему отряду;
 *   selfCommander — себе и командиру (танк, поддержка);
 *   allyTwo       — двум самым раненым союзникам;
 *   selfOrTeam    — себе, а если герой командир — всему отряду.
 */
function utilityTargetScope(skill, role) {
  const behavior = resolveSkillBehavior(skill);
  if (behavior.teamHeal || behavior.teamBuff) return 'team';
  if (isSupportRole(role)) return 'selfCommander';
  if (behavior.allyTwo) return 'allyTwo';
  if (!hasCatalogBehavior(skill) && TEAM_ALLY_RE.test(`${skill?.name || ''} ${skill?.desc || ''}`)) return 'team';
  return 'selfOrTeam';
}

/**
 * Контроль навыка поддержки — по всем врагам или по одному. У навыка каталога
 * решает флаг aoe, у остальных (монстры) — слова «all enemies» в описании.
 */
function utilityDebuffIsAoe(skill, behavior = resolveSkillBehavior(skill)) {
  if (!(behavior.stun || behavior.slow || behavior.freeze)) return false;
  // Ударный AoE-навык уже разложил контроль ударами по целям — повторно по всем
  // его не раскладываем (иначе стан доставался бы и увернувшимся).
  if (hasCatalogBehavior(skill)) return behavior.aoe === true && !(Number(skill?.damagePct) > 0);
  return /all\s+enem|delays?\s+all\s+enem/i.test(`${skill?.name || ''} ${skill?.desc || ''}`);
}

module.exports = {
  utilityTargetScope,
  utilityDebuffIsAoe,
  isHeroUnit,
  heroUltSkill,
  rageCapOf,
  ultRageThreshold,
  rageFromHit,
  rageForAction,
  RAGE_PER_ACTION_HERO,
  RAGE_PER_KILL_HERO,
  RAGE_HIT_PCT_MAX,
  utilityTargets,
  skillWouldHelp,
  RAGE_PER_ACTION,
  RAGE_PER_HIT_TAKEN,
  RAGE_PER_CRIT_TAKEN,
  RAGE_MAX,
  SKILLS_FROM_ROUND,
  SUPER_SLOT,
  SUPER_FROM_ROUND,
  chooseAction,
  skillCooldownRounds,
  skillDamageMultiplier,
  skillHealMultiplier,
  skillHasDamage,
  skillHasHeal,
  NEGATIVE_STATUSES,
  TEAM_ALLY_RE,
  applyUtilityBuffEffects,
  tickCooldowns,
};
