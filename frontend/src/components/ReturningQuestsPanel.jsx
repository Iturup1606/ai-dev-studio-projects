import React from 'react';
import { useI18n } from '../i18n';
import ResourceRewardLine from './ResourceRewardLine';
import { fmt } from '../utils/gameFormat';

export default function ReturningQuestsPanel({ campaign, claimingId, onClaim }) {
  const { t } = useI18n();
  if (!campaign) return null;
  const daysLeft = Math.max(1, Math.ceil((campaign.expiresAt - Date.now()) / 86400000));
  return (
    <section className="returning-quests" data-testid="returning-quests">
      <header><div><h3>🛡️ {t('returning.title')}</h3><p>{t('returning.subtitle', { days: campaign.awayDays })}</p></div><span>{t('returning.expires', { days: daysLeft })}</span></header>
      <div className="returning-quests__list">
        {campaign.quests.map((quest) => (
          <article key={quest.id} className={quest.claimed ? 'is-claimed' : ''}>
            <div><strong>{t(`returning.${quest.id}`)}</strong><small>{quest.progress} / {quest.target}</small><ResourceRewardLine reward={quest.reward} fmt={fmt} iconSize="xs" /></div>
            <button type="button" className={`btn-tiny ${quest.claimable ? 'btn-gold' : ''}`} disabled={!quest.claimable || quest.claimed || claimingId === quest.id} onClick={() => onClaim(quest.id)}>
              {quest.claimed ? t('common.claimed') : t('common.claim')}
            </button>
          </article>
        ))}
      </div>
    </section>
  );
}
