/**
 * Core PvE/PvP battle simulation — shared by server and balance tools.
 */
const { resolveSkillFx } = require('./battle-effects');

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
const ROLE_COUNTER = { tank: 'cavalry', cavalry: 'archer', archer: 'assassin', assassin: 'mage', mage: 'tank' };
const ROLE_COUNTER_BONUS = 1.18;
const ELEMENT_COUNTER = { fire: 'ice', ice: 'lightning', lightning: 'fire' };
const ELEMENT_COUNTER_BONUS = 1.15;

const RAGE_PER_ACTION = 16;
const RAGE_PER_HIT_TAKEN = 12;
const RAGE_PER_CRIT_TAKEN = 20;
const RAGE_MAX = 100;
const CC_SKIP_TURN = new Set(['stun', 'freeze']);
const CC_BLOCK_SKILLS = new Set(['silence', 'blind', 'curse']);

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

function elementCounterMultiplier(attackerElement, defenderElement) {
  return ELEMENT_COUNTER[attackerElement] === defenderElement ? ELEMENT_COUNTER_BONUS : 1;
}

function pickTarget(attacker, enemies, focusTargetName, rng = Math.random) {
  if (!enemies.length) return null;
  if (focusTargetName && attacker.side === 'A') {
    const focused = enemies.find(e => e.name === focusTargetName);
    if (focused) return focused;
  }
  if (attacker.role === 'assassin' || attacker.role === 'archer') {
    return enemies.reduce((min, e) => (e.curHp < min.curHp ? e : min), enemies[0]);
  }
  if (attacker.role === 'mage') {
    return enemies.reduce((min, e) => (e.stats.sta < min.stats.sta ? e : min), enemies[0]);
  }
  const weights = enemies.map(e => THREAT_WEIGHT[e.role] || 1);
  const total = weights.reduce((s, w) => s + w, 0);
  let roll = rng() * total;
  for (let i = 0; i < enemies.length; i++) {
    roll -= weights[i];
    if (roll <= 0) return enemies[i];
  }
  return enemies[enemies.length - 1];
}

function resolveHit(attacker, baseDamage, rng = Math.random) {
  const acc = attacker.stats.acc || 0;
  const specs = attacker.equipSpecials || {};
  const critBonus = attacker.critChanceBonus || 0;
  const critChance = Math.max(0.05, Math.min(0.50, acc * 0.004 + critBonus));
  const isCrit = rng() < critChance;
  const critMult = 1.8 + (specs.critDamage || 0);
  let dmg = Math.round(baseDamage * (isCrit ? critMult : 1) * (0.9 + rng() * 0.2));
  if (specs.finalDamage) dmg = Math.round(dmg * (1 + specs.finalDamage));
  return { damage: dmg, isCrit };
}

function checkDodge(attacker, defender, rng = Math.random) {
  const chance = Math.max(0, Math.min(0.35, (defender.stats.agi - attacker.stats.acc) * 0.004));
  return rng() < chance;
}

function hasActiveStatus(fighter, types, currentRound) {
  return (fighter.statuses || []).some((s) => types.has(s.type) && s.expiresRound > currentRound);
}


