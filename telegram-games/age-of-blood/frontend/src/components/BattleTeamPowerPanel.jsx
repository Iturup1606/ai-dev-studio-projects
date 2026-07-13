import React, { useEffect, useState } from 'react';
import { api } from '../utils/api.js';
import { teamPowerLayerRows } from '../utils/battleOutcome';
import './BattleTeamPowerPanel.css';

export default function BattleTeamPowerPanel({ userId, battleMode, battleTeam, fmt }) {
  const [snapshot, setSnapshot] = useState(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const teamKey = (battleTeam || []).join(',');

  useEffect(() => {
    if (!userId || !teamKey) {
      setSnapshot(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const qs = battleMode === 'pvp' ? '?mode=pvp' : '';
    api(`/api/battle/combat-report/${userId}${qs}`)
      .then((data) => { if (!cancelled) setSnapshot(data); })
      .catch(() => { if (!cancelled) setSnapshot(null); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [userId, battleMode, teamKey]);

  if (!teamKey) return null;

  const layers = teamPowerLayerRows(snapshot);
  const finalPower = snapshot?.power?.final;

  return (
    <div className="battle-team-power">
      <button
        type="button"
        className="battle-team-power__toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title="Приблизительная оценка по характеристикам отряда. Не предсказывает исход боя — победа зависит от навыков, синергии и хода сражения."
      >
        <span>📊 Оценка силы отряда{finalPower ? `: ~${fmt(finalPower)}` : ''}</span>
        <span className="battle-team-power__chevron" aria-hidden>{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div className="battle-team-power__body">
          <p className="battle-team-power__hint">
            Приблизительная оценка по характеристикам — не предсказывает победителя.
          </p>
          {loading && !snapshot && (
            <p className="battle-team-power__hint">Загрузка…</p>
          )}
          {!loading && !snapshot?.power && (
            <p className="battle-team-power__hint">Не удалось загрузить отчёт</p>
          )}
          {layers.length > 0 && (
            <div className="battle-team-power__layers">
              {layers.map((row) => (
                <div key={row.key} className="battle-team-power__row">
                  <span className="battle-team-power__label">{row.label}</span>
                  <span className="battle-team-power__value">
                    {fmt(row.value)}
                    {row.delta > 0 && (
                      <span className="battle-team-power__delta">+{fmt(row.delta)}</span>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
          {snapshot?.bonuses?.synergyPct > 0 && (
            <p className="battle-team-power__hint">🔗 Синергия: +{snapshot.bonuses.synergyPct}% к STR/INT</p>
          )}
          {snapshot?.heroes?.length > 0 && (
            <div className="battle-team-power__heroes">
              {snapshot.heroes.map((h) => (
                <div key={h.templateId || h.name} className="battle-team-power__hero">
                  <span>{h.name}</span>
                  <b>{fmt(h.power || 0)}</b>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
