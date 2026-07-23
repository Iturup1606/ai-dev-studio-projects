import React, { useState } from 'react';
import { api } from '../utils/api';
import { rewardEntries } from '../utils/battleOutcome';
import { useI18n } from '../i18n';
import './PvpSeasonPanel.css';

function formatCountdown(ms, t) {
  const totalMin = Math.ceil((ms || 0) / 60000);
  const days = Math.floor(totalMin / (60 * 24));
  const hours = Math.floor((totalMin % (60 * 24)) / 60);
  if (days > 0) return t('pvpSeason.timerDH', { days, hours });
  if (hours > 0) return t('pvpSeason.timerH', { hours });
  return t('pvpSeason.timerM', { min: Math.max(1, totalMin) });
}

const MATCH_KEYS = ['fair', 'good', 'wide', 'bot'];

// Локализованное имя лиги по id (bronze/silver/…); бэкенд шлёт RU-name как фолбэк.
function tierName(t, obj) {
  const id = obj?.id;
  const key = id ? `pvpSeason.tier.${id}` : null;
  return key && t(key) !== key ? t(key) : (obj?.name || '');
}

export function PvpMatchBadge({ matchQuality }) {
  const { t } = useI18n();
  if (!matchQuality) return null;
  const label = MATCH_KEYS.includes(matchQuality) ? t(`pvpSeason.match.${matchQuality}`) : matchQuality;
  return <span className="pvp-match-badge">{label}</span>;
}

function rewardShortText(reward, fmt) {
  if (!reward) return '';
  return rewardEntries(reward).map((r) => `${r.icon}${fmt(r.amount)}`).join(' ');
}

function TierRewardRow({ tier, track, label, claimable, claimed, claimingId, onClaim, fmt, t }) {
  const reward = track === 'premium' ? tier.premiumReward : track === 'elite' ? tier.eliteReward : tier.reward;
  const rewardShort = rewardShortText(reward, fmt);
  const claimKey = `${tier.id}:${track}`;

  return (
    <div className={`pvp-season-tier__track pvp-season-tier__track--${track}`}>
      <span className="pvp-season-tier__track-label">{label}</span>
      <span className="pvp-season-tier__reward">{rewardShort}</span>
      {claimable ? (
        <button
          type="button"
          className="btn-tiny btn-gold"
          disabled={claimingId === claimKey}
          onClick={() => onClaim(tier.id, track)}
        >
          {claimingId === claimKey ? '…' : t('common.claim')}
        </button>
      ) : (
        <span className="pvp-season-tier__status">
          {claimed ? '✓' : tier.unlocked ? '—' : '🔒'}
        </span>
      )}
    </div>
  );
}

