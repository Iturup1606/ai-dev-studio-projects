import React, { useState, useEffect, useCallback } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt, normalizeAppError } from '../utils/gameFormat';

// Вкладка «Война»: текущая война (противник, очки, таймер), объявление войны,
// рейды по игрокам врага и история. Рейд возвращает с сервера только итог
// ({ won, warPoints, result: { winner, powerA, powerB } }) без лога раундов,
// поэтому BattleScene здесь не запускается — показываем карточку результата.
export default function AllianceWarRoom({ userId, guild, canManage, guildList = [], warBoard = [], onUpdate, onUserUpdate }) {
  const { t } = useI18n();
  const [now, setNow] = useState(Date.now());
  const [targetWar, setTargetWar] = useState('');
  const [raidTarget, setRaidTarget] = useState('');
  const [warTargets, setWarTargets] = useState([]);
  const [lastRaid, setLastRaid] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const war = guild.activeWar;
  const warActive = war && war.endsAt > now;

  useEffect(() => {
    const clock = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(clock);
  }, []);

  // Цели рейда подгружаем только при активной войне.
  useEffect(() => {
    if (!war) {
      setWarTargets([]);
      return;
    }
    api(`/api/alliance/war/targets/${userId}`)
      .then((d) => setWarTargets(d.targets || []))
      .catch(() => setWarTargets([]));
  }, [userId, war]);

  const allianceName = useCallback((id) => {
    if (!id) return t('alliance.warMap.unknownAlliance');
    if (id === guild.id) return `[${guild.tag}] ${guild.name}`;
    const g = guildList.find((entry) => entry.id === id);
    return g ? `[${g.tag}] ${g.name}` : id;
  }, [guild.id, guild.name, guild.tag, guildList, t]);

  async function declareWar() {
    if (!targetWar) return;
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/alliance/war/declare', { userId, targetAllianceId: targetWar });
      onUpdate(data.alliance);
    } catch (e) {
      setError(normalizeAppError(e));
    }
    setBusy(false);
  }

  async function raid() {
    if (!raidTarget) return;
    setBusy(true);
    setError('');
    setLastRaid(null);
    try {
      const data = await api('/api/alliance/war/raid', { userId, targetUserId: raidTarget });
      setLastRaid(data);
      onUpdate(data.alliance);
      if (data.user) onUserUpdate?.(data.user);
    } catch (e) {
      setError(normalizeAppError(e));
    }
    setBusy(false);
  }

  const opponentId = war ? (war.attackerId === guild.id ? war.defenderId : war.attackerId) : null;
  const myPoints = war?.points?.[guild.id] || 0;
  const foePoints = opponentId ? (war?.points?.[opponentId] || 0) : 0;
  const endsInSec = war ? Math.max(0, Math.ceil((war.endsAt - now) / 1000)) : 0;
  const endsClock = `${Math.floor(endsInSec / 3600)}:${String(Math.floor((endsInSec % 3600) / 60)).padStart(2, '0')}:${String(endsInSec % 60).padStart(2, '0')}`;
  const enemies = guildList.filter((g) => g.id !== guild.id);
  const history = Array.isArray(guild.warHistory) ? guild.warHistory : [];

  return (
    <div className="alliance-war-room">
      {war && warActive ? (
        <div className="alliance-war-card" data-testid="war-card">
          <div className="alliance-war-card__head">
            <span className="war-map-kicker">{t('alliance.warRoom.currentWar')}</span>
            <strong className="alliance-war-card__timer">⏳ {t('alliance.warRoom.endsIn', { time: endsClock })}</strong>
          </div>
          <div className="alliance-war-card__score">
            <span className="alliance-war-side alliance-war-side--me">
              <b>{allianceName(guild.id)}</b>
              <strong>{fmt(myPoints)}</strong>
            </span>
            <span className="alliance-war-vs">{t('alliance.warRoom.vs')}</span>
            <span className="alliance-war-side alliance-war-side--foe">
              <b>{allianceName(opponentId)}</b>
              <strong>{fmt(foePoints)}</strong>
            </span>
          </div>
          <p className="cds-hint">{t('alliance.warRoom.points')}</p>

          <h4 className="section-title">{t('alliance.warRoom.raidTitle')}</h4>
          <div className="alliance-war-raid-row">
            <select className="intro-input" value={raidTarget} onChange={(ev) => setRaidTarget(ev.target.value)}>
              <option value="">{t('alliance.warRoom.pickRaidTarget')}</option>
              {warTargets.map((target) => (
                <option key={target.id} value={target.id}>{target.firstName} · ⚡{fmt(target.power)}</option>
              ))}
            </select>
            <button type="button" className="btn btn-red" disabled={busy || !raidTarget} onClick={raid}>
              {busy ? t('alliance.warRoom.raiding') : t('alliance.warRoom.raidBtn')}
            </button>
          </div>
          {lastRaid && (
            <div className={`war-assault-result ${lastRaid.won ? 'is-win' : 'is-loss'}`} data-testid="raid-result">
              <strong>
                {lastRaid.won
                  ? t('alliance.warRoom.raidWon', { n: lastRaid.warPoints })
                  : t('alliance.warRoom.raidLost', { n: lastRaid.warPoints })}
              </strong>
              <span>
                ⚔️ {fmt(lastRaid.result?.powerA || 0)} vs {fmt(lastRaid.result?.powerB || 0)}
              </span>
            </div>
          )}
        </div>
      ) : (
        <div className="alliance-war-card alliance-war-card--idle">
          <h4 className="section-title">{t('alliance.warRoom.noWar')}</h4>
          <p className="cds-hint">{t('alliance.warRoom.noWarHint')}</p>
          {canManage && (
            <div className="alliance-war-declare">
              <select className="intro-input" value={targetWar} onChange={(ev) => setTargetWar(ev.target.value)}>
                <option value="">{t('alliance.warRoom.pickTarget')}</option>
                {enemies.map((g) => (
                  <option key={g.id} value={g.id}>[{g.tag}] {g.name} · {t('alliance.lvlShort', { n: g.level || 1 })}</option>
                ))}
              </select>
              <button type="button" className="btn btn-red" disabled={busy || !targetWar} onClick={declareWar}>
                {t('alliance.warRoom.declareBtn')}
              </button>
            </div>
          )}
        </div>
      )}

      {error && <p className="sheet-error">{error}</p>}

      {history.length > 0 && (
        <div className="alliance-war-history">
          <h4 className="section-title">{t('alliance.warRoom.history')}</h4>
          {history.map((h) => (
            <div key={h.id || h.resolvedAt} className="alliance-war-history-row">
              <span>
                {allianceName(h.attackerId)} {fmt(h.points?.[h.attackerId] || 0)}
                {' : '}
                {fmt(h.points?.[h.defenderId] || 0)} {allianceName(h.defenderId)}
              </span>
              <strong className={h.winnerId === guild.id ? 'is-win' : 'is-loss'}>
                {h.winnerId === guild.id ? t('alliance.warRoom.youWon') : t('alliance.warRoom.youLost')}
              </strong>
            </div>
          ))}
        </div>
      )}

      {warBoard.length > 0 && (
        <div className="alliance-war-board">
          <h4 className="section-title">{t('alliance.warRoom.board')}</h4>
          {warBoard.map((entry) => (
            <div key={entry.warId} className="alliance-war-history-row">
              <span>[{entry.tag}] {entry.name}</span>
              <strong>{fmt(entry.points)}</strong>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
