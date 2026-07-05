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

export default function PvpSeasonPanel({ season, userId, fmt, onUserUpdate, compact = false }) {
  const [claimingId, setClaimingId] = useState(null);
  const [error, setError] = useState('');

  if (!season) return null;

  const progressPct = season.nextTier
    ? Math.min(100, Math.round((season.points / season.nextTier.minPoints) * 100))
    : 100;

  async function claimTier(tierId) {
    if (!userId || claimingId) return;
    setClaimingId(tierId);
    setError('');
    try {
      const data = await api('/api/pvp/season/claim', { userId, tierId });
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
          {(season.tiers || []).map((t) => {
            const entries = rewardEntries(t.reward);
            const rewardShort = entries.map((r) => `${r.icon}${fmt(r.amount)}`).join(' ');
            return (
              <div
                key={t.id}
                className={`pvp-season-tier ${t.claimed ? 'pvp-season-tier--claimed' : ''} ${t.claimable ? 'pvp-season-tier--claimable' : ''}`}
              >
                <span className="pvp-season-tier__icon">{t.icon}</span>
                <div className="pvp-season-tier__info">
                  <span className="pvp-season-tier__name">{t.name}</span>
                  <span className="pvp-season-tier__req">{t.minPoints} очк.</span>
                  <span className="pvp-season-tier__reward">{rewardShort}</span>
                </div>
                {t.claimable ? (
                  <button
                    type="button"
                    className="btn-tiny btn-gold"
                    disabled={claimingId === t.id}
                    onClick={() => claimTier(t.id)}
                  >
                    {claimingId === t.id ? '…' : 'Забрать'}
                  </button>
                ) : (
                  <span className="pvp-season-tier__status">
                    {t.claimed ? '✓' : t.unlocked ? '—' : '🔒'}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}

      {error && <p className="pvp-season-panel__error">{error}</p>}

      <p className="pvp-season-panel__web3-hint">
        SPL-токены за тиры сезона — в профиле → Web3 / Token
      </p>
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
