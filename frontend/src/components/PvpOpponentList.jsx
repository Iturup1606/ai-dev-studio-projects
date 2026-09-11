import React, { useCallback, useEffect, useState, useMemo } from 'react';
import { api } from '../utils/api';
import { heroThumbSrc } from '../data/heroesCatalog';
import { warmArenaEngine } from './ArenaBattleView';
import { useI18n } from '../i18n';
import GameButton from './GameButton';
import { squadMiningReason } from './DisabledCtaHint';
import './PvpOpponentList.css';

/**
 * Список соперников арены по рейтингу очков: сила, лига, счёт побед и кнопка
 * «Атаковать». Бить вверх по силе можно свободно, вниз — только до нижней
 * границы бракета (сервер решает это сам и присылает `canAttack`).
 */
export default function PvpOpponentList({ userId, fmt, onPvp, fightBusy, arenaEnergy, arenaEnergyMax, squadReady, territorySquads, freeSquads }) {
  const { t } = useI18n();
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
      .catch((e) => setError(e?.message || t('pvp.opponents.loadError')))
      .finally(() => setLoading(false));
  }, [userId, t]);

  useEffect(() => { if (open && !data) load(); }, [open, data, load]);

  // Прогрев спрайтов арены (2.1.x). Список соперников уже несёт их составы —
  // греем движок, пока игрок выбирает цель. Раньше прогрев стоял только в
  // подземелье, и PvP уходил в бой с холодным движком (чёрный экран).
  // Греем только двух ближайших соперников (6 героев): раньше 12 героев ×
  // ~36 МБ декода, из которых в бой шли трое, а остальных тут же вытеснял
  // evictImgExcept — лишняя память и декод на каждое открытие списка.
  const warmKey = useMemo(
    () => (data?.opponents || [])
      .slice(0, 2)
      .flatMap((o) => (o.heroes || []).map((h) => h.templateId))
      .filter(Boolean).join(','),
    [data],
  );
  useEffect(() => { if (warmKey) warmArenaEngine(warmKey.split(',')); }, [warmKey]);

  const attack = useCallback(async (opponentId) => {
    setPendingId(opponentId);
    setError('');
    try {
      // Каждый бой требует свежую серверную сессию — берём её точечно под цель.
      const preview = await api(`/api/battle/pvp-preview/${userId}?opponentId=${encodeURIComponent(opponentId)}`);
      if (!preview?.pvpSessionId) throw new Error(t('pvp.opponents.noSession'));
      await onPvp(preview.pvpSessionId);
    } catch (e) {
      setError(e?.message || t('pvp.opponents.startError'));
    } finally {
      setPendingId(null);
    }
  }, [userId, onPvp, t]);

  // Отряд на шахте воевать не может (серверное правило). Раньше кнопка была
  // активной, и игрок узнавал об этом только из отказа после нажатия.
  const mining = squadMiningReason({ territorySquads, freeSquads, t });
  const blocked = mining
    || (!squadReady ? t('pvp.opponents.needSquad') : arenaEnergy === 0 ? t('pvp.opponents.noEnergy') : null);

  return (
    <section className={`pvp-oppo ${open ? 'is-open' : ''}`}>
      <button type="button" className="pvp-oppo__toggle" onClick={() => setOpen((v) => !v)}>
        <span>{t('pvp.opponents.title')}</span>
        {arenaEnergy !== undefined && (
          <span className="pvp-oppo__fights">{t('pvp.opponents.fights', { n: arenaEnergy })}{arenaEnergyMax ? `/${arenaEnergyMax}` : ''}</span>
        )}
        <span className="pvp-oppo__chev">{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div className="pvp-oppo__body">
          {loading && <p className="pvp-oppo__status">{t('pvp.opponents.loading')}</p>}
          {error && <p className="pvp-oppo__error">{error}</p>}
          {blocked && !loading && <p className="pvp-oppo__status">{blocked}</p>}

          {data && !loading && (
            <>
              <div className="pvp-oppo__me">
                {/* Сила БОЕВОГО отряда (им нападаешь), у соперника — ЗАЩИТНОГО:
                    сервер считает оба числа боевым путём PvP (pvpSquadPower). */}
                {t('pvp.opponents.myRating')} <b>{data.myRating}</b> · {t('pvp.opponents.mySquadPower')} <b>{fmt(data.myPower || 0)}</b>
              </div>

              {data.opponents.length === 0 && (
                <p className="pvp-oppo__status">{t('pvp.opponents.empty')}</p>
              )}

              <ul className="pvp-oppo__list">
                {data.opponents.map((o, idx) => (
                  <li key={o.opponentId} className={`pvp-oppo__row ${o.canAttack ? '' : 'is-blocked'}`}>
                    <span className="pvp-oppo__rank">{idx + 1}</span>
                    <div className="pvp-oppo__main">
                      <div className="pvp-oppo__name">{o.opponentName}</div>
                      <div className="pvp-oppo__meta">
                        <span className="pvp-oppo__rating">🏅 {o.opponentRating}</span>
                        <span className="pvp-oppo__tier">{o.tierId && t(`pvpSeason.tier.${o.tierId}`) !== `pvpSeason.tier.${o.tierId}` ? t(`pvpSeason.tier.${o.tierId}`) : o.tier}</span>
                        <span className="pvp-oppo__wl">{t('pvp.opponents.winLoss', { wins: o.wins, losses: o.losses })}</span>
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
                      <small>{t('pvp.opponents.defensePower')}</small>
                    </div>
                    <GameButton
                      type="button"
                      className="btn btn-red pvp-oppo__btn"
                      disabled={!o.canAttack || !!blocked || fightBusy || !!pendingId}
                      loading={pendingId === o.opponentId}
                      debounceMs={600}
                      onClick={() => attack(o.opponentId)}
                    >
                      {t('pvp.opponents.attack')}
                    </GameButton>
                    {!o.canAttack && (
                      <span className="pvp-oppo__blocked">{o.blockedReason === 'too_weak' ? t('pvp.opponents.tooWeak') : t('pvp.opponents.blocked')}</span>
                    )}
                  </li>
                ))}
              </ul>

              <button type="button" className="pvp-oppo__refresh" onClick={load} disabled={loading}>
                {t('pvp.opponents.refresh')}
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
