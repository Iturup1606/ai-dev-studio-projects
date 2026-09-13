/**
 * Отчёт о бое: сводка урона, лечения и действий по сторонам.
 * Вынесено из combat-engine.js (аудит боя, разбиение монолита) без изменения
 * поведения — сторожит tests/combat-golden.test.js.
 */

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
  // Сторону берём из события (attackerSide/targetSide пишет движок). По имени —
  // только для старых логов без этих полей: при одном и том же герое у обеих
  // сторон (PvP, 17% пар) весь урон уходил стороне A, а врагу — ноль.
  const aNames = new Set((result.teamAResult || []).map((h) => h.name));
  const byName = (name) => (aNames.has(name) ? 'A' : 'B');
  const atkSideOf = (e) => (e.attackerSide === 'A' || e.attackerSide === 'B' ? e.attackerSide : byName(e.attacker));
  const tgtSideOf = (e) => (e.targetSide === 'A' || e.targetSide === 'B' ? e.targetSide : byName(e.target));

  const sides = { A: emptySideCombatStats(), B: emptySideCombatStats() };
  const byActionType = {};

  log.forEach((e) => {
    if (e.actionType) byActionType[e.actionType] = (byActionType[e.actionType] || 0) + 1;

    // Додж-запись несёт actionType исходной атаки (фронт показывает «через ульту/площадь»),
    // поэтому считаем уклонения по kind, а не по actionType.
    if (e.kind === 'dodge') {
      sides[tgtSideOf(e)].dodges += 1;
      return;
    }
    if (e.actionType === 'status_tick') {
      const tgtSide = tgtSideOf(e);
      if (e.damage > 0) sides[tgtSide].dotDamage += e.damage;
      else if (e.damage < 0) sides[tgtSide].healing += -e.damage;
      sides[tgtSide].statusTicks += 1;
      return;
    }

    const atkSide = atkSideOf(e);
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

module.exports = {
  emptySideCombatStats,
  buildCombatReport,
};
