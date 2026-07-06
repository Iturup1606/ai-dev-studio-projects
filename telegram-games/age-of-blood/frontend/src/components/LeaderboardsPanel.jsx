import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../utils/api';
import './LeaderboardsPanel.css';

const MODES = [
  { id: 'power', label: 'Мощь', icon: '⚡', endpoint: '/api/leaderboard' },
  { id: 'floors', label: 'Этажи', icon: '🗼', endpoint: '/api/leaderboard/floors' },
  { id: 'pvp', label: 'PvP', icon: '🏆', endpoint: '/api/pvp/leaderboard' },
  { id: 'guilds', label: 'Гильдии', icon: '🛡️', endpoint: '/api/leaderboard/guilds' },
];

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

function PowerPodium({ entries, userId, fmt }) {
  return (
    <div className="lb-podium">
      {entries.map((p) => (
        <div
          key={p.id}
          className={`lb-podium-card ${podiumClass(p.rank)} ${p.id === userId ? 'lb-podium-card--me' : ''}`}
        >
          <span className="lb-podium-card__medal">{rankMedal(p.rank)}</span>
          <span className="lb-podium-card__name">{p.firstName}{p.id === userId ? ' (ты)' : ''}</span>
          <span className="lb-podium-card__value">⚡ {fmt(p.power)}</span>
          <span className="lb-podium-card__sub">{p.wins}П · {p.losses}Пор</span>
        </div>
      ))}
    </div>
  );
}

function FloorsPodium({ entries, userId }) {
  return (
    <div className="lb-podium">
      {entries.map((p) => (
        <div
          key={p.id}
          className={`lb-podium-card ${podiumClass(p.rank)} ${p.id === userId ? 'lb-podium-card--me' : ''}`}
        >
          <span className="lb-podium-card__medal">{rankMedal(p.rank)}</span>
          <span className="lb-podium-card__name">{p.firstName}{p.id === userId ? ' (ты)' : ''}</span>
          <span className="lb-podium-card__value">🗼 {p.towerFloor}</span>
          <span className="lb-podium-card__sub">👹 {p.pveTier} · 🗺 {p.mapStages}</span>
        </div>
      ))}
    </div>
  );
}

function PvpPodium({ entries, userId, fmt }) {
  return (
    <div className="lb-podium">
      {entries.map((p) => (
        <div
          key={p.id}
          className={`lb-podium-card ${podiumClass(p.rank)} ${p.id === userId ? 'lb-podium-card--me' : ''}`}
        >
          <span className="lb-podium-card__medal">{rankMedal(p.rank)}</span>
          <span className="lb-podium-card__name">{p.firstName}{p.id === userId ? ' (ты)' : ''}</span>
          <span className="lb-podium-card__value lb-podium-card__value--pvp">🏅 {p.arenaRating}</span>
          <span className="lb-podium-card__sub">{p.wins}П · {p.seasonPoints} очк.</span>
        </div>
      ))}
    </div>
  );
}

function GuildPodium({ entries }) {
  return (
    <div className="lb-podium lb-podium--guilds">
      {entries.map((g) => (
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

function PowerRow({ p, userId, fmt }) {
  return (
    <div className={`lb-row ${p.id === userId ? 'lb-row--me' : ''}`}>
      <span className="lb-row__rank">{rankMedal(p.rank)}</span>
      <span className="lb-row__name">{p.firstName}{p.id === userId ? ' (ты)' : ''}</span>
      <span className="lb-row__metric lb-row__metric--gold">⚡ {fmt(p.power)}</span>
      <span className="lb-row__extra">{p.wins}П/{p.losses}П</span>
    </div>
  );
}

function FloorsRow({ p, userId }) {
  return (
    <div className={`lb-row ${p.id === userId ? 'lb-row--me' : ''}`}>
      <span className="lb-row__rank">{rankMedal(p.rank)}</span>
      <span className="lb-row__name">{p.firstName}{p.id === userId ? ' (ты)' : ''}</span>
      <span className="lb-row__metric">🗼 {p.towerFloor}</span>
      <span className="lb-row__extra">👹{p.pveTier} · 🗺{p.mapStages}</span>
    </div>
  );
}

function PvpRow({ p, userId }) {
  return (
    <div className={`lb-row ${p.id === userId ? 'lb-row--me' : ''}`}>
      <span className="lb-row__rank">{rankMedal(p.rank)}</span>
      <span className="lb-row__name">{p.firstName}{p.id === userId ? ' (ты)' : ''}</span>
      <span className="lb-row__metric lb-row__metric--pvp">🏅 {p.arenaRating}</span>
      <span className="lb-row__extra">{p.wins}П · {p.seasonPoints}оч</span>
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

export default function LeaderboardsPanel({ userId, fmt, myPower, myTower, myPve, myArenaRating, myGuildId }) {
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
    if (!cache[mode]) loadMode(mode);
  }, [mode, cache, loadMode]);

  const list = cache[mode] || [];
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
        <PowerPodium entries={podium} userId={userId} fmt={fmt} />
      )}
      {podium.length > 0 && mode === 'floors' && (
        <FloorsPodium entries={podium} userId={userId} />
      )}
      {podium.length > 0 && mode === 'pvp' && (
        <PvpPodium entries={podium} userId={userId} fmt={fmt} />
      )}
      {podium.length > 0 && mode === 'guilds' && (
        <GuildPodium entries={podium} />
      )}

      {rest.length > 0 && (
        <div className="lb-list">
          {rest.map((entry) => {
            if (mode === 'power') return <PowerRow key={entry.id} p={entry} userId={userId} fmt={fmt} />;
            if (mode === 'floors') return <FloorsRow key={entry.id} p={entry} userId={userId} />;
            if (mode === 'pvp') return <PvpRow key={entry.id} p={entry} userId={userId} />;
            return <GuildRow key={entry.id} g={entry} />;
          })}
        </div>
      )}
    </section>
  );
}
