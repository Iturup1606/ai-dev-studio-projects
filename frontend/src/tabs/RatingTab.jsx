import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../utils/api';
import { heroCardInsertSrc, resolveLordAvatarTemplateId } from '../data/heroesCatalog';
import TabTitleRow from '../components/TabTitleRow';
import { fmtFull } from '../utils/gameFormat';
import { frameArtSrc } from '../utils/avatarFrames';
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
  // Итоги ЗАКРЫВШЕГОСЯ сезона. Живые доски после вайпа показывают уже новый
  // сезон, и узнать, кто победил в прошлом, игроку было неоткуда. Приз лежит
  // прямо в строке (см. archive), поэтому ступени искать не нужно.
  {
    id: 'prevProsperity',
    icon: '/images/rating/icons/mode-power.webp',
    endpoint: '/api/leaderboard/previous-season?board=prosperity',
    archive: true,
  },
  {
    id: 'prevPvp',
    icon: '/images/rating/icons/mode-pvp.webp',
    endpoint: '/api/leaderboard/previous-season?board=pvp',
    archive: true,
  },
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

function LordAvatar({ templateId, frame, className = 'rt-row__avatar' }) {
  const tid = resolveLordAvatarTemplateId({ lordAvatarTemplateId: templateId });
  // 1.9.83: тот же арт, что в профиле и внутри карточки героя (card-insert).
  // Кодексный портрет — поясной кроп, и аватарка в рейтинге не совпадала с той,
  // что игрок видит у себя в профиле.
  // Рамка портрета (запрос игроков): CSS-свечение по id рамки + арт-оверлей у
  // founder/season/beta (тот же класс .profile-cosmetic-frame, что в профиле).
  // Обертка нужна, потому что у круга overflow:hidden — оверлей кладём сиблингом.
  const frameId = frame && frame !== 'frame_none' ? frame : null;
  const art = frameArtSrc(frameId);
  return (
    <div className={`${className}-wrap`}>
      <div className={`${className} ${frameId ? `rt-avatar-frame--${frameId}` : ''}`}>
        <img key={tid} src={heroCardInsertSrc(tid)} alt="" loading="lazy" decoding="async" />
      </div>
      {art && <img className="profile-cosmetic-frame" src={art} alt="" aria-hidden />}
    </div>
  );
}

/** Аватар строки/подиума: у альянсов вместо портрета — герб доски. */
function EntryAvatar({ isGuild, entry, className }) {
  if (isGuild) {
    return (
      <div className={`${className} rt-avatar--guild`}>
        <RatingIcon src="/images/rating/icons/mode-guilds.webp" />
      </div>
    );
  }
  return <LordAvatar templateId={entry.lordAvatarTemplateId} frame={entry.frame} className={className} />;
}

/** Карточка подиума (макет rating-v2: 1 место по центру, 2 слева, 3 справа). */
function PodiumCard({ t, entry, place, mode, isGuild, isMine, prize }) {
  const chips = prizeParts(t, prize);
  return (
    <div className={`rt-podium__card rt-podium__card--${place} ${isMine ? 'rt-podium__card--me' : ''}`}>
      <span className="rt-podium__place">{place}</span>
      <EntryAvatar isGuild={isGuild} entry={entry} className="rt-podium__avatar" />
      <span className="rt-podium__name">
        {(isGuild ? entry.name : entry.firstName) || t('common.lord')}
      </span>
      <span className="rt-podium__metric">{metricFor(mode, entry)}</span>
      {chips.length > 0 && (
        <span className="rt-podium__prizes">
          {chips.map((chip) => (
            <span key={chip.key} className="rt-podium__prize">
              <img className="rt-prize__icon" src={chip.icon} alt="" aria-hidden loading="lazy" decoding="async" />
              {chip.text}
            </span>
          ))}
        </span>
      )}
    </div>
  );
}