function applyStatusToTarget(target, statusType, duration, currentRound, power = 1) {
  if (!statusType || duration <= 0) return;
  if (!target.statuses) target.statuses = [];
  target.statuses = target.statuses.filter((s) => s.type !== statusType);
  target.statuses.push({
    type: statusType,
    expiresRound: currentRound + duration,
    power: Math.max(0.5, Math.min(2.5, power || 1)),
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
    if (f.statuses) f.statuses = f.statuses.filter((s) => s.expiresRound > currentRound);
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
    return { type: 'ultimate', skill: s4 };
  }
  if (s3 && lvl >= (s3.unlockLevel || 30) && (attacker.cds[3] || 0) === 0 && rng() < 0.4) {
    attacker.cds[3] = 5; return { type: 'support', skill: s3 };
  }
  if (s2 && lvl >= (s2.unlockLevel || 20) && (attacker.cds[2] || 0) === 0 && rng() < 0.35) {
    attacker.cds[2] = 4; return { type: 'aoe', skill: s2 };
  }
  if (s1 && lvl >= (s1.unlockLevel || 10) && (attacker.cds[1] || 0) === 0 && rng() < 0.3) {
    attacker.cds[1] = 3; return { type: 'power', skill: s1 };
  }
  return { type: 'attack', skill: null };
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
  const prep = (list, side) => list.map(h => ({
    ...h,
    // By default battles start at full HP; persistent HP can be enabled explicitly.
    curHp: useCurrentHp
      ? Math.max(1, Math.min(h.maxHp, Number.isFinite(h.hp) ? Math.round(h.hp) : h.maxHp))
      : Math.max(1, Math.round(h.maxHp || 1)),
    side,
    role: h.role || inferRole(h.stats),
    skills: h.skills || [],
    level: h.level || 1,
    cds: { 1: 0, 2: 0, 3: 0, 4: 0 },
    rage: 0,
    statuses: [],
  }));
  const a = prep(teamA, 'A');
  const b = prep(teamB, 'B');
  const log = [];
  let round = 1;

  const aliveA = () => a.filter(f => f.curHp > 0);
  const aliveB = () => b.filter(f => f.curHp > 0);
  const baseDamage = (f) => (f.stats.str * 1.8 + f.stats.int * 1.1) * (f.damageMult || 1);

  function pushHit(attacker, target, dmgRaw, isCrit, kind, skillName, actionType, skill = null) {
    const fx = resolveSkillFx(skillName, kind, actionType);
    if (checkDodge(attacker, target, rng)) {
      log.push({
        round, attacker: attacker.name, target: target.name, damage: 0, targetHpLeft: target.curHp,
        kind: 'dodge', skillName: skillName || null, actionType: actionType || kind,
        attackerRage: attacker.rage, targetRage: target.rage,
        fxType: fx.groundFx, statusApply: fx.statusApply, statusDuration: fx.statusDuration,
      });
      return;
    }
    const roleMult = roleCounterMultiplier(attacker.role, target.role);
    const elemMult = elementCounterMultiplier(attacker.element, target.element);
    const counterMult = roleMult * elemMult;
    const buffPow = statusPower(attacker, 'buff', round);
    const buffMult = buffPow > 0 ? 1 + buffPow * 0.08 : 1;
    let dmg = Math.max(1, Math.round(dmgRaw * counterMult * buffMult));
    const absorb = target.equipSpecials?.damageAbsorb || 0;
    const shieldPow = statusPower(target, 'shield', round);
    const shieldAbsorb = shieldPow > 0 ? Math.min(0.35, 0.15 * shieldPow) : 0;
    if (absorb > 0 || shieldAbsorb > 0) {
      dmg = Math.max(1, Math.round(dmg * (1 - Math.min(0.7, absorb + shieldAbsorb))));
    }
    const defPct = target.statBonuses?.defensePct || 0;
    if (defPct > 0) dmg = Math.max(1, Math.round(dmg * (1 - defPct)));
    // Soft-cap single-hit spikes to avoid unhealthy one-shots.
    const maxHitPct = kind === 'ultimate'
      ? 0.75
      : kind === 'power'
        ? 0.55
        : kind === 'aoe'
          ? 0.4
          : 0.35;
    const maxHit = Math.max(1, Math.round(target.maxHp * maxHitPct));
    dmg = Math.min(dmg, maxHit);
    target.curHp = Math.max(0, target.curHp - dmg);

    attacker.rage = Math.min(RAGE_MAX, (attacker.rage || 0) + RAGE_PER_ACTION);
    target.rage = Math.min(RAGE_MAX, (target.rage || 0) + (isCrit ? RAGE_PER_CRIT_TAKEN : RAGE_PER_HIT_TAKEN));

    log.push({
      round, attacker: attacker.name, target: target.name,
      damage: dmg, targetHpLeft: target.curHp,
      kind: isCrit ? 'crit' : kind, skillName: skillName || null,
      actionType: actionType || kind,
      isCounter: counterMult > 1,
      attackerRage: attacker.rage, targetRage: target.rage,
      fxType: fx.groundFx, statusApply: fx.statusApply, statusDuration: fx.statusDuration,
    });
    if (fx.statusApply && fx.statusDuration > 0) {
      const statusPow = skill ? skillLevelScale(skill, 0.03) : 1;
      const duration = Math.max(1, Math.round(fx.statusDuration * skillLevelScale(skill, 0.02, 1.8)));
      applyStatusToTarget(target, fx.statusApply, duration, round, statusPow);
    }
  }

  function applyRoundStatusEffects(fighters) {
    fighters.forEach((f) => {
      if (f.curHp <= 0) return;
      let delta = 0;
      const burnPow = statusPower(f, 'burn', round);
      const poisonPow = statusPower(f, 'poison', round);
      const regenPow = statusPower(f, 'regen', round);
      if (burnPow > 0) delta -= Math.max(6, Math.round(f.maxHp * 0.012 * burnPow));
      if (poisonPow > 0) delta -= Math.max(8, Math.round(f.maxHp * 0.015 * poisonPow));
      if (regenPow > 0) delta += Math.max(8, Math.round(f.maxHp * 0.02 * regenPow));
      if (delta === 0) return;
      const before = f.curHp;
      f.curHp = Math.max(0, Math.min(f.maxHp, f.curHp + delta));
      log.push({
        round,
        attacker: f.name,
        target: f.name,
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

    if (hasActiveStatus(fighter, CC_SKIP_TURN, round)) {
      const cc = (fighter.statuses || []).find(s => CC_SKIP_TURN.has(s.type) && s.expiresRound > round);
      log.push({
        round, attacker: fighter.name, target: fighter.name,
        damage: 0, targetHpLeft: fighter.curHp, kind: 'skip',
        skillName: null, actionType: 'skip',
        statusApply: cc?.type || 'stun', statusDuration: cc ? cc.expiresRound - round : 1,
        attackerRage: fighter.rage, targetRage: fighter.rage,
      });
      return;
    }

    const liveEnemies = enemies.filter(e => e.curHp > 0);
    if (!liveEnemies.length) return;

    const focus = fighter.side === 'A' ? focusTargetName : null;
    const skillsBlocked = hasActiveStatus(fighter, CC_BLOCK_SKILLS, round);
    const action = chooseAction(fighter, { skillsBlocked }, rng);
    const base = baseDamage(fighter);

    if (action.type === 'aoe') {
      liveEnemies.forEach(tgt => {
        const { damage, isCrit } = resolveHit(fighter, base * 0.65 * skillLevelScale(action.skill, 0.025), rng);
        pushHit(fighter, tgt, damage, isCrit, 'aoe', action.skill.name, 'aoe', action.skill);
      });
      return;
    }

    if (action.type === 'support') {
      const liveAllies = allies.filter(f => f.curHp > 0);
      const target = liveAllies.reduce((min, f) =>
        (f.curHp / f.maxHp) < (min.curHp / min.maxHp) ? f : min, fighter);
      const heal = Math.round(target.maxHp * Math.min(0.45, 0.18 * skillLevelScale(action.skill, 0.02)));
      target.curHp = Math.min(target.maxHp, target.curHp + heal);
      fighter.rage = Math.min(RAGE_MAX, (fighter.rage || 0) + RAGE_PER_ACTION);
      const fx = resolveSkillFx(action.skill.name, 'heal', 'support');
      log.push({
        round, attacker: fighter.name, target: target.name,
        damage: -heal, targetHpLeft: target.curHp, kind: 'heal', skillName: action.skill.name,
        actionType: 'support',
        attackerRage: fighter.rage, targetRage: target.rage,
        fxType: fx.groundFx, statusApply: fx.statusApply, statusDuration: fx.statusDuration,
      });
      if (fx.statusApply && fx.statusDuration > 0) {
        const statusPow = skillLevelScale(action.skill, 0.03);
        const duration = Math.max(1, Math.round(fx.statusDuration * skillLevelScale(action.skill, 0.02, 1.8)));
        applyStatusToTarget(target, fx.statusApply, duration, round, statusPow);
      }
      return;
    }

    if (action.type === 'ultimate') {
      const tgt = pickTarget(fighter, liveEnemies, focus, rng);
      const { damage, isCrit } = resolveHit(fighter, base * 2.2 * skillLevelScale(action.skill, 0.04), rng);
      pushHit(fighter, tgt, damage, isCrit, 'ultimate', action.skill.name, 'ultimate', action.skill);
      return;
    }

    if (action.type === 'power') {
      const tgt = pickTarget(fighter, liveEnemies, focus, rng);
      const { damage, isCrit } = resolveHit(fighter, base * 1.4 * skillLevelScale(action.skill, 0.03), rng);
      pushHit(fighter, tgt, damage, isCrit, 'power', action.skill.name, 'power', action.skill);
      return;
    }

    const tgt = pickTarget(fighter, liveEnemies, focus, rng);
    const { damage, isCrit } = resolveHit(fighter, base, rng);
    pushHit(fighter, tgt, damage, isCrit, 'attack', null, 'attack');

    const atkSpd = fighter.equipSpecials?.attackSpeed || 0;
    if (atkSpd > 0 && rng() < atkSpd && tgt.curHp > 0) {
      const live2 = enemies.filter(e => e.curHp > 0);
      if (live2.length) {
        const tgt2 = pickTarget(fighter, live2, focus, rng);
        const extra = resolveHit(fighter, base * 0.75, rng);
        pushHit(fighter, tgt2, extra.damage, extra.isCrit, 'attack', 'Доп. удар', 'attack', null);
      }
    }
  }

  while (aliveA().length > 0 && aliveB().length > 0 && round <= 20) {
    expireStatuses([...a, ...b], round);
    applyRoundStatusEffects([...a, ...b]);
    const order = [...aliveA(), ...aliveB()]
      .map(f => ({ f, roll: f.stats.agi * (0.85 + rng() * 0.3) }))
      .sort((x, y) => y.roll - x.roll)
      .map(x => x.f);

    for (const fighter of order) {
      if (fighter.curHp <= 0) continue;
      if (aliveA().length === 0 || aliveB().length === 0) break;
      if (fighter.side === 'A') actTurn(fighter, b, a);
      else actTurn(fighter, a, b);
    }
    round++;
  }

  let winner = aliveA().length > aliveB().length ? 'A'
    : aliveB().length > aliveA().length ? 'B' : 'draw';
  if (winner === 'draw') {
    const hpSum = (list) => list.reduce((s, h) => s + h.curHp, 0);
    const maxSum = (list) => list.reduce((s, h) => s + h.maxHp, 0);
    const pctA = maxSum(a) > 0 ? hpSum(a) / maxSum(a) : 0;
    const pctB = maxSum(b) > 0 ? hpSum(b) / maxSum(b) : 0;
    if (pctA > pctB + 0.001) winner = 'A';
    else if (pctB > pctA + 0.001) winner = 'B';
  }

  const battlerPower = estimateBattlerPower;
  return {
    winner, log,
    teamAResult: a.map(h => ({ name: h.name, templateId: h.templateId, hpLeft: h.curHp, maxHp: h.maxHp, role: h.role })),
    teamBResult: b.map(h => ({ name: h.name, templateId: h.templateId, hpLeft: h.curHp, maxHp: h.maxHp, role: h.role })),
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
};
