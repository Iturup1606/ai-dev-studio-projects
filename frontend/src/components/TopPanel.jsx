import React from 'react';
import { useI18n } from '../i18n';
import LordStrip from './LordStrip';
import ResourceBar from './ResourceBar';

export default function TopPanel({
  resources,
  income,
  lord,
  lordNick,
  expedition,
  onClaimExpedition,
  expeditionTimeLeft,
  lordAvatarSrc,
  onProfile,
}) {
  const { t } = useI18n();
  const xpPercent = Math.min(100, Math.round((lord.xp / lord.xpToNext) * 100));
  return (
    <div className="top-panel">
      <div className="top-panel__main-row">
        <div className="top-panel__profile-col">
          <LordStrip
            lord={lord}
            lordNick={lordNick}
            xpPercent={xpPercent}
            onAvatarClick={onProfile}
            compact
            avatarSrc={lordAvatarSrc}
          />
        </div>

        <div className="top-panel__resources">
          <ResourceBar resources={resources} income={income} variant="hub" />
        </div>
      </div>

      {expedition.active && (
        <div className={`expedition-strip ${expedition.ready ? 'expedition-ready' : ''}`}>
          <span>{t('hub.expeditionStrip')}</span>
          {expedition.ready ? (
            <button className="btn-tiny expedition-claim-btn" onClick={onClaimExpedition}>
              <img src="/images/ui/hub/hub-claim-rewards.webp" alt="" />
              {t('hub.claimReward')}
            </button>
          ) : (
            <span className="expedition-timer">{expeditionTimeLeft}</span>
          )}
        </div>
      )}
    </div>
  );
}