// Числовое значение метрики доски — отдельно от разметки, потому что по нему
// ещё считается отставание игрока от призового места.
function metricValue(mode, entry) {
  if (!entry) return 0;
  // Доски прошлого сезона несут те же поля, что и живые, поэтому и читаются
  // теми же строками — отдельной ветки на каждую им не нужно.
  if (mode === 'prosperity' || mode === 'prevProsperity') return entry.prosperity ?? 0;
  if (mode === 'power') return entry.power ?? 0;
  if (mode === 'floors') return entry.pveTier ?? 0; // рейтинг «Данж» — глубина подземелья
  if (mode === 'pvp' || mode === 'prevPvp') return entry.arenaRating ?? 0;
  // Альянсы сортируются по СЛАВЕ (1.9.32); мощь показываем второй строкой —
  // владелец просил, чтобы её было видно, но она не заменяла рейтинг.
  if (mode === 'guilds') return entry.glory ?? 0;
  return entry.wins ?? 0;
}

function metricFor(mode, entry) {
  const icon = MODES.find((item) => item.id === mode)?.icon;
  // Полные числа (запрос игроков): в доске места решают десятки очков, и «1.5K»
  // скрывало реальное отставание. Compact fmt остаётся для казны и цен.
  return <><RatingIcon src={icon} className="rt-row__metric-icon" /> {fmtFull(metricValue(mode, entry))}</>;
}

/**
 * Награда за место — ИЗ ТАБЛИЦЫ СЕРВЕРА (`/api/leaderboard/rewards`), не из
 * своей копии. Ровно та болезнь, из-за которой экраны обещали алмазы там, где
 * их давно нет: цифры на клиенте расходятся с выдачей на сервере. Здесь клиент
 * только ищет свою ступень в присланной таблице.
 */
function prizeForPlace(tiers, place) {
  if (!Array.isArray(tiers)) return null;
  const tier = tiers.find((t) => place >= t.from && place <= t.to);
  if (!tier) return null;
  // summonCards — пачка обычных карт призыва (места 11–20 у застройки), в
  // отличие от cards, где ключ это редкость. Поле обязано пройти насквозь:
  // без него строка показывала только алмазы, а карты молча пропадали.
  return {
    crystals: tier.crystals,
    cards: tier.cards || {},
    summonCards: tier.summonCards || 0,
  };
}

// Арты призов. Отдельного изображения под редкость карты в проекте нет,
// поэтому мифик берёт золотую карту призыва, а легендарка — обычную: обе уже
// нарисованы и читаются игроком, в отличие от эмодзи 🎴.
const PRIZE_ART = {
  crystals: '/images/ui/res/res-crystal.webp',
  card: '/images/ui/res/res-summon-card.webp',
  cardGold: '/images/ui/res/res-summon-card-gold.webp',
};
const cardArtFor = (rarity) => (rarity === 'mythic' ? PRIZE_ART.cardGold : PRIZE_ART.card);

/**
 * Приз → части вида { key, icon, text }. Подиум рисует их отдельными чипами,
 * обычная строка — в ряд. Иконка картинкой, а не эмодзи: эмодзи выглядят
 * по-разному на разных устройствах и рядом с игровым артом смотрятся чужими.
 */
function prizeParts(t, prize) {
  if (!prize) return [];
  const parts = [];
  // Сумму пишем полным числом: fmt() сократил бы 10 000 до «10.0К», а игроку
  // важна точная — в макете она тоже без сокращений.
  if (prize.crystals > 0) {
    parts.push({ key: 'crystals', icon: PRIZE_ART.crystals, text: String(prize.crystals) });
  }
  for (const [rarity, count] of Object.entries(prize.cards || {})) {
    if (!(count > 0)) continue;
    // Неизвестная редкость не должна печатать сырой ключ — падаем на её код.
    const nameKey = `rating.prize.cardName.${rarity}`;
    const name = t(nameKey) === nameKey ? rarity : t(nameKey);
    parts.push({
      key: `card_${rarity}`,
      icon: cardArtFor(rarity),
      text: count > 1 ? `${name} ×${count}` : name,
    });
  }
  // Обычные карты призыва пачкой — без редкости (места 11–20 у застройки).
  if (prize.summonCards > 0) {
    parts.push({
      key: 'summonCards',
      icon: PRIZE_ART.card,
      text: t('rating.prize.summonCards', { n: prize.summonCards }),
    });
  }
  return parts;
}

