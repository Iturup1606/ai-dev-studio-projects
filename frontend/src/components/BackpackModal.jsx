import React from 'react';
import GameButton, { useBodyScrollLock } from './GameButton';
import { InfoTip } from './InfoTooltip';
import { HEROES_CATALOG, HERO_LOCAL } from '../data/heroesCatalog';
import { useI18n } from '../i18n';
import { heroDisplayName } from '../utils/heroName';

export default function BackpackModal({ backpack, onClose, onDestroy }) {
  const { t } = useI18n();
  useBodyScrollLock(true);
  const entries = Object.entries(backpack || {}).filter(([, count]) => count > 0);
  const slotsUsed = entries.length;

  return (
    <div className="help-modal-overlay" onClick={onClose}>
      <div className="help-modal" style={{ maxWidth: 380, maxHeight: '80vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
        <GameButton type="button" variant="close" className="help-modal-close game-btn--icon-hit" onClick={onClose} aria-label={t('common.close')}>
          ✕
        </GameButton>
        <h3 className="help-modal-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          🃏 {t('heroCards.title')}
          <InfoTip helpId="hero.cards" title={t('heroCards.title')} />
        </h3>
        <p className="amulet-slots-count">{t('heroCards.dupForMerge', { n: slotsUsed })}</p>

        {entries.length === 0 && <p className="empty-text">{t('heroCards.empty')}</p>}

        <div className="backpack-list">
          {entries.map(([tid, count]) => {
            const catalogHero = HEROES_CATALOG.find((c) => c.templateId === tid);
            const local = HERO_LOCAL[tid] || {};
            // 2026-09-13: звёзды любой редкости стоят только пыль — разбирать в
            // пыль можно карты любой редкости (сервер: /api/backpack/destroy).
            const canDestroy = !!catalogHero;
            // Значение из общего конфига — ровно то, что начислит сервер.
            const dust = Number(catalogHero?.dustPerCard) || 0;
            return (
              <div key={tid} className="backpack-row">
                <div className="backpack-row-img">
                  {local.portrait ? <img src={local.portrait} alt="" /> : <span>⚔️</span>}
                </div>
                <div className="backpack-row-info">
                  <p className="backpack-row-name">{heroDisplayName(t, catalogHero || tid)}</p>
                  <p className="backpack-row-count">{t('heroCards.cardCount', { n: count })}</p>
                  {/*
                    Что именно даёт разрушение — рядом с картой, а не в кнопке.
                    Раньше кнопка гласила «Разрушить (+15🧪)»: непонятно, сколько
                    карт уйдёт и во что они превратятся, а число вдобавок было
                    жёстко зашито и врало всем героям выше второго тира.
                  */}
                  {canDestroy && dust > 0 && (
                    <p className="backpack-row-dust">{t('heroCards.destroyGain', { n: dust })}</p>
                  )}
                </div>
                {canDestroy ? (
                  <button className="btn-tiny" onClick={() => onDestroy(tid, 1)}>{t('heroCards.destroy')}</button>
                ) : (
                  <span className="backpack-locked-tag">{t('heroCards.mergeOnly')}</span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
