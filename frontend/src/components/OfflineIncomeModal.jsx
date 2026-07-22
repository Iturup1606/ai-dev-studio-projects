import React from 'react';
import { useI18n } from '../i18n';
import GameButton, { useBodyScrollLock } from './GameButton';
import { sortedResourceEntries, fmt } from '../app/gameUiShared';
import ResourceIcon from './ResourceIcon';

// ── modals/OfflineIncomeModal.jsx ──
export default function OfflineIncomeModal({ offline, onClose }) {
  const { t } = useI18n();
  useBodyScrollLock(true);
  const hrs = Math.floor(offline.awaySeconds / 3600);
  const mins = Math.floor((offline.awaySeconds % 3600) / 60);
  const timeLabel = hrs > 0 ? t('offline.timeHM', { h: hrs, m: mins }) : t('offline.timeM', { m: mins });

  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet" onClick={e => e.stopPropagation()}>
        <div className="sheet-handle" />
        <h3 className="daily-title">{t('offline.title')}</h3>
        <p className="sheet-desc" style={{textAlign:'center'}}>{t('offline.desc', { time: timeLabel })}</p>
        <div className="offline-rewards">
          {sortedResourceEntries(offline).map(([type, amount]) => (
            <div key={type} className="offline-reward-row">
              <ResourceIcon type={type} size="md" />
              <b>+{fmt(amount)}</b>
            </div>
          ))}
        </div>
        <GameButton type="button" className="btn btn-gold" onClick={onClose}>{t('common.claim')}</GameButton>
      </div>
    </div>
  );
}
