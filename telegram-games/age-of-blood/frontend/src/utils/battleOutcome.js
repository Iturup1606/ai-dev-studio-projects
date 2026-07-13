/**
 * Форматирование итога боя (этап 3 — combat polish).
 */

export const BATTLE_RESOURCE_META = [
  { key: 'gold', icon: '🪙', label: 'Золото' },
  { key: 'wood', icon: '🪵', label: 'Древесина' },
  { key: 'stone', icon: '🪨', label: 'Камень' },
  { key: 'crystals', icon: '💎', label: 'Алмазы' },
  { key: 'heroDust', icon: '✨', label: 'Пыль героя' },
  { key: 'summonCards', icon: '🃏', label: 'Карты призыва' },
];

/** @returns {{ key: string, icon: string, label: string, amount: number }[]} */
export function rewardEntries(reward) {
  if (!reward) return [];
  return BATTLE_RESOURCE_META
    .filter((m) => (reward[m.key] || 0) > 0)
    .map((m) => ({ ...m, amount: reward[m.key] }));
}

/** Краткая сводка боя из лога симуляции */
export function computeBattleStats(battleResult) {
  if (!battleResult) {
    return { rounds: 0, damageDealt: 0, crits: 0, alliesAlive: 0, alliesTotal: 0 };
  }

  const log = battleResult.log || [];
  const rounds = log.reduce((max, e) => Math.max(max, e.round || 0), 0);

  // Attribute damage to the ally side by the authoritative `attackerSide` field.
  // Fall back to matching by ally NAME only for older logs that lack side info
  // (a name Set is ambiguous in mirror/bot fights, hence it's a last resort).
  const allyNames = new Set((battleResult.teamAResult || []).map((h) => h.name));
  const isAllyAttacker = (e) => (
    e.attackerSide ? e.attackerSide === 'A' : allyNames.has(e.attacker)
  );

  let damageDealt = 0;
  let crits = 0;
  for (const e of log) {
    if (!isAllyAttacker(e)) continue;
    if (e.kind === 'heal' || e.kind === 'dodge' || e.kind === 'skip') continue;
    if ((e.damage || 0) > 0) damageDealt += e.damage;
    if (e.kind === 'crit') crits += 1;
  }

  const alliesTotal = (battleResult.teamAResult || []).length;
  const alliesAlive = (battleResult.teamAResult || []).filter((h) => (h.hpLeft ?? h.maxHp) > 0).length;

  return { rounds, damageDealt, crits, alliesAlive, alliesTotal };
}

export function outcomeModeLabel(mode, floor, isBoss, extra) {
  if (mode === 'pvp') return 'Арена PvP';
  if (mode === 'tower') return floor ? `Башня · этаж ${floor}` : 'Башня';
  if (mode === 'territory') {
    const resNames = { gold: 'золото', wood: 'дерево', stone: 'камень', iron: 'руда' };
    const res = resNames[extra?.resType] || 'ресурсы';
    return extra?.guardName ? `Территория · ${extra.guardName}` : `Территория · ${res}`;
  }
  if (floor) return isBoss ? `Босс · этаж ${floor}` : `Подземелье · этаж ${floor}`;
  return 'Бой';
}

/** Урон по героям команды A из лога боя */
export function computeHeroDamageStats(battleResult) {
  if (!battleResult?.log?.length) return [];

  const allies = battleResult.teamAResult || [];
  // Key each row by the unit's unique combatantId so two allies that share a
  // name (mirror matches, bot enemies) keep separate rows. Fall back to name
  // for older results that predate combatantId.
  const keyOf = (h) => h.combatantId || h.name;
  const rowsByKey = Object.fromEntries(allies.map((h) => [keyOf(h), {
    name: h.name,
    templateId: h.templateId,
    combatantId: h.combatantId || null,
    damage: 0,
    crits: 0,
    hits: 0,
    hpLeft: h.hpLeft ?? 0,
    maxHp: h.maxHp ?? 1,
  }]));

  // Name → row key, but only for unambiguous (unique) names, used as a fallback
  // when a log entry carries no attackerId (older logs).
  const nameCounts = {};
  allies.forEach((h) => { nameCounts[h.name] = (nameCounts[h.name] || 0) + 1; });
  const nameToKey = new Map();
  allies.forEach((h) => { if (nameCounts[h.name] === 1) nameToKey.set(h.name, keyOf(h)); });

  const resolveKey = (e) => {
    if (e.attackerId && rowsByKey[e.attackerId]) return e.attackerId;
    if (nameToKey.has(e.attacker)) return nameToKey.get(e.attacker);
    return null;
  };

  for (const e of battleResult.log) {
    // With side info present, only count team A attackers; older logs rely on
    // the name-based key resolution below.
    if (e.attackerSide && e.attackerSide !== 'A') continue;
    const key = resolveKey(e);
    if (!key) continue;
    if (e.kind === 'heal' || e.kind === 'dodge' || e.kind === 'skip') continue;
    if ((e.damage || 0) <= 0) continue;
    rowsByKey[key].damage += e.damage;
    rowsByKey[key].hits += 1;
    if (e.kind === 'crit') rowsByKey[key].crits += 1;
  }

  const rows = Object.values(rowsByKey).sort((a, b) => b.damage - a.damage);
  if (rows.length && rows[0].damage > 0) rows[0].isMvp = true;
  return rows;
}

