import React from 'react';
import { useI18n } from '../i18n';
import GameButton, { useBodyScrollLock } from './GameButton';
import { DAILY_REWARDS_UI } from '../app/appConstants';
import ResourceIcon from './ResourceIcon';
import ResourceRewardLine from './ResourceRewardLine';
import { fmt } from '../app/gameUiShared';

// ── modals/DailyLoginModal.jsx ──
export default function DailyLoginModal({ streak, onClaim, onClose, claiming = false, multiplier = 1 }) {
  const { t } = useI18n();
  useBodyScrollLock(true);
  const canClaim = streak >= 1;
  // День НЕДЕЛЬНОЙ таблицы, а не порядковый день серии. Раньше ячейки
  // сравнивались напрямую со streak, а он с 1.9.40 не сбрасывается на седьмом
  // дне: с восьмого дня «сегодня» не подсвечивалось вовсе, а все семь ячеек
  // получали галочку «пройдено» — отсюда жалоба «награды не обновляются».
  // Зеркало backend/daily-streak.js cycleDay.
  const days = Math.max(1, Math.floor(Number(streak) || 1));
  const cycleDay = ((days - 1) % 7) + 1;
  const week = Math.floor((days - 1) / 7) + 1;
  const mult = Number(multiplier) || 1;
  return (
    <div className="sheet-overlay daily-login-overlay" onClick={onClose}>
      <div className="sheet daily-modal" onClick={e => e.stopPropagation()}>
        <div className="sheet-handle" />
        <h3 className="daily-title daily-title--with-tip">
          <span>{t('daily.title')}</span>
        </h3>
        <p className="sheet-desc" style={{textAlign:'center'}}>
          {canClaim ? t('daily.descCan') : t('daily.descCant')}
        </p>
        {/* Со второй недели показываем, что серия продолжается и во что она
            превращается: без этого экран выглядит начатым заново. */}
        {canClaim && week > 1 && (
          <p className="daily-streak-line">
            {t('daily.weekLine', { week, streak: days })}
            {mult > 1 && <b className="daily-streak-mult"> ×{mult.toFixed(2)}</b>}
          </p>
        )}
        <div className="daily-grid">
          {DAILY_REWARDS_UI.map(d => {
            const isToday = d.day === cycleDay;
            const past    = d.day < cycleDay;
            return (
              <div key={d.day} className={`daily-cell ${past?'daily-cell-past':''} ${isToday?'daily-cell-today':''}`}>
                <span className="daily-cell-icon">
                  {d.crown ? '👑' : <ResourceIcon type={d.iconType} size="lg" />}
                </span>
                <span className="daily-cell-day">{t('daily.day', { n: d.day })}</span>
                <span className="daily-cell-reward">
                  <ResourceRewardLine reward={d.reward} fmt={fmt} iconSize="xs" />
                </span>
                {past && <span className="daily-cell-check">✓</span>}
              </div>
            );
          })}
        </div>
        {canClaim ? (
          <GameButton
            type="button"
            className="btn btn-gold"
            loading={claiming}
            debounceMs={800}
            onClick={onClaim}
          >
            {t('daily.claimDay', { streak })}
          </GameButton>
        ) : (
          <GameButton type="button" className="btn btn-gold" onClick={onClose}>{t('daily.ok')}</GameButton>
        )}
      </div>
    </div>
  );
}

