import React from 'react';
import { useI18n } from '../i18n';
import { useSummonOdds } from '../hooks/useSummonOdds';
import './SummonOddsTable.css';

/** Localized rarity labels are keyed off shop-independent i18n (summon.rarity.*). */
function rarityLabel(t, rarity) {
  const key = `summon.rarity.${rarity}`;
  const s = t(key);
  return s === key ? rarity : s;
}

/** Renders the exact odds the backend serves — no numbers live in this file.
 *  variant 'crystal' (default) shows the card/crystal altar; 'gold' shows the
 *  gold altar (epic top tier, no legendary/mythic). */
export default function SummonOddsTable({ variant = 'crystal' }) {
  const { t, locale } = useI18n();
  const cfg = useSummonOdds();
  const odds = variant === 'gold' ? cfg?.goldOdds : cfg?.odds;
  if (!odds?.length) return null;

  // Russian convention shows 0,4 % rather than 0.4%.
  const fmtPct = (n) => {
    const s = Number.isInteger(n) ? String(n) : n.toFixed(1);
    return locale === 'ru' ? s.replace('.', ',') : s;
  };

  const title = variant === 'gold' ? t('summon.oddsTitleGold') : t('summon.oddsTitle');

  return (
    <div className="summon-odds">
      <p className="summon-odds__title">{title}</p>
      <ul className="summon-odds__list">
        {odds.map((o) => (
          <li key={o.rarity} className={`summon-odds__row summon-odds__row--${o.rarity}`}>
            <span className="summon-odds__rarity">{rarityLabel(t, o.rarity)}</span>
            <span className="summon-odds__pct">{fmtPct(o.chance)}%</span>
          </li>
        ))}
      </ul>
      {variant === 'crystal' && cfg.pity?.max && (
        <p className="summon-odds__pity">
          {t('summon.pityNote', { n: cfg.pity.max })}
        </p>
      )}
    </div>
  );
}
