import { STATUS_META } from './battleEffects';

const ACTION_KEYS = new Set(['attack', 'power', 'aoe', 'support', 'ultimate', 'heal', 'skip']);
const KIND_KEYS = new Set(['attack', 'power', 'aoe', 'ultimate', 'heal', 'dodge', 'crit', 'skip']);

/** Identity fallback so callers without a translator still work (returns the key). */
const IDENT = (k) => k;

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

export function formatBattleLogEntry(entry, t = IDENT) {
  const round = t('battleLog.round', { n: entry.round });
  const attacker = entry.attacker;
  const target = entry.target;
  const hp = entry.targetHpLeft != null ? ` · HP ${entry.targetHpLeft}` : '';

  if (entry.kind === 'skip') {
    const stRaw = statusText(entry, t);
    return t('battleLog.skipLine', { round, attacker, st: stRaw ? ` · ${stRaw}` : '' });
  }

  if (entry.kind === 'heal' || entry.actionType === 'support') {
    const skill = entry.skillName ? `«${entry.skillName}»` : t('battleLog.healWord');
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
    const skill = entry.skillName ? `«${entry.skillName}»` : t('battleLog.buffWord');
    const stRaw = statusText(entry, t);
    const tgt = target && target !== attacker ? ` → ${target}` : '';
    return t('battleLog.buffLine', { round, attacker, skill, tgt, st: stRaw ? ` · ${stRaw}` : '' });
  }

  if (entry.kind === 'reflect' || entry.actionType === 'thorns') {
    return t('battleLog.reflectLine', { round, attacker, amount: entry.damage, target, hp });
  }

  if (entry.kind === 'dodge') {
    const via = entry.skillName
      ? t('battleLog.viaSkill', { skill: entry.skillName })
      : entry.actionType === 'power' ? t('battleLog.viaPower')
      : entry.actionType === 'ultimate' ? t('battleLog.viaUltimate')
      : entry.actionType === 'aoe' ? t('battleLog.viaAoe')
      : '';
    return t('battleLog.dodgeLine', { round, attacker, target, via });
  }

  const skillPart = entry.skillName
    ? t('battleLog.usesSkill', { skill: entry.skillName, action: actionLabel(entry, t) })
    : entry.actionType === 'attack' && entry.skillName === 'Доп. удар'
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

export function battleLogRowClass(entry) {
  if (entry.kind === 'heal' || entry.kind === 'regen' || entry.actionType === 'support') return 'battle-log-row--heal';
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
