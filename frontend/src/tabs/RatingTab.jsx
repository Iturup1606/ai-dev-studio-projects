import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../utils/api';
import { heroLordCircleSrc, resolveLordAvatarTemplateId } from '../data/heroesCatalog';
import TabTitleRow from '../components/TabTitleRow';
import { fmt } from '../utils/gameFormat';
import { TAB_ICONS } from '../constants/tabIcons';
import { useI18n } from '../i18n';
import './RatingTab.css';

const MODES = [
  // Главный зачёт сезона — кто быстрее отстроил город за 30 дней.
  { id: 'prosperity', icon: '/images/rating/icons/mode-power.webp', endpoint: '/api/leaderboard/prosperity' },
  { id: 'power', icon: '/images/rating/icons/mode-power.webp', endpoint: '/api/leaderboard' },
  { id: 'floors', icon: '/images/rating/icons/mode-floors.webp', endpoint: '/api/leaderboard/floors' },
  { id: 'pvp', icon: '/images/rating/icons/mode-pvp.webp', endpoint: '/api/pvp/leaderboard' },
  { id: 'guilds', icon: '/images/rating/icons/mode-guilds.webp', endpoint: '/api/leaderboard/guilds', guild: true },
  { id: 'wins', icon: '/images/rating/icons/mode-wins.webp', endpoint: '/api/leaderboard/wins' },
  { id: 'aphrodites', icon: '/images/rating/icons/mode-aphrodites.webp', endpoint: '/api/leaderboard/aphrodites' },
];

const REWARD_ICONS = {
  heroCard: '/images/season-pass/reward-summon-cards.webp',
  crystals: '/images/ui/res/res-crystal.webp',
  frame: '/images/rating/icons/reward-beta-frame.webp',
  crown: '/images/rating/icons/reward-beta-crown.webp',
  role: '/images/rating/icons/reward-beta-crown.webp',
  heroSkin: '/images/rating/icons/reward-hero-skin.webp',
  materials: '/images/ui/misc/icon-material-pack.webp',
  resources: '/images/rating/icons/reward-resources.webp',
  badge: '/images/rating/icons/reward-badge.webp',
};

const SPECIAL_ICONS = {
  bug_bounty: '/images/rating/icons/special-bug-bounty.webp',
  best_idea: '/images/rating/icons/special-best-idea.webp',
  daily_active: '/images/rating/icons/special-daily-active.webp',
  helper: '/images/rating/icons/special-helper.webp',
  beta_finisher: '/images/rating/icons/special-beta-finisher.webp',
};

function RatingIcon({ src, className = '' }) {
  return <img className={`rt-art-icon ${className}`} src={src} alt="" aria-hidden loading="lazy" decoding="async" />;
}

function rewardIconSrc(reward) {
  if (reward?.type === 'chest') {
    const tier = reward.tier === 'high' ? 'epic' : reward.tier || 'common';
    return `/images/ui/chest/boss_${tier}_chest.webp`;
  }
  if (reward?.type === 'frame' && reward.id === 'season_elite_frame') {
    return '/images/ui/cosmetics/season-elite-frame.webp';
  }
  return REWARD_ICONS[reward?.type] || '/images/rating/icons/reward-grand-chest.webp';
}

// Локализованный текст награды из структурных полей (type/tier/amount).
// Бэкенд шлёт ещё и r.text (RU) — используем как запасной вариант.
function rewardLabel(t, r) {
  if (!r) return '';
  const n = r.amount;
  switch (r.type) {
    case 'crystals': return t('rating.prizes.reward.crystals', { n });
    case 'chest': {
      const tierLbl = t(`rating.prizes.reward.tier_${r.tier || 'common'}`);
      return n && n > 1 ? t('rating.prizes.reward.chestN', { n, tier: tierLbl }) : tierLbl;
    }
    case 'heroCard': return t('rating.prizes.reward.heroCard');
    case 'heroSkin': return t('rating.prizes.reward.heroSkin');
    case 'frame': return t('rating.prizes.reward.frame');
    case 'crown': return t('rating.prizes.reward.crown');
    case 'role': return t('rating.prizes.reward.role');
    case 'materials': return t('rating.prizes.reward.materials');
    case 'badge': return t('rating.prizes.reward.badge');
    case 'resources': return t('rating.prizes.reward.resources');
    default: return r.text || '';
  }
}

function rankMedal(rank) {
  return rank <= 3 ? String(rank) : `#${rank}`;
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
  const icon = MODES.find((item) => item.id === mode)?.icon;
  let value = entry.wins ?? 0;
  if (mode === 'prosperity') value = entry.prosperity ?? 0;
  if (mode === 'power') value = entry.power;
  if (mode === 'floors') value = entry.pveTier ?? 0; // рейтинг «Данж» — глубина подземелья
  if (mode === 'pvp') value = entry.arenaRating ?? 0;
  // Альянсы сортируются по СЛАВЕ (1.9.32); мощь показываем второй строкой —
  // владелец просил, чтобы её было видно, но она не заменяла рейтинг.
  // Альянсы сортируются по СЛАВЕ; мощь переехала под название альянса.
  if (mode === 'guilds') {
    return <><RatingIcon src={icon} className="rt-row__metric-icon" /> {fmt(entry.glory ?? 0)}</>;
  }
  return <><RatingIcon src={icon} className="rt-row__metric-icon" /> {fmt(value)}</>;
}

