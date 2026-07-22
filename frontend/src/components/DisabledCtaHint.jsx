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

const fallbackT = (key) => key;

export function pveFightDisabledReason({ selectedCount, selectedFloor, maxUnlocked, battleId, previewLoading, t = fallbackT }) {
  if (selectedCount === 0) return t('cta.pvePickHero');
  if (selectedFloor > maxUnlocked) return t('cta.passFloorFirst', { n: maxUnlocked });
  if (previewLoading) return t('cta.loadingEnemy');
  if (!battleId) return t('cta.waitEnemy');
  return null;
}

export function wavesDisabledReason({ selectedCount, t = fallbackT }) {
  if (selectedCount === 0) return t('cta.wavesPickHeroes');
  return null;
}

export function pvpFightDisabledReason({ selectedCount, arenaEnergy, pvpSessionId, previewLoading, t = fallbackT }) {
  if (selectedCount === 0) return t('cta.pvpPickSquad');
  if (arenaEnergy === 0) return t('cta.pvpNoEnergy');
  if (previewLoading) return t('cta.searchingOpponent');
  if (!pvpSessionId) return t('cta.waitOpponent');
  return null;
}

export function towerFightDisabledReason({ selectedCount, battleId, previewLoading, t = fallbackT }) {
  if (selectedCount === 0) return t('cta.towerPickHeroes');
  if (previewLoading) return t('cta.loadingFloor');
  if (!battleId) return t('cta.waitFloor');
  return null;
}

export function altarSummonDisabledReason({ busy, canAfford, count, t = fallbackT }) {
  if (busy) return t('cta.summonInProgress');
  if (!canAfford) return count === 10 ? t('cta.needCardsCrystalsX10') : t('cta.needCardsCrystals');
  return null;
}

export function altarGoldSummonDisabledReason({ busy, canAfford, count, t = fallbackT }) {
  if (busy) return t('cta.summonInProgress');
  if (!canAfford) return count === 10 ? t('cta.needGoldX10') : t('cta.needGold');
  return null;
}
