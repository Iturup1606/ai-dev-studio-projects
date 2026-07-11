import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../utils/api';
import { heroLordCircleSrc, heroLordFullSrc, resolveLordAvatarTemplateId } from '../data/heroesCatalog';
import './LeaderboardsPanel.css';

const MODES = [
  { id: 'power', label: 'Мощь', icon: '⚡', endpoint: '/api/leaderboard' },
  { id: 'floors', label: 'Этажи', icon: '🗼', endpoint: '/api/leaderboard/floors' },
  { id: 'pvp', label: 'PvP', icon: '🏆', endpoint: '/api/pvp/leaderboard' },
  { id: 'guilds', label: 'Гильдии', icon: '🛡️', endpoint: '/api/leaderboard/guilds' },
];

const PODIUM_ORDER = [2, 1, 3];

function rankMedal(rank) {
  if (rank === 1) return '🥇';
  if (rank === 2) return '🥈';
  if (rank === 3) return '🥉';
  return `#${rank}`;
}

function podiumClass(rank) {
  if (rank === 1) return 'lb-podium-card--gold';
  if (rank === 2) return 'lb-podium-card--silver';
  if (rank === 3) return 'lb-podium-card--bronze';
  return '';
}

function podiumHeroClass(rank) {
  if (rank === 1) return 'lb-podium-hero--gold';
  if (rank === 2) return 'lb-podium-hero--silver';
  if (rank === 3) return 'lb-podium-hero--bronze';
  return '';
}

function orderPodium(entries) {
  return PODIUM_ORDER.map((rank) => entries.find((e) => e.rank === rank)).filter(Boolean);
}

function patchMyAvatar(rows, userId, lordAvatarTemplateId) {
  if (!lordAvatarTemplateId || !rows?.length) return rows;
  return rows.map((e) => (e.id === userId ? { ...e, lordAvatarTemplateId } : e));
}

function LordCircleAvatar({ templateId, className = '' }) {
  const tid = resolveLordAvatarTemplateId({ lordAvatarTemplateId: templateId });
  return (
    <div className={`lb-avatar-circle ${className}`}>
      <img key={tid} src={heroLordCircleSrc(tid)} alt="" loading="lazy" />
    </div>
  );
}

