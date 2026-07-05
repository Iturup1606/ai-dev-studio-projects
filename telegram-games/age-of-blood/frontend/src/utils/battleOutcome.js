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
  const allyNames = new Set((battleResult.teamAResult || []).map((h) => h.name));
  const rounds = log.reduce((max, e) => Math.max(max, e.round || 0), 0);

  let damageDealt = 0;
  let crits = 0;
  for (const e of log) {
    if (!allyNames.has(e.attacker)) continue;
    if (e.kind === 'heal' || e.kind === 'dodge' || e.kind === 'skip') continue;
    if ((e.damage || 0) > 0) damageDealt += e.damage;
    if (e.kind === 'crit') crits += 1;
  }

  const alliesTotal = (battleResult.teamAResult || []).length;
  const alliesAlive = (battleResult.teamAResult || []).filter((h) => (h.hpLeft ?? h.maxHp) > 0).length;

  return { rounds, damageDealt, crits, alliesAlive, alliesTotal };
}

export function outcomeModeLabel(mode, floor, isBoss) {
  if (mode === 'pvp') return 'Арена PvP';
  if (mode === 'tower') return floor ? `Башня · этаж ${floor}` : 'Башня';
  if (floor) return isBoss ? `Босс · этаж ${floor}` : `Подземелье · этаж ${floor}`;
  return 'Бой';
}
