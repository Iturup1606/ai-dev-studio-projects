import React from 'react';
import { useI18n } from '../i18n';
import { HERO_LOCAL, heroCodexPortraitSrc, rarityFrameClass } from '../data/heroesCatalog';
import { formatHeroHp, heroMaxHpDisplay } from '../utils/heroDisplay';

// App-локальные копии StarRow/HeroCard, перенесённые из App.jsx как есть.
// В App.jsx не использовались (мёртвый код на момент переноса); отличаются от
// components/HeroCard.jsx и components/StarRow.jsx — не объединять без проверки.
function StarRow({ stars, maxStars }) {
  const progress = Math.max(0, (stars || 1) - 1); // 1★ = 0 заполнений (базовый ранг)
  const goldFilled = Math.min(progress, 5);
  const blueFilled = Math.min(Math.max(0, progress - 5), 5);
  const hasBlueTier = (maxStars || 5) > 5;
  return (
    <div className="star-row-wrap">
      <div className="star-row">
        {[1, 2, 3, 4, 5].map((i) => {
          if (i <= goldFilled) {
            return <span key={i} className="star star-filled">★</span>;
          }
          return <span key={i} className="star star-empty">★</span>;
        })}
      </div>
      {hasBlueTier && (
        <div className="star-row star-row-blue">
          {[1, 2, 3, 4, 5].map((i) => (
            <span key={i} className={`star star-blue ${i <= blueFilled ? 'star-filled' : 'star-empty'}`}>★</span>
          ))}
        </div>
      )}
    </div>
  );
}

export default function HeroCard({ hero, onClick, selected, compact, codex, picker, disabled }) {
  const { t } = useI18n();
  const local = HERO_LOCAL[hero.templateId] || {};
  const portrait = heroCodexPortraitSrc(hero);
  const rarity = rarityFrameClass(local.rarity || (hero.maxStars > 5 ? 'epic' : 'common'));
  const maxHp = heroMaxHpDisplay(hero);

  return (
    <div
      className={[
        'hero-card',
        `hero-card-${rarity}`,
        compact ? 'hero-card--compact' : '',
        picker ? 'hero-card--picker' : '',
        codex ? 'hero-card--codex' : '',
        selected ? 'hero-card-selected' : '',
        disabled ? 'hero-card--disabled' : '',
      ].filter(Boolean).join(' ')}
      onClick={() => !disabled && onClick && onClick(hero)}
    >
      <div className="hero-card-img">
        {portrait ? (
          <img src={portrait} alt={hero.name} />
        ) : (
          <img src="/images/heroes/placeholder.png" alt={hero.name} />
        )}
        {local.element && (
          <span className="hero-card-element" title={local.elementLabel}>{local.element}</span>
        )}
        <span className="hero-level-badge">{t('common.lvlShort', { n: hero.level })}</span>
        {!picker && !codex && (
          <span className="hero-hp-badge" title={t('heroCard.hp')}>❤️ {formatHeroHp(maxHp)}</span>
        )}
      </div>

      <div className="hero-card-name">{hero.name}</div>

      {!picker && <StarRow stars={hero.stars} maxStars={hero.maxStars} />}
    </div>
  );
}
