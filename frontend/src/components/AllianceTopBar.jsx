import React from 'react';
import { useI18n } from '../i18n';
import { fmt } from '../utils/gameFormat';
import ResourceIcon from './ResourceIcon';
import './AllianceTopBar.css';

/**
 * Верхняя полоса ресурсов альянса по макету alliance-ui-pack-v1 (1.9.24).
 *
 * Отличается от общей полосы игры (ResourceBar) намеренно: на макете это
 * кованая планка с кнопкой «‹ HOME» слева и ресурсами в ОТДЕЛЬНЫХ ячейках,
 * разделённых вертикальными линиями. Общий ResourceBar рисует чипы с приростом
 * в час — на экране альянса прирост не нужен и ломал ритм строки.
 *
 * Набор ресурсов — те же четыре, что принимает казна альянса: игрок видит
 * ровно то, чем может пополнить общий склад.
 */

const RESOURCES = ['gold', 'wood', 'stone', 'iron'];

export default function AllianceTopBar({ resources, onHome }) {
  const { t } = useI18n();
  return (
    <div className="al-top">
      <button type="button" className="al-top__home" onClick={onHome}>
        <span className="al-top__home-arrow" aria-hidden>‹</span>
        {t('alliance.topBar.home')}
      </button>
      <div className="al-top__cells">
        {RESOURCES.map((res) => (
          <div key={res} className="al-top__cell">
            <ResourceIcon type={res} size="sm" />
            <b className="al-top__value">{fmt(Math.floor(resources?.[res] || 0))}</b>
          </div>
        ))}
      </div>
    </div>
  );
}