/** Приз одной строкой — для строк рейтинга и закреплённой строки. */
function PrizeLine({ t, prize, className = '' }) {
  const parts = prizeParts(t, prize);
  if (!parts.length) return <span className={`rt-prize rt-prize--none ${className}`}>{t('rating.prize.none')}</span>;
  return (
    <span className={`rt-prize ${className}`}>
      {parts.map((p) => (
        <span key={p.key} className="rt-prize__part">
          <img className="rt-prize__icon" src={p.icon} alt="" aria-hidden loading="lazy" decoding="async" />
          {p.text}
        </span>
      ))}
    </span>
  );
}

/**
 * Ближайшее место, которое даст награду ЛУЧШЕ текущей, и сколько до него не
 * хватает. Отставание берём по реальному сопернику из загруженного списка —
 * своей формулы рейтинга у экрана нет и быть не должно.
 */
function nextPrizeTarget(tiers, list, mode, myEntry) {
  if (!Array.isArray(tiers) || !myEntry) return null;
  const better = tiers.filter((t) => t.to < myEntry.rank).sort((a, b) => b.to - a.to)[0]
    // Игрок ниже всей призовой зоны — целимся в её нижнюю границу.
    || (tiers.length ? tiers[tiers.length - 1] : null);
  if (!better || better.to >= myEntry.rank) return null;
  const holder = list.find((e) => e.rank === better.to);
  const gap = holder ? metricValue(mode, holder) - metricValue(mode, myEntry) : null;
  return {
    place: better.to,
    gap: gap > 0 ? gap : null,
    prize: { crystals: better.crystals, cards: better.cards || {} },
  };
}