function PlayerPodium({ entries, userId, renderValue, renderSub }) {
  const ordered = orderPodium(entries);
  if (!ordered.length) return null;

  return (
    <div className="lb-podium-stage">
      <div className="lb-podium-stage__floor" aria-hidden />
      <div className="lb-podium-heroes">
        {ordered.map((p) => (
          <div
            key={p.id}
            className={`lb-podium-hero lb-podium-hero--rank${p.rank} ${podiumHeroClass(p.rank)} ${p.id === userId ? 'lb-podium-hero--me' : ''}`}
          >
            <span className="lb-podium-hero__medal">{rankMedal(p.rank)}</span>
            <div className="lb-podium-hero__figure-wrap">
              <img
                key={resolveLordAvatarTemplateId({ lordAvatarTemplateId: p.lordAvatarTemplateId })}
                className="lb-podium-hero__figure"
                src={heroLordFullSrc(resolveLordAvatarTemplateId({ lordAvatarTemplateId: p.lordAvatarTemplateId }))}
                alt=""
                loading="lazy"
              />
            </div>
            <div className="lb-podium-hero__plinth" />
            <span className="lb-podium-hero__name">
              {p.firstName}
              {p.id === userId ? ' (ты)' : ''}
            </span>
            <span className="lb-podium-hero__value">{renderValue(p)}</span>
            {renderSub && <span className="lb-podium-hero__sub">{renderSub(p)}</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

function PlayerRow({ p, userId, metric, extra, metricClass = '' }) {
  return (
    <div className={`lb-row ${p.id === userId ? 'lb-row--me' : ''}`}>
      <span className="lb-row__rank">{rankMedal(p.rank)}</span>
      <LordCircleAvatar templateId={p.lordAvatarTemplateId} className="lb-row__avatar" />
      <span className="lb-row__name">
        {p.firstName}
        {p.id === userId ? ' (ты)' : ''}
      </span>
      <span className={`lb-row__metric ${metricClass}`}>{metric}</span>
      {extra && <span className="lb-row__extra">{extra}</span>}
    </div>
  );
}

function GuildPodium({ entries }) {
  return (
    <div className="lb-podium lb-podium--guilds">
      {orderPodium(entries).map((g) => (
        <div key={g.id} className={`lb-podium-card lb-podium-card--guild ${podiumClass(g.rank)}`}>
          <span className="lb-podium-card__emblem">{g.icon}</span>
          <span className="lb-podium-card__medal">{rankMedal(g.rank)}</span>
          <span className="lb-podium-card__name">{g.name}</span>
          <span className="lb-podium-card__value">⚡ {g.totalPower}</span>
          <span className="lb-podium-card__sub">{g.memberCount} чел. · босс ур.{g.bossLevel}</span>
        </div>
      ))}
    </div>
  );
}

function GuildRow({ g }) {
  return (
    <div className="lb-row lb-row--guild">
      <span className="lb-row__rank">{rankMedal(g.rank)}</span>
      <span className="lb-row__emblem">{g.icon}</span>
      <span className="lb-row__name">{g.name}</span>
      <span className="lb-row__metric lb-row__metric--gold">⚡ {g.totalPower}</span>
      <span className="lb-row__extra">{g.memberCount} · 🏆{g.bossDefeated}</span>
    </div>
  );
}

export default function LeaderboardsPanel({
  userId,
  fmt,
  myPower,
  myTower,
  myPve,
  myArenaRating,
  myGuildId,
  lordAvatarTemplateId,
  avatarRevision = 0,
}) {
  const [mode, setMode] = useState('power');
  const [cache, setCache] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadMode = useCallback(async (modeId) => {
    const cfg = MODES.find((m) => m.id === modeId);
    if (!cfg) return;
    setLoading(true);
    setError('');
    try {
      const data = await api(cfg.endpoint);
      setCache((prev) => ({ ...prev, [modeId]: data.leaderboard || [] }));
    } catch (e) {
      setError(e?.message || 'Не удалось загрузить рейтинг');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (avatarRevision > 0) setCache({});
  }, [avatarRevision]);

  useEffect(() => {
    if (!cache[mode]) loadMode(mode);
  }, [mode, cache, loadMode]);

  const list = useMemo(
    () => patchMyAvatar(cache[mode] || [], userId, lordAvatarTemplateId),
    [cache, mode, userId, lordAvatarTemplateId],
  );
  const podium = list.filter((e) => e.rank <= 3);
  const rest = list.filter((e) => e.rank > 3);

  const myRank = useMemo(() => {
    if (mode === 'guilds') {
      if (!myGuildId) return null;
      return list.find((g) => g.id === myGuildId)?.rank ?? null;
    }
    return list.find((p) => p.id === userId)?.rank ?? null;
  }, [list, mode, userId, myGuildId]);

  const mySummary = useMemo(() => {
    if (mode === 'power') return myPower != null ? `⚡ ${fmt(myPower)}` : null;
    if (mode === 'floors') return `🗼 ${myTower ?? 0} · 👹 ${myPve ?? 0}`;
    if (mode === 'pvp') return myArenaRating != null ? `🏅 ${myArenaRating}` : null;
    if (mode === 'guilds' && !myGuildId) return 'Вступи в гильдию';
    return null;
  }, [mode, myPower, myTower, myPve, myArenaRating, myGuildId, fmt]);

  return (
    <section className="lb-panel">
      <div className="lb-panel__head">
        <h3 className="lb-panel__title">🏛️ Зал славы</h3>
        {myRank != null && (
          <span className="lb-panel__my-rank">Твоё место: <b>#{myRank}</b></span>
        )}
        {myRank == null && mySummary && mode !== 'guilds' && (
          <span className="lb-panel__my-rank">{mySummary}</span>
        )}
      </div>

      <div className="lb-mode-tabs" role="tablist">
        {MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={mode === m.id}
            className={`lb-mode-tab ${mode === m.id ? 'lb-mode-tab--active' : ''}`}
            onClick={() => setMode(m.id)}
          >
            <span className="lb-mode-tab__icon" aria-hidden>{m.icon}</span>
            <span>{m.label}</span>
          </button>
        ))}
      </div>

      <p className="lb-mode-hint">
        {mode === 'power' && 'Сумма характеристик всех героев в отряде.'}
        {mode === 'floors' && 'Башня, подземелье и этапы карты мира.'}
        {mode === 'pvp' && 'Рейтинг арены — победы против других лордов.'}
        {mode === 'guilds' && 'Сила альянса: мощь участников и победы над боссом.'}
      </p>

      {error && <p className="sheet-error">{error}</p>}
      {loading && !list.length && <p className="empty-text">Загрузка рейтинга…</p>}

      {!loading && list.length === 0 && !error && (
        <p className="empty-text">Пока нет записей — сыграй и попади в таблицу!</p>
      )}

      {podium.length > 0 && mode === 'power' && (
        <PlayerPodium
          entries={podium}
          userId={userId}
          renderValue={(p) => <>⚡ {fmt(p.power)}</>}
          renderSub={(p) => <>{p.wins}П · {p.losses}Пор</>}
        />
      )}
      {podium.length > 0 && mode === 'floors' && (
        <PlayerPodium
          entries={podium}
          userId={userId}
          renderValue={(p) => <>🗼 Башня {p.towerFloor}</>}
          renderSub={(p) => <>🕳 Подз. {p.pveTier} · 🗺 {p.mapStages}</>}
        />
      )}
      {podium.length > 0 && mode === 'pvp' && (
        <PlayerPodium
          entries={podium}
          userId={userId}
          renderValue={(p) => <span className="lb-podium-hero__value--pvp">🏅 {p.arenaRating}</span>}
          renderSub={(p) => <>{p.wins}П · {p.seasonPoints} очк.</>}
        />
      )}
      {podium.length > 0 && mode === 'guilds' && (
        <GuildPodium entries={podium} />
      )}

      {rest.length > 0 && (
        <div className="lb-list">
          {rest.map((entry) => {
            if (mode === 'power') {
              return (
                <PlayerRow
                  key={entry.id}
                  p={entry}
                  userId={userId}
                  metric={<>⚡ {fmt(entry.power)}</>}
                  extra={`${entry.wins}П/${entry.losses}П`}
                  metricClass="lb-row__metric--gold"
                />
              );
            }
            if (mode === 'floors') {
              return (
                <PlayerRow
                  key={entry.id}
                  p={entry}
                  userId={userId}
                  metric={<>🗼 Башня {entry.towerFloor}</>}
                  extra={`🕳${entry.pveTier} · 🗺${entry.mapStages}`}
                />
              );
            }
            if (mode === 'pvp') {
              return (
                <PlayerRow
                  key={entry.id}
                  p={entry}
                  userId={userId}
                  metric={<>🏅 {entry.arenaRating}</>}
                  extra={`${entry.wins}П · ${entry.seasonPoints}оч`}
                  metricClass="lb-row__metric--pvp"
                />
              );
            }
            return <GuildRow key={entry.id} g={entry} />;
          })}
        </div>
      )}
    </section>
  );
}
