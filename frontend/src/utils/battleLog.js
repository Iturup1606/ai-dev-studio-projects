import { STATUS_META } from './battleEffects';

const ACTION_KEYS = new Set(['attack', 'power', 'aoe', 'support', 'ultimate', 'heal', 'skip']);
const KIND_KEYS = new Set(['attack', 'power', 'aoe', 'ultimate', 'heal', 'dodge', 'crit', 'skip']);

/** Identity fallback so callers without a translator still work (returns the key). */
const IDENT = (k) => k;

// «Доп. удар» — сентинел доп. атаки из combat-engine (на нём завязаны
// BattleScene/battleVfxMap, строку не локализуем на бэке).
const EXTRA_HIT_SENTINEL = 'Доп. удар';

/**
 * Отображаемое имя скилла записи лога: сначала ключ i18n с бэка
 * (монстры/боссы, 1.8.2), затем сентинел доп. удара, иначе — строка как есть
 * (герои уже отдают английские имена скилов).
 */
export function entrySkillName(entry, t = IDENT) {
  if (!entry?.skillName) return '';
  if (entry.skillNameKey) {
    const s = t(entry.skillNameKey);
    if (s !== entry.skillNameKey) return s;
  }
  if (entry.skillName === EXTRA_HIT_SENTINEL) return t('battleLog.extraHit');
  return entry.skillName;
}

export function actionLabel(entry, t = IDENT) {
  if (entry.actionType && ACTION_KEYS.has(entry.actionType)) {
    return t(`battleLog.action.${entry.actionType}`);
  }
  if (entry.kind && KIND_KEYS.has(entry.kind)) {
    return t(`battleLog.kind.${entry.kind}`);
  }
  return t('battleLog.actionDefault');
}

export function statusText(entry, t = IDENT) {
  if (!entry.statusApply) return '';
  const meta = STATUS_META[entry.statusApply];
  const label = meta?.labelKey ? t(meta.labelKey) : (meta?.label || entry.statusApply);
  const dur = entry.statusDuration ? t('battleLog.statusDur', { n: entry.statusDuration }) : '';
  return `${meta?.icon || '✨'} ${label}${dur}`;
}

export function formatBattleLogEntry(entry, t = IDENT, resolveName) {
  // resolveName(name, combatantId) — опциональный резолвер имён юнитов
  // (монстры/боссы/стражи приходят с nameKey в teamAResult/teamBResult).
  const rn = typeof resolveName === 'function' ? resolveName : (name) => name;
  const round = t('battleLog.round', { n: entry.round });
  const attacker = rn(entry.attacker, entry.attackerId);
  const target = rn(entry.target, entry.targetId);
  const hp = entry.targetHpLeft != null ? ` · HP ${entry.targetHpLeft}` : '';

  if (entry.kind === 'skip') {
    const stRaw = statusText(entry, t);
    return t('battleLog.skipLine', { round, attacker, st: stRaw ? ` · ${stRaw}` : '' });
  }

  if (entry.kind === 'heal' || entry.actionType === 'support') {
    const skill = entry.skillName ? `«${entrySkillName(entry, t)}»` : t('battleLog.healWord');
    return t('battleLog.healLine', { round, attacker, skill, target, amount: Math.abs(entry.damage), hp });
  }

  if (entry.kind === 'regen') {
    return t('battleLog.regenLine', { round, attacker, amount: Math.abs(entry.damage), hp });
  }

  if (entry.kind === 'dot') {
    const stRaw = statusText(entry, t);
    return t('battleLog.dotLine', { round, attacker, amount: Math.abs(entry.damage), st: stRaw ? ` (${stRaw})` : '', hp });
  }

  if (entry.kind === 'buff') {
    const skill = entry.skillName ? `«${entrySkillName(entry, t)}»` : t('battleLog.buffWord');
    const stRaw = statusText(entry, t);
    const tgt = target && target !== attacker ? ` → ${target}` : '';
    return t('battleLog.buffLine', { round, attacker, skill, tgt, st: stRaw ? ` · ${stRaw}` : '' });
  }

  if (entry.kind === 'reflect' || entry.actionType === 'thorns') {
    return t('battleLog.reflectLine', { round, attacker, amount: entry.damage, target, hp });
  }

  if (entry.kind === 'dodge') {
    const via = entry.skillName
      ? t('battleLog.viaSkill', { skill: entrySkillName(entry, t) })
      : entry.actionType === 'power' ? t('battleLog.viaPower')
      : entry.actionType === 'ultimate' ? t('battleLog.viaUltimate')
      : entry.actionType === 'aoe' ? t('battleLog.viaAoe')
      : '';
    return t('battleLog.dodgeLine', { round, attacker, target, via });
  }

  const skillPart = entry.skillName && entry.skillName !== EXTRA_HIT_SENTINEL
    ? t('battleLog.usesSkill', { skill: entrySkillName(entry, t), action: actionLabel(entry, t) })
    : entry.actionType === 'attack' && entry.skillName === EXTRA_HIT_SENTINEL
      ? t('battleLog.extraHit')
      : t('battleLog.attacks');

  const dmgKind = entry.kind === 'crit' ? t('battleLog.dmgCrit') : t('battleLog.dmgNormal');
  const counter = entry.isCounter ? t('battleLog.counter') : '';
  const stRaw = statusText(entry, t);

  return t('battleLog.hitLine', {
    round, attacker, skillPart, target, dmgKind, amount: entry.damage,
    counter, hp, st: stRaw ? ` · ${stRaw}` : '',
  });
}

