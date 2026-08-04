import React, { useEffect, useState } from 'react';
import { api } from '../utils/api.js';
import { teamPowerLayerRows } from '../utils/battleOutcome';
import { useI18n } from '../i18n';
import './BattleTeamPowerPanel.css';

export default function BattleTeamPowerPanel({ userId, battleMode, battleTeam, fmt }) {
  const { t } = useI18n();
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
    // Единая шкала: сервер всегда отдаёт снапшот без PvP-бонуса арены
    // (как heroPower на главной), поэтому mode в запросе больше не нужен.
    api(`/api/battle/combat-report/${userId}`)
      .then((data) => { if (!cancelled) setSnapshot(data); })
      .catch(() => { if (!cancelled) setSnapshot(null); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [userId, battleMode, teamKey]);

  if (!teamKey) return null;

  const layers = teamPowerLayerRows(snapshot);
  // Шапка — ПОЛНАЯ мощь игрока (весь ростер + все бонусы), как на главной/арене/
  // в рейтинге. Разбивка в теле остаётся по боевому отряду.
  const finalPower = snapshot?.accountPower ?? snapshot?.power?.final;

  return (
    <div className="battle-team-power">
      <button
        type="button"
        className="battle-team-power__toggle"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title={t('teamPower.tooltip')}
      >
        <span>📊 {t('teamPower.title')}{finalPower ? `: ~${fmt(finalPower)}` : ''}</span>
        <span className="battle-team-power__chevron" aria-hidden>{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div className="battle-team-power__body">
          <p className="battle-team-power__hint">
            {t('teamPower.hint')}
          </p>
          {loading && !snapshot && (
            <p className="battle-team-power__hint">{t('common.loading')}</p>
          )}
          {!loading && !snapshot?.power && (
            <p className="battle-team-power__hint">{t('teamPower.loadError')}</p>
          )}
          {layers.length > 0 && (
            <div className="battle-team-power__layers">
              {layers.map((row) => (
                <div key={row.key} className="battle-team-power__row">
                  <span className="battle-team-power__label">{t(row.labelKey)}</span>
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
          {/* Стихийная синергия — отдельная строка. Раньше её не было вовсе:
              подпись показывала только ролевые проценты, и игрок с тремя
              огненными видел «+8%», не зная про свои +12%. */}
          {snapshot?.bonuses?.sameElement > 0 && (
            <p className="battle-team-power__hint">🔥 {t('teamPower.elementSynergy', { pct: snapshot.bonuses.sameElement })}</p>
          )}
          {/* Соперничество корон (1.9.56): два мифика в одном отряде глушат друг
              друга. Показываем прямо в панели силы — иначе игрок увидит
              просевшее число и решит, что это ошибка. */}
          {snapshot?.bonuses?.mythicRivalry && (
            <p className="battle-team-power__hint battle-team-power__hint--warn">
              👑 {t('teamPower.mythicRivalry', {
                count: snapshot.bonuses.mythicRivalry.count,
                pct: snapshot.bonuses.mythicRivalry.hpPenaltyPct,
              })}
            </p>
          )}
          {snapshot?.bonuses?.synergyPct > 0 && (
            <p className="battle-team-power__hint">🔗 {t('teamPower.synergy', { pct: snapshot.bonuses.synergyPct })}</p>
          )}
          {snapshot?.heroes?.length > 0 && (
            <div className="battle-team-power__heroes">
              {snapshot.heroes.map((h) => (
                <div key={h.templateId || h.name} className="battle-team-power__hero-block">
                  <div className="battle-team-power__hero">
                    <span>{h.name}</span>
                    <b>{fmt(h.power || 0)}</b>
                  </div>
                  {h.powerParts && (
                    <div className="battle-team-power__hero-parts">
                      <span>{t('teamPower.partBase')} {fmt(h.powerParts.base)}</span>
                      {h.powerParts.level > 0 && (
                        <span>+{fmt(h.powerParts.level)} {t('teamPower.partLevel')}</span>
                      )}
                      {h.powerParts.stars > 0 && (
                        <span>+{fmt(h.powerParts.stars)} {t('teamPower.partStars')}</span>
                      )}
                      {h.powerParts.rarity > 0 && (
                        <span>+{fmt(h.powerParts.rarity)} {t('teamPower.partRarity')}</span>
                      )}
                      {h.powerParts.expertise > 0 && (
                        <span>+{fmt(h.powerParts.expertise)} {t('teamPower.partExpertise')}</span>
                      )}
                      {h.powerParts.accountTalents > 0 && (
                        <span>+{fmt(h.powerParts.accountTalents)} {t('teamPower.partTalents')}</span>
                      )}
                      {h.powerParts.statLevels > 0 && (
                        <span>+{fmt(h.powerParts.statLevels)} {t('teamPower.partStatLevels')}</span>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
