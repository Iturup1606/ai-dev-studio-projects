import React, { useEffect, useState } from 'react';
import { useI18n } from '../i18n';
import { api } from '../utils/api.js';
import { fmt } from '../app/gameUiShared';
import { heroDisplayName } from '../utils/heroName';
import './CombatStatsPanel.css';

/**
 * «Характеристики» в профиле (1.9.16, запрос владельца).
 *
 * Показываем ТОЛЬКО боевые числа отряда — золото, VIP, монеты и прочую экономику
 * сюда сознательно не тащим: это паспорт силы, а не сводка аккаунта.
 *
 * Числа приходят с сервера из того же боевого отряда, что идёт в бой
 * (/api/hero/combat-summary), поэтому в профиле не может оказаться цифра,
 * которой нет в сражении.
 */
const ROWS = [
  { key: 'attack', icon: '⚔️', accent: 'atk' },
  { key: 'maxHp', icon: '❤️', accent: 'hp' },
  { key: 'defensePct', icon: '🛡️', suffix: '%' },
  { key: 'intellect', icon: '🔮' },
  { key: 'critChancePct', icon: '🎯', suffix: '%' },
  { key: 'critDamagePct', icon: '💥', suffix: '%', accent: 'crit' },
  { key: 'attackSpeedPct', icon: '⚡', suffix: '%' },
  { key: 'speed', icon: '💨' },
  { key: 'accuracy', icon: '👁' },
  { key: 'power', icon: '📊', accent: 'power' },
];

export default function CombatStatsPanel({ userId }) {
  const { t } = useI18n();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [openHeroes, setOpenHeroes] = useState(false);

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    api(`/api/hero/combat-summary/${userId}`, null, { method: 'GET' })
      .then((d) => { if (active) setData(d); })
      .catch((e) => { if (active) setError(e.message); });
    return () => { active = false; };
  }, [userId]);

  if (error) return <p className="cstats__error">{error}</p>;
  if (!data) return <p className="cstats__empty">{t('common.loading')}</p>;

  // Проценты не прогоняем через fmt: он округляет, и «8.2%» крит-шанса
  // превращалось в «8%» — как раз та точность, ради которой вкладка и нужна.
  const value = (row, src) => {
    const raw = Number(src[row.key] ?? 0);
    if (!row.suffix) return fmt(raw);
    const shown = Number.isInteger(raw) ? raw : Math.round(raw * 10) / 10;
    return `${shown}${row.suffix}`;
  };

  return (
    <div className="cstats profile-rok-panel" data-testid="combat-stats-panel">
      <p className="cstats__title">{t('profile.combatStats.title')}</p>
      <p className="cstats__hint">{t('profile.combatStats.hint', { n: data.teamSize })}</p>

      <div className="cstats__grid">
        {ROWS.map((row) => (
          <div key={row.key} className={`cstats__cell${row.accent ? ` cstats__cell--${row.accent}` : ''}`}>
            <span className="cstats__icon" aria-hidden>{row.icon}</span>
            <span className="cstats__label">{t(`profile.combatStats.${row.key}`)}</span>
            <b className="cstats__val">{value(row, data)}</b>
          </div>
        ))}
      </div>

      <button type="button" className="cstats__toggle" onClick={() => setOpenHeroes((v) => !v)}>
        {openHeroes ? t('profile.combatStats.hideHeroes') : t('profile.combatStats.showHeroes')}
      </button>

      {openHeroes && (
        <div className="cstats__heroes">
          {(data.heroes || []).map((h) => (
            <div key={h.uid} className="cstats__hero">
              <p className="cstats__hero-name">
                {heroDisplayName(t, h)} <span>· {t('common.level')} {h.level}</span>
              </p>
              <div className="cstats__hero-grid">
                {ROWS.map((row) => (
                  <span key={row.key} className="cstats__hero-cell">
                    <span aria-hidden>{row.icon}</span>
                    {value(row, h)}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
