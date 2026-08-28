import React from 'react';
import { useI18n } from '../i18n';
import { fmt } from '../utils/gameFormat';
import ResourceIcon from './ResourceIcon';
import { AllianceEmblem } from './AllianceEmblem';
import './alliance-theme.css';

/**
 * Каркас внутренних экранов альянса (рестайл по эталону mockups/).
 *
 * Потоковая вёрстка вместо нарисованного фона-сетки: планка «домой» + казна,
 * мини-шапка с гербом и подзаголовком экрана, полоса пяти разделов. Содержимое
 * экрана приезжает детьми. Тот же каркас у «Обзора» носит свои классы (.alrd) —
 * там дизайн-этап 1, здесь общая тема остальных экранов.
 */

// Планка казны: четыре мягких ресурса + алмазы (как на «Обзоре» и в сцене V3).
const TREASURY_RES = ['gold', 'wood', 'stone', 'iron', 'crystals'];

export default function AllianceScreenFrame({ guild, sections, active, subtitle, onHome, onTab, children }) {
  const { t } = useI18n();
  return (
    <div className="alt">
      <div className="alt-topbar">
        <button
          type="button"
          className="alt-topbar__home"
          onClick={onHome}
          aria-label={t('alliance.topBar.home')}
        >
          <span aria-hidden>‹</span> {t('alliance.topBar.home')}
        </button>
        <div className="alt-topbar__reslist">
          {TREASURY_RES.map((res) => (
            <span key={res} className="alt-topbar__res">
              <ResourceIcon type={res} size="sm" />
              <b>{fmt(Math.floor(guild?.treasury?.[res] || 0))}</b>
            </span>
          ))}
        </div>
      </div>

      <div className="alt-minihead">
        <AllianceEmblem emblem={guild?.emblem} size={46} />
        <div className="alt-minihead__text">
          <div className="alt-minihead__title">[{guild?.tag}] {guild?.name}</div>
          <div className="alt-minihead__sub">{subtitle}</div>
        </div>
      </div>

      <nav className="alt-tabs">
        {(sections || []).map((id) => (
          <button
            key={id}
            type="button"
            className={`alt-tab${active === id ? ' is-active' : ''}`}
            onClick={() => onTab?.(id)}
            aria-current={active === id ? 'page' : undefined}
          >
            {t(`alliance.sections.${id}`)}
          </button>
        ))}
      </nav>

      {children}
    </div>
  );
}
