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

function applyStatusToTarget(target, statusType, duration, currentRound) {
  if (!statusType || duration <= 0) return;
  if (!target.statuses) target.statuses = [];
  target.statuses = target.statuses.filter((s) => s.type !== statusType);
  target.statuses.push({ type: statusType, expiresRound: currentRound + duration });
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
  if (s2 && (attacker.cds[2] || 0) === 0 && rng() < 0.35) {
    attacker.cds[2] = 4; return { type: 'aoe', skill: s2 };
  }
  if (s1 && (attacker.cds[1] || 0) === 0 && rng() < 0.3) {
    attacker.cds[1] = 3; return { type: 'power', skill: s1 };
  }
  return { type: 'attack', skill: null };
}

function tickCooldowns(fighter) {
  for (const k of [1, 2, 3, 4]) {
    if (fighter.cds[k] > 0) fighter.cds[k] -= 1;
  }
}

function simulateBattle(teamA, teamB, focusTargetName = null, options = {}) {
  const rng = createSeededRng(options.seed);
  const prep = (list, side) => list.map(h => ({
    ...h,
    curHp: h.maxHp,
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

  function pushHit(attacker, target, dmgRaw, isCrit, kind, skillName, actionType) {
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
    let dmg = Math.max(1, Math.round(dmgRaw * counterMult));
    const absorb = target.equipSpecials?.damageAbsorb || 0;
    if (absorb > 0) dmg = Math.max(1, Math.round(dmg * (1 - Math.min(0.55, absorb))));
    const defPct = target.statBonuses?.defensePct || 0;
    if (defPct > 0) dmg = Math.max(1, Math.round(dmg * (1 - defPct)));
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
      applyStatusToTarget(target, fx.statusApply, fx.statusDuration, round);
    }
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
        const { damage, isCrit } = resolveHit(fighter, base * 0.65, rng);
        pushHit(fighter, tgt, damage, isCrit, 'aoe', action.skill.name, 'aoe');
      });
      return;
    }

    if (action.type === 'support') {
      const liveAllies = allies.filter(f => f.curHp > 0);
      const target = liveAllies.reduce((min, f) =>
        (f.curHp / f.maxHp) < (min.curHp / min.maxHp) ? f : min, fighter);
      const heal = Math.round(target.maxHp * 0.18);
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
      return;
    }

    if (action.type === 'ultimate') {
      const tgt = pickTarget(fighter, liveEnemies, focus, rng);
      const { damage, isCrit } = resolveHit(fighter, base * 2.2, rng);
      pushHit(fighter, tgt, damage, isCrit, 'ultimate', action.skill.name, 'ultimate');
      return;
    }

    if (action.type === 'power') {
      const tgt = pickTarget(fighter, liveEnemies, focus, rng);
      const { damage, isCrit } = resolveHit(fighter, base * 1.4, rng);
      pushHit(fighter, tgt, damage, isCrit, 'power', action.skill.name, 'power');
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
        pushHit(fighter, tgt2, extra.damage, extra.isCrit, 'attack', 'Доп. удар', 'attack');
      }
    }
  }

  while (aliveA().length > 0 && aliveB().length > 0 && round <= 20) {
    expireStatuses([...a, ...b], round);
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

  const powerOf = (f) => f.stats.str + f.stats.int + f.stats.sta + f.stats.agi + f.stats.acc;
  return {
    winner, log,
    teamAResult: a.map(h => ({ name: h.name, templateId: h.templateId, hpLeft: h.curHp, maxHp: h.maxHp, role: h.role })),
    teamBResult: b.map(h => ({ name: h.name, templateId: h.templateId, hpLeft: h.curHp, maxHp: h.maxHp, role: h.role })),
    powerA: a.reduce((s, h) => s + powerOf(h), 0),
    powerB: b.reduce((s, h) => s + powerOf(h), 0),
  };
}

module.exports = {
  inferRole,
  simulateBattle,
  createSeededRng,
};
