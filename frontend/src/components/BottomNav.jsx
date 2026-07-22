import React from 'react';
import { useI18n } from '../i18n';
import { NAV_TABS } from '../constants/appChrome';
import GameButton from './GameButton';
import NavIcon from './NavIcon';

export default function BottomNav({ active, onChange, onSoon, lordLevel = 1, hidden = false }) {
  const { t } = useI18n();
  return (
    <nav className={`bottom-nav ${hidden ? 'bottom-nav--hidden' : ''}`} aria-label="Main menu">
      {NAV_TABS.map((tab) => {
        const locked = (tab.unlockLordLevel || 1) > lordLevel;
        return (
        <GameButton
          key={tab.key}
          type="button"
          className={`nav-btn ${active === tab.key ? 'nav-btn-active' : ''} ${locked ? 'nav-btn--locked' : ''}`}
          data-testid={`nav-${tab.key}`}
          onClick={() => {
            if (locked) onSoon(t('hub.navLocked', { tab: t(`nav.${tab.key}`), level: tab.unlockLordLevel }));
            else onChange(tab.key);
          }}
          aria-current={active === tab.key ? 'page' : undefined}
        >
          <span className="nav-btn__icon-wrap">
            <NavIcon src={tab.img} alt="" />
          </span>
          <span className="nav-label">{locked ? `🔒 ${t(`nav.${tab.key}`)}` : t(`nav.${tab.key}`)}</span>
        </GameButton>
        );
      })}
    </nav>
  );
}
