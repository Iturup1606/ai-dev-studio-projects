import React from 'react';
import TabTitleRow from '../components/TabTitleRow';
import ResourceIcon from '../components/ResourceIcon';
import ResourceRewardLine from '../components/ResourceRewardLine';
import { fmt } from '../utils/gameFormat';
import { TAB_ICONS } from '../constants/tabIcons';
import { useI18n } from '../i18n';
import ReturningQuestsPanel from '../components/ReturningQuestsPanel';
import { assetUrl } from '../utils/imageAssets';

// Сгенерированные иконки ежедневок (1.5.8) по id квеста; фолбэк — emoji q.icon.
const QUEST_ICON = {
  battles3: 'sword', pveWin1: 'monster', summon1: 'star', craft1: 'anvil',
  chest1: 'chest', collect1: 'pickaxe', levelup2: 'levelup',
};

const QUEST_DESTINATIONS = {
  battles: ['battle', null],
  pveWins: ['battle', null],
  summons: ['castle', 'altar'],
  crafts: ['forge', null],
  chestsOpened: ['chest', null],
  territoryCollects: ['mines', null],
  heroLevelUps: ['heroes', null],
};

export default function EventsTab({ quests, onClaim, claimingId, onNavigate, returningCampaign, returningClaimingId, onReturningClaim }) {
  const { t } = useI18n();
  const completed = quests.filter((quest) => quest.claimed || quest.claimable).length;
  const dailyTarget = Math.min(5, quests.length);
  return (
    <div className="tab-content events-tab">
      <TabTitleRow titleImg={TAB_ICONS.events} title={t('quests.title')} />
      <ReturningQuestsPanel campaign={returningCampaign} claimingId={returningClaimingId} onClaim={onReturningClaim} />
      <section className="quest-daily-summary" aria-label={t('quests.dailyGoalAria')}>
        <strong>{t('quests.summary', { target: dailyTarget, total: quests.length })}</strong>
        <span>{t('quests.optional', { done: Math.min(completed, dailyTarget), target: dailyTarget })}</span>
      </section>
      <div className="quest-list">
        {quests.map((q) => (
          <div
            key={q.id}
            className={`quest-card ${q.claimed ? 'quest-done' : ''} ${q.claimable ? 'quest-claimable' : ''}`}
          >
            <span className="quest-icon" aria-hidden>
              {QUEST_ICON[q.id]
                ? <img src={assetUrl(`/images/ui/misc/icon-${QUEST_ICON[q.id]}.webp`)} alt="" className="quest-iconimg" />
                : q.icon}
            </span>
            <div className="quest-info">
              <p className="quest-title">{t(`quests.${q.metric}`)}</p>
              <div className="quest-progress">
                <div className="quest-progress__track">
                  <div
                    className="quest-progress__fill"
                    style={{ width: `${Math.min(100, Math.round((q.progress / q.target) * 100))}%` }}
                  />
                </div>
                <span className="quest-progress__text">{q.progress}/{q.target}</span>
              </div>
              <p className="quest-reward">
                {t('common.reward')}:{' '}
                <ResourceRewardLine reward={q.reward} fmt={fmt} iconSize="sm" />
              </p>
            </div>
            {q.claimable || q.claimed ? (
              <button
                type="button"
                className={`btn-tiny ${q.claimable ? 'btn-gold' : ''}`}
                disabled={q.claimed || claimingId === q.id}
                onClick={() => onClaim(q.id)}
              >
                {q.claimed ? t('common.claimed') : t('common.claim')}
              </button>
            ) : (
              <button
                type="button"
                className="btn-tiny"
                onClick={() => {
                  const [tab, subView] = QUEST_DESTINATIONS[q.metric] || ['home', null];
                  onNavigate?.(tab, subView);
                }}
              >
                {t('common.go')}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
