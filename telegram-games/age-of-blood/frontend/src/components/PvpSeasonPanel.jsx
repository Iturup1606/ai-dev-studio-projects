import React, { useState } from 'react';
import { api } from '../utils/api';
import { rewardEntries } from '../utils/battleOutcome';
import './PvpSeasonPanel.css';

function formatCountdown(ms) {
  const totalMin = Math.ceil((ms || 0) / 60000);
  const days = Math.floor(totalMin / (60 * 24));
  const hours = Math.floor((totalMin % (60 * 24)) / 60);
  if (days > 0) return `${days} д ${hours} ч`;
  if (hours > 0) return `${hours} ч`;
  return `${Math.max(1, totalMin)} мин`;
}

const MATCH_LABELS = {
  fair: 'Ровный матч',
  good: 'Подходящий соперник',
  wide: 'Расширенный поиск',
  bot: 'Тренировка',
};

export function PvpMatchBadge({ matchQuality }) {
  if (!matchQuality) return null;
  const label = MATCH_LABELS[matchQuality] || matchQuality;
  return <span className="pvp-match-badge">{label}</span>;
}

function rewardShortText(reward, fmt) {
  if (!reward) return '';
  return rewardEntries(reward).map((r) => `${r.icon}${fmt(r.amount)}`).join(' ');
}

function TierRewardRow({ tier, track, label, claimable, claimed, claimingId, onClaim, fmt }) {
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
          {claimingId === claimKey ? '…' : 'Забрать'}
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
      setError(e?.message || 'Не удалось забрать награду');
    } finally {
      setClaimingId(null);
    }
  }

  return (
    <div className={`pvp-season-panel ${compact ? 'pvp-season-panel--compact' : ''}`}>
      <div className="pvp-season-panel__head">
        <div>
          <h3 className="pvp-season-panel__title">🏆 Сезон арены</h3>
          <p className="pvp-season-panel__timer">
            До конца: <b>{formatCountdown(season.msRemaining)}</b>
          </p>
        </div>
        <div className="pvp-season-panel__rating">
          <span className="pvp-season-panel__rating-label">Рейтинг</span>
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
          <span className="pvp-season-panel__tier-name">{season.tier?.name}</span>
          <span className="pvp-season-panel__tier-points">{season.points} очков сезона</span>
        </div>
        <span className="pvp-season-panel__wl">
          {season.seasonWins}П / {season.seasonLosses}П
        </span>
      </div>

      <div className="pvp-season-panel__progress">
        <div className="pvp-season-panel__progress-track">
          <div className="pvp-season-panel__progress-fill" style={{ width: `${progressPct}%` }} />
        </div>
        <span className="pvp-season-panel__progress-text">
          {season.nextTier
            ? `До ${season.nextTier.name}: ${season.nextTier.pointsNeeded} очк.`
            : 'Максимальный тир сезона'}
        </span>
      </div>

      {!compact && (
        <div className="pvp-season-panel__tiers">
          {(season.tiers || []).map((t) => (
            <div
              key={t.id}
              className={`pvp-season-tier ${t.claimed ? 'pvp-season-tier--claimed' : ''} ${t.claimable ? 'pvp-season-tier--claimable' : ''}`}
            >
              <span className="pvp-season-tier__icon">{t.icon}</span>
              <div className="pvp-season-tier__info">
                <span className="pvp-season-tier__name">{t.name}</span>
                <span className="pvp-season-tier__req">{t.minPoints} очк.</span>
                <TierRewardRow
                  tier={t}
                  track="free"
                  label="Бесплатно"
                  claimable={t.claimable}
                  claimed={t.claimed}
                  claimingId={claimingId}
                  onClaim={claimTier}
                  fmt={fmt}
                />
                {season.premiumActive && t.premiumReward && (
                  <TierRewardRow
                    tier={t}
                    track="premium"
                    label="Premium"
                    claimable={t.premiumClaimable}
                    claimed={t.premiumClaimed}
                    claimingId={claimingId}
                    onClaim={claimTier}
                    fmt={fmt}
                  />
                )}
                {season.eliteActive && t.eliteReward && (
                  <TierRewardRow
                    tier={t}
                    track="elite"
                    label="Elite"
                    claimable={t.eliteClaimable}
                    claimed={t.eliteClaimed}
                    claimingId={claimingId}
                    onClaim={claimTier}
                    fmt={fmt}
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
          Сезонный пропуск ($10) и элитный ($30) — в магазине → сезонные пропуски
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
