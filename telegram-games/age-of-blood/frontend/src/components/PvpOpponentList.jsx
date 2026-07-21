import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../utils/api';
import { heroThumbSrc } from '../data/heroesCatalog';
import GameButton from './GameButton';
import './PvpOpponentList.css';

/**
 * Список соперников арены по рейтингу очков: сила, лига, счёт побед и кнопка
 * «Атаковать». Бить вверх по силе можно свободно, вниз — только до нижней
 * границы бракета (сервер решает это сам и присылает `canAttack`).
 */
const BLOCK_REASON = {
  too_weak: 'Слишком слабый соперник — рейтинг за него не начислим',
};

export default function PvpOpponentList({ userId, fmt, onPvp, fightBusy, arenaEnergy, arenaEnergyMax, squadReady }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [pendingId, setPendingId] = useState(null);
  const [open, setOpen] = useState(true);

  const load = useCallback(() => {
    if (!userId) return;
    setLoading(true);
    setError('');
    api(`/api/battle/pvp-opponents/${userId}`)
      .then(setData)
      .catch((e) => setError(e?.message || 'Не удалось загрузить список соперников'))
      .finally(() => setLoading(false));
  }, [userId]);

  useEffect(() => { if (open && !data) load(); }, [open, data, load]);

  const attack = useCallback(async (opponentId) => {
    setPendingId(opponentId);
    setError('');
    try {
      // Каждый бой требует свежую серверную сессию — берём её точечно под цель.
      const preview = await api(`/api/battle/pvp-preview/${userId}?opponentId=${encodeURIComponent(opponentId)}`);
      if (!preview?.pvpSessionId) throw new Error('Сервер не выдал сессию боя');
      await onPvp(preview.pvpSessionId);
    } catch (e) {
      setError(e?.message || 'Не удалось начать бой');
    } finally {
      setPendingId(null);
    }
  }, [userId, onPvp]);

  const blocked = !squadReady ? 'Соберите отряд' : arenaEnergy === 0 ? 'Нет энергии арены' : null;

  return (
    <section className={`pvp-oppo ${open ? 'is-open' : ''}`}>
      <button type="button" className="pvp-oppo__toggle" onClick={() => setOpen((v) => !v)}>
        <span>🏆 Все соперники по рейтингу</span>
        {arenaEnergy !== undefined && (
          <span className="pvp-oppo__fights">⚡ боёв: {arenaEnergy}{arenaEnergyMax ? `/${arenaEnergyMax}` : ''}</span>
        )}
        <span className="pvp-oppo__chev">{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div className="pvp-oppo__body">
          {loading && <p className="pvp-oppo__status">Загружаем список…</p>}
          {error && <p className="pvp-oppo__error">{error}</p>}
          {blocked && !loading && <p className="pvp-oppo__status">{blocked}</p>}

          {data && !loading && (
            <>
              <div className="pvp-oppo__me">
                Ваш рейтинг <b>{data.myRating}</b> · сила <b>{fmt(data.myPower || 0)}</b>
              </div>

              {data.opponents.length === 0 && (
                <p className="pvp-oppo__status">Соперников пока нет — попробуйте позже.</p>
              )}

              <ul className="pvp-oppo__list">
                {data.opponents.map((o, idx) => (
                  <li key={o.opponentId} className={`pvp-oppo__row ${o.canAttack ? '' : 'is-blocked'}`}>
                    <span className="pvp-oppo__rank">{idx + 1}</span>
                    <div className="pvp-oppo__main">
                      <div className="pvp-oppo__name">{o.opponentName}</div>
                      <div className="pvp-oppo__meta">
                        <span className="pvp-oppo__rating">🏅 {o.opponentRating}</span>
                        <span className="pvp-oppo__tier">{o.tier}</span>
                        <span className="pvp-oppo__wl">{o.wins}П / {o.losses}П</span>
                      </div>
                      <div className="pvp-oppo__heroes">
                        {(o.heroes || []).map((h, i) => (
                          h.templateId
                            ? <img key={i} src={heroThumbSrc(h.templateId)} alt="" onError={(e) => { e.target.src = '/images/heroes/placeholder.png'; }} />
                            : <span key={i} className="pvp-oppo__hero-ph">⚔️</span>
                        ))}
                      </div>
                    </div>
                    <div className="pvp-oppo__power">
                      <b>{fmt(o.power || 0)}</b>
                      <small>сила</small>
                    </div>
                    <GameButton
                      type="button"
                      className="btn btn-red pvp-oppo__btn"
                      disabled={!o.canAttack || !!blocked || fightBusy || !!pendingId}
                      loading={pendingId === o.opponentId}
                      debounceMs={600}
                      onClick={() => attack(o.opponentId)}
                    >
                      Атаковать
                    </GameButton>
                    {!o.canAttack && (
                      <span className="pvp-oppo__blocked">{BLOCK_REASON[o.blockedReason] || 'Недоступен'}</span>
                    )}
                  </li>
                ))}
              </ul>

              <button type="button" className="pvp-oppo__refresh" onClick={load} disabled={loading}>
                Обновить список
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
