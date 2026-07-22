import React from 'react';
import GameButton, { useBodyScrollLock } from './GameButton';
import { InfoTip } from './InfoTooltip';
import { HEROES_CATALOG, HERO_LOCAL, normalizeHeroRarity } from '../data/heroesCatalog';
import { useI18n } from '../i18n';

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
            const canDestroy = catalogHero && !['epic', 'legendary', 'mythic', 'gold'].includes(normalizeHeroRarity(catalogHero.rarity));
            return (
              <div key={tid} className="backpack-row">
                <div className="backpack-row-img">
                  {local.portrait ? <img src={local.portrait} alt="" /> : <span>⚔️</span>}
                </div>
                <div className="backpack-row-info">
                  <p className="backpack-row-name">{catalogHero?.name || tid}</p>
                  <p className="backpack-row-count">{t('heroCards.cardCount', { n: count })}</p>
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
