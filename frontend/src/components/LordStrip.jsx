import React from 'react';
import { useI18n } from '../i18n';
import { heroCodexPortraitSrc, DEFAULT_LORD_AVATAR_TEMPLATE_ID } from '../data/heroesCatalog';
import { InfoTip } from './InfoTooltip';

export default function LordStrip({ lord, lordNick, xpPercent, onAvatarClick, compact = false, avatarSrc }) {
  const { t } = useI18n();
  const src = avatarSrc || heroCodexPortraitSrc(DEFAULT_LORD_AVATAR_TEMPLATE_ID);
  return (
    <div className={`lord-strip ${compact ? 'lord-strip--compact' : ''}`}>
      <button type="button" className="lord-strip__avatar" onClick={onAvatarClick} aria-label={t('hub.lordProfile')}>
        <span className="lord-strip__avatar-ring" />
        {src ? (
          <img className="lord-strip__avatar-img" src={src} alt="" onError={(e) => { e.target.style.display = 'none'; e.target.nextSibling && (e.target.nextSibling.style.display = 'flex'); }} />
        ) : null}
        <span className="lord-strip__avatar-icon" style={{ display: src ? 'none' : 'flex' }}>👑</span>
        <span className="lord-strip__avatar-lvl">{lord.level}</span>
      </button>
      <div className="lord-strip__info">
        <span className="lord-strip__name">{lordNick || t('hub.lordDefault')}</span>
        <span className="lord-strip__level">
          {t('hub.lordLevel', { n: lord.level })}
          <InfoTip helpId="account.xp" title={t('hub.lordXpTitle')} />
        </span>
        <div className="lord-strip__xp-track">
          <div className="lord-strip__xp-fill" style={{ width: `${xpPercent}%` }} />
        </div>
        {!compact && (
          <span className="lord-strip__xp-text">{t('hub.lordXp', { xp: lord.xp, max: lord.xpToNext })}</span>
        )}
      </div>
    </div>
  );
}