/** Сколько % HP осталось у врагов */
export function enemyHpLeftPct(battleResult) {
  const enemies = battleResult?.teamBResult || [];
  const left = enemies.reduce((s, h) => s + (h.hpLeft ?? 0), 0);
  const max = enemies.reduce((s, h) => s + (h.maxHp ?? 0), 0);
  if (max <= 0) return 0;
  return Math.round((left / max) * 100);
}

/** Сколько % урона нанесли врагам за бой */
export function damageDealtPct(battleResult) {
  const enemies = battleResult?.teamBResult || [];
  const max = enemies.reduce((s, h) => s + (h.maxHp ?? 0), 0);
  const left = enemies.reduce((s, h) => s + (h.hpLeft ?? 0), 0);
  if (max <= 0) return 0;
  return Math.round(((max - left) / max) * 100);
}

/** Контекстная подсказка при поражении */
export function buildLossHint(battleResult, context = {}) {
  if (!battleResult || battleResult.winner === 'A' || battleResult.winner === 'draw') return null;

  const dealtPct = damageDealtPct(battleResult);
  const enemyLeft = enemyHpLeftPct(battleResult);
  const stats = computeBattleStats(battleResult);
  const mode = context.mode;
  const floor = context.floor;

  if (mode === 'tower' && floor) {
    if (dealtPct >= 70) {
      return `Босс этажа ${floor} почти повержен (${enemyLeft}% HP осталось) — прокачай уровень или экипировку.`;
    }
    if (dealtPct >= 40) {
      return `На этаже ${floor} не хватило урона (${dealtPct}% по боссу) — усиль отряд или добавь синергию классов.`;
    }
    return `Этаж ${floor} слишком силён — повысь уровень героев, казарму или исследования боя.`;
  }

  if (mode === 'pvp') {
    return 'Соперник оказался сильнее — улучши экипировку и подбери синергию отряда.';
  }

  if (dealtPct >= 60) {
    return `Почти победа (${enemyLeft}% HP у врагов) — усиль защиту или добавь лечение в отряд.`;
  }

  if (stats.alliesAlive === 0 && stats.rounds <= 5) {
    return 'Враги слишком быстро разбили отряд — добавь танка или подними выносливость.';
  }

  return 'Укрепи отряд и попробуй снова — награда только за победу.';
}

/** Строки вкладов мощи отряда (до боя) */
export function teamPowerLayerRows(snapshot) {
  if (!snapshot?.power) return [];
  const { power, deltas = {} } = snapshot;
  return [
    { key: 'base', label: 'База героев', value: power.base, delta: null },
    { key: 'buildings', label: 'Здания и исследования', value: power.afterBuildings, delta: deltas.buildings },
    { key: 'equipment', label: 'Экипировка лорда', value: power.afterEquipment, delta: deltas.equipment },
    { key: 'synergy', label: 'Синергия отряда', value: power.final, delta: deltas.synergy },
  ];
}

/** Краткие метрики вклада стороны в бой */
export function combatSideMetricRows(sideStats, fmt) {
  if (!sideStats) return [];
  const rows = [
    { key: 'direct', label: 'Прямой урон', value: sideStats.directDamage, icon: '⚔️' },
    { key: 'dot', label: 'Урон от статусов', value: sideStats.dotDamage, icon: '🔥' },
    { key: 'heal', label: 'Исцеление', value: sideStats.healing, icon: '💚' },
    { key: 'crits', label: 'Криты', value: sideStats.crits, icon: '💥', format: 'count' },
    { key: 'dodges', label: 'Уклонения', value: sideStats.dodges, icon: '💨', format: 'count' },
    { key: 'statusTicks', label: 'Тики статусов', value: sideStats.statusTicks, icon: '✨', format: 'count' },
  ];
  return rows
    .filter((r) => (r.format === 'count' ? r.value > 0 : r.value > 0))
    .map((r) => ({
      ...r,
      display: r.format === 'count' ? String(r.value) : fmt(r.value),
    }));
}
