/**
 * Форматирование итога боя (этап 3 — combat polish).
 */
import { heroDisplayName } from './heroName';

export const BATTLE_RESOURCE_META = [
  { key: 'gold', icon: '🪙', label: 'Золото', labelKey: 'battleReward.gold' },
  { key: 'wood', icon: '🪵', label: 'Древесина', labelKey: 'battleReward.wood' },
  { key: 'stone', icon: '🪨', label: 'Камень', labelKey: 'battleReward.stone' },
  // 2.0.21 (жалоба владельца: «в подземелье в наградах древесина и камень, но
  // нет железа»). Железо подземелье начисляло всегда — наравне с деревом и
  // камнем, — но в этом списке его не было, и экран о нём молчал. Награда
  // приходила, игрок её не видел: ровно тот случай, когда интерфейс врёт не
  // числом, а умолчанием.
  { key: 'iron', icon: '⛏️', label: 'Железо', labelKey: 'battleReward.iron' },
  { key: 'crystals', icon: '💎', label: 'Алмазы', labelKey: 'battleReward.crystals' },
  { key: 'heroDust', icon: '✨', label: 'Пыль героя', labelKey: 'battleReward.heroDust' },
  { key: 'summonCards', icon: '🃏', label: 'Карты призыва', labelKey: 'battleReward.summonCards' },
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
    // DoT/реген — self-записи тиков (attacker === жертва), а не «нанесённый урон»
    if (e.kind === 'heal' || e.kind === 'dodge' || e.kind === 'skip'
      || e.kind === 'dot' || e.kind === 'regen' || e.kind === 'buff') continue;
    if ((e.damage || 0) > 0) damageDealt += e.damage;
    if (e.kind === 'crit') crits += 1;
  }

  const alliesTotal = (battleResult.teamAResult || []).length;
  const alliesAlive = (battleResult.teamAResult || []).filter((h) => (h.hpLeft ?? h.maxHp) > 0).length;

  return { rounds, damageDealt, crits, alliesAlive, alliesTotal };
}

export function outcomeModeLabel(mode, floor, isBoss, extra, t) {
  if (mode === 'pvp') return t('battleReport.modePvp');
  if (mode === 'worldBoss') return extra?.bossName || t('battleReport.modeWorldBoss');
  if (mode === 'tower') return floor ? t('battleReport.modeTowerFloor', { floor }) : t('battleReport.modeTower');
  if (mode === 'territory') {
    const res = ['gold', 'wood', 'stone', 'iron'].includes(extra?.resType)
      ? t(`battleReport.res.${extra.resType}`)
      : t('battleReport.res.default');
    return extra?.guardName
      // guardNameKey — ключ i18n имени стража (territory.guard.*, 1.8.2).
      ? t('battleReport.modeTerritoryGuard', { guard: extra?.guardNameKey ? t(extra.guardNameKey) : extra.guardName })
      : t('battleReport.modeTerritoryRes', { res });
  }
  if (floor) return isBoss ? t('battleReport.modeBossFloor', { floor }) : t('battleReport.modeDungeonFloor', { floor });
  return t('battleReport.modeBattle');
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
    // 1.9.50: счётчик боя. Урон — не единственный вклад: танк ценен тем,
    // сколько ПРИНЯЛ на себя, лекарь — сколько вернул. Показывать только урон
    // значит подталкивать игроков выбрасывать танков и хилов.
    taken: 0,
    healed: 0,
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

  // Цель события: нужна, чтобы посчитать полученный урон и лечение.
  const resolveTargetKey = (e) => {
    if (e.targetId && rowsByKey[e.targetId]) return e.targetId;
    if (nameToKey.has(e.target)) return nameToKey.get(e.target);
    return null;
  };

  /**
   * Сколько вылечила эта запись.
   *
   * 1.9.66. Движок пишет лечение ОТРИЦАТЕЛЬНЫМ уроном (kind:'heal',
   * damage:-22279), а разбор брал только положительные числа — поэтому в отчёте
   * у лекаря всегда стоял ноль. Жалоба игрока: «единственная легендарная
   * лекарка вообще не лечит». Лечила она исправно, врал счётчик.
   */
  const healOf = (e) => {
    if (e.kind !== 'heal' && e.kind !== 'regen') return 0;
    const explicit = Number(e.heal ?? e.healed ?? 0) || 0;
    if (explicit > 0) return explicit;
    return Math.abs(Number(e.damage) || 0);
  };

  for (const e of battleResult.log) {
    const healed = healOf(e);

    // Полученный урон считаем по ЦЕЛИ — независимо от того, кто бил.
    const tKey = (!e.targetSide || e.targetSide === 'A') ? resolveTargetKey(e) : null;
    if (tKey) {
      const amount = Number(e.damage) || 0;
      if (amount > 0 && e.kind !== 'heal' && e.kind !== 'regen') rowsByKey[tKey].taken += amount;
    }

    // А вот ЛЕЧЕНИЕ пишем тому, КТО ЛЕЧИЛ: смысл колонки — «сколько вернул
    // лекарь», а не «сколько мне налили». Раньше оно уходило в строку цели, и
    // лекарь в своей же строке видел ноль.
    if (healed > 0) {
      const healerKey = (!e.attackerSide || e.attackerSide === 'A') ? resolveKey(e) : null;
      if (healerKey) rowsByKey[healerKey].healed += healed;
    }

    // With side info present, only count team A attackers; older logs rely on
    // the name-based key resolution below.
    if (e.attackerSide && e.attackerSide !== 'A') continue;
    const key = resolveKey(e);
    if (!key) continue;
    // Self-записи тиков (attacker === жертва) — не «урон героя»
    if (e.kind === 'heal' || e.kind === 'dodge' || e.kind === 'skip'
      || e.kind === 'dot' || e.kind === 'regen' || e.kind === 'buff') continue;
    if ((e.damage || 0) <= 0) continue;
    rowsByKey[key].damage += e.damage;
    rowsByKey[key].hits += 1;
    if (e.kind === 'crit') rowsByKey[key].crits += 1;
  }

  const rows = Object.values(rowsByKey).sort((a, b) => b.damage - a.damage);
  if (rows.length && rows[0].damage > 0) rows[0].isMvp = true;
  // Доля от урона ОТРЯДА — именно она отвечает на вопрос «кто тащит».
  const totalDamage = rows.reduce((sum, r) => sum + r.damage, 0);
  rows.forEach((r) => { r.damagePct = totalDamage > 0 ? Math.round((r.damage / totalDamage) * 100) : 0; });
  return rows;
}

