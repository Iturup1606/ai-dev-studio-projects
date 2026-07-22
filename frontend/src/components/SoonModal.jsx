import React from 'react';
import { useI18n } from '../i18n';
import GameButton, { useBodyScrollLock } from './GameButton';

export default function SoonModal({ title, onClose }) {
  const { t } = useI18n();
  useBodyScrollLock(true);
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet sheet--soon" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" />
        <h3 className="soon-modal-title">{title}</h3>
        <p className="soon-modal-text">{t('soon.text')}</p>
        <GameButton type="button" className="btn btn-gold" onClick={onClose}>{t('common.gotIt')}</GameButton>
      </div>
    </div>
  );
}