/**
 * Резолвер имён юнитов боя из teamAResult/teamBResult: у монстров/боссов/
 * стражей с бэка приходит nameKey (1.8.2) — переводим; прочие имена как есть.
 */
export function buildBattleNameResolver(battleResult, t = IDENT) {
  const byId = new Map();
  const byName = new Map();
  for (const u of [...(battleResult?.teamAResult || []), ...(battleResult?.teamBResult || [])]) {
    if (u?.combatantId) byId.set(u.combatantId, u);
    if (u?.name && !byName.has(u.name)) byName.set(u.name, u);
  }
  return (name, id) => {
    const u = (id && byId.get(id)) || byName.get(name);
    if (u?.nameKey) {
      const s = t(u.nameKey);
      if (s !== u.nameKey) return s;
    }
    return name;
  };
}

export function battleLogRowClass(entry) {  if (entry.kind === 'heal' || entry.kind === 'regen' || entry.actionType === 'support') return 'battle-log-row--heal';
  if (entry.kind === 'dodge') return 'battle-log-row--dodge';
  if (entry.kind === 'skip') return 'battle-log-row--skip';
  if (entry.kind === 'dot' || entry.kind === 'reflect') return 'battle-log-row--dot';
  if (entry.kind === 'crit' || entry.actionType === 'ultimate' || entry.isUltimate) return 'battle-log-row--crit';
  if (entry.actionType === 'aoe') return 'battle-log-row--aoe';
  if (entry.actionType === 'power') return 'battle-log-row--power';
  return 'battle-log-row--hit';
}

export function battleLogDamageText(entry, t = IDENT) {
  if (entry.kind === 'dodge') return t('battleLog.dmgDodge');
  // regen приходит с отрицательным damage — без фикса печаталось «--N» красным
  if (entry.kind === 'heal' || entry.kind === 'regen') return `+${Math.abs(entry.damage)}`;
  // У баффов/пропусков нет урона — «—» вместо «-0»
  if (entry.kind === 'skip' || entry.kind === 'buff') return '—';
  if (entry.kind === 'reflect') return `↺ -${entry.damage}`;
  const prefix = entry.kind === 'crit' ? '💥 ' : entry.isCounter ? '🪨 ' : '';
  return `${prefix}-${entry.damage}`;
}
