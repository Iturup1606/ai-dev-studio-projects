import React from 'react';
import { useI18n } from '../i18n';
import { fmt } from '../utils/gameFormat';
import ResourceIcon from './ResourceIcon';
import { AllianceEmblem } from './AllianceEmblem';
import { allianceBg } from '../utils/allianceAssets';
import { ALLIANCE_LAYOUT, box } from './allianceLayout';
import './AllianceStage.css';

/**
 * Каркас экрана альянса (1.9.25): фон пакета работает как СЕТКА, а не подложка.
 *
 * Раньше поверх фона лежала обычная вёрстка — получались двойные рамки и
 * «шапка на шапке»: фон рисовал свою планку ресурсов и свои вкладки, а сверху
 * шли ещё наши. Теперь планка, герб, название и вкладки встают ровно в те
 * рамки, что нарисованы на картинке (координаты — в allianceLayout.js).
 *
 * Содержимое раздела приходит через children и позиционируется теми же долями.
 */

const TREASURY_RES = ['gold', 'wood', 'stone', 'iron'];

export default function AllianceStage({
  tab,
  sections,
  guild,
  resources,
  onHome,
  onTab,
  children,
}) {
  const { t } = useI18n();
  const shell = ALLIANCE_LAYOUT.SHELL[tab] || ALLIANCE_LAYOUT.SHELL.overview;

  return (
    <div className="al-stage" style={{ '--al-stage-bg': `url(${allianceBg(tab)})` }}>
      {/* Планка ресурсов — в верхней рамке фона. */}
      <div className="al-stage__box al-stage__topbar" style={box(shell.topbar)}>
        <button type="button" className="al-stage__hit al-stage__home" onClick={onHome}>
          <span aria-hidden>‹</span> {t('alliance.topBar.home')}
        </button>
        {TREASURY_RES.map((res) => (
          <span key={res} className="al-stage__res">
            <ResourceIcon type={res} size="sm" />
            {fmt(Math.floor(resources?.[res] || 0))}
          </span>
        ))}
      </div>

      {/* Герб — в квадратную/щитовую рамку шапки. */}
      <div className="al-stage__box al-stage__emblem" style={box(shell.emblem)}>
        <AllianceEmblem emblem={guild?.emblem} size={64} />
      </div>

      {/* Название, уровень и состав — в полосы шапки. У «Участников» полосы
          две (слева и справа от щита), у остальных фонов одна широкая. */}
      <div className="al-stage__box al-stage__ident" style={box(shell.ident)}>
        <b className="al-stage__name">[{guild?.tag}] {guild?.name}</b>
        <span className="al-stage__lvl">{t('alliance.lvlShort', { n: guild?.level })}</span>
        {!shell.identRight && (
          <span className="al-stage__members"><span aria-hidden>👥</span> {guild?.memberCount} / {guild?.maxMembers}</span>
        )}
      </div>
      {shell.identRight && (
        <div className="al-stage__box al-stage__ident" style={box(shell.identRight)}>
          <span className="al-stage__members"><span aria-hidden>👥</span> {guild?.memberCount} / {guild?.maxMembers}</span>
        </div>
      )}

      {/* Пять вкладок — в свои плашки. Подпись, без иконок: так на макете. */}
      {sections.map((id, i) => {
        const col = shell.tabs.cols[i];
        if (!col) return null;
        return (
          <button
            key={id}
            type="button"
            className={`al-stage__box al-stage__hit al-stage__tab${tab === id ? ' is-active' : ''}`}
            style={box({ left: col[0], top: shell.tabs.top, width: col[1], height: shell.tabs.height })}
            onClick={() => onTab(id)}
          >
            {t(`alliance.sections.${id}`)}
          </button>
        );
      })}

      {children}
    </div>
  );
}
