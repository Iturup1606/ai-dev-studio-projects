import React from 'react';
import NavIcon from './NavIcon';
import { useInfo } from './InfoTooltip';
import { useI18n } from '../i18n';
import { fmt, fmtIncPerHour, buildResourceRows } from '../app/gameUiShared';

export default function ResourceBar({ resources, income, variant = 'panel' }) {
  const { openInfo } = useInfo();
  const { t } = useI18n();
  const rows = buildResourceRows(resources, income, variant);
  return (
    <div className={`game-res-bar game-res-bar--${variant}`}>
      {rows.map((r) => (
        <button
          key={r.id}
          type="button"
          className="game-res-chip game-res-chip--info"
          onClick={() => openInfo({ helpId: `resources.${r.id}` })}
        >
          <span className="game-res-chip__dot" style={{ '--res-color': r.color }} aria-hidden />
          {r.icon ? (
            <span className="game-res-chip__icon-wrap">
              <NavIcon src={r.icon} alt="" className="game-res-chip__icon-img" />
            </span>
          ) : (
            <span className="game-res-chip__emoji">{r.emoji}</span>
          )}
          <div className="game-res-chip__body">
            <div className="game-res-chip__amount">
              {fmt(Math.floor(r.value))}
              {variant !== 'hub' && r.max > 0 && (
                <span className="game-res-chip__max">/ {fmt(r.max)}</span>
              )}
            </div>
            {fmtIncPerHour(r.inc) && (
              <div className="game-res-chip__inc">{fmtIncPerHour(r.inc)}{t('common.perHour')}</div>
            )}
          </div>
        </button>
      ))}
    </div>
  );
}