/** Итог по отряду за бой — шапка счётчика. */
export function squadBattleTotals(rows) {
  const list = rows || [];
  return {
    damage: list.reduce((s, r) => s + (r.damage || 0), 0),
    taken: list.reduce((s, r) => s + (r.taken || 0), 0),
    healed: list.reduce((s, r) => s + (r.healed || 0), 0),
  };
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
export function buildLossHint(battleResult, context = {}, t) {
  if (!battleResult || battleResult.winner === 'A' || battleResult.winner === 'draw') return null;

  const dealtPct = damageDealtPct(battleResult);
  const enemyLeft = enemyHpLeftPct(battleResult);
  const stats = computeBattleStats(battleResult);
  const mode = context.mode;
  const floor = context.floor;

  if (mode === 'tower' && floor) {
    if (dealtPct >= 70) {
      return t('battleReport.lossTowerNearWin', { floor, left: enemyLeft });
    }
    if (dealtPct >= 40) {
      return t('battleReport.lossTowerMidDamage', { floor, pct: dealtPct });
    }
    return t('battleReport.lossTowerTooStrong', { floor });
  }

  if (mode === 'pvp') {
    return t('battleReport.lossPvp');
  }

  if (dealtPct >= 60) {
    return t('battleReport.lossNearWin', { left: enemyLeft });
  }

  if (stats.alliesAlive === 0 && stats.rounds <= 5) {
    return t('battleReport.lossFast');
  }

  return t('battleReport.lossGeneric');
}

/**
 * Разбор поражения: до трёх КОНКРЕТНЫХ причин вместо одной общей фразы.
 *
 * Экран проигрыша обязан отвечать на вопрос «что чинить». Одна строка
 * «противник оказался сильнее» его не отвечает — игрок уходит с ощущением,
 * что бой решил генератор случайных чисел. Все причины ниже считаются из уже
 * имеющихся данных (лог боя + combatReport), новых полей с сервера не нужно.
 *
 * @returns {{ key: string, icon: string, head: string, body: string }[]}
 */
export function buildLossReasons(battleResult, context = {}, t, fmt = (n) => String(n)) {
  if (!battleResult || battleResult.winner === 'A' || battleResult.winner === 'draw') return [];

  const reasons = [];
  const stats = computeBattleStats(battleResult);
  const dealtPct = damageDealtPct(battleResult);
  const enemyLeft = enemyHpLeftPct(battleResult);
  const log = battleResult.log || [];
  const allies = battleResult.teamAResult || [];

  // 1. Разрыв в силе. Берём боевую оценку сторон — ту же, что показана в
  //    разборе выше, чтобы цифры на одном экране не спорили друг с другом.
  const powerA = context.combatReport?.powerA || battleResult.powerA || 0;
  const powerB = context.combatReport?.powerB || battleResult.powerB || 0;
  if (powerA > 0 && powerB > powerA * 1.08) {
    reasons.push({
      key: 'power',
      icon: '⚖️',
      head: t('battleReport.reasonPowerHead'),
      body: t('battleReport.reasonPowerBody', {
        mine: fmt(Math.round(powerA)),
        foe: fmt(Math.round(powerB)),
        pct: Math.round(((powerB - powerA) / powerA) * 100),
      }),
    });
  }

  // 2. Кто выбыл первым и когда. Смерть — первая запись, где союзник ушёл в
  //    ноль; роль важнее имени: без лекаря бой разваливается иначе, чем без
  //    бойца, и совет игроку разный.
  const fallen = log.find((e) => e.targetSide === 'A' && (e.targetHpLeft ?? 1) <= 0);
  if (fallen && stats.rounds > 0) {
    const hero = allies.find((h) => h.combatantId === fallen.targetId)
      || allies.find((h) => h.name === fallen.target);
    const round = fallen.round || 1;
    const roundsLeft = Math.max(0, stats.rounds - round);
    const isHealer = hero?.role === 'healer' || hero?.role === 'support';
    // Ранняя потеря — та, после которой бой ещё шёл: иначе это не причина
    // поражения, а просто его последний кадр.
    if (roundsLeft >= 2) {
      reasons.push({
        key: 'fallen',
        icon: isHealer ? '🩸' : '🪦',
        head: t(isHealer ? 'battleReport.reasonHealerHead' : 'battleReport.reasonFallenHead', {
          name: hero ? heroDisplayName(t, hero, fallen.target) : fallen.target,
          round,
        }),
        body: t(isHealer ? 'battleReport.reasonHealerBody' : 'battleReport.reasonFallenBody', {
          rounds: roundsLeft,
        }),
      });
    }
  }

  // 3. Насколько не хватило. Либо «чуть-чуть» (и тогда решают мелочи), либо
  //    «отряд не пробивает» — это два разных совета, а не оттенки одного.
  if (dealtPct >= 60) {
    reasons.push({
      key: 'near',
      icon: '⏱️',
      head: t('battleReport.reasonNearHead'),
      body: t('battleReport.reasonNearBody', { left: enemyLeft, rounds: stats.rounds }),
    });
    // rounds >= 1 обязательно: без лога счётчик раундов равен нулю, и совет
    // выродился бы в «отряд пал за 0 раундов».
  } else if (stats.rounds >= 1 && stats.rounds <= 5 && stats.alliesAlive === 0) {
    reasons.push({
      key: 'fast',
      icon: '💀',
      head: t('battleReport.reasonFastHead', { rounds: stats.rounds }),
      body: t('battleReport.reasonFastBody'),
    });
  } else if (dealtPct > 0 && dealtPct < 40) {
    reasons.push({
      key: 'wall',
      icon: '🛡️',
      head: t('battleReport.reasonWallHead'),
      body: t('battleReport.reasonWallBody', { pct: dealtPct }),
    });
  }

  return reasons.slice(0, 3);
}

/** Строки вкладов мощи отряда (до боя) */
export function teamPowerLayerRows(snapshot) {
  if (!snapshot?.power) return [];
  const { power, deltas = {} } = snapshot;
  return [
    { key: 'base', label: 'База героев', labelKey: 'battleReport.layerBase', value: power.base, delta: null },
    { key: 'buildings', label: 'Здания и исследования', labelKey: 'battleReport.layerBuildings', value: power.afterBuildings, delta: deltas.buildings },
    { key: 'equipment', label: 'Экипировка героев', labelKey: 'battleReport.layerEquipment', value: power.afterEquipment, delta: deltas.equipment },
    { key: 'synergy', label: 'Синергия отряда', labelKey: 'battleReport.layerSynergy', value: power.final, delta: deltas.synergy },
  ];
}

/** Краткие метрики вклада стороны в бой */
export function combatSideMetricRows(sideStats, fmt) {
  if (!sideStats) return [];
  const rows = [
    { key: 'direct', label: 'Прямой урон', labelKey: 'battleReport.metricDirect', value: sideStats.directDamage, icon: '⚔️' },
    { key: 'dot', label: 'Урон от статусов', labelKey: 'battleReport.metricDot', value: sideStats.dotDamage, icon: '🔥' },
    { key: 'heal', label: 'Исцеление', labelKey: 'battleReport.metricHeal', value: sideStats.healing, icon: '💚' },
    { key: 'crits', label: 'Криты', labelKey: 'battleReport.metricCrits', value: sideStats.crits, icon: '💥', format: 'count' },
    { key: 'dodges', label: 'Уклонения', labelKey: 'battleReport.metricDodges', value: sideStats.dodges, icon: '💨', format: 'count' },
    { key: 'statusTicks', label: 'Тики статусов', labelKey: 'battleReport.metricStatusTicks', value: sideStats.statusTicks, icon: '✨', format: 'count' },
  ];
  return rows
    .filter((r) => (r.format === 'count' ? r.value > 0 : r.value > 0))
    .map((r) => ({
      ...r,
      display: r.format === 'count' ? String(r.value) : fmt(r.value),
    }));
}
