import React, { lazy, Suspense } from 'react';
import NavIcon from '../components/NavIcon';
import PvpSeasonPanel from '../components/PvpSeasonPanel';
const LazyLeaderboardsPanel = lazy(() => import('../components/LeaderboardsPanel'));
import HeroCard from '../components/HeroCard';
import TabTitleRow from '../components/TabTitleRow';
import { heroLordCircleSrc } from '../data/heroesCatalog';
import { fmt } from '../utils/gameFormat';
import { TAB_ICONS } from '../constants/tabIcons';
import { WORLDS } from '../constants/worlds';


export default function RatingTab({
  userId, lordNick, lord, wins, losses, power, heroes, mapProgress, season,
  guildId, towerFloor, pveTier, lordAvatarTemplateId, avatarRevision, onUserUpdate,
}) {
  const totalStages = Object.values(mapProgress).reduce((s, v) => s + Math.max(0, v + 1), 0);
  const winRate = wins + losses > 0 ? Math.round((wins / (wins + losses)) * 100) : 0;
  const ratingAvatarCircleSrc = heroLordCircleSrc(lordAvatarTemplateId || heroes?.[0]?.templateId);

  const stats = [
    { img: TAB_ICONS.battle, label: 'Мощь армии', value: fmt(power), color: '#f6cd5f' },
    { glyph: 'W', label: 'Побед', value: wins, color: '#6fcf97' },
    { glyph: 'L', label: 'Поражений', value: losses, color: '#e05555' },
    { glyph: '%', label: 'Винрейт', value: `${winRate}%`, color: '#7b7bff' },
    { img: TAB_ICONS.heroes, label: 'Героев', value: heroes.length, color: '#b27cff' },
    { img: TAB_ICONS.mines, label: 'Этапов пройдено', value: totalStages, color: '#5aa7e0' },
    { glyph: '👑', label: 'Уровень Лорда', value: lord.level, color: '#e8b94d' },
    { img: TAB_ICONS.altar, label: 'Легендарных', value: heroes.filter((h) => h.rarity === 'legendary' || h.rarity === 'mythic').length, color: '#c0392b' },
  ];

  return (
    <div className="tab-content">
      <TabTitleRow titleImg={TAB_ICONS.rating} title="Рейтинг" helpId="tabs.rating" />

      <div className="rating-hero-banner">
        <div className="rating-avatar">
          <img key={lordAvatarTemplateId || ratingAvatarCircleSrc} className="rating-avatar__img hero-bust-crop" src={ratingAvatarCircleSrc} alt="" loading="lazy" decoding="async" />
        </div>
        <div>
          <h3 className="rating-nick">{lordNick || 'Лорд'}</h3>
          <p className="rating-sub">Лорд {lord.level} уровня · Age of Blood</p>
        </div>
      </div>

      <div className="rating-stats-grid">
        {stats.map((s) => (
          <div key={s.label} className="rating-stat-card">
            {s.img
              ? <NavIcon src={s.img} alt="" className="rating-stat-icon-img" />
              : <span className="rating-stat-glyph">{s.glyph}</span>}
            <b className="rating-stat-val" style={{ color: s.color }}>{s.value}</b>
            <span className="rating-stat-label">{s.label}</span>
          </div>
        ))}
      </div>

      <PvpSeasonPanel season={season} userId={userId} fmt={fmt} onUserUpdate={onUserUpdate} />

      <Suspense fallback={<p className="altar-desc">Загрузка рейтингов…</p>}>
        <LazyLeaderboardsPanel
          userId={userId}
          fmt={fmt}
          myPower={power}
          myTower={towerFloor ?? 0}
          myPve={pveTier ?? 0}
          myArenaRating={season?.arenaRating}
          myGuildId={guildId}
          lordAvatarTemplateId={lordAvatarTemplateId}
          avatarRevision={avatarRevision}
        />
      </Suspense>

      <div className="rating-progress-section" style={{ marginTop: 16 }}>
        <h3 className="section-title">📈 Прогресс мира</h3>
        {WORLDS.map((w) => {
          const unlocked = mapProgress[w.id] ?? -1;
          const pct = unlocked < 0 ? 0 : Math.round(((unlocked + 1) / 10) * 100);
          return (
            <div key={w.id} className="rating-world-row">
              <span style={{ fontSize: 16 }}>{w.icon}</span>
              <span className="rating-world-name">{w.name}</span>
              <div className="rating-world-bar">
                <div className="rating-world-fill" style={{ width: `${pct}%`, background: w.color }} />
              </div>
              <span className="rating-world-pct">{unlocked < 0 ? '🔒' : `${pct}%`}</span>
            </div>
          );
        })}
      </div>

      <div className="rating-top-heroes">
        <h3 className="section-title">
          <NavIcon src={TAB_ICONS.heroes} alt="" className="section-title__icon" /> Топ герои
        </h3>
        {heroes.length === 0
          ? <p className="empty-text">Призови героев в Алтаре</p>
          : (
            <div className="heroes-grid">
              {[...heroes].sort((a, b) => b.level - a.level).slice(0, 6).map((h) => (
                <HeroCard key={h.uid} hero={h} />
              ))}
            </div>
          )}
      </div>
    </div>
  );
}
