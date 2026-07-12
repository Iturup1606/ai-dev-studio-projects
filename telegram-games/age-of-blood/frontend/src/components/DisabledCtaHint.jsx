import React from 'react';
import './DisabledCtaHint.css';

/**
 * Подсказка под неактивной кнопкой — объясняет, что нужно сделать.
 */
export default function DisabledCtaHint({ reason, className = '' }) {
  if (!reason) return null;
  return (
    <p className={`disabled-cta-hint ${className}`.trim()} role="status">
      {reason}
    </p>
  );
}

export function pveFightDisabledReason({ selectedCount, selectedFloor, maxUnlocked, battleId, previewLoading }) {
  if (selectedCount === 0) return 'Выбери хотя бы одного героя в отряд';
  if (selectedFloor > maxUnlocked) return `Сначала пройди этаж ${maxUnlocked}`;
  if (previewLoading) return 'Загружаем противника…';
  if (!battleId) return 'Подожди загрузку противника';
  return null;
}

export function wavesDisabledReason({ selectedCount }) {
  if (selectedCount === 0) return 'Выбери героев для волн';
  return null;
}

export function pvpFightDisabledReason({ selectedCount, arenaEnergy, pvpSessionId, previewLoading }) {
  if (selectedCount === 0) return 'Выбери отряд для арены';
  if (arenaEnergy === 0) return 'Нет энергии арены — подожди восстановления';
  if (previewLoading) return 'Ищем соперника…';
  if (!pvpSessionId) return 'Подожди загрузку соперника';
  return null;
}

export function towerFightDisabledReason({ selectedCount, battleId, previewLoading }) {
  if (selectedCount === 0) return 'Выбери героев для боя';
  if (previewLoading) return 'Загружаем этаж…';
  if (!battleId) return 'Подожди загрузку этажа';
  return null;
}

export function altarSummonDisabledReason({ busy, canAfford, count }) {
  if (busy) return 'Призыв в процессе…';
  if (!canAfford) return count === 10 ? 'Не хватает карт или алмазов на ×10' : 'Не хватает карт или алмазов';
  return null;
}

export function altarGoldSummonDisabledReason({ busy, canAfford, count }) {
  if (busy) return 'Призыв в процессе…';
  if (!canAfford) return count === 10 ? 'Не хватает золота на ×10' : 'Не хватает золота';
  return null;
}
