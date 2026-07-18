/**
 * Core PvE/PvP battle simulation — shared by server and balance tools.
 */
const { resolveSkillFx, OFFENSIVE_STATUSES } = require('./battle-effects');
const {
  classifySkillAction,
  resolveSkillBehavior,
  isPureUtilitySkill,
  skillHasExplicitCombatFields,
  isAoeSkill,
} = require('./skill-behavior');

function inferRole(base) {
  const { str, int, sta, agi, acc } = base;
  const max = Math.max(str, int, sta, agi, acc);
  if (sta === max) return 'tank';
  if (int === max) return 'mage';
  if (agi === max || acc === max) return 'archer';
  if (str === max && agi >= int) return 'cavalry';
  return 'assassin';
}

const THREAT_WEIGHT = { tank: 4, cavalry: 1.4, support: 1, mage: 0.8, archer: 0.8, assassin: 0.8, boss: 1, dummy: 1, melee: 1 };
// Tunable front-line knobs (kept in one object so balance tests / sims can sweep):
//  tankFocus            aggro weight of a living tank for melee attackers — tanks
//                       soak most hits (front line) without being the ONLY target.
//  rangedCoverPenalty   damage a mage/archer loses when firing past a living tank
//                       at a non-tank — reach is traded for power.
const COMBAT_TARGETING = { tankFocus: 6, rangedCoverPenalty: 0.12 };
const ROLE_COUNTER = { tank: 'cavalry', cavalry: 'archer', archer: 'assassin', assassin: 'mage', mage: 'tank' };
const ROLE_COUNTER_BONUS = 1.18;
const ELEMENT_COUNTER = {
  fire: 'ice',
  ice: 'lightning',
  lightning: 'fire',
};
const ELEMENT_COUNTER_BONUS = 1.15;
/** Elemental attackers get a small edge vs neutral (15 heroes outside the triangle). */
const ELEMENT_VS_NEUTRAL_BONUS = 1.08;

function elementCounterMultiplier(attackerElement, defenderElement) {
  if (!attackerElement || !defenderElement) return 1;
  if (defenderElement === 'neutral' && attackerElement !== 'neutral') {
    return ELEMENT_VS_NEUTRAL_BONUS;
  }
  return ELEMENT_COUNTER[attackerElement] === defenderElement ? ELEMENT_COUNTER_BONUS : 1;
}

const RAGE_PER_ACTION = 16;
const RAGE_PER_HIT_TAKEN = 12;
const RAGE_PER_CRIT_TAKEN = 20;
const RAGE_MAX = 100;
/** Default fight length; options.maxRounds overrides (clamped). */
const DEFAULT_MAX_ROUNDS = 24;
const MAX_ROUNDS_HARD_CAP = 36;
/** Per-hit damage caps as fraction of target maxHp (kind → pct). */
const HIT_CAP_PCT = {
  ultimate: 0.80,
  power: 0.60,
  aoe: 0.48,
  attack: 0.42,
  reflect: 0.35,
  default: 0.42,
};
const CC_SKIP_TURN = new Set(['stun', 'freeze']);
const CC_BLOCK_SKILLS = new Set(['silence']);

function hasTaunt(fighter, currentRound) {
  return hasActiveStatus(fighter, new Set(['taunt']), currentRound);
}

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