function RewardsPanel({ t, data, mode, onClose }) {
  const showRanks = data.rewardedLeaderboards?.includes(mode);
  // 1.4.9: у каждого рейтинга свои призовые (застройка > pvp; гильдии — без).
  const tiers = data.rankTiersByMode?.[mode] || data.rankTiers || [];
  const special = data.specialRewards || [];
  // 1.9.50: окно уходит ПОРТАЛОМ в body. Оно позиционируется position:fixed,
  // а любой предок с backdrop-filter или transform перестаёт быть экраном для
  // такого элемента и становится его системой координат: окно обрезалось на
  // середине, под ним просвечивала карта. Ровно эта ловушка уже ловила нас в
  // трёх других экранах — лечится только выносом из-под такого предка.
  if (typeof document === 'undefined') return null;
  return createPortal((
    <div className="rt-prizes-overlay" role="dialog" aria-modal="true" aria-label={t('rating.prizes.title')} onClick={onClose}>
      <div className="rt-prizes" onClick={(e) => e.stopPropagation()}>
        <div className="rt-prizes__head">
          <h3 className="rt-prizes__title"><RatingIcon src="/images/rating/icons/reward-grand-chest.webp" /> {t('rating.prizes.title')}</h3>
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
                    {i === 0 && <RatingIcon src="/images/rating/icons/reward-beta-crown.webp" className="rt-tier__crown-art" />}
                    <span className="rt-tier__badge">{tier.labelKey ? t(tier.labelKey) : tier.label}</span>
                    <ul className="rt-tier__rewards">
                      {(tier.rewards || []).map((r, j) => (
                        <li key={j} className={`rt-tier__reward ${r.exclusive ? 'rt-tier__reward--excl' : ''}`}>
                          <span className="rt-tier__reward-icon"><RatingIcon src={rewardIconSrc(r)} /></span>
                          <span className="rt-tier__reward-text">{rewardLabel(t, r)}</span>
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
                    <span className="rt-special__icon"><RatingIcon src={SPECIAL_ICONS[s.id] || '/images/rating/icons/reward-grand-chest.webp'} /></span>
                    <span className="rt-special__body">
                      <span className="rt-special__title">{t(`rating.prizes.special_reward.${s.id}.title`) !== `rating.prizes.special_reward.${s.id}.title` ? t(`rating.prizes.special_reward.${s.id}.title`) : s.title}</span>
                      <span className="rt-special__text">{t(`rating.prizes.special_reward.${s.id}.text`) !== `rating.prizes.special_reward.${s.id}.text` ? t(`rating.prizes.special_reward.${s.id}.text`) : s.text}</span>
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}

          {data.note && <p className="rt-prizes__note">{t('rating.prizes.note')}</p>}
        </div>
      </div>
    </div>
  ), document.body);
}

// Форматирует оставшееся время сезона: «Xд Yч» / «Yч Zм» / «Zм».
function fmtSeasonLeft(ms, t) {
  const totalMin = Math.max(0, Math.ceil(ms / 60000));
  const d = Math.floor(totalMin / (60 * 24));
  const h = Math.floor((totalMin % (60 * 24)) / 60);
  const m = totalMin % 60;
  if (d > 0) return t('rating.seasonTimerDH', { d, h });
  if (h > 0) return t('rating.seasonTimerHM', { h, m });
  return t('rating.seasonTimerM', { m });
}

export default function RatingTab({
  userId, guildId, lordAvatarTemplateId, avatarRevision = 0, seasonEndAt = null,
}) {
  const { t } = useI18n();
  const [mode, setMode] = useState('power');
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    if (!seasonEndAt) return undefined;
    const id = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(id);
  }, [seasonEndAt]);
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

      {seasonEndAt && (
        <div className="rt-season-timer">
          ⏳ {t('rating.seasonEndsIn')} <b>{fmtSeasonLeft(seasonEndAt - nowTick, t)}</b>
        </div>
      )}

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
            <RatingIcon src={m.icon} className="rt-mode-tab__icon" />
            <span className="rt-mode-tab__label">{t(`rating.mode.${m.id}`)}</span>
          </button>
        ))}
      </div>

      <div className="rt-subhead">
        <p className="rt-mode-hint">{t(`rating.hint.${mode}`)}</p>
        {rewards && ['prosperity', 'pvp', 'guilds'].includes(mode) && (
          <button
            type="button"
            className="rt-prizes-btn"
            onClick={() => setPrizesOpen(true)}
          >
            <RatingIcon src="/images/rating/icons/reward-grand-chest.webp" /> {t('rating.prizes.button')}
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
                ? <div className="rt-row__avatar rt-row__avatar--guild"><RatingIcon src="/images/rating/icons/mode-guilds.webp" /></div>
                : <LordAvatar templateId={entry.lordAvatarTemplateId} />}
              <span className="rt-row__name">
                <span className="rt-row__name-title">
                  {(isGuild ? entry.name : entry.firstName) || t('common.lord')}
                  {isMine(entry) && <span className="rt-row__me-tag">{t('rating.youTag')}</span>}
                </span>
                {/* Мощь альянса — строкой под названием (просьба владельца). */}
                {isGuild && <em className="rt-row__name-sub">{t('alliance.overview.power')}: {fmt(entry.totalPower ?? 0)}</em>}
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