export default function PvpSeasonPanel({ season, userId, fmt, onUserUpdate, compact = false }) {
  const { t } = useI18n();
  const [claimingId, setClaimingId] = useState(null);
  const [error, setError] = useState('');

  if (!season) return null;

  const progressPct = season.nextTier
    ? Math.min(100, Math.round((season.points / season.nextTier.minPoints) * 100))
    : 100;

  async function claimTier(tierId, track = 'free') {
    if (!userId || claimingId) return;
    const claimKey = `${tierId}:${track}`;
    setClaimingId(claimKey);
    setError('');
    try {
      const data = await api('/api/pvp/season/claim', { userId, tierId, track });
      onUserUpdate?.(data.user);
    } catch (e) {
      setError(e?.message || t('pvpSeason.claimError'));
    } finally {
      setClaimingId(null);
    }
  }

  return (
    <div className={`pvp-season-panel ${compact ? 'pvp-season-panel--compact' : ''}`}>
      <div className="pvp-season-panel__head">
        <div>
          <h3 className="pvp-season-panel__title">🏆 {t('pvpSeason.title')}</h3>
          <p className="pvp-season-panel__timer">
            {t('pvpSeason.timeLeft')} <b>{formatCountdown(season.msRemaining, t)}</b>
          </p>
        </div>
        <div className="pvp-season-panel__rating">
          <span className="pvp-season-panel__rating-label">{t('pvpSeason.rating')}</span>
          <b className="pvp-season-panel__rating-val">{season.arenaRating}</b>
        </div>
      </div>

      {(season.premiumActive || season.eliteActive) && (
        <div className="pvp-season-panel__pass-badges">
          {season.premiumActive && <span className="pvp-season-pass-badge">🎫 Premium</span>}
          {season.eliteActive && <span className="pvp-season-pass-badge pvp-season-pass-badge--elite">💎 Elite</span>}
        </div>
      )}

      <div className="pvp-season-panel__tier-row">
        <span className="pvp-season-panel__tier-icon" aria-hidden>{season.tier?.icon}</span>
        <div className="pvp-season-panel__tier-body">
          <span className="pvp-season-panel__tier-name">{tierName(t, season.tier)}</span>
          <span className="pvp-season-panel__tier-points">{t('pvpSeason.seasonPoints', { n: season.points })}</span>
        </div>
        <span className="pvp-season-panel__wl">
          {season.seasonWins}{t('leaderboards.winShort')} / {season.seasonLosses}{t('leaderboards.winShort')}
        </span>
      </div>

      <div className="pvp-season-panel__progress">
        <div className="pvp-season-panel__progress-track">
          <div className="pvp-season-panel__progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
        <span className="pvp-season-panel__progress-text">
          {season.nextTier
            ? t('pvpSeason.pointsToNext', { name: tierName(t, season.nextTier), points: season.nextTier.pointsNeeded })
            : t('pvpSeason.maxTier')}
        </span>
      </div>

      {!compact && (
        <div className="pvp-season-panel__tiers">
          {(season.tiers || []).map((tier) => (
            <div
              key={tier.id}
              className={`pvp-season-tier ${tier.claimed ? 'pvp-season-tier--claimed' : ''} ${tier.claimable ? 'pvp-season-tier--claimable' : ''}`}
            >
              <span className="pvp-season-tier__icon">{tier.icon}</span>
              <div className="pvp-season-tier__info">
                <span className="pvp-season-tier__name">{tierName(t, tier)}</span>
                <span className="pvp-season-tier__req">{t('pvpSeason.minPoints', { n: tier.minPoints })}</span>
                <TierRewardRow
                  tier={tier}
                  track="free"
                  label={t('pvpSeason.free')}
                  claimable={tier.claimable}
                  claimed={tier.claimed}
                  claimingId={claimingId}
                  onClaim={claimTier}
                  fmt={fmt}
                  t={t}
                />
                {season.premiumActive && tier.premiumReward && (
                  <TierRewardRow
                    tier={tier}
                    track="premium"
                    label="Premium"
                    claimable={tier.premiumClaimable}
                    claimed={tier.premiumClaimed}
                    claimingId={claimingId}
                    onClaim={claimTier}
                    fmt={fmt}
                    t={t}
                  />
                )}
                {season.eliteActive && tier.eliteReward && (
                  <TierRewardRow
                    tier={tier}
                    track="elite"
                    label="Elite"
                    claimable={tier.eliteClaimable}
                    claimed={tier.eliteClaimed}
                    claimingId={claimingId}
                    onClaim={claimTier}
                    fmt={fmt}
                    t={t}
                  />
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {error && <p className="pvp-season-panel__error">{error}</p>}

      {!season.premiumActive && (
        <p className="pvp-season-panel__web3-hint">
          {t('pvpSeason.passHint')}
        </p>
      )}
    </div>
  );
}

export function PvpRatingChip({ rating, delta }) {
  if (rating == null) return null;
  return (
    <span className="pvp-rating-chip">
      🏅 {rating}
      {delta != null && delta !== 0 && (
        <span className={`pvp-rating-chip__delta ${delta > 0 ? 'pvp-rating-chip__delta--up' : 'pvp-rating-chip__delta--down'}`}>
          {delta > 0 ? `+${delta}` : delta}
        </span>
      )}
    </span>
  );
}