/** Deterministic PRNG from session seed (hex string). Falls back to Math.random. */
function createSeededRng(seedStr) {
  if (seedStr == null || seedStr === '') return Math.random;
  let h = 2166136261;
  const s = String(seedStr);
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6D2B79F5;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roleCounterMultiplier(attackerRole, defenderRole) {
  return ROLE_COUNTER[attackerRole] === defenderRole ? ROLE_COUNTER_BONUS : 1;
}

function pickTarget(attacker, enemies, focusTargetName, rng = Math.random, currentRound = 1) {
  const live = enemies.filter((e) => e.curHp > 0);
  if (!live.length) return null;

  // 1) Taunt always wins — a taunting fighter forces every attacker onto it.
  const taunted = live.filter((e) => hasTaunt(e, currentRound));
  if (taunted.length) {
    return taunted.reduce((best, e) =>
      ((THREAT_WEIGHT[e.role] || 1) > (THREAT_WEIGHT[best.role] || 1) ? e : best), taunted[0]);
  }

  // 2) Player-chosen focus target (side A only) — manual override.
  if (focusTargetName && attacker.side === 'A') {
    const focused = live.find((e) => e.name === focusTargetName);
    if (focused) return focused;
  }

  // 3) Ranged/infiltrators (mage/archer/assassin) reach past the front line at the
  //    soft back row. Their damage against a guarded back row is softened while a
  //    tank still lives (see pushHit) — reach is traded for power, never free.
  if (attacker.role === 'mage') {
    return live.reduce((min, e) => (e.stats.sta < min.stats.sta ? e : min), live[0]);
  }
  if (attacker.role === 'archer' || attacker.role === 'assassin') {
    return live.reduce((min, e) => (e.curHp < min.curHp ? e : min), live[0]);
  }

  // 4) Everyone else (melee/cavalry/support) breaks the front line first.
  //    A living tank pulls most of the aggro (tankFocus weight) so it soaks for
  //    the back row, but squishies still take the occasional hit — the fight
  //    isn't a hard tank wall.
  const weights = live.map((e) => (e.role === 'tank'
    ? COMBAT_TARGETING.tankFocus
    : (THREAT_WEIGHT[e.role] || 1)));
  const total = weights.reduce((s, w) => s + w, 0);
  let roll = rng() * total;
  for (let i = 0; i < live.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return live[i];
  }
  return live[live.length - 1];
}

function resolveHit(attacker, baseDamage, rng = Math.random, currentRound = 1) {
  const acc = attacker.stats.acc || 0;
  const specs = attacker.equipSpecials || {};
  const critBonus = (attacker.critChanceBonus || 0)
    + statusPower(attacker, 'buff_crit', currentRound) * 0.1;
  const critChance = Math.max(0.05, Math.min(0.55, acc * 0.004 + critBonus));
  const isCrit = rng() < critChance;
  // Кап крит-множителя: критурон стакается из статов+талантов+легендарок без предела
  // и раньше сдерживался только HIT_CAP (что делало крит-билды сильнее против жирных
  // боссов). Явный потолок 3.5× = базовые 1.8 + до +1.7 бонусного крит-урона.
  const critMult = Math.min(3.5, 1.8 + (specs.critDamage || 0));
  let dmg = Math.round(baseDamage * (isCrit ? critMult : 1) * (0.9 + rng() * 0.2));
  if (specs.finalDamage) dmg = Math.round(dmg * (1 + specs.finalDamage));
  return { damage: dmg, isCrit };
}

function checkDodge(attacker, defender, rng = Math.random, currentRound = 1) {
  const evadeBonus = statusPower(defender, 'evasion', currentRound) * 0.08;
  const slowPenalty = statusPower(defender, 'slow', currentRound) * 0.05;
  // Blind on attacker: accuracy collapse → treated as miss/dodge from defender POV
  const blindMiss = statusPower(attacker, 'blind', currentRound) * 0.14;
  const chance = Math.max(0, Math.min(0.55,
    (defender.stats.agi - attacker.stats.acc) * 0.004 + evadeBonus - slowPenalty + blindMiss));
  return rng() < chance;
}

function hasActiveStatus(fighter, types, currentRound) {
  return (fighter.statuses || []).some((s) => types.has(s.type) && s.expiresRound > currentRound);
}


function applyStatusToTarget(target, statusType, duration, currentRound, power = 1) {
  if (!statusType || duration <= 0) return;
  const normalizedDuration = Math.max(1, Math.round(duration));
  const clampedPower = Math.max(0.5, Math.min(2.5, power || 1));
  const newExpires = currentRound + normalizedDuration;
  if (!target.statuses) target.statuses = [];
  const existing = target.statuses.find((s) => s.type === statusType);
  if (existing) {
    // Re-applying the same status keeps the STRONGER value: never downgrade an
    // active status by overwriting it with a weaker/shorter fresh application.
    existing.power = Math.max(existing.power || 1, clampedPower);
    existing.expiresRound = Math.max(existing.expiresRound || 0, newExpires);
    if (CC_SKIP_TURN.has(statusType)) {
      existing.remainingSkips = Math.max(existing.remainingSkips || 0, normalizedDuration);
    }
    return;
  }
  target.statuses.push({
    type: statusType,
    expiresRound: newExpires,
    remainingSkips: CC_SKIP_TURN.has(statusType) ? normalizedDuration : undefined,
    power: clampedPower,
  });
}

function statusPower(fighter, type, currentRound) {
  const active = (fighter.statuses || []).filter((s) => s.type === type && s.expiresRound > currentRound);
  if (!active.length) return 0;
  return Math.max(...active.map((s) => s.power || 1));
}

function estimateBattlerPower(f) {
  const s = f.stats || {};
  const core = (s.str || 0) * 2.2
    + (s.int || 0) * 1.4
    + (s.sta || 0) * 1.0
    + (s.agi || 0) * 0.9
    + (s.acc || 0) * 1.0;
  const bonus = (f.statBonuses?.defensePct || 0) * 400
    + (f.critChanceBonus || 0) * 200
    + (f.equipSpecials?.attackSpeed || 0) * 150
    + (f.equipSpecials?.critDamage || 0) * 120
    + (f.equipSpecials?.finalDamage || 0) * 180
    + (f.equipSpecials?.damageAbsorb || 0) * 150
    + ((f.synergyBonus || 0) / 100) * 300;
  return Math.round(core + bonus);
}

function emptySideCombatStats() {
  return {
    directDamage: 0,
    damageTaken: 0,
    healing: 0,
    dotDamage: 0,
    dodges: 0,
    crits: 0,
    attacks: 0,
    skillUses: {},
    statusTicks: 0,
  };
}

function buildCombatReport(result) {
  const log = result.log || [];
  const aNames = new Set((result.teamAResult || []).map((h) => h.name));
  const sideOf = (name) => (aNames.has(name) ? 'A' : 'B');

  const sides = { A: emptySideCombatStats(), B: emptySideCombatStats() };
  const byActionType = {};

  log.forEach((e) => {
    if (e.actionType) byActionType[e.actionType] = (byActionType[e.actionType] || 0) + 1;

    if (e.actionType === 'dodge') {
      sides[sideOf(e.target)].dodges += 1;
      return;
    }
    if (e.actionType === 'status_tick') {
      const tgtSide = sideOf(e.target);
      if (e.damage > 0) sides[tgtSide].dotDamage += e.damage;
      else if (e.damage < 0) sides[tgtSide].healing += -e.damage;
      sides[tgtSide].statusTicks += 1;
      return;
    }

    const atkSide = sideOf(e.attacker);
    const tgtSide = atkSide === 'A' ? 'B' : 'A';
    if (e.damage > 0) {
      sides[atkSide].directDamage += e.damage;
      sides[tgtSide].damageTaken += e.damage;
      if (e.kind === 'crit') sides[atkSide].crits += 1;
      if (e.skillName && e.skillName !== 'Доп. удар') {
        sides[atkSide].skillUses[e.skillName] = (sides[atkSide].skillUses[e.skillName] || 0) + 1;
      } else {
        sides[atkSide].attacks += 1;
      }
    } else if (e.damage < 0) {
      sides[atkSide].healing += -e.damage;
    }
  });

  const contribution = (sideStats, powerRating) => ({
    ...sideStats,
    estimatedCombatValue: Math.round(sideStats.directDamage + sideStats.dotDamage + sideStats.healing * 0.5),
    powerRating,
  });

  return {
    winner: result.winner,
    powerA: result.powerA,
    powerB: result.powerB,
    teamAResult: result.teamAResult,
    teamBResult: result.teamBResult,
    sides,
    byActionType,
    totalRounds: log.reduce((m, e) => Math.max(m, e.round || 0), 0),
    contributions: {
      A: contribution(sides.A, result.powerA),
      B: contribution(sides.B, result.powerB),
    },
  };
}

function expireStatuses(fighters, currentRound) {
  fighters.forEach((f) => {
    if (f.statuses) f.statuses = f.statuses.filter(
      (s) => (CC_SKIP_TURN.has(s.type) && (s.remainingSkips || 0) > 0) || s.expiresRound > currentRound,
    );
  });
}

function chooseAction(attacker, options = {}, rng = Math.random) {
  const { skillsBlocked = false } = options;
  if (skillsBlocked) return { type: 'attack', skill: null };

  const skills = attacker.skills || [];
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
  if (!s4 && (attacker.rage || 0) >= RAGE_MAX) {
    attacker.rage = 0;
    return { type: 'rage_power', skill: null };
  }
  if (s3 && lvl >= (s3.unlockLevel || 30) && (attacker.cds[3] || 0) === 0 && rng() < 0.4) {
    attacker.cds[3] = skillCooldownRounds(s3, 5);
    return { type: classifySkillAction(s3, 'power'), skill: s3 };
  }
  if (s2 && lvl >= (s2.unlockLevel || 20) && (attacker.cds[2] || 0) === 0 && rng() < 0.35) {
    attacker.cds[2] = skillCooldownRounds(s2, 4);
    return { type: classifySkillAction(s2, 'aoe'), skill: s2 };
  }
  if (s1 && lvl >= (s1.unlockLevel || 10) && (attacker.cds[1] || 0) === 0 && rng() < 0.3) {
    attacker.cds[1] = skillCooldownRounds(s1, 3);
    return { type: classifySkillAction(s1, 'power'), skill: s1 };
  }
  return { type: 'attack', skill: null };
}

function skillCooldownRounds(skill, fallback = 0) {
  const raw = Number(skill?.cooldown);
  if (!Number.isFinite(raw) || raw < 0) return fallback;
  return Math.max(0, Math.round(raw));
}

function skillDamageMultiplier(skill, fallback) {
  const rawPct = Number(skill?.damagePct);
  if (!Number.isFinite(rawPct) || rawPct <= 0) return fallback;
  return Math.max(0.1, Math.min(4.5, rawPct / 100));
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
  'burn', 'poison', 'slow',
]);
const TEAM_ALLY_RE = /ally|allies|союз|отряд|team|party|всех/i;

