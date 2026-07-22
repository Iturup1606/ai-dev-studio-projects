import React from 'react';
import { useI18n } from '../i18n';
import GameButton from './GameButton';

export default function TabBackBar({ onBack, label }) {
  const { t } = useI18n();
  const text = label ?? t('common.backHome');
  return (
    <div className="tab-back-bar">
      <GameButton type="button" className="tab-back-btn" onClick={onBack}>
        <span className="tab-back-btn__chevron" aria-hidden>‹</span>
        <span className="tab-back-btn__text">{text}</span>
      </GameButton>
    </div>
  );
}
