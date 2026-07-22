import React, { useState } from 'react';
import { useI18n } from '../i18n';
import './ProgressGoalsPanel.css';

const COLLAPSE_STORAGE_KEY = 'hub_progress_collapsed';

function GoalProgressBar({ value, pulse, compact }) {
  const pct = Math.max(0, Math.min(100, value || 0));
  return (
    <div className={`goal-progress__track ${compact ? 'goal-progress__track--compact' : ''} ${pulse ? 'goal-progress__track--pulse' : ''}`}>
      <div className="goal-progress__fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

function GoalCard({ goal, onAction, compact, disabled, t }) {
  if (!goal) return null;
  return (
    <button
      type="button"
      className={`goal-card ${compact ? 'goal-card--compact' : ''} ${goal.pulse ? 'goal-card--pulse' : ''}`}
      disabled={disabled}
      onClick={() => onAction(goal)}
    >
      <span className="goal-card__icon" aria-hidden>{goal.icon}</span>
      <div className="goal-card__body">
        {!compact && <span className="goal-card__label">{t('progressGoals.nextGoal')}</span>}
        <span className="goal-card__title">{goal.title}</span>
        {!compact && <span className="goal-card__hint">{goal.hint}</span>}
        <div className="goal-card__progress-row">
          <GoalProgressBar value={goal.progress} pulse={goal.pulse} compact={compact} />
          <span className="goal-card__progress-text">{goal.progressLabel}</span>
        </div>
      </div>
      <span className="goal-card__cta">{goal.cta}</span>
    </button>
  );
}

function StatChip({ icon, value }) {
  return (
    <span className="campaign-stats__chip-wrap">
      <span className="campaign-stats__chip">{icon} {value}</span>
    </span>
  );
}

/** Компактная строка статов — без подписей, только иконка + число */
export function CampaignStatsStrip({ stats, compact }) {
  const { t } = useI18n();
  if (!stats) return null;

  const power = stats.power >= 1000 ? `${(stats.power / 1000).toFixed(1)}k` : stats.power;

  return (
    <div className={`campaign-stats ${compact ? 'campaign-stats--compact' : ''}`} aria-label={t('progressGoals.campaignAria')}>
      <StatChip icon="👹" value={stats.pveFloor} />
      <StatChip icon="🗼" value={stats.towerFloor} />
      <StatChip icon="⚡" value={power} />
      <StatChip icon="📋" value={`${stats.questsDone}/${stats.questsTotal}`} />
      {stats.questsClaimable > 0 && (
        <span className="campaign-stats__badge">{stats.questsClaimable}</span>
      )}
    </div>
  );
}

export default function ProgressGoalsPanel({
  primary,
  stats,
  onNavigate,
  onDailyClaim,
  onQuestClaim,
  claimingQuestId = null,
  claimingDaily = false,
  collapsible = true,
  compact = true,
  narrow = false,
}) {
  const { t } = useI18n();
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  function toggleCollapsed() {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(COLLAPSE_STORAGE_KEY, next ? '1' : '0');
      } catch { /* ignore */ }
      return next;
    });
  }

  function isGoalClaiming(goal) {
    if (!goal) return false;
    if (goal.action === 'daily_claim') return claimingDaily;
    if (goal.action === 'quest_claim' && goal.questId) {
      return claimingQuestId === goal.questId;
    }
    return false;
  }

  function handleGoal(goal) {
    if (goal.action === 'daily_claim' && onDailyClaim) {
      onDailyClaim();
      return;
    }
    if (goal.action === 'quest_claim' && goal.questId && onQuestClaim) {
      onQuestClaim(goal.questId);
      return;
    }
    onNavigate(goal.tab, goal.subView);
  }

  if (!primary && !stats) return null;

  const fabIcon = primary?.icon || '🎯';
  const hasBadge = (stats?.questsClaimable || 0) > 0 || primary?.pulse;

  if (collapsible && collapsed) {
    return (
      <div className={`progress-goals-panel progress-goals-panel--collapsed ${narrow ? 'progress-goals-panel--narrow' : ''}`}>
        <button
          type="button"
          className="progress-goals-panel__fab"
          onClick={toggleCollapsed}
          aria-label={t('progressGoals.openAria')}
        >
          <span className="progress-goals-panel__fab-icon" aria-hidden>{fabIcon}</span>
          {hasBadge && <span className="progress-goals-panel__fab-badge" aria-hidden />}
        </button>
      </div>
    );
  }

  return (
    <div className={`progress-goals-panel progress-goals-panel--expanded ${compact ? 'progress-goals-panel--compact' : ''} ${narrow ? 'progress-goals-panel--narrow' : ''}`}>
      <div className="progress-goals-panel__toolbar">
        <CampaignStatsStrip stats={stats} compact={compact || narrow} />
        {collapsible && (
          <button
            type="button"
            className="progress-goals-panel__collapse"
            onClick={toggleCollapsed}
            aria-label={t('progressGoals.collapseAria')}
          >
            <span className="progress-goals-panel__collapse-arrow" aria-hidden>▲</span>
          </button>
        )}
      </div>
      <GoalCard
        goal={primary}
        onAction={handleGoal}
        compact={compact || narrow}
        disabled={isGoalClaiming(primary)}
        t={t}
      />
    </div>
  );
}