function applyUtilityBuffEffects(caster, allies, skill, round, enemies = []) {
  const behavior = resolveSkillBehavior(skill);
  const power = skillLevelScale(skill, 0.03);
  const duration = Math.max(1, Number(skill?.durationTurns) || 2);
  const liveAllies = allies.filter((f) => f.curHp > 0);
  const text = `${skill?.name || ''} ${skill?.desc || ''}`;
  const teamWide = behavior.teamHeal || TEAM_ALLY_RE.test(text);
  const targets = teamWide && liveAllies.length ? liveAllies : [caster];

  const applied = [];
  for (const t of targets) {
    if (behavior.buffDef || behavior.shield) {
      applyStatusToTarget(t, 'shield', duration, round, power);
      applied.push({ type: 'shield', target: t.name, duration });
    }
    if (behavior.buffAtk) {
      applyStatusToTarget(t, 'buff', duration, round, power);
      applied.push({ type: 'buff', target: t.name, duration });
    }
    if (behavior.buffCrit) {
      applyStatusToTarget(t, 'buff_crit', duration, round, power);
      applyStatusToTarget(t, 'buff', duration, round, Math.max(0.8, power * 0.85));
      applied.push({ type: 'buff_crit', target: t.name, duration });
    }
    if (behavior.buffEvasion) {
      applyStatusToTarget(t, 'evasion', duration, round, power);
      applied.push({ type: 'evasion', target: t.name, duration });
    }
    if (behavior.regen) {
      applyStatusToTarget(t, 'regen', duration, round, power);
      applied.push({ type: 'regen', target: t.name, duration });
    }
    if (behavior.cleanse) {
      t.statuses = (t.statuses || []).filter((s) => !NEGATIVE_STATUSES.has(s.type));
      applied.push({ type: 'cleanse', target: t.name, duration: 0 });
    }
  }
  if (behavior.taunt) {
    applyStatusToTarget(caster, 'taunt', duration, round, 1);
    applied.push({ type: 'taunt', target: caster.name, duration });
  }

  // Debuffs from utility skills target enemies, not allies
  const liveEnemies = (enemies || []).filter((e) => e.curHp > 0);
  const aoeDebuff = /all\s+enem|delays?\s+all\s+enem/i.test(text) && (behavior.stun || behavior.slow || behavior.freeze);
  if (liveEnemies.length && (behavior.slow || behavior.silence || behavior.mark || behavior.antiHeal || behavior.curse || behavior.blind || behavior.stun || behavior.freeze)) {
    const foes = aoeDebuff
      ? liveEnemies
      : [liveEnemies.reduce((best, e) =>
        ((e.curHp / e.maxHp) < (best.curHp / best.maxHp) ? e : best), liveEnemies[0])];
    for (const foe of foes) {
      if (behavior.slow) {
        applyStatusToTarget(foe, 'slow', duration, round, power);
        applied.push({ type: 'slow', target: foe.name, duration });
      }
      if (behavior.stun) {
        const stunDur = Math.max(1, Number(skill?.durationTurns) || 1);
        applyStatusToTarget(foe, 'stun', stunDur, round, 1);
        applied.push({ type: 'stun', target: foe.name, duration: stunDur });
      }
      if (behavior.freeze) {
        // Action-gauge freeze is brief; paired slow may use the full durationTurns.
        const freezeDur = behavior.slow ? 1 : Math.max(1, Math.min(2, duration));
        applyStatusToTarget(foe, 'freeze', freezeDur, round, 1);
        applied.push({ type: 'freeze', target: foe.name, duration: freezeDur });
      }
      if (behavior.silence) {
        applyStatusToTarget(foe, 'silence', duration, round, power);
        applied.push({ type: 'silence', target: foe.name, duration });
      }
      if (behavior.blind) {
        applyStatusToTarget(foe, 'blind', Math.max(1, duration), round, power);
        applied.push({ type: 'blind', target: foe.name, duration: Math.max(1, duration) });
      }
      if (behavior.mark) {
        applyStatusToTarget(foe, 'mark', Math.max(2, duration), round, power);
        applied.push({ type: 'mark', target: foe.name, duration: Math.max(2, duration) });
      }
      if (behavior.antiHeal) {
        applyStatusToTarget(foe, 'anti_heal', Math.max(2, duration), round, 1);
        applied.push({ type: 'anti_heal', target: foe.name, duration: Math.max(2, duration) });
      }
      if (behavior.curse) {
        applyStatusToTarget(foe, 'curse', duration, round, power);
        applied.push({ type: 'curse', target: foe.name, duration });
      }
    }
  }

  if (!applied.length) {
    applyStatusToTarget(caster, 'buff', duration, round, power);
    applied.push({ type: 'buff', target: caster.name, duration });
  }
  return { targets, duration, power, applied };
}

