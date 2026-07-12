import { STATUS_META } from './battleEffects';

const ACTION_LABELS = {
  attack: 'автоатака',
  power: 'навык I',
  aoe: 'навык II',
  support: 'поддержка',
  ultimate: 'ультимейт',
  heal: 'исцеление',
  skip: 'пропуск хода',
};

const KIND_LABELS = {
  attack: 'удар',
  power: 'навык I',
  aoe: 'AoE',
  ultimate: 'ультимейт',
  heal: 'исцеление',
  dodge: 'промах',
  crit: 'крит',
  skip: 'пропуск',
};

export function actionLabel(entry) {
  if (entry.actionType && ACTION_LABELS[entry.actionType]) {
    return ACTION_LABELS[entry.actionType];
  }
  if (entry.kind && KIND_LABELS[entry.kind]) {
    return KIND_LABELS[entry.kind];
  }
  return 'действие';
}

export function statusText(entry) {
  if (!entry.statusApply) return '';
  const meta = STATUS_META[entry.statusApply];
  const label = meta?.label || entry.statusApply;
  const dur = entry.statusDuration ? ` (${entry.statusDuration} ход.)` : '';
  return `${meta?.icon || '✨'} ${label}${dur}`;
}

export function formatBattleLogEntry(entry) {
  const round = `[Раунд ${entry.round}]`;
  const attacker = entry.attacker;
  const target = entry.target;

  if (entry.kind === 'skip') {
    const st = statusText(entry);
    return `${round} ${attacker} не может действовать${st ? ` · ${st}` : ''}`;
  }

  if (entry.kind === 'heal' || entry.actionType === 'support') {
    const skill = entry.skillName ? `«${entry.skillName}»` : 'исцеление';
    const hp = entry.targetHpLeft != null ? ` · HP ${entry.targetHpLeft}` : '';
    return `${round} ${attacker} использует ${skill} → ${target}: +${Math.abs(entry.damage)} HP${hp}`;
  }

  if (entry.kind === 'regen') {
    const hp = entry.targetHpLeft != null ? ` · HP ${entry.targetHpLeft}` : '';
    return `${round} ${attacker} восстанавливает +${Math.abs(entry.damage)} HP${hp}`;
  }

  if (entry.kind === 'dot') {
    const hp = entry.targetHpLeft != null ? ` · HP ${entry.targetHpLeft}` : '';
    const st = statusText(entry);
    return `${round} ${attacker} получает ${Math.abs(entry.damage)} урона от эффекта${st ? ` (${st})` : ''}${hp}`;
  }

  if (entry.kind === 'buff') {
    const skill = entry.skillName ? `«${entry.skillName}»` : 'усиление';
    const st = statusText(entry);
    const tgt = target && target !== attacker ? ` → ${target}` : '';
    return `${round} ${attacker} применяет ${skill}${tgt}${st ? ` · ${st}` : ''}`;
  }

  if (entry.kind === 'reflect' || entry.actionType === 'thorns') {
    const hp = entry.targetHpLeft != null ? ` · HP ${entry.targetHpLeft}` : '';
    return `${round} ${attacker} отражает ${entry.damage} урона → ${target}${hp}`;
  }

  if (entry.kind === 'dodge') {
    const via = entry.skillName
      ? ` навыком «${entry.skillName}»`
      : entry.actionType === 'power' ? ' усиленной атакой'
      : entry.actionType === 'ultimate' ? ' ультимейтом'
      : entry.actionType === 'aoe' ? ' AoE-навыком'
      : '';
    return `${round} ${attacker} атакует ${target}${via} — промах!`;
  }

  const skillPart = entry.skillName
    ? `использует «${entry.skillName}» (${actionLabel(entry)})`
    : entry.actionType === 'attack' && entry.skillName === 'Доп. удар'
      ? 'наносит дополнительный удар'
      : 'атакует';

  const dmgKind = entry.kind === 'crit' ? 'критический урон' : 'урон';
  const counter = entry.isCounter ? ' · эффективно!' : '';
  const st = statusText(entry);
  const hp = entry.targetHpLeft != null ? ` · HP ${entry.targetHpLeft}` : '';

  if (entry.actionType === 'aoe' && entry.skillName) {
    return `${round} ${attacker} ${skillPart} → ${target}: ${dmgKind} ${entry.damage}${counter}${hp}${st ? ` · ${st}` : ''}`;
  }

  return `${round} ${attacker} ${skillPart} → ${target}: ${dmgKind} ${entry.damage}${counter}${hp}${st ? ` · ${st}` : ''}`;
}

export function battleLogRowClass(entry) {
  if (entry.kind === 'heal' || entry.actionType === 'support') return 'battle-log-row--heal';
  if (entry.kind === 'dodge') return 'battle-log-row--dodge';
  if (entry.kind === 'skip') return 'battle-log-row--skip';
  if (entry.kind === 'crit' || entry.actionType === 'ultimate') return 'battle-log-row--crit';
  if (entry.actionType === 'aoe') return 'battle-log-row--aoe';
  if (entry.actionType === 'power') return 'battle-log-row--power';
  return 'battle-log-row--hit';
}

export function battleLogDamageText(entry) {
  if (entry.kind === 'dodge') return 'промах';
  if (entry.kind === 'heal') return `+${Math.abs(entry.damage)}`;
  if (entry.kind === 'skip') return '—';
  const prefix = entry.kind === 'crit' ? '💥 ' : entry.isCounter ? '🪨 ' : '';
  return `${prefix}-${entry.damage}`;
}
