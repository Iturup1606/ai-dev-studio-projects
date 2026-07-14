import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../utils/api';
import { heroLordCircleSrc, resolveLordAvatarTemplateId } from '../data/heroesCatalog';
import TabTitleRow from '../components/TabTitleRow';
import { fmt } from '../utils/gameFormat';
import { TAB_ICONS } from '../constants/tabIcons';
import { useI18n } from '../i18n';
import './RatingTab.css';

const MODES = [
  { id: 'power', icon: '⚡', endpoint: '/api/leaderboard' },
  { id: 'floors', icon: '🗼', endpoint: '/api/leaderboard/floors' },
  { id: 'pvp', icon: '⚔️', endpoint: '/api/pvp/leaderboard' },
  { id: 'guilds', icon: '🛡️', endpoint: '/api/leaderboard/guilds', guild: true },
  { id: 'wins', icon: '🏆', endpoint: '/api/leaderboard/wins' },
  { id: 'aphrodites', icon: '💗', endpoint: '/api/leaderboard/aphrodites' },
];

function rankMedal(rank) {
  if (rank === 1) return '🥇';
  if (rank === 2) return '🥈';
  if (rank === 3) return '🥉';
  return `#${rank}`;
}

function rankBadgeClass(rank) {
  if (rank === 1) return 'rt-rank--gold';
  if (rank === 2) return 'rt-rank--silver';
  if (rank === 3) return 'rt-rank--bronze';
  return '';
}

function LordAvatar({ templateId }) {
  const tid = resolveLordAvatarTemplateId({ lordAvatarTemplateId: templateId });
  return (
    <div className="rt-row__avatar">
      <img key={tid} src={heroLordCircleSrc(tid)} alt="" loading="lazy" decoding="async" />
    </div>
  );
}

function metricFor(mode, entry) {
  if (mode === 'power') return <>⚡ {fmt(entry.power)}</>;
  if (mode === 'floors') return <>🗼 {entry.towerFloor ?? 0}</>;
  if (mode === 'pvp') return <>⚔️ {fmt(entry.arenaRating ?? 0)}</>;
  if (mode === 'guilds') return <>⚡ {fmt(entry.totalPower)}</>;
  return <>🏆 {fmt(entry.wins ?? 0)}</>;
}