function supportHealFactor(fighter, allies) {
  const live = allies.filter((f) => f.curHp > 0).length;
  const teamScale = Math.min(1, 0.52 + live * 0.16);
  return teamScale * (fighter.healMult || 1);
}

function skillLevelScale(skill, perLevel = 0.03, cap = 2.5) {
  const lv = Math.max(0, skill?.level || 0);
  return Math.min(cap, 1 + lv * perLevel);
}

function tickCooldowns(fighter) {
  for (const k of [1, 2, 3, 4]) {
    if (fighter.cds[k] > 0) fighter.cds[k] -= 1;
  }
}

function simulateBattle(teamA, teamB, focusTargetName = null, options = {}) {
  const rng = createSeededRng(options.seed);
  const useCurrentHp = options.useCurrentHp === true;
  const seasonModifier = options.seasonModifier || null;
  const maxRounds = Math.max(
    1,
    Math.min(
      MAX_ROUNDS_HARD_CAP,
      Number.isFinite(Number(options.maxRounds)) && Number(options.maxRounds) > 0
        ? Math.round(Number(options.maxRounds))
        : DEFAULT_MAX_ROUNDS,
    ),
  );
  const suddenDeathFrom = Math.max(1, maxRounds - 4);
  const prep = (list, side) => list.map((h, index) => ({
    ...h,
    combatantId: `${side}-${h.uid || h.templateId || h.name || 'unit'}-${index}`,
    curHp: useCurrentHp
      ? Math.max(1, Math.min(h.maxHp, Number.isFinite(h.hp) ? Math.round(h.hp) : h.maxHp))
      : Math.max(1, Math.round(h.maxHp || 1)),
    side,
    role: h.role || inferRole(h.stats),
    skills: h.skills || [],
    level: h.level || 1,
    cds: { 1: 0, 2: 0, 3: 0, 4: 0 },
    rage: 0,
    statuses: Array.isArray(h.statuses)
      ? h.statuses
        .filter((s) => s && s.type)
        .map((s) => ({
          type: s.type,
          expiresRound: Number.isFinite(s.expiresRound) ? s.expiresRound : 99,
          power: Math.max(0.5, Math.min(2.5, s.power || 1)),
        }))
      : [],
    cheatDeathUsed: false,
    mythicTraitKey: h.mythicTraitKey || null,
    voidClockUsed: false,
    abyssalDominionUsed: false,
    skipNextTurn: false,
  }));
  const a = prep(teamA, 'A');
  const b = prep(teamB, 'B');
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

  function pushHit(attacker, target, dmgRaw, isCrit, kind, skillName, actionType, skill = null) {
    const fx = resolveSkillFx(skillName, kind, actionType, skill);
    const skillBehavior = skill ? resolveSkillBehavior(skill) : {};
    if (checkDodge(attacker, target, rng, round)) {
      const dodgeStatus = (fx.statusApply && OFFENSIVE_STATUSES.has(fx.statusApply)) ? fx.statusApply : null;
      log.push({
        round, attacker: attacker.name, target: target.name, damage: 0, targetHpLeft: target.curHp,
        attackerId: attacker.combatantId, targetId: target.combatantId,
        attackerSide: attacker.side, targetSide: target.side,
        kind: 'dodge', skillName: skillName || null, actionType: actionType || kind,
        attackerRage: attacker.rage, targetRage: target.rage,
        fxType: fx.groundFx,
        statusApply: dodgeStatus,
        statusDuration: dodgeStatus ? (fx.statusDuration || 0) : 0,
      });
      return;
    }
    const roleMult = roleCounterMultiplier(attacker.role, target.role);
    const elemMult = elementCounterMultiplier(attacker.element, target.element);
    const counterMult = roleMult * elemMult;
    const buffPow = statusPower(attacker, 'buff', round);
    const buffMult = buffPow > 0 ? 1 + buffPow * 0.08 : 1;
    const slowAtk = statusPower(attacker, 'slow', round);
    const slowDmgMult = slowAtk > 0 ? Math.max(0.7, 1 - 0.1 * slowAtk) : 1;
    const markPow = statusPower(target, 'mark', round);
    const markMult = markPow > 0 ? 1 + Math.min(0.35, 0.12 * markPow) : 1;
    const cursePow = statusPower(target, 'curse', round);
    const curseMult = cursePow > 0 ? 1 + Math.min(0.25, 0.1 * cursePow) : 1;
    let dmg = Math.max(1, Math.round(dmgRaw * counterMult * buffMult * markMult * curseMult * slowDmgMult));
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
    const defPct = target.statBonuses?.defensePct || 0;
    const mitigation = Math.min(0.80, absorb + shieldAbsorb + defPct);
    if (mitigation > 0) dmg = Math.max(1, Math.round(dmg * (1 - mitigation)));
    if (seasonModifier?.role === target.role && seasonModifier.damageTakenMult) {
      dmg = Math.max(1, Math.round(dmg * seasonModifier.damageTakenMult));
    }
    const maxHitPct = HIT_CAP_PCT[kind] ?? HIT_CAP_PCT.default;
    const maxHit = Math.max(1, Math.round(target.maxHp * maxHitPct));
    dmg = Math.min(dmg, maxHit);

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
    } else {
      dmg = Math.min(dmg, target.curHp);
      target.curHp = Math.max(0, target.curHp - dmg);
    }
    tryAbyssalDominion(target);

    target.rage = Math.min(RAGE_MAX, (target.rage || 0) + (isCrit ? RAGE_PER_CRIT_TAKEN : RAGE_PER_HIT_TAKEN));

    const lifestealPct = (attacker.lifestealPct || 0)
      + (skillBehavior.lifesteal ? 0.08 : 0);
    let lifestealHeal = 0;
    if (lifestealPct > 0 && dmg > 0 && attacker.curHp > 0) {
      const antiHeal = hasActiveStatus(attacker, new Set(['anti_heal']), round);
      const antiHealMult = antiHeal ? 0.45 : 1;
      const heal = Math.round(dmg * Math.min(0.45, lifestealPct) * antiHealMult);
      if (heal > 0) {
        attacker.curHp = Math.min(attacker.maxHp, attacker.curHp + heal);
        lifestealHeal = heal;
      }
    }

    const thornsPct = target.thornsPct || 0;
    let thornsDamage = 0;
    if (thornsPct > 0 && dmg > 0 && attacker.curHp > 0) {
      const reflect = Math.max(1, Math.round(dmg * Math.min(0.35, thornsPct)));
      attacker.curHp = Math.max(0, attacker.curHp - reflect);
      thornsDamage = reflect;
    }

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
      if (skillBehavior.blind) { logStatus = 'blind'; logDuration = Math.max(1, Number(skill?.durationTurns) || 1); }
      else if (skillBehavior.silence) { logStatus = 'silence'; logDuration = dur; }
      else if (skillBehavior.slow) { logStatus = 'slow'; logDuration = dur; }
      else if (skillBehavior.mark) { logStatus = 'mark'; logDuration = 3; }
      else if (skillBehavior.antiHeal) { logStatus = 'anti_heal'; logDuration = 2; }
    }

    log.push({
      round, attacker: attacker.name, target: target.name,
      attackerId: attacker.combatantId, targetId: target.combatantId,
      attackerSide: attacker.side, targetSide: target.side,
      damage: dmg, targetHpLeft: target.curHp,
      kind: isCrit ? 'crit' : kind, skillName: skillName || null,
      actionType: actionType || kind,
      isCounter: counterMult > 1,
      elementCounter: elemMult > 1, // стихийное преимущество (×1.15) — для плашки «⚡ Эффективно»
      roleCounter: roleMult > 1,    // ролевое преимущество (×) — для плашки «🔰 Контра»
      attackerRage: attacker.rage, targetRage: target.rage,
      fxType: fx.groundFx,
      statusApply: logStatus,
      statusDuration: logDuration,
      lifestealHeal: lifestealHeal || undefined,
      thornsDamage: thornsDamage || undefined,
    });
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
    if (offensiveFxStatus && offensiveFxDuration > 0) {
      const statusPow = skill ? skillLevelScale(skill, 0.03) : 1;
      const duration = Math.max(1, Math.round(offensiveFxDuration * skillLevelScale(skill, 0.02, 1.8)));
      applyStatusToTarget(target, offensiveFxStatus, duration, round, statusPow);
    }
    if (skillBehavior.mark) {
      applyStatusToTarget(target, 'mark', 3, round, skillLevelScale(skill, 0.03));
    }
    if (skillBehavior.antiHeal) {
      applyStatusToTarget(target, 'anti_heal', 2, round, 1);
    }
    if (skillBehavior.slow) {
      applyStatusToTarget(target, 'slow', Math.max(1, Number(skill?.durationTurns) || 2), round, skillLevelScale(skill, 0.03));
    }
    if (skillBehavior.silence) {
      applyStatusToTarget(target, 'silence', Math.max(1, Number(skill?.durationTurns) || 2), round, 1);
    }
    if (skillBehavior.blind) {
      applyStatusToTarget(target, 'blind', Math.max(1, Number(skill?.durationTurns) || 1), round, 1);
    }
    if (skillBehavior.stun) {
      applyStatusToTarget(target, 'stun', Math.max(1, Number(skill?.durationTurns) || 1), round, 1);
    }
  }

  function applyRoundStatusEffects(fighters) {
    fighters.forEach((f) => {
      if (f.curHp <= 0) return;
      let delta = 0;
      const burnPow = statusPower(f, 'burn', round);
      const poisonPow = statusPower(f, 'poison', round);
      const dotPow = statusPower(f, 'dot', round);
      const regenPow = statusPower(f, 'regen', round);
      if (burnPow > 0) delta -= Math.max(6, Math.round(f.maxHp * 0.012 * burnPow));
      if (poisonPow > 0) delta -= Math.max(8, Math.round(f.maxHp * 0.015 * poisonPow));
      // Generic DoT (FX status "dot") ticks like a light burn
      if (dotPow > 0) delta -= Math.max(6, Math.round(f.maxHp * 0.012 * dotPow));
      if (regenPow > 0) {
        const regenScale = round >= suddenDeathFrom
          ? Math.max(0.25, 1 - 0.2 * (round - suddenDeathFrom + 1))
          : 1;
        const antiHeal = hasActiveStatus(f, new Set(['anti_heal']), round);
        const antiHealMult = antiHeal ? 0.45 : 1;
        delta += Math.max(8, Math.round(f.maxHp * 0.02 * regenPow * regenScale * antiHealMult));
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
        } else if (f.cheatDeath && !f.cheatDeathUsed) {
          f.curHp = 1;
          f.cheatDeathUsed = true;
        }
      }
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

    const cc = (fighter.statuses || []).find(
      (s) => CC_SKIP_TURN.has(s.type) && (s.remainingSkips || 0) > 0,
    );
    if (cc) {
      cc.remainingSkips -= 1;
      if (cc.remainingSkips <= 0) fighter.statuses = fighter.statuses.filter((s) => s !== cc);
      log.push({
        round, attacker: fighter.name, target: fighter.name,
        attackerId: fighter.combatantId, targetId: fighter.combatantId,
        attackerSide: fighter.side, targetSide: fighter.side,
        damage: 0, targetHpLeft: fighter.curHp, kind: 'skip',
        skillName: null, actionType: 'skip',
        statusApply: cc.type, statusDuration: Math.max(1, cc.remainingSkips + 1),
        attackerRage: fighter.rage, targetRage: fighter.rage,
      });
      return;
    }

    const liveEnemies = enemies.filter(e => e.curHp > 0);
    if (!liveEnemies.length) return;

    const focus = fighter.side === 'A' ? focusTargetName : null;
    const skillsBlocked = hasActiveStatus(fighter, CC_BLOCK_SKILLS, round);
    const action = chooseAction(fighter, { skillsBlocked }, rng);
    fighter.rage = Math.min(RAGE_MAX, (fighter.rage || 0) + RAGE_PER_ACTION);
    const base = baseDamage(fighter);

    function applyHealToTarget(target, skill, healAmount) {
      if (healAmount <= 0) return;
      const antiHeal = hasActiveStatus(target, new Set(['anti_heal']), round);
      const effectiveHeal = antiHeal ? Math.round(healAmount * 0.45) : healAmount;
      if (effectiveHeal <= 0) return;
      target.curHp = Math.min(target.maxHp, target.curHp + effectiveHeal);
      const fx = resolveSkillFx(skill.name, 'heal', 'support', skill);
      log.push({
        round, attacker: fighter.name, target: target.name,
        attackerId: fighter.combatantId, targetId: target.combatantId,
        attackerSide: fighter.side, targetSide: target.side,
        damage: -effectiveHeal, targetHpLeft: target.curHp, kind: 'heal', skillName: skill.name,
        actionType: 'support',
        attackerRage: fighter.rage, targetRage: target.rage,
        fxType: fx.groundFx, statusApply: fx.statusApply, statusDuration: fx.statusDuration,
      });
      if (fx.statusApply && fx.statusDuration > 0) {
        const statusPow = skillLevelScale(skill, 0.03);
        const duration = Math.max(1, Math.round(fx.statusDuration * skillLevelScale(skill, 0.02, 1.8)));
        applyStatusToTarget(target, fx.statusApply, duration, round, statusPow);
      }
    }

    function logBuffAction(skill, appliedStatuses = []) {
      const priority = ['freeze', 'stun', 'silence', 'blind', 'curse', 'mark', 'anti_heal', 'slow', 'taunt', 'shield', 'evasion', 'buff_crit', 'buff', 'regen'];
      const primary = priority
        .map((t) => appliedStatuses.find((s) => s.type === t))
        .find(Boolean)
        || appliedStatuses.find((s) => s.type !== 'cleanse')
        || appliedStatuses[0]
        || null;
      const fxMap = {
        slow: 'ice', freeze: 'arcane', stun: 'arcane', shield: 'shield', buff: 'buff', buff_crit: 'buff',
        evasion: 'wind', taunt: 'shield', silence: 'dark', blind: 'dark', mark: 'physical', anti_heal: 'dark',
        curse: 'dark', regen: 'heal',
      };
      log.push({
        round,
        attacker: fighter.name,
        target: primary?.target || fighter.name,
        attackerId: fighter.combatantId,
        attackerSide: fighter.side,
        damage: 0,
        targetHpLeft: fighter.curHp,
        kind: 'buff',
        skillName: skill.name,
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
        || behavior.buffEvasion || behavior.taunt || behavior.cleanse)) {
        return null;
      }
      return applyUtilityBuffEffects(fighter, allies, skill, round, enemies);
    }

    function applySupportHeal(skill, healFallback = 0.18) {
      const behavior = resolveSkillBehavior(skill);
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
      const healMult = (rawHealPct > 0
        ? skillHealMultiplier(skill, healFallback)
        : healFallback * 0.45) * skillLevelScale(skill, 0.02) * supportHealFactor(fighter, allies) * seasonHealMult(seasonModifier);
      const healEach = Math.round((fighter.maxHp || 600) * Math.min(0.55, healMult) * (behavior.teamHeal ? 0.72 : 1));

      if (behavior.teamHeal && liveAllies.length > 1) {
        liveAllies.forEach((ally) => applyHealToTarget(ally, skill, healEach));
      } else {
        const target = liveAllies.reduce((min, f) =>
          (f.curHp / f.maxHp) < (min.curHp / min.maxHp) ? f : min, fighter);
        applyHealToTarget(target, skill, healEach);
        if (healEach <= 0 && rawHealPct <= 0) {
          applyStatusToTarget(fighter, 'buff', 2, round, skillLevelScale(skill, 0.03));
        }
      }

      if (behavior.taunt) {
        applyStatusToTarget(fighter, 'taunt', 2, round, 1);
      }
    }

    function applyCleaveSplash(primaryTarget, skill, actionMult, hitKind, actionType) {
      const behavior = resolveSkillBehavior(skill);
      if (!behavior.splash) return;
      const others = enemies.filter((e) => e.curHp > 0 && e.name !== primaryTarget.name);
      if (!others.length) return;
      const second = others.reduce((best, e) => (e.curHp < best.curHp ? e : best), others[0]);
      const splashMult = Math.max(0.35, actionMult * 0.5);
      const { damage, isCrit } = resolveHit(fighter, base * splashMult, rng, round);
      pushHit(fighter, second, damage, isCrit, hitKind, skill.name, actionType, skill);
    }

    if (action.type === 'aoe') {
      const actionMult = skillDamageMultiplier(action.skill, 0.65) * skillLevelScale(action.skill, 0.025);
      const hitKind = (action.skill?.slot === 4) ? 'ultimate' : 'aoe';
      for (const tgt of liveEnemies) {
        // Thorns from an earlier target can kill the caster mid-swing — stop the
        // AoE immediately so a dead attacker doesn't keep hitting the rest.
        if (fighter.curHp <= 0) break;
        const { damage, isCrit } = resolveHit(fighter, base * actionMult, rng, round);
        pushHit(fighter, tgt, damage, isCrit, hitKind, action.skill.name, 'aoe', action.skill);
      }
      // Hybrid AoE (Bloodstorm, Siphon, …): area damage then heal
      if (skillHasHeal(action.skill)) applySupportHeal(action.skill, 0.14);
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
        const buffDamage = Math.round(base * 0.35 * skillLevelScale(action.skill, 0.02));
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
      const guard = applyGuardBuffsIfNeeded(action.skill);
      if (guard?.applied?.length && !skillHasHeal(action.skill)) {
        logBuffAction(action.skill, guard.applied);
      }
      const tgt = pickTarget(fighter, liveEnemies, focus, rng, round);
      const actionMult = skillDamageMultiplier(action.skill, 1.25) * skillLevelScale(action.skill, 0.03);
      const { damage, isCrit } = resolveHit(fighter, base * actionMult, rng, round);
      pushHit(fighter, tgt, damage, isCrit, 'power', action.skill.name, 'hybrid', action.skill);
      applyCleaveSplash(tgt, action.skill, actionMult, 'power', 'hybrid');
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
        const actionMult = skillDamageMultiplier(action.skill, 0.85) * skillLevelScale(action.skill, 0.035);
        for (const tgt of liveEnemies) {
          if (fighter.curHp <= 0) break; // dead caster stops the ultimate AoE
          const { damage, isCrit } = resolveHit(fighter, base * actionMult, rng, round);
          pushHit(fighter, tgt, damage, isCrit, 'ultimate', action.skill.name, 'ultimate', action.skill);
        }
        if (skillHasHeal(action.skill)) applySupportHeal(action.skill, 0.14);
        return;
      }
      const tgt = pickTarget(fighter, liveEnemies, focus, rng, round);
      const actionMult = skillDamageMultiplier(action.skill, 2.2) * skillLevelScale(action.skill, 0.04);
      const { damage, isCrit } = resolveHit(fighter, base * actionMult, rng, round);
      pushHit(fighter, tgt, damage, isCrit, 'ultimate', action.skill.name, 'ultimate', action.skill);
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
      const guard = applyGuardBuffsIfNeeded(action.skill);
      if (guard?.applied?.length) logBuffAction(action.skill, guard.applied);
      const tgt = pickTarget(fighter, liveEnemies, focus, rng, round);
      const actionMult = skillDamageMultiplier(action.skill, 1.4) * skillLevelScale(action.skill, 0.03);
      const { damage, isCrit } = resolveHit(fighter, base * actionMult, rng, round);
      pushHit(fighter, tgt, damage, isCrit, 'power', action.skill.name, 'power', action.skill);
      applyCleaveSplash(tgt, action.skill, actionMult, 'power', 'power');
      return;
    }

    const tgt = pickTarget(fighter, liveEnemies, focus, rng, round);
    const { damage, isCrit } = resolveHit(fighter, base, rng, round);
    pushHit(fighter, tgt, damage, isCrit, 'attack', null, 'attack');

    const atkSpd = fighter.equipSpecials?.attackSpeed || 0;
    if (atkSpd > 0 && rng() < atkSpd && tgt.curHp > 0) {
      const live2 = enemies.filter(e => e.curHp > 0);
      if (live2.length) {
        const tgt2 = pickTarget(fighter, live2, focus, rng, round);
        const extra = resolveHit(fighter, base * 0.75, rng, round);
        pushHit(fighter, tgt2, extra.damage, extra.isCrit, 'attack', 'Доп. удар', 'attack', null);
      }
    }
  }

  while (aliveA().length > 0 && aliveB().length > 0 && round <= maxRounds) {
    expireStatuses([...a, ...b], round);
    applyRoundStatusEffects([...a, ...b]);
    const order = [...aliveA(), ...aliveB()]
      .map((f) => {
        const slowPow = statusPower(f, 'slow', round);
        const agiMult = slowPow > 0 ? Math.max(0.45, 1 - 0.18 * slowPow) : 1;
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
    else if (timedOut) {
      // Near-equal HP%: break ties by damage dealt (regen stalemates).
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

  const battlerPower = estimateBattlerPower;
  const serializeSide = (side) => side.map((h) => ({
    combatantId: h.combatantId,
    name: h.name,
    templateId: h.templateId,
    monsterId: h.monsterId || null,
    unitType: h.unitType || (h.monsterId ? 'monster' : null),
    image: h.image || null,
    hpLeft: h.curHp,
    maxHp: h.maxHp,
    role: h.role,
    element: h.element || null,
    isBoss: !!h.isBoss,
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
    teamAResult: serializeSide(a),
    teamBResult: serializeSide(b),
    powerA: a.reduce((s, h) => s + battlerPower(h), 0),
    powerB: b.reduce((s, h) => s + battlerPower(h), 0),
  };
}

module.exports = {
  inferRole,
  simulateBattle,
  createSeededRng,
  estimateBattlerPower,
  buildCombatReport,
  skillLevelScale,
  classifySkillAction,
  supportHealFactor,
  COMBAT_TARGETING,
  pickTarget,
};
