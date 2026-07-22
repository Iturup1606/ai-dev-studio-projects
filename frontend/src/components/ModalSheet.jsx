import React from 'react';
import { useI18n } from '../i18n';
import GameButton, { useBodyScrollLock } from './GameButton';

export default function ModalSheet({ title, icon, onClose, children }) {
  const { t } = useI18n();
  useBodyScrollLock(true);
  return (
    <div className="sheet-overlay" onClick={onClose}>
      <div className="sheet" onClick={e => e.stopPropagation()}>
        <div className="sheet-handle" />
        <div className="sheet-header">
          {icon && <span className="sheet-icon">{icon}</span>}
          <h3>{title}</h3>
        </div>
        {children}
        <GameButton type="button" className="btn btn-ghost" onClick={onClose}>{t('common.close')}</GameButton>
      </div>
    </div>
  );
}