function RewardsPanel({ t, data, mode, onClose }) {
  const showRanks = data.rewardedLeaderboards?.includes(mode);
  const tiers = data.rankTiers || [];
  const special = data.specialRewards || [];
  return (
    <div className="rt-prizes-overlay" role="dialog" aria-modal="true" aria-label={t('rating.prizes.title')} onClick={onClose}>
      <div className="rt-prizes" onClick={(e) => e.stopPropagation()}>
        <div className="rt-prizes__head">
          <h3 className="rt-prizes__title">🏆 {t('rating.prizes.title')}</h3>
          <button type="button" className="rt-prizes__close" onClick={onClose} aria-label={t('rating.prizes.close')}>✕</button>
        </div>
        <div className="rt-prizes__scroll">
          {showRanks && tiers.length > 0 && (
            <>
              <p className="rt-prizes__section">{t('rating.prizes.ranks')}</p>
              <div className="rt-prizes__tiers">
                {tiers.map((tier, i) => (
                  <div
                    key={tier.id}
                    className={`rt-tier ${i === 0 ? 'rt-tier--crown' : ''} ${i < 3 ? 'rt-tier--top' : ''}`}
                    style={{ '--tier-accent': tier.accent || 'var(--gold-bright)' }}
                  >
                    <span className="rt-tier__badge">{tier.label}</span>
                    <ul className="rt-tier__rewards">
                      {(tier.rewards || []).map((r, j) => (
                        <li key={j} className={`rt-tier__reward ${r.exclusive ? 'rt-tier__reward--excl' : ''}`}>
                          <span className="rt-tier__reward-icon" aria-hidden>{r.icon}</span>
                          <span className="rt-tier__reward-text">{r.text}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </>
          )}

          {special.length > 0 && (
            <>
              <p className="rt-prizes__section">{t('rating.prizes.special')}</p>
              <div className="rt-special">
                {special.map((s) => (
                  <div key={s.id} className="rt-special__row">
                    <span className="rt-special__icon" aria-hidden>{s.icon}</span>
                    <span className="rt-special__body">
                      <span className="rt-special__title">{s.title}</span>
                      <span className="rt-special__text">{s.text}</span>
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}

          {data.note && <p className="rt-prizes__note">{data.note}</p>}
        </div>
      </div>
    </div>
  );
}

export default function RatingTab({
  userId, guildId, lordAvatarTemplateId, avatarRevision = 0,
}) {
  const { t } = useI18n();
  const [mode, setMode] = useState('power');
  const [cache, setCache] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [rewards, setRewards] = useState(null);
  const [prizesOpen, setPrizesOpen] = useState(false);

  const loadMode = useCallback(async (modeId) => {
    const cfg = MODES.find((m) => m.id === modeId);
    if (!cfg) return;
    setLoading(true);
    setError('');
    try {
      const data = await api(cfg.endpoint);
      setCache((prev) => ({ ...prev, [modeId]: data.leaderboard || [] }));
    } catch (e) {
      setError(e?.message || t('rating.err.load'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  // Reset caches when the player's avatar changes so their row updates.
  useEffect(() => {
    if (avatarRevision > 0) setCache({});
  }, [avatarRevision]);

  useEffect(() => {
    if (!cache[mode]) loadMode(mode);
  }, [mode, cache, loadMode]);

  // Fetch beta rewards once (public). Fail silently — just don't show the panel.
  useEffect(() => {
    let alive = true;
    api('/api/rewards/beta')
      .then((data) => { if (alive && data && Array.isArray(data.rankTiers)) setRewards(data); })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  const cfg = MODES.find((m) => m.id === mode);
  const isGuild = !!cfg?.guild;

  const list = useMemo(() => {
    const rows = cache[mode] || [];
    if (isGuild || !lordAvatarTemplateId) return rows;
    // Patch the current player's row with the freshest avatar.
    return rows.map((e) => (e.id === userId ? { ...e, lordAvatarTemplateId } : e));
  }, [cache, mode, isGuild, userId, lordAvatarTemplateId]);

  const isMine = useCallback(
    (entry) => (isGuild ? entry.id === guildId : entry.id === userId),
    [isGuild, guildId, userId],
  );

  const showLoading = loading && !list.length;
  const showEmpty = !loading && !error && list.length === 0;

  return (
    <div className="tab-content">
      <TabTitleRow titleImg={TAB_ICONS.rating} title={t('rating.title')} helpId="tabs.rating" />

      <div className="rt-mode-tabs" role="tablist" aria-label={t('rating.typeAria')}>
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={mode === m.id}
            className={`rt-mode-tab ${mode === m.id ? 'rt-mode-tab--active' : ''}`}
            onClick={() => setMode(m.id)}
          >
            <span className="rt-mode-tab__icon" aria-hidden>{m.icon}</span>
            <span className="rt-mode-tab__label">{t(`rating.mode.${m.id}`)}</span>
          </button>
        ))}
      </div>

      <div className="rt-subhead">
        <p className="rt-mode-hint">{t(`rating.hint.${mode}`)}</p>
        {rewards && rewards.rewardedLeaderboards?.includes(mode) && (
          <button
            type="button"
            className="rt-prizes-btn"
            onClick={() => setPrizesOpen(true)}
          >
            🏆 {t('rating.prizes.button')}
          </button>
        )}
      </div>

      {prizesOpen && rewards && (
        <RewardsPanel t={t} data={rewards} mode={mode} onClose={() => setPrizesOpen(false)} />
      )}

      {error && <p className="rt-state rt-state--error">{error}</p>}
      {showLoading && <p className="rt-state">{t('rating.loading')}</p>}
      {showEmpty && (
        <p className="rt-state">{t('rating.empty')}</p>
      )}

      {list.length > 0 && (
        <div className="rt-list">
          {list.map((entry) => (
            <div
              key={entry.id ?? entry.rank}
              className={`rt-row ${isMine(entry) ? 'rt-row--me' : ''} ${entry.rank <= 3 ? 'rt-row--podium' : ''}`}
            >
              <span className={`rt-row__rank ${rankBadgeClass(entry.rank)}`}>
                {rankMedal(entry.rank)}
              </span>
              {isGuild
                ? <div className="rt-row__avatar rt-row__avatar--guild">{entry.icon || '🛡️'}</div>
                : <LordAvatar templateId={entry.lordAvatarTemplateId} />}
              <span className="rt-row__name">
                {(isGuild ? entry.name : entry.firstName) || t('common.lord')}
                {isMine(entry) && <span className="rt-row__me-tag">{t('rating.youTag')}</span>}
              </span>
              <span className={`rt-row__metric ${mode === 'aphrodites' ? 'rt-row__metric--pink' : ''}`}>
                {metricFor(mode, entry)}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
