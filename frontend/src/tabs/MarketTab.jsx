import React from 'react';
import { useI18n } from '../i18n';
import { TAB_ICONS } from '../constants/tabIcons';
import TabTitleRow from '../components/TabTitleRow';

/**
 * Рынок карт героев — торговля между реальными игроками за доллары / Solana.
 * ЗАГЛУШКА: платёжная/Solana-логика ведётся напарником (shop-линия). Здесь
 * только визуальный интерфейс рынка, заблокированный до 1 сезона.
 */

const MARKET_CSS = `
.market-tab { position: relative; }

/* Баннер-замок */
.market-locked-banner {
  margin: 14px 0 16px;
  padding: 18px 16px;
  border-radius: 16px;
  border: 1px solid rgba(232,185,77,0.4);
  background: linear-gradient(160deg, rgba(40,30,60,0.85), rgba(18,14,30,0.92));
  text-align: center;
}
.market-locked-banner__badge {
  display: inline-block;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.6px;
  text-transform: uppercase;
  color: #1a1226;
  background: linear-gradient(135deg, #f6cd5f, #e8a63a);
  padding: 5px 14px;
  border-radius: 999px;
  margin-bottom: 10px;
}
.market-locked-banner__title { margin: 0 0 6px; font-size: 19px; font-weight: 800; color: #f6cd5f; }
.market-locked-banner__desc { margin: 0 auto; max-width: 330px; font-size: 13px; line-height: 1.5; color: #c9d1e0; }
.market-locked-banner__cur { margin: 12px 0 0; display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; }
.market-locked-banner__cur span {
  font-size: 12px; font-weight: 700; color: #e8edf7;
  border: 1px solid rgba(200,212,232,0.2); border-radius: 999px; padding: 4px 12px;
  background: rgba(10,16,30,0.5);
}

/* Витрина рынка (заблокирована) */
.market-board {
  position: relative;
  border-radius: 16px;
  border: 1px solid rgba(200,212,232,0.16);
  background: rgba(10,16,30,0.55);
  overflow: hidden;
}
.market-toolbar {
  padding: 12px;
  border-bottom: 1px solid rgba(200,212,232,0.1);
  opacity: 0.55;
  pointer-events: none;
}
.market-search {
  display: flex; align-items: center; gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid rgba(200,212,232,0.18);
  background: rgba(8,12,24,0.6);
  color: #8892a6; font-size: 13px;
}
.market-filters { display: flex; gap: 8px; margin-top: 10px; flex-wrap: wrap; }
.market-chip {
  font-size: 12px; font-weight: 700; padding: 5px 12px; border-radius: 999px;
  border: 1px solid rgba(200,212,232,0.18); color: #c9d1e0; background: rgba(8,12,24,0.5);
}
.market-chip--active { background: rgba(232,185,77,0.18); border-color: rgba(232,185,77,0.5); color: #f6cd5f; }
.market-chip--epic { color: #f6cd5f; }
.market-chip--legendary { color: #e07a5f; }
.market-chip--mythic { color: #b8f0ff; }
.market-board__locked {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  text-align: center;
  padding: 40px 20px;
  min-height: 220px;
  background:
    repeating-linear-gradient(-45deg, rgba(255,255,255,0.015) 0 14px, rgba(0,0,0,0.06) 14px 28px);
}
.market-board__lock { font-size: 44px; filter: drop-shadow(0 0 14px rgba(246,205,95,0.5)); }
.market-board__locked-title { margin: 12px 0 4px; font-size: 17px; font-weight: 800; color: #f6cd5f; }
.market-board__locked-hint { margin: 0; max-width: 280px; font-size: 12px; line-height: 1.5; color: #8892a6; }

/* Что будет продаваться — строки, без карточек */
.market-section-title { margin: 20px 0 10px; font-size: 14px; font-weight: 700; color: #e8b94d; }
.market-info-list { display: flex; flex-direction: column; gap: 8px; }
.market-info-row {
  display: flex; align-items: center; gap: 12px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid rgba(200,212,232,0.14);
  background: rgba(12,18,34,0.6);
  font-size: 13px; color: #e8edf7;
}
.market-info-row__stars { letter-spacing: 1px; font-size: 14px; min-width: 78px; }
.market-info-row__stars--none { color: #6a7488; }
.market-info-row__stars--gold { color: #f6cd5f; }
.market-info-row__stars--blue { color: #6cc8ff; text-shadow: 0 0 6px rgba(108,200,255,0.7); }
.market-tradable-note { margin: 10px 2px 0; font-size: 12px; line-height: 1.5; color: #9aa6bf; }
.market-locked-note { margin: 18px 0 0; text-align: center; font-size: 12px; color: #8892a6; }
`;

export default function MarketTab() {
  const { t } = useI18n();
  return (
    <div className="tab-content market-tab">
      <style>{MARKET_CSS}</style>
      <TabTitleRow titleImg={TAB_ICONS.shop} title={t('market.title')} />

      <div className="market-locked-banner">
        <span className="market-locked-banner__badge">🔒 {t('market.lockedBadge')}</span>
        <p className="market-locked-banner__title">{t('market.lockedTitle')}</p>
        <p className="market-locked-banner__desc">{t('market.lockedDesc')}</p>
        <div className="market-locked-banner__cur">
          <span>💵 {t('market.currencyUsd')}</span>
          <span>◎ {t('market.currencySol')}</span>
        </div>
      </div>

      <div className="market-board" aria-disabled="true">
        <div className="market-toolbar" aria-hidden>
          <div className="market-search">🔍 <span>{t('market.searchPlaceholder')}</span></div>
          <div className="market-filters">
            <span className="market-chip market-chip--active">{t('common.all')}</span>
            <span className="market-chip market-chip--epic">{t('market.rarity.epic')}</span>
            <span className="market-chip market-chip--legendary">{t('market.rarity.legendary')}</span>
            <span className="market-chip market-chip--mythic">{t('market.rarity.mythic')}</span>
          </div>
        </div>
        <div className="market-board__locked">
          <span className="market-board__lock">🔒</span>
          <p className="market-board__locked-title">{t('market.lockedTitle')}</p>
          <p className="market-board__locked-hint">{t('market.boardHint')}</p>
        </div>
      </div>

      <h3 className="market-section-title">{t('market.tiersTitle')}</h3>
      <div className="market-info-list">
        <div className="market-info-row">
          <span className="market-info-row__stars market-info-row__stars--none">☆</span>
          <span>{t('market.tier0')}</span>
        </div>
        <div className="market-info-row">
          <span className="market-info-row__stars market-info-row__stars--gold">★★★★★</span>
          <span>{t('market.tier5')}</span>
        </div>
        <div className="market-info-row">
          <span className="market-info-row__stars market-info-row__stars--blue">★★★★★</span>
          <span>{t('market.tier10')}</span>
        </div>
      </div>
      <p className="market-tradable-note">{t('market.tradableNote')}</p>

      <p className="market-locked-note">{t('market.footer')}</p>
    </div>
  );
}
