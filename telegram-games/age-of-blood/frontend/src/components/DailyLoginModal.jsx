import React from 'react';
import { useI18n } from '../i18n';
import GameButton, { useBodyScrollLock } from './GameButton';
import { DAILY_REWARDS_UI } from '../app/appConstants';
import ResourceIcon from './ResourceIcon';
import ResourceRewardLine from './ResourceRewardLine';
import { fmt } from '../app/gameUiShared';

// ── modals/DailyLoginModal.jsx ──
export default function DailyLoginModal({ streak, onClaim, onClose, claiming = false }) {
  const { t } = useI18n();
  useBodyScrollLock(true);
  const canClaim = streak >= 1;
  return (
    <div className="sheet-overlay daily-login-overlay" onClick={onClose}>
      <div className="sheet daily-modal" onClick={e => e.stopPropagation()}>
        <div className="sheet-handle" />
        <h3 className="daily-title daily-title--with-tip">
          <span>{t('daily.title')}</span>
        </h3>
        <p className="sheet-desc" style={{textAlign:'center'}}>
          {canClaim ? t('daily.descCan') : t('daily.descCant')}
        </p>
        <div className="daily-grid">
          {DAILY_REWARDS_UI.map(d => {
            const isToday = d.day === streak;
            const past    = d.day < streak;
            return (
              <div key={d.day} className={`daily-cell ${past?'daily-cell-past':''} ${isToday?'daily-cell-today':''}`}>
                <span className="daily-cell-icon">
                  {d.crown ? '👑' : <ResourceIcon type={d.iconType} size="lg" />}
                </span>
                <span className="daily-cell-day">{t('daily.day', { n: d.day })}</span>
                <span className="daily-cell-reward">
                  <ResourceRewardLine reward={d.reward} fmt={fmt} iconSize="xs" />
                </span>
                {past && <span className="daily-cell-check">✓</span>}
              </div>
            );
          })}
        </div>
        {canClaim ? (
          <GameButton
            type="button"
            className="btn btn-gold"
            loading={claiming}
            debounceMs={800}
            onClick={onClaim}
          >
            {t('daily.claimDay', { streak })}
          </GameButton>
        ) : (
          <GameButton type="button" className="btn btn-gold" onClick={onClose}>{t('daily.ok')}</GameButton>
        )}
      </div>
    </div>
  );
}