function RewardsPanel({ t, data, mode, onClose, suppressRanks = false }) {
  // 1.9.79: если у доски есть НОВАЯ таблица призов (она рисуется прямо в
  // строках), старые ступени беты для неё не показываем — два разных набора
  // цифр про один и тот же сезон на одном экране это не «подробнее», а враньё.
  const showRanks = !suppressRanks && data.rewardedLeaderboards?.includes(mode);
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
  // 1.9.79: таблица призов сезона с сервера. Экран её только рисует.
  const [ratingRewards, setRatingRewards] = useState(null);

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

  // Таблица призов сезона. Молча падаем — просто не покажем награды в строках.
  useEffect(() => {
    let alive = true;
    api('/api/leaderboard/rewards')
      .then((data) => { if (alive && data?.boards) setRatingRewards(data); })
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

  // Ступени призов текущей доски. null — доска без наград (альянс, башня и
  // прочие): тогда колонка приза не рисуется вовсе.
  const tiers = ratingRewards?.boards?.[mode] || null;
  // Архив прошлого сезона: приз у каждой строки свой и приходит вместе с ней,
  // ступени искать не в чем. Флаг нужен, чтобы колонка приза всё-таки
  // рисовалась — она завязана на наличие ступеней.
  const isArchive = !!cfg?.archive;
  const showPrizes = !!tiers || isArchive;
  const podium = list.slice(0, 3);
  const restRows = list.slice(3);
  const myEntry = list.find(isMine) || null;
  const myPrize = tiers && myEntry ? prizeForPlace(tiers, myEntry.rank) : null;
  const myTarget = nextPrizeTarget(tiers, list, mode, myEntry);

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
        <RewardsPanel t={t} data={rewards} mode={mode} suppressRanks={!!tiers} onClose={() => setPrizesOpen(false)} />
      )}

      {error && <p className="rt-state rt-state--error">{error}</p>}
      {showLoading && <p className="rt-state">{t('rating.loading')}</p>}
      {showEmpty && (
        <p className="rt-state">{t('rating.empty')}</p>
      )}

      {/* Подиум: первая тройка карточками (макет rating-v2). Порядок в DOM —
          2·1·3, чтобы победитель стоял по центру и без абсолютных координат. */}
      {podium.length === 3 && (
        <div className="rt-podium">
          {[podium[1], podium[0], podium[2]].map((entry) => (
            <PodiumCard
              key={entry.id ?? entry.rank}
              t={t}
              entry={entry}
              place={entry.rank}
              mode={mode}
              isGuild={isGuild}
              isMine={isMine(entry)}
              prize={isArchive ? (entry.prize || null) : (tiers ? prizeForPlace(tiers, entry.rank) : null)}
            />
          ))}
        </div>
      )}

      {list.length > 0 && (
        <div className={`rt-list ${myEntry ? 'rt-list--sticky-me' : ''}`}>
          {(podium.length === 3 ? restRows : list).map((entry) => {
            const prize = isArchive ? (entry.prize || null) : (tiers ? prizeForPlace(tiers, entry.rank) : null);
            return (
              <div
                key={entry.id ?? entry.rank}
                className={`rt-row ${isMine(entry) ? 'rt-row--me' : ''} ${entry.rank <= 3 ? 'rt-row--podium' : ''} ${showPrizes && !prize ? 'rt-row--noprize' : ''}`}
              >
                <span className={`rt-row__rank ${rankBadgeClass(entry.rank)}`}>
                  {rankMedal(entry.rank)}
                </span>
                <EntryAvatar isGuild={isGuild} entry={entry} className="rt-row__avatar" />
                <span className="rt-row__name">
                  <span className="rt-row__name-title">
                    {(isGuild ? entry.name : entry.firstName) || t('common.lord')}
                    {isMine(entry) && <span className="rt-row__me-tag">{t('rating.youTag')}</span>}
                  </span>
                  <em className="rt-row__name-sub">
                    {/* Мощь альянса — строкой под названием (просьба владельца). */}
                    {isGuild
                      ? <>{t('alliance.overview.power')}: {fmtFull(entry.totalPower ?? 0)}</>
                      : metricFor(mode, entry)}
                  </em>
                </span>
                {/* Приз в строке — у досок с наградами и у архива сезона. */}
                {showPrizes
                  ? <PrizeLine t={t} prize={prize} className="rt-row__prize" />
                  : (
                    <span className={`rt-row__metric ${mode === 'aphrodites' ? 'rt-row__metric--pink' : ''}`}>
                      {metricFor(mode, entry)}
                    </span>
                  )}
              </div>
            );
          })}
        </div>
      )}

      {/* Своя строка — закреплена снизу (макет rating-v2). sticky, а не fixed:
          у вкладки есть предок с backdrop-filter, и fixed внутри неё уезжает за
          экран — этот капкан уже ловил нас на трёх других экранах. */}
      {myEntry && (
        <div className="rt-myrow">
          <span className="rt-myrow__rank">{myEntry.rank}</span>
          <EntryAvatar isGuild={isGuild} entry={myEntry} className="rt-myrow__avatar" />
          <span className="rt-myrow__body">
            <span className="rt-myrow__name">{t('rating.you')}</span>
            <span className="rt-myrow__metric">
              {metricFor(mode, myEntry)}
              {myTarget?.gap != null && (
                <em className="rt-myrow__gap">
                  {t('rating.gapToPlace', { place: myTarget.place, n: fmtFull(myTarget.gap) })}
                </em>
              )}
            </span>
            {tiers && (myPrize || myTarget) && (
              <span className="rt-myrow__prize">
                {myPrize
                  ? t('rating.myPrizeLabel')
                  : t('rating.prizeAtPlaceLabel', { place: myTarget.place })}
                <PrizeLine t={t} prize={myPrize || myTarget.prize} />
              </span>
            )}
          </span>
        </div>
      )}
    </div>
  );
}
