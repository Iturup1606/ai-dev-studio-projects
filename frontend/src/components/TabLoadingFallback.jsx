import React from 'react';
import { useI18n } from '../i18n';

export default function TabLoadingFallback() {
  const { t } = useI18n();
  return <div className="tab-content"><p className="empty-text">{t('common.loading')}</p></div>;
}


