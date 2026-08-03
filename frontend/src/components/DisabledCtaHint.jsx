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

/**
 * Боевой отряд отправлен добывать ресурсы — воевать им нельзя (1.9.43).
 *
 * Жалоба игрока: «при нажатии на атаковать всплывает надпись, не могу
 * атаковать». Правило серверное и намеренное: отряд, стоящий на шахте, в бой
 * не идёт. Но экран боя об этом молчал — писал «Отряд готов к бою», кнопка
 * была активной, и отказ прилетал только ПОСЛЕ нажатия, вместе с потраченным
 * ожиданием. Причём сервер давно шлёт клиенту territorySquads: занятость была
 * известна заранее, её просто нигде не смотрели.
 *
 * Боевой — всегда отряд с индексом 0 (остальные два хранятся про запас и
 * становятся боевыми только через «сделать боевым»).
 *
 * @param territorySquads {Record<number,string>} — индекс отряда → ключ шахты
 * @param freeSquads {number[]} — индексы свободных непустых отрядов
 */
export function squadMiningReason({ territorySquads, freeSquads, t = fallbackT }) {
  if (!territorySquads) return null;
  const slot = territorySquads[0] ?? territorySquads['0'];
  if (!slot) return null;
  // Если запасной отряд уже собран — называем его номер. Общий совет «собери
  // другой отряд» бесполезен тому, у кого он давно собран и стоит без дела.
  const spare = (freeSquads || []).filter((i) => i !== 0);
  return spare.length
    ? t('cta.squadMiningSwitch', { n: spare.map((i) => i + 1).join(', ') })
    : t('cta.squadMining');
}

export function pveFightDisabledReason({ selectedCount, selectedFloor, maxUnlocked, battleId, previewLoading, territorySquads, freeSquads, t = fallbackT }) {
  const mining = squadMiningReason({ territorySquads, freeSquads, t });
  if (mining) return mining;
  if (selectedCount === 0) return t('cta.pvePickHero');
  if (selectedFloor > maxUnlocked) return t('cta.passFloorFirst', { n: maxUnlocked });
  if (previewLoading) return t('cta.loadingEnemy');
  if (!battleId) return t('cta.waitEnemy');
  return null;
}


export function pvpFightDisabledReason({ selectedCount, arenaEnergy, pvpSessionId, previewLoading, territorySquads, freeSquads, t = fallbackT }) {
  const mining = squadMiningReason({ territorySquads, freeSquads, t });
  if (mining) return mining;
  if (selectedCount === 0) return t('cta.pvpPickSquad');
  if (arenaEnergy === 0) return t('cta.pvpNoEnergy');
  if (previewLoading) return t('cta.searchingOpponent');
  if (!pvpSessionId) return t('cta.waitOpponent');
  return null;
}

export function towerFightDisabledReason({ selectedCount, battleId, previewLoading, territorySquads, freeSquads, t = fallbackT }) {
  const mining = squadMiningReason({ territorySquads, freeSquads, t });
  if (mining) return mining;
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
